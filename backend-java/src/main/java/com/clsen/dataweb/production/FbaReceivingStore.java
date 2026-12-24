package com.clsen.dataweb.production;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/** V2 evidence quantities; invoked inside the existing site-locked inventory transaction. */
final class FbaReceivingStore {
    static final String CONTRACT="fba_receiving_v2";
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final InventoryService inventory;
    private final FbaInventoryStore facts;
    private boolean analyzing;
    private final Map<List<Object>,List<Map<String,Object>>> analysisReads=new HashMap<>();
    private final Map<Long,Long> analysisProcessed=new HashMap<>();
    private final Set<Long> analysisLegacy=new HashSet<>();
    private final Set<String> analysisSegments=new HashSet<>();
    private final Map<Long,JsonNode> analysisDecisions=new HashMap<>();
    private final Set<Long> checkedIdentities=new HashSet<>();
    private final Map<Long,ProductionError> identityFailures=new HashMap<>();
    private final Map<Long,String> analysisDependencies=new HashMap<>();
    private final Map<Long,Map<String,List<String>>> sourceGroups=new HashMap<>();
    FbaReceivingStore(JdbcTemplate db,ObjectMapper json,InventoryService inventory){this.db=db;this.json=json;this.inventory=inventory;facts=new FbaInventoryStore(db,json,inventory);}
    private static long n(Object value){return InventoryService.n(value);}
    private static long id(JsonNode b,String field){return InventoryService.positive(b,field);}
    private static long allocationUnits(JsonNode allocation){String amount=allocation.path("units").asText();if(!amount.matches("-?[1-9][0-9]{0,8}"))throw conflict("来源分配数量须为非零整数，最多9位。");return Long.parseLong(amount);}
    private static ProductionError conflict(String message){return new ProductionError(409,"fba_receiving_conflict",message);}
    private static String required(JsonNode b,String field,int limit){String value=InventoryService.text(b,field,limit);if(value.isBlank()){String label=switch(field){case "fact_reference"->"原收货单及行引用";case "unposted_evidence"->"尚未入账依据";case "distinct_occurrence_evidence"->"另一次收货的原单依据";case "same_fact_evidence"->"同次收货核对依据";case "coverage_fact_evidence"->"该数量已覆盖的依据";case "evidence","reason"->"核对依据";case "reference_number"->"FBA货件号";case "segment_key"->"数量段引用";case "mode"->"处理方式";case "group_id"->"收货组";default->field;};throw conflict("请填写"+label+"及可追溯依据。");}return value;}
    private JsonNode node(Object value){return value==null?json.nullNode():json.readTree(value.toString());}
    private List<Map<String,Object>> rows(String sql,Object...args){
        if(!analyzing)return db.queryForList(sql,args).stream().map(DestinationReceiptStore::normalized).toList();
        var key=new ArrayList<Object>();key.add(sql);for(var arg:args)key.add(arg instanceof byte[] b?Base64.getEncoder().encodeToString(b):arg);
        return analysisReads.computeIfAbsent(key,ignored->db.queryForList(sql,args).stream().map(DestinationReceiptStore::normalized).toList());
    }
    private Map<String,Object> one(String sql,Object...args){var found=rows(sql,args);if(found.size()!=1)throw conflict("记录不存在或不属于当前范围，请重新分析。");return found.getFirst();}
    private long last(){return db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);}
    private byte[] bytes(String value){return value.getBytes(StandardCharsets.UTF_8);}
    private String fileDigest(byte[] value){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value));}catch(java.security.NoSuchAlgorithmException e){throw new IllegalStateException(e);}}
    private String hash(Object value){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes(json.writeValueAsString(value))));}catch(java.security.NoSuchAlgorithmException e){throw new IllegalStateException(e);}}
    private Map<String,Object> batch(ProductionContext c,long batch){var value=one("SELECT * FROM fba_receipt_batch WHERE site_id=? AND id=?",c.site(),batch);facts.scope(c,n(value.get("scope_id")));return value;}
    private void revision(Map<String,Object> batch,JsonNode b){if(!batch.get("revision").toString().equals(b.path("expected_revision").asText()))throw new ProductionError(409,"fba_revision_conflict","草稿已变化，输入保留；请重新读取并分析。");}
    void requireLegacy(ProductionContext c,long batch){if(db.queryForObject("SELECT COUNT(*) FROM fba_receipt_segment WHERE site_id=? AND batch_id=?",Long.class,c.site(),batch)>0||!node(batch(c,batch).get("receipt_analysis")).isNull())throw conflict("本批次已采用数量分段核对，请从统一收货继续处理。");}
    void requireLegacySource(ProductionContext c,long scope,JsonNode row){
        String fingerprint=row.path("source_fingerprint").asText(row.path("fingerprint").asText());
        if(db.queryForObject("SELECT COUNT(*) FROM fba_receipt_event WHERE site_id=? AND scope_id=? AND fact_key IS NOT NULL AND source_fingerprint=?",Long.class,c.site(),scope,fingerprint)>0)throw conflict("原明细已在统一收货形成事实，请引用原接收或更正，不能从旧入口重复入库。");
        if(db.queryForObject("SELECT COUNT(*) FROM fba_receipt_segment s JOIN fba_receipt_batch b ON b.site_id=s.site_id AND b.id=s.batch_id JOIN JSON_TABLE(b.source_rows,'$[*]' COLUMNS(source_row INT PATH '$.source_row',fingerprint VARCHAR(64) PATH '$.fingerprint')) r ON r.source_row=s.source_row WHERE s.site_id=? AND b.scope_id=? AND r.fingerprint=? AND s.mode='COVERED'",Long.class,c.site(),scope,fingerprint)>0)throw conflict("原明细已有统一收货覆盖处理，请保留待核，不能从旧入口改为新增。");
    }
    Object command(ProductionContext c,String path,JsonNode b,String token){
        return switch(path){
            case "fba-receiving-save" -> save(c,b,token);
            case "fba-receiving-decisions" -> decisions(c,b,token);
            case "fba-receiving-analyze" -> analyze(c,b,token);
            case "fba-receipt-link" -> link(c,b,token);
            case "fba-receiving-group" -> confirmGroup(c,b,required(b,"group_id",64),token);
            default -> throw conflict("收货命令不存在。");
        };
    }
    private Object save(ProductionContext c,JsonNode b,String token){
        var scope=facts.scope(c,id(b,"scope_id"));
        FbaInventoryStore.requireScope(db,c.site(),n(scope.get("warehouse_id")),n(scope.get("owner_id")));
        var parsed=b.path("_parsed");
        if(!parsed.path("rows").isArray()||parsed.path("rows").isEmpty()||parsed.path("rows").size()>1000)throw conflict("请填写1至1000行真实收货资料。");
        for(var row:parsed.path("rows")){long sku=id(row,"sku_id");if(checkedIdentities.add(sku))facts.currentIdentity(c,scope,b,sku);}
        var payload=(ObjectNode)b.path("draft_payload").deepCopy();payload.put("contract_version",CONTRACT);
        String raw=json.writeValueAsString(payload);byte[] original=b.hasNonNull("_original_base64")?Base64.getDecoder().decode(b.path("_original_base64").asText()):bytes(raw);
        String digest=b.hasNonNull("_original_base64")?fileDigest(original):hash(List.of(token,raw));
        String filename=b.path("_original_filename").asText("收货登记.json");if(filename.length()>255||filename.contains("/")||filename.contains("\\")||filename.contains("\n")||filename.contains("\r"))throw conflict("原件文件名无效。");
        var duplicate=rows("SELECT id FROM fba_receipt_batch WHERE site_id=? AND scope_id=? AND digest=?",c.site(),scope.get("id"),digest);if(!duplicate.isEmpty())return "receiving-summary".equals(b.path("response_projection").asText())?summary(c,n(duplicate.getFirst().get("id"))):facts.batch(c,n(duplicate.getFirst().get("id")));
        db.update("INSERT INTO fba_receipt_batch(site_id,scope_id,filename,digest,original_data,source_rows,source_issues,decisions,source_kind,draft_payload,actor_id) VALUES(?,?,?,?,?,?,?,'[]','MANUAL',?,?)",c.site(),scope.get("id"),filename,digest,original,json.writeValueAsString(parsed.path("rows")),json.writeValueAsString(parsed.path("issues")),raw,c.actor());
        long batch=last();
        inventory.audit(c,"fba_batch",batch,1,token,"SAVE","保存收货资料，尚未入账",null,payload);
        return "receiving-summary".equals(b.path("response_projection").asText())?summary(c,batch):facts.batch(c,batch);
    }
    private Object decisions(ProductionContext c,JsonNode b,String token){
        long batchId=id(b,"batch_id");var batch=batch(c,batchId);revision(batch,b);
        if(!Set.of("DRAFT","PARTIAL").contains(batch.get("status")))throw conflict("批次已结束，请查看原处理记录。");
        if(!b.path("decisions").isArray()||b.path("decisions").size()>5000)throw conflict("处理决定格式无效。");
        var valid=new HashSet<Long>();for(var row:node(batch.get("source_rows")))valid.add(row.path("source_row").asLong());
        var seen=new HashSet<Long>();
        for(var d:b.path("decisions")){
            long row=id(d,"source_row");if(!valid.contains(row)||!seen.add(row)||!d.path("segments").isArray()||d.path("segments").size()>100)throw conflict("原行不存在、重复或数量段格式无效。");
            if("HISTORY".equals(oldDecision(batch,row).path("decision").asText()))throw conflict("已归历史行不能改变处理方式。");
            for(var stored:rows("SELECT segment_key FROM fba_receipt_segment WHERE site_id=? AND batch_id=? AND source_row=?",c.site(),batchId,row)){
                String key=stored.get("segment_key").toString();JsonNode previous=null,next=null;
                for(var part:oldDecision(batch,row).path("segments"))if(key.equals(part.path("segment_key").asText()))previous=part;
                for(var part:d.path("segments"))if(key.equals(part.path("segment_key").asText()))next=part;
                if(previous==null||!previous.equals(next))throw conflict("已确认数量段只读，请保留原值，新增剩余数量段或引用原事件更正。");
            }
        }
        var all=json.createArrayNode();for(var old:node(batch.get("decisions")))if(!seen.contains(old.path("source_row").asLong()))all.add(old);
        for(var d:b.path("decisions"))all.add(d);
        db.update("UPDATE fba_receipt_batch SET decisions=?,receipt_analysis=NULL,revision=revision+1 WHERE site_id=? AND id=?",json.writeValueAsString(all),c.site(),batchId);
        inventory.audit(c,"fba_batch",batchId,n(batch.get("revision"))+1,token,"SAVE","保存数量段核对，库存不变",null,all);
        return "receiving-summary".equals(b.path("response_projection").asText())?summary(c,batchId):facts.batch(c,batchId);
    }
    private JsonNode oldDecision(Map<String,Object> batch,long row){if(analyzing)return analysisDecisions.getOrDefault(row,json.createObjectNode());for(var d:node(batch.get("decisions")))if(d.path("source_row").asLong()==row)return d;return json.createObjectNode();}
    private JsonNode identity(ProductionContext c,Map<String,Object> scope,JsonNode row){
        if(row.hasNonNull("sku_id"))return json.valueToTree(one("SELECT sku_id,tracked,catalog_version FROM fba_identity WHERE site_id=? AND scope_id=? AND sku_id=?",c.site(),scope.get("id"),id(row,"sku_id")));
        byte[] seller;try{seller=Base64.getDecoder().decode(row.path("seller_match").asText());}catch(IllegalArgumentException e){return json.nullNode();}
        var found=rows("SELECT sku_id,tracked,catalog_version FROM fba_identity WHERE site_id=? AND scope_id=? AND seller_sku=? AND fnsku=? AND asin=?",c.site(),scope.get("id"),seller,bytes(row.path("raw").path("FNSKU").asText()),bytes(row.path("raw").path("ASIN").asText()));
        return found.size()==1?json.valueToTree(found.getFirst()):json.nullNode();
    }
    private String reference(JsonNode row){return row.path("raw").path("Reference ID").asText();}
    private String quality(JsonNode row){return row.path("quality").asText(facts.receiptQuality(row));}
    private List<Map<String,Object>> references(ProductionContext c,Map<String,Object> scope,JsonNode row){
        return references(c,scope,reference(row));
    }
    private List<Map<String,Object>> references(ProductionContext c,Map<String,Object> scope,String reference){
        if(reference.isBlank())return List.of();
        return rows("SELECT r.*,s.status,s.revision AS current_revision,s.destination_id,s.owner_id FROM fba_reference r JOIN production_shipment s ON s.site_id=r.site_id AND s.id=r.shipment_id WHERE r.site_id=? AND r.scope_id=? AND r.reference_key=? ORDER BY r.id",c.site(),scope.get("id"),bytes(reference));
    }
    private List<Map<String,Object>> candidates(ProductionContext c,Map<String,Object> scope,long sku,JsonNode row){
        return rows("""
            WITH RECURSIVE association AS (
              SELECT id,id AS root_event_id,receipt_reference,reference_id,linkage_revision
              FROM fba_receipt_event WHERE site_id=? AND scope_id=? AND sku_id=? AND correction_of IS NULL
              UNION ALL SELECT e.id,a.root_event_id,a.receipt_reference,a.reference_id,a.linkage_revision
              FROM fba_receipt_event e JOIN association a ON e.correction_of=a.id
              WHERE e.site_id=? AND e.scope_id=? AND e.sku_id=?
            )
            SELECT e.id,e.units,e.batch_id,e.source_row,e.fingerprint,e.source_fingerprint,e.fact_key,e.receipt_reference,e.business_date,e.linkage_revision,
              CAST(e.event_key AS CHAR) event_key,CAST(r.reference_key AS CHAR) reference_number,a.root_event_id,a.linkage_revision AS association_revision,
              COALESCE(NULLIF(a.receipt_reference,''),CAST(root_ref.reference_key AS CHAR),'') AS current_reference,
              COALESCE(original.original_number,JSON_UNQUOTE(JSON_EXTRACT(b.draft_payload,'$.reference_number')),NULLIF(e.receipt_reference,''),CAST(r.reference_key AS CHAR),'') AS original_reference
            FROM fba_receipt_event e JOIN association a ON a.id=e.id
            JOIN fba_receipt_batch b ON b.site_id=e.site_id AND b.id=e.batch_id
            LEFT JOIN fba_reference r ON r.site_id=e.site_id AND r.id=e.reference_id
            LEFT JOIN fba_reference root_ref ON root_ref.site_id=e.site_id AND root_ref.id=a.reference_id
            LEFT JOIN JSON_TABLE(b.source_rows,'$[*]' COLUMNS(source_row BIGINT PATH '$.source_row',original_number VARCHAR(255) PATH '$.raw."Reference ID"' NULL ON EMPTY)) original ON original.source_row=e.source_row
            WHERE e.site_id=? AND e.scope_id=? AND e.sku_id=? ORDER BY e.id
            """,c.site(),scope.get("id"),sku,c.site(),scope.get("id"),sku,c.site(),scope.get("id"),sku).stream().filter(e->row.path("fingerprint").asText().equals(e.get("fingerprint"))||row.path("fingerprint").asText().equals(e.get("source_fingerprint"))||!reference(row).isBlank()&&(reference(row).equals(e.get("current_reference"))||reference(row).equals(e.get("original_reference")))||row.path("business_date").asText().equals(e.get("business_date"))||reference(row).isBlank()&&row.path("quantity").asLong()<0&&row.path("business_date").asText().compareTo(e.get("business_date").toString())>=0).map(event->{Map<String,Object> candidate=new LinkedHashMap<>(event);candidate.put("bindings",dispatch(c,scope,sku,event.get("current_reference").toString()));return candidate;}).toList();
    }
    private List<Map<String,Object>> dispatch(ProductionContext c,Map<String,Object> scope,long sku,String reference){
        return rows("SELECT d.binding_id,d.units,b.units AS source_units,r.id AS reference_id,r.shipment_id,r.shipment_revision,p.revision AS dispatch_revision,COALESCE((SELECT SUM(a.units) FROM fba_event_allocation a JOIN fba_receipt_event e ON e.site_id=a.site_id AND e.id=a.event_id WHERE a.site_id=d.site_id AND a.binding_id=d.binding_id AND e.reference_id=r.id),0) received_units FROM fba_reference r JOIN production_shipment s ON s.site_id=r.site_id AND s.id=r.shipment_id AND s.status='CONFIRMED' AND s.revision=r.shipment_revision JOIN fba_reference_dispatch p ON p.site_id=r.site_id AND p.reference_id=r.id JOIN fba_reference_dispatch_line d ON d.site_id=r.site_id AND d.reference_id=r.id JOIN destination_shipment_binding b ON b.site_id=d.site_id AND b.id=d.binding_id AND b.is_active=TRUE AND b.shipment_revision=s.revision AND b.sku_id=? WHERE r.site_id=? AND r.scope_id=? AND r.reference_key=? ORDER BY d.binding_id",sku,c.site(),scope.get("id"),bytes(reference));
    }
    private long processed(ProductionContext c,long batch,long row){
        if(analyzing)return analysisProcessed.getOrDefault(row,0L);
        long legacy=db.queryForObject("SELECT COALESCE(SUM(ABS(COALESCE(confirmed_units,0))),0) FROM fba_receipt_resolution WHERE site_id=? AND batch_id=? AND source_row=?",Long.class,c.site(),batch,row);
        return legacy+db.queryForObject("SELECT COALESCE(SUM(ABS(units)),0) FROM fba_receipt_segment WHERE site_id=? AND batch_id=? AND source_row=?",Long.class,c.site(),batch,row);
    }
    private String dependency(ProductionContext c,Map<String,Object> scope,long sku){
        if(analyzing&&analysisDependencies.containsKey(sku))return analysisDependencies.get(sku);
        // Complete scope-local reads: a failed query aborts analysis, never becomes 'independent'.
        var values=new ArrayList<Object>();
        values.add(rows("SELECT * FROM fba_scope WHERE site_id=? AND id=?",c.site(),scope.get("id")));
        values.add(rows("SELECT opening_metadata FROM inventory_scope WHERE site_id=? AND warehouse_id=? AND owner_id=?",c.site(),scope.get("warehouse_id"),scope.get("owner_id")));
        values.add(rows("SELECT * FROM fba_identity WHERE site_id=? AND scope_id=? AND sku_id=?",c.site(),scope.get("id"),sku));
        values.add(rows("SELECT * FROM fba_reference WHERE site_id=? AND scope_id=? ORDER BY id",c.site(),scope.get("id")));
        values.add(rows("SELECT s.id,s.status,s.revision,b.id AS binding_id,b.units,b.is_active,d.reference_id,d.units AS dispatched,p.revision AS dispatch_revision FROM production_shipment s LEFT JOIN destination_shipment_binding b ON b.site_id=s.site_id AND b.shipment_id=s.id AND b.sku_id=? LEFT JOIN fba_reference_dispatch_line d ON d.site_id=b.site_id AND d.binding_id=b.id LEFT JOIN fba_reference_dispatch p ON p.site_id=d.site_id AND p.reference_id=d.reference_id WHERE s.site_id=? AND s.destination_id=? AND s.owner_id=? ORDER BY s.id,b.id,d.reference_id",sku,c.site(),scope.get("warehouse_id"),scope.get("owner_id")));
        values.add(rows("SELECT * FROM fba_receipt_event WHERE site_id=? AND scope_id=? AND sku_id=? ORDER BY id",c.site(),scope.get("id"),sku));
        values.add(rows("SELECT a.* FROM fba_event_allocation a JOIN fba_receipt_event e ON e.site_id=a.site_id AND e.id=a.event_id WHERE e.site_id=? AND e.scope_id=? AND e.sku_id=? ORDER BY a.event_id,a.binding_id",c.site(),scope.get("id"),sku));
        values.add(rows("SELECT id,revision,status,line_items,business_date FROM inventory_document WHERE site_id=? AND warehouse_id=? AND owner_id=? AND kind='ADJUST' ORDER BY id",c.site(),scope.get("warehouse_id"),scope.get("owner_id")));
        values.add(rows("SELECT * FROM inventory_balance WHERE site_id=? AND warehouse_id=? AND owner_id=? AND sku_id=?",c.site(),scope.get("warehouse_id"),scope.get("owner_id"),sku));
        values.add(rows("SELECT e.* FROM fba_receipt_track_entry e JOIN fba_receipt_track t ON t.site_id=e.site_id AND t.id=e.track_id WHERE e.site_id=? AND t.scope_id=? AND e.sku_id=? ORDER BY e.id",c.site(),scope.get("id"),sku));
        values.add(rows("SELECT * FROM fba_transit_coverage WHERE site_id=? AND scope_id=? AND sku_id=? ORDER BY id",c.site(),scope.get("id"),sku));
        String digest=hash(values);if(analyzing)analysisDependencies.put(sku,digest);return digest;
    }
    Map<String,Object> exportRecord(ProductionContext c,long batchId){
        var record=one("SELECT id,scope_id,filename,digest,revision,status,source_kind,shipment_id,draft_payload,source_rows,decisions,receipt_analysis IS NOT NULL AS has_analysis FROM fba_receipt_batch WHERE site_id=? AND id=?",c.site(),batchId);
        record.put("rows",node(record.remove("source_rows")));record.put("decisions",node(record.get("decisions")));if(record.get("draft_payload")!=null)record.put("draft_payload",node(record.get("draft_payload")));
        if(Set.of("1","true").contains(record.remove("has_analysis").toString()))record.put("receipt_contract",CONTRACT);
        return record;
    }
    Map<String,Object> summary(ProductionContext c,long batchId){
        var batch=one("SELECT id,scope_id,filename,digest,revision,status,source_kind,JSON_EXTRACT(receipt_analysis,'$.summary') AS analysis_summary,JSON_EXTRACT(receipt_analysis,'$.analysis_id') AS analysis_id FROM fba_receipt_batch WHERE site_id=? AND id=?",c.site(),batchId);var result=new LinkedHashMap<String,Object>();
        for(String field:List.of("id","scope_id","filename","digest","revision","status","source_kind"))result.put(field,batch.get(field));
        JsonNode analysis=node(batch.get("analysis_summary"));if(analysis.isNull()&&batch.get("analysis_id")!=null)analysis=analysisSummary(node(one("SELECT receipt_analysis FROM fba_receipt_batch WHERE site_id=? AND id=?",c.site(),batchId).get("receipt_analysis")));
        result.put("internal_number","RCV-"+batchId);result.put("analysis",analysis);return result;
    }
    private JsonNode analysisSummary(JsonNode source){
        if(source.isNull())return source;var result=(ObjectNode)source.deepCopy();result.remove("_same_file_groups");var groups=result.putArray("groups");
        var counts=new TreeMap<String,Integer>();
        for(var group:source.path("groups")){var copy=(ObjectNode)group.deepCopy();copy.remove("rows");copy.remove("dependency");copy.put("row_count",group.path("rows").size());groups.add(copy);for(var row:group.path("rows"))counts.merge(row.path("category").asText(),1,Integer::sum);}
        result.set("counts",json.valueToTree(counts));return result;
    }
    private Object analyze(ProductionContext c,JsonNode b,String token){
        long batchId=id(b,"batch_id");var batch=batch(c,batchId);revision(batch,b);
        if(!CONTRACT.equals(b.path("contract_version").asText()))throw conflict("收货分析合同版本无效。");
        var scope=facts.scope(c,n(batch.get("scope_id")));
        for(var d:node(batch.get("decisions")))analysisDecisions.put(d.path("source_row").asLong(),d);
        var originalDocuments=new HashMap<Long,String>();for(var line:node(batch.get("draft_payload")).path("lines"))originalDocuments.put(line.path("line_id").asLong(),line.path("source_document").asText());
        for(var resolution:rows("SELECT source_row,confirmed_units FROM fba_receipt_resolution WHERE site_id=? AND batch_id=?",c.site(),batchId)){long row=n(resolution.get("source_row"));analysisLegacy.add(row);analysisProcessed.put(row,resolution.get("confirmed_units")==null?0:Math.abs(n(resolution.get("confirmed_units"))));}
        for(var segment:rows("SELECT source_row,segment_key,units FROM fba_receipt_segment WHERE site_id=? AND batch_id=?",c.site(),batchId)){long row=n(segment.get("source_row"));analysisProcessed.merge(row,Math.abs(n(segment.get("units"))),Long::sum);analysisSegments.add(row+":"+segment.get("segment_key"));}
        analyzing=true;
        var groups=new TreeMap<String,ObjectNode>();var compactGroups=json.createObjectNode();
        for(var row:node(batch.get("source_rows"))){
            long rowId=row.path("source_row").asLong();var identity=identity(c,scope,row);long sku=identity.path("sku_id").asLong();
            var view=json.createObjectNode();view.put("source_row",Long.toString(rowId));view.put("sku_id",Long.toString(sku));view.put("reference",reference(row));view.put("business_date",row.path("business_date").asText());view.put("quantity",row.path("quantity").asText());view.put("quality",quality(row));view.put("group_id",sku>0?"sku-"+sku:"row-"+rowId);
            var sameSources=sameFileGroup(batch,row);boolean compact=sameSources.size()>50;
            if(compact){String fingerprint=row.path("fingerprint").asText();view.put("_same_file_fingerprint",fingerprint);if(!compactGroups.has(fingerprint))compactGroups.set(fingerprint,json.valueToTree(sameSources));}
            else view.set("same_file_sources",json.valueToTree(sameFileSources(batch,row)));
            view.put("source_document",originalDocuments.getOrDefault(rowId,""));
            long processed=processed(c,batchId,rowId);long original=row.path("quantity").asLong();
            boolean legacy=analysisLegacy.contains(rowId);
            boolean history="HISTORY".equals(oldDecision(batch,rowId).path("decision").asText());
            view.put("processed_units",Long.toString(legacy||history?Math.abs(original):processed));view.put("remaining_units",Long.toString(legacy||history?0:Math.abs(original)-processed));
            var refs=references(c,scope,row);var sources=sku==0?List.<Map<String,Object>>of():dispatch(c,scope,sku,reference(row));
            var existing=sku==0?List.<Map<String,Object>>of():candidates(c,scope,sku,row);
            var duplicateSources=compact?new TreeSet<String>():new TreeSet<String>(sameFileSources(batch,row));for(var prior:existing)if(row.path("fingerprint").asText().equals(prior.get("fingerprint"))||row.path("fingerprint").asText().equals(prior.get("source_fingerprint")))duplicateSources.add(prior.get("batch_id")+":"+prior.get("source_row"));duplicateSources.remove(batchId+":"+rowId);view.set("same_source_candidates",json.valueToTree(duplicateSources));
            var coverageCandidates=new ArrayList<Map<String,Object>>(rows("SELECT id,revision,business_date,reason,'STOCKTAKE' AS kind FROM inventory_document d WHERE d.site_id=? AND d.warehouse_id=? AND d.owner_id=? AND d.kind='ADJUST' AND d.status='POSTED' AND EXISTS(SELECT 1 FROM JSON_TABLE(d.line_items,'$[*]' COLUMNS(sku BIGINT PATH '$.sku_id',quality VARCHAR(16) PATH '$.quality')) x WHERE x.sku=? AND x.quality=?) ORDER BY d.id",c.site(),scope.get("warehouse_id"),scope.get("owner_id"),sku,quality(row)));
            if(quality(row).equals("QUALIFIED"))coverageCandidates.addAll(rows("SELECT t.id,'1' AS revision,t.business_date,t.evidence AS reason,'TRANSIT' AS kind,t.source_id,t.source_row,t.units FROM fba_transit_coverage t WHERE t.site_id=? AND t.scope_id=? AND t.sku_id=? AND t.units>0 AND NOT EXISTS(SELECT 1 FROM fba_transit_coverage reversal WHERE reversal.site_id=t.site_id AND reversal.reversal_of=t.id) ORDER BY t.id",c.site(),scope.get("id"),sku));
            view.set("coverage_candidates",json.valueToTree(coverageCandidates));
            view.set("candidates",json.valueToTree(existing));view.set("bindings",json.valueToTree(sources));
            String category=history||legacy||processed==Math.abs(original)?"PROCESSED":!refs.isEmpty()?"MATCHED":"INDEPENDENT";
            String issue="";
            if(!category.equals("PROCESSED")){
                if(sku==0)issue="商品身份未匹配，请核对当前范围的商品映射";
                else{
                    try{requireCurrentIdentity(c,scope,b,sku);}catch(ProductionError failure){issue=failure.getMessage();}
                    if(!Set.of("true","1").contains(identity.path("tracked").asText()))issue="商品未纳入跟踪";
                }
                for(var problem:node(batch.get("source_issues")))if(problem.path("row").asLong()==rowId)issue=problem.path("message").asText();
                if(!refs.isEmpty()&&sources.isEmpty())issue="该货件缺有效逐票发运分配，请先补齐原出货关联";
                if(!existing.isEmpty())issue="存在原接收候选，请关联已有实收或核对独立原单依据";
                if(original<0)issue="负数需要选择同范围、商品及质量的原接收记录";
            }
            view.put("issue",issue);if(!issue.isBlank())category="REVIEW";
            view.put("category",category);
            var chosen=oldDecision(batch,rowId).path("segments");var visible=json.createArrayNode();for(var part:chosen){var copy=(ObjectNode)part.deepCopy();copy.put("processed",segmentDone(c,batchId,rowId,part.path("segment_key").asText()));visible.add(copy);}view.set("segments",visible);
            long selected=0,delta=0;String validation="";
            if(!category.equals("PROCESSED")&&chosen.isArray()&&!chosen.isEmpty()){
                try{
                    validateSegments(c,scope,batch,row,b,chosen,false,token);
                    for(var segment:chosen)if(!segmentDone(c,batchId,rowId,segment.path("segment_key").asText())){selected+=Math.abs(segment.path("units").asLong());if(Set.of("NEW","CORRECTION").contains(segment.path("mode").asText()))delta+=segment.path("units").asLong();}
                    if(selected>0)view.put("category",refs.isEmpty()?"INDEPENDENT":"MATCHED");
                }catch(ProductionError failure){validation=failure.getMessage();}
            }
            else if(!category.equals("PROCESSED"))validation=issue.isBlank()?"请补充实际收货原单、未入账依据及本次数量段":"请先处理："+issue;
            view.put("validation",validation);view.put("selected_units",Long.toString(selected));view.put("inventory_delta",Long.toString(delta));view.put("ready",selected>0&&validation.isBlank());
            String key=view.path("group_id").asText();
            var group=groups.computeIfAbsent(key,k->{var value=json.createObjectNode();value.put("group_id",k);value.put("sku_id",Long.toString(sku));value.putArray("rows");value.put("dependency",dependency(c,scope,sku));value.put("ready",true);return value;});
            group.withArray("rows").add(view);if(chosen.isArray()&&!chosen.isEmpty()&&!validation.isBlank()&&!category.equals("PROCESSED"))group.put("ready",false);
        }
        var analysis=json.createObjectNode();analysis.put("contract_version",CONTRACT);analysis.put("batch_id",Long.toString(batchId));analysis.put("scope_id",scope.get("id").toString());analysis.put("batch_revision",batch.get("revision").toString());analysis.put("analysis_id",UUID.randomUUID().toString());analysis.put("catalog_version",scope.get("catalog_version").toString());
        var all=analysis.putArray("groups");for(var group:groups.values()){long selected=0,delta=0,positive=0,negative=0;for(var row:group.path("rows")){selected+=row.path("selected_units").asLong();delta+=row.path("inventory_delta").asLong();for(var segment:row.path("segments"))if(Set.of("NEW","CORRECTION").contains(segment.path("mode").asText())&&!segmentDone(c,batchId,row.path("source_row").asLong(),segment.path("segment_key").asText())){long amount=segment.path("units").asLong();if(amount>0)positive+=amount;else negative-=amount;}}group.put("selected_units",Long.toString(selected));group.put("inventory_delta",Long.toString(delta));group.put("added_units",Long.toString(positive));group.put("removed_units",Long.toString(negative));if(selected==0||!Set.of("DRAFT","PARTIAL").contains(batch.get("status")))group.put("ready",false);all.add(group);}
        if(!compactGroups.isEmpty())analysis.set("_same_file_groups",compactGroups);
        analysis.set("summary",analysisSummary(analysis));
        db.update("UPDATE fba_receipt_batch SET receipt_analysis=? WHERE site_id=? AND id=?",json.writeValueAsString(analysis),c.site(),batchId);
        analyzing=false;
        return analysis.path("summary");
    }
    Object page(ProductionContext c,Map<String,String> q){
        long batchId=Long.parseLong(q.get("batch_id"));
        var metadata=one("SELECT revision,JSON_UNQUOTE(JSON_EXTRACT(receipt_analysis,'$.analysis_id')) AS analysis_id,JSON_UNQUOTE(JSON_EXTRACT(receipt_analysis,'$.batch_revision')) AS analysis_revision,JSON_EXTRACT(receipt_analysis,'$._same_file_groups') AS duplicate_groups FROM fba_receipt_batch WHERE site_id=? AND id=?",c.site(),batchId);
        if(!Objects.equals(metadata.get("analysis_id"),q.get("analysis_id"))||!Objects.equals(metadata.get("revision"),metadata.get("analysis_revision")))throw conflict("分析版本已变化，请重新分析。");
        int page=Integer.parseInt(q.getOrDefault("page","1"));if(page<1||page>1_000_000)throw conflict("页码无效。");
        boolean groups=q.getOrDefault("kind","rows").equals("groups");String category=q.getOrDefault("category","all"),search=q.getOrDefault("q","");
        String projection=groups?"JSON_TABLE(COALESCE(JSON_EXTRACT(b.receipt_analysis,'$.summary.groups'),JSON_EXTRACT(b.receipt_analysis,'$.groups')),'$[*]' COLUMNS(ordinal FOR ORDINALITY,item JSON PATH '$')) x":"JSON_TABLE(b.receipt_analysis,'$.groups[*]' COLUMNS(NESTED PATH '$.rows[*]' COLUMNS(ordinal FOR ORDINALITY,item JSON PATH '$',source_row BIGINT PATH '$.source_row',category VARCHAR(16) PATH '$.category',reference_number VARCHAR(255) PATH '$.reference'))) x";
        String from=" FROM fba_receipt_batch b JOIN "+projection+" ON TRUE WHERE b.site_id=? AND b.id=?";
        var args=new ArrayList<Object>(List.of(c.site(),batchId));
        if(!groups){from+=" AND (?='all' OR x.category=?) AND (?='' OR LOCATE(?,x.reference_number)>0 OR LOCATE(?,CONCAT('RCV-',b.id))>0)";args.addAll(List.of(category,category,search,search,search));}
        long total=db.queryForObject("SELECT COUNT(*)"+from,Long.class,args.toArray());
        args.add((page-1)*50);var items=new ArrayList<JsonNode>();
        JsonNode duplicateGroups=node(metadata.get("duplicate_groups"));
        for(var record:rows("SELECT x.item"+from+" ORDER BY "+(groups?"x.ordinal":"x.source_row")+" LIMIT 50 OFFSET ?",args.toArray())){var item=(ObjectNode)node(record.get("item"));if(groups){item.remove("rows");item.remove("dependency");}else if(item.has("_same_file_fingerprint")){
            String self=batchId+":"+item.path("source_row").asText();var same=json.createArrayNode();var all=new TreeSet<String>();for(var candidate:item.path("same_source_candidates"))all.add(candidate.asText());
            for(var candidate:duplicateGroups.path(item.path("_same_file_fingerprint").asText()))if(!self.equals(candidate.asText())){same.add(candidate);all.add(candidate.asText());}
            item.set("same_file_sources",same);item.set("same_source_candidates",json.valueToTree(all));item.remove("_same_file_fingerprint");
        }items.add(item);}
        return Map.of("analysis_id",q.get("analysis_id"),"total",Long.toString(total),"page",page,"items",items);
    }
    private boolean segmentDone(ProductionContext c,long batch,long row,String key){if(analyzing)return analysisSegments.contains(row+":"+key);return db.queryForObject("SELECT COUNT(*) FROM fba_receipt_segment WHERE site_id=? AND batch_id=? AND source_row=? AND segment_key=?",Long.class,c.site(),batch,row,key)>0;}
    private List<String> sameFileGroup(Map<String,Object> batch,JsonNode row){var groups=sourceGroups.computeIfAbsent(n(batch.get("id")),ignored->{var values=new HashMap<String,List<String>>();for(var other:node(batch.get("source_rows")))values.computeIfAbsent(other.path("fingerprint").asText(),key->new ArrayList<>()).add(batch.get("id")+":"+other.path("source_row").asText());return values;});return groups.getOrDefault(row.path("fingerprint").asText(),List.of());}
    private List<String> sameFileSources(Map<String,Object> batch,JsonNode row){String self=batch.get("id")+":"+row.path("source_row").asText();return sameFileGroup(batch,row).stream().filter(source->!source.equals(self)).toList();}
    private void requireCurrentIdentity(ProductionContext c,Map<String,Object> scope,JsonNode body,long sku){
        if(analyzing&&identityFailures.containsKey(sku))throw identityFailures.get(sku);
        if(!analyzing||!checkedIdentities.contains(sku))try{facts.currentIdentity(c,scope,body,sku);if(analyzing)checkedIdentities.add(sku);}catch(ProductionError failure){if(analyzing)identityFailures.put(sku,failure);throw failure;}
    }
    private List<Map<String,Object>> factParts(ProductionContext c,Map<String,Object> scope,long sku){
        return rows("SELECT e.id,s.batch_id,s.source_row,s.units,d.fact_reference,COALESCE(d.fact_start,1) AS fact_start,COALESCE(d.fact_total,ABS(r.quantity)) AS fact_total,(SELECT i.quality FROM inventory_event i WHERE i.site_id=e.site_id AND i.document_kind='fba_receipt' AND i.document_id=e.id ORDER BY i.id LIMIT 1) AS quality FROM fba_receipt_segment s JOIN fba_receipt_event e ON e.site_id=s.site_id AND e.id=s.event_id JOIN fba_receipt_batch b ON b.site_id=s.site_id AND b.id=s.batch_id JOIN JSON_TABLE(b.source_rows,'$[*]' COLUMNS(source_row BIGINT PATH '$.source_row',quantity BIGINT PATH '$.quantity')) r ON r.source_row=s.source_row JOIN JSON_TABLE(b.decisions,'$[*]' COLUMNS(source_row BIGINT PATH '$.source_row',NESTED PATH '$.segments[*]' COLUMNS(segment_key VARCHAR(64) PATH '$.segment_key',fact_reference VARCHAR(255) PATH '$.fact_reference',fact_start BIGINT PATH '$.fact_start',fact_total BIGINT PATH '$.fact_total'))) d ON d.source_row=s.source_row AND d.segment_key=s.segment_key WHERE e.site_id=? AND e.scope_id=? AND e.sku_id=? AND s.mode IN ('NEW','CORRECTION') ORDER BY e.id",c.site(),scope.get("id"),sku);
    }
    private long factPosition(JsonNode segment,String field,long fallback){String value=segment.path(field).asText(Long.toString(fallback));if(!value.matches("[1-9][0-9]{0,8}"))throw conflict("原单总量和数量起点须为正整数，最多9位。");return Long.parseLong(value);}
    private String quantityFactKey(ProductionContext c,Map<String,Object> scope,Map<String,Object> batch,JsonNode row,JsonNode segment,long sku,long units,String quality){
        String fact=required(segment,"fact_reference",255);long start=factPosition(segment,"fact_start",1),total=factPosition(segment,"fact_total",Math.abs(row.path("quantity").asLong())),end=start+Math.abs(units)-1;
        if(end>total)throw conflict("本次数量位置超出原单总量，请核对原单依据；不能改变原单总量绕过已处理数量。");
        var parts=factParts(c,scope,sku);var same=parts.stream().filter(p->fact.equals(p.get("fact_reference"))).toList();
        for(var part:same){long priorStart=n(part.get("fact_start")),priorEnd=priorStart+Math.abs(n(part.get("units")))-1;if(!quality.equals(part.get("quality"))||Long.signum(units)!=Long.signum(n(part.get("units")))||total!=n(part.get("fact_total")))throw conflict("同一原单行的总量、质量或方向已登记，变化须明确更正，不能另写事实。");if(start<=priorEnd&&end>=priorStart)throw conflict("同一原单行的数量位置已处理；请引用原事实或填写尚未处理的位置，不能更换操作ID重复入库。");}
        boolean oldAccepted=same.stream().anyMatch(p->n(p.get("batch_id"))==n(batch.get("id"))&&n(p.get("source_row"))==row.path("source_row").asLong());
        for(var line:node(batch.get("draft_payload")).path("lines"))if(line.path("line_id").asLong()==row.path("source_row").asLong()&&!line.path("source_document").asText().isBlank()&&!fact.equals(line.path("source_document").asText())&&!oldAccepted)throw conflict("请沿用登记资料中的原收货单及行引用；改写文字不代表另一次实收。");
        var requiredSources=new TreeSet<String>();var allowedSources=new TreeSet<String>(sameFileSources(batch,row));String self=batch.get("id")+":"+row.path("source_row").asText();
        for(var prior:candidates(c,scope,sku,row))if(row.path("fingerprint").asText().equals(prior.get("fingerprint"))||row.path("fingerprint").asText().equals(prior.get("source_fingerprint"))){String origin=prior.get("batch_id")+":"+prior.get("source_row");allowedSources.add(origin);boolean continuation=same.stream().anyMatch(p->n(p.get("id"))==n(prior.get("id")));if(!continuation&&!origin.equals(self))requiredSources.add(origin);}
        for(String origin:sameFileSources(batch,row)){long otherRow=Long.parseLong(origin.substring(origin.indexOf(':')+1));for(var part:oldDecision(batch,otherRow).path("segments"))if(Set.of("NEW","CORRECTION").contains(part.path("mode").asText())&&!fact.equals(part.path("fact_reference").asText())&&!segmentDone(c,n(batch.get("id")),otherRow,part.path("segment_key").asText()))requiredSources.add(origin);}
        if(segment.has("distinct_from_sources")&&!segment.path("distinct_from_sources").isArray())throw conflict("另一次发生的核对来源格式无效。");
        var acknowledged=new TreeSet<String>();for(var source:segment.path("distinct_from_sources"))if(!acknowledged.add(source.asText())||!allowedSources.contains(source.asText()))throw conflict("另一次发生的核对来源无效，请重新分析当前候选。");
        if(!acknowledged.containsAll(requiredSources))throw conflict("相同原明细只是候选；若确有另一份原始收货单，请逐一核对相同明细来源并提供另一次发生依据，不能只更换原单文字或操作ID。");
        if(!requiredSources.isEmpty()||same.isEmpty()&&segment.path("mode").asText().equals("NEW")&&!candidates(c,scope,sku,row).isEmpty())required(segment,"distinct_occurrence_evidence",2000);
        return hash(List.of(fact,Long.toString(sku),quality,Long.signum(units),start,end));
    }
    private void validateSegments(ProductionContext c,Map<String,Object> scope,Map<String,Object> batch,JsonNode row,JsonNode body,JsonNode segments,boolean post,String token){
        long batchId=n(batch.get("id")),rowId=row.path("source_row").asLong();long sku=identity(c,scope,row).path("sku_id").asLong();
        if(sku<=0)throw conflict("商品身份未匹配。");requireCurrentIdentity(c,scope,body,sku);
        if(db.queryForObject("SELECT COUNT(*) FROM fba_identity WHERE site_id=? AND scope_id=? AND sku_id=? AND tracked=TRUE",Long.class,c.site(),scope.get("id"),sku)!=1)throw conflict("商品尚未纳入跟踪。");
        long original=row.path("quantity").asLong();if(original==0)throw conflict("原接收数量无效。");
        if((analyzing?analysisLegacy.contains(rowId):db.queryForObject("SELECT COUNT(*) FROM fba_receipt_resolution WHERE site_id=? AND batch_id=? AND source_row=?",Long.class,c.site(),batchId,rowId)>0)||"HISTORY".equals(oldDecision(batch,rowId).path("decision").asText()))throw conflict("原行已处理，不能再次确认。");
        for(var issue:node(batch.get("source_issues")))if(issue.path("row").asLong()==rowId)throw conflict(issue.path("message").asText());
        String quality=quality(row);if(!Set.of("QUALIFIED","PENDING","DEFECTIVE").contains(quality))throw conflict("收货质量未明确。");
        String date=row.path("business_date").asText();InventoryService.day(date);
        String store=row.path("raw").path("Store").asText();if(!store.isBlank()&&!store.equals(scope.get("store_evidence")))throw conflict("原资料店铺与当前范围不一致。");
        var refs=references(c,scope,row);var sources=dispatch(c,scope,sku,reference(row));
        if(!refs.isEmpty()&&sources.isEmpty())throw conflict("已找到货件但缺逐票发运分配，不能改为独立收货绕过。");
        long selected=0;var seen=new HashSet<String>();
        for(var segment:segments){
            String key=required(segment,"segment_key",64);if(!key.matches("[A-Za-z0-9_-]+")||!seen.add(key))throw conflict("数量段引用重复或无效。");
            if(segmentDone(c,batchId,rowId,key))continue;
            String amount=segment.path("units").asText();if(!amount.matches("-?[1-9][0-9]{0,8}"))throw conflict("数量段须为非零整数，最多9位。");
            long units=Long.parseLong(amount);if(Long.signum(units)!=Long.signum(original))throw conflict("数量段不能改变原接收方向。");selected=Math.addExact(selected,Math.abs(units));
            String mode=required(segment,"mode",16),evidence=required(segment,"evidence",2000);
            if(!Set.of("NEW","SAME","COVERED","CORRECTION").contains(mode))throw conflict("处理模式无效。");
            Long event=null,coverage=null,coverageRevision=null;
            if(mode.equals("NEW")||mode.equals("CORRECTION")){
                if(units<0&&!mode.equals("CORRECTION"))throw conflict("负数须按原接收更正，正数新增不能净额处理。");
                facts.checkFactDate(c,scope,sku,quality,date);
                if(db.queryForObject("SELECT COUNT(*) FROM fba_receipt_segment s JOIN fba_receipt_batch b ON b.site_id=s.site_id AND b.id=s.batch_id JOIN JSON_TABLE(b.source_rows,'$[*]' COLUMNS(source_row INT PATH '$.source_row',fingerprint VARCHAR(64) PATH '$.fingerprint')) r ON r.source_row=s.source_row WHERE s.site_id=? AND b.scope_id=? AND r.fingerprint=? AND s.mode='COVERED'",Long.class,c.site(),scope.get("id"),row.path("fingerprint").asText())>0)throw conflict("原明细已有覆盖处理历史；覆盖撤销后仍须重核，不能自动改为新增。");
                required(segment,"unposted_evidence",2000);
                String factKey=quantityFactKey(c,scope,batch,row,segment,sku,units,quality);
                FbaReceiptTrackingStore.requireUnprocessed(db,c,n(scope.get("id")),batchId,rowId,row.path("fingerprint").asText());
                if(units>0)FbaReceiptTrackingStore.requireNoHistoricalCandidate(db,c,n(scope.get("id")),reference(row),sku,date);
                Long correction=null;String allocationReference=reference(row);var postingReferences=refs;
                if(mode.equals("CORRECTION")){
                    var prior=event(c,scope,sku,id(segment,"event_id"),quality);correction=n(prior.get("id"));
                    allocationReference=currentReference(c,associationRoot(c,scope,sku,prior));postingReferences=references(c,scope,allocationReference);
                    if(n(prior.get("units"))*units>=0||!matchesReference(c,scope,sku,prior,reference(row)))throw conflict("更正须引用同一货件的正向原接收。");
                    if(date.compareTo(prior.get("business_date").toString())<0||Math.abs(units)>Math.abs(facts.receiptNet(c.site(),correction)))throw conflict("更正时间或数量超过原事实尚可更正量。");
                    if(db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=? AND warehouse_id=? AND owner_id=? AND sku_id=? AND delta_units<0 AND document_kind<>'fba_receipt' AND business_date>=?",Long.class,c.site(),scope.get("warehouse_id"),scope.get("owner_id"),sku,java.sql.Date.valueOf(prior.get("business_date").toString()))>0)throw conflict("原接收已有下游消耗，请先处理后续依赖。");
                    // V2 SAME references the signed gross fact, not an allocation of its net stock.
                    // Legacy coverage keeps its original net-capacity contract.
                    long covered=db.queryForObject("SELECT COALESCE(SUM(units),0) FROM fba_report_coverage WHERE site_id=? AND event_id=? AND batch_id<>?",Long.class,c.site(),correction,prior.get("batch_id"));
                    if(n(prior.get("units"))>0&&facts.receiptNet(c.site(),correction)+units<covered)throw conflict("原接收已有旧报告覆盖，不能更正至覆盖量以下，请先核对原报告依赖。");
                }
                long allocated=correction==null?units:correctionAllocation(c,correction,segment.path("allocations"),units);
                validateAllocations(c,scope,sku,allocationReference,segment.path("allocations"),allocated,!postingReferences.isEmpty(),false,0);
                if(post){
                    var ref=postingReferences.isEmpty()?Map.<String,Object>of():postingReferences.getFirst();String occurred=row.path("occurred_at").asText();OffsetDateTime stamp=occurred.isBlank()?null:OffsetDateTime.parse(occurred);
                    db.update("INSERT INTO fba_receipt_event(site_id,scope_id,batch_id,source_row,sku_id,event_key,fingerprint,reference_id,units,occurred_at,occurred_local,business_date,fulfillment_center,catalog_version,correction_of,evidence,actor_id,source_kind,shipment_id,time_precision,source_fingerprint,receipt_reference,fact_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",c.site(),scope.get("id"),batchId,rowId,sku,bytes("receiving:"+batchId+":"+rowId+":"+key),hash(List.of(row.path("fingerprint").asText(),key)),ref.get("id"),units,stamp==null?null:Timestamp.from(stamp.toInstant()),stamp==null?date:occurred,java.sql.Date.valueOf(date),row.path("raw").path("Fulfillment Center").asText(),scope.get("catalog_version"),correction,evidence,c.actor(),batch.get("source_kind"),ref.get("shipment_id"),stamp==null?"DAY":"TIMESTAMP",row.path("fingerprint").asText(),reference(row),factKey);
                    event=last();
                    validateAllocations(c,scope,sku,allocationReference,segment.path("allocations"),allocated,!postingReferences.isEmpty(),true,event);
                    inventory.applyFba(c,List.of(new InventoryService.Delta(new InventoryService.Key(n(scope.get("warehouse_id")),n(scope.get("owner_id")),sku),quality,units,"实际收货","FBA范围")),"fba_receipt",event,1,token,evidence,date);
                    new FbaClassificationStore(db,json).recordReceipt(c,scope,event,correction,row.path("raw").path("Disposition").asText(),token);
                    Long changed=correction;while(changed!=null){var parent=one("SELECT correction_of FROM fba_receipt_event WHERE site_id=? AND id=?",c.site(),changed);db.update("UPDATE fba_receipt_event SET linkage_revision=linkage_revision+1 WHERE site_id=? AND id=?",c.site(),changed);changed=parent.get("correction_of")==null?null:n(parent.get("correction_of"));}
                }
            }else if(mode.equals("SAME")){
                event=id(segment,"event_id");var prior=event(c,scope,sku,event,quality);
                if(Long.signum(units)!=Long.signum(n(prior.get("units"))))throw conflict("同一已有实收或更正的引用须保留原增减方向。");
                if(!matchesReference(c,scope,sku,prior,reference(row)))throw conflict("已有实收货件号不一致，请先核对原接收关联。");
                long used=db.queryForObject("SELECT COALESCE(SUM(ABS(units)),0) FROM fba_receipt_segment WHERE site_id=? AND batch_id=? AND event_id=? AND mode='SAME'",Long.class,c.site(),batchId,event);
                if(Math.abs(units)+used>Math.abs(n(prior.get("units"))))throw conflict("引用原接收或更正超过该原事实的数量。");
                required(segment,"same_fact_evidence",2000);
            }else{
                if(units<=0)throw conflict("覆盖数量须为正数。");
                coverage=id(segment,"coverage_id");coverageRevision=id(segment,"coverage_revision");
                String kind=segment.path("coverage_kind").asText("STOCKTAKE");
                if(kind.equals("TRANSIT")){
                    var covered=one("SELECT t.*,t.units+COALESCE((SELECT SUM(r.units) FROM fba_transit_coverage r WHERE r.site_id=t.site_id AND r.reversal_of=t.id),0) AS remaining_units FROM fba_transit_coverage t WHERE t.site_id=? AND t.scope_id=? AND t.sku_id=? AND t.id=? AND t.units>0",c.site(),scope.get("id"),sku,coverage);
                    if(!quality.equals("QUALIFIED")||coverageRevision!=1||date.compareTo(covered.get("business_date").toString())>0)throw conflict("历史核销的质量、版本或接收日期不一致，请核对原来源。");
                    long used=db.queryForObject("SELECT COALESCE(SUM(s.units),0) FROM fba_receipt_segment s JOIN fba_receipt_batch b ON b.site_id=s.site_id AND b.id=s.batch_id JOIN JSON_TABLE(b.decisions,'$[*]' COLUMNS(source_row INT PATH '$.source_row',NESTED PATH '$.segments[*]' COLUMNS(segment_key VARCHAR(64) PATH '$.segment_key',coverage_kind VARCHAR(16) PATH '$.coverage_kind'))) d ON d.source_row=s.source_row AND d.segment_key=s.segment_key WHERE s.site_id=? AND s.batch_id=? AND s.coverage_id=? AND s.mode='COVERED' AND d.coverage_kind='TRANSIT'",Long.class,c.site(),batchId,coverage);
                    if(units+used>n(covered.get("remaining_units")))throw conflict("历史核销已撤销或可引用数量不足；保留待核，不能自动改为新增。");
                }else if(kind.equals("STOCKTAKE")){
                var document=one("SELECT * FROM inventory_document WHERE site_id=? AND id=? AND warehouse_id=? AND owner_id=? AND status='POSTED' AND kind='ADJUST'",c.site(),coverage,scope.get("warehouse_id"),scope.get("owner_id"));
                if(n(document.get("revision"))!=coverageRevision||date.compareTo(document.get("business_date").toString())>0)throw conflict("覆盖盘点已变化或早于收货，请重新核对。");
                boolean found=false;for(var line:node(document.get("line_items")))if(line.path("sku_id").asLong()==sku&&quality.equals(line.path("quality").asText())&&line.path("purpose").asText().equals("COUNT"))found=true;
                if(!found)throw conflict("覆盖盘点不含当前商品及质量。");
                }else throw conflict("请选择明确的覆盖来源类型。");
                required(segment,"coverage_fact_evidence",2000);
            }
            if(post)db.update("INSERT INTO fba_receipt_segment(site_id,batch_id,source_row,segment_key,mode,units,event_id,coverage_id,coverage_revision,evidence,actor_id,operation_token) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",c.site(),batchId,rowId,key,mode,units,event,coverage,coverageRevision,evidence,c.actor(),token);
        }
        // Check before writes as well; an over-selection rolls back its entire dependency group.
        long previous=processed(c,batchId,rowId);if((post?previous:previous+selected)>Math.abs(original))throw conflict("原报告量必须等于已处理、本次处理及保留量，不能超量处理。");
    }
    private List<Map<String,Object>> treeAllocations(ProductionContext c,long event){
        return rows("WITH RECURSIVE tree AS (SELECT id FROM fba_receipt_event WHERE site_id=? AND id=? UNION ALL SELECT e.id FROM fba_receipt_event e JOIN tree t ON e.correction_of=t.id WHERE e.site_id=?) SELECT a.binding_id,SUM(a.units) AS units FROM tree t JOIN fba_event_allocation a ON a.event_id=t.id AND a.site_id=? GROUP BY a.binding_id",c.site(),event,c.site(),c.site());
    }
    private long correctionAllocation(ProductionContext c,long target,JsonNode allocations,long units){
        long net=facts.receiptNet(c.site(),target),assigned=0,selected=0;var available=new HashMap<Long,Long>();
        for(var row:treeAllocations(c,target)){long amount=n(row.get("units"));if(amount!=0&&Long.signum(amount)!=Long.signum(net))throw conflict("原接收的来源关联存在差异，请先核对原分配。");available.put(n(row.get("binding_id")),amount);assigned+=amount;}
        for(var allocation:allocations){long amount=allocationUnits(allocation),original=available.getOrDefault(id(allocation,"binding_id"),0L);if(Long.signum(amount)!=Long.signum(units)||Math.abs(amount)>Math.abs(original)||Long.signum(amount)==Long.signum(original))throw conflict("更正来源须引用原事实的同一分配及尚可更正数量。");selected+=amount;}
        if(Math.abs(assigned)>Math.abs(net)||Math.abs(selected)>Math.abs(units)||Math.abs(units)-Math.abs(selected)>Math.abs(net)-Math.abs(assigned))throw conflict("原接收净量"+Math.abs(net)+"件，其中已关联"+Math.abs(assigned)+"件、未关联"+(Math.abs(net)-Math.abs(assigned))+"件；请按原事实拆分更正来源。");
        return selected;
    }
    private Map<String,Object> event(ProductionContext c,Map<String,Object> scope,long sku,long event,String quality){
        var prior=one("SELECT * FROM fba_receipt_event WHERE site_id=? AND scope_id=? AND sku_id=? AND id=? FOR UPDATE",c.site(),scope.get("id"),sku,event);
        String original=db.queryForObject("SELECT quality FROM inventory_event WHERE site_id=? AND document_kind='fba_receipt' AND document_id=? ORDER BY id LIMIT 1",String.class,c.site(),event);
        if(!quality.equals(original))throw conflict("原实收质量不一致，请使用质量调整入口。");return prior;
    }
    private Map<String,Object> associationRoot(ProductionContext c,Map<String,Object> scope,long sku,Map<String,Object> event){
        return one("WITH RECURSIVE chain AS (SELECT id,correction_of,receipt_reference,reference_id,linkage_revision FROM fba_receipt_event WHERE site_id=? AND scope_id=? AND sku_id=? AND id=? UNION ALL SELECT e.id,e.correction_of,e.receipt_reference,e.reference_id,e.linkage_revision FROM fba_receipt_event e JOIN chain t ON e.id=t.correction_of WHERE e.site_id=? AND e.scope_id=? AND e.sku_id=?) SELECT * FROM chain WHERE correction_of IS NULL",c.site(),scope.get("id"),sku,event.get("id"),c.site(),scope.get("id"),sku);
    }
    private String originalReference(ProductionContext c,Map<String,Object> event){
        var source=batch(c,n(event.get("batch_id")));
        for(var row:node(source.get("source_rows")))if(row.path("source_row").asLong()==n(event.get("source_row")))return reference(row);
        var payload=node(source.get("draft_payload"));
        if(payload.has("reference_number"))return payload.path("reference_number").asText();
        String stored=Objects.toString(event.get("receipt_reference"),"");return stored.isBlank()?referenceNumber(c,event):stored;
    }
    private String currentReference(ProductionContext c,Map<String,Object> root){
        String stored=Objects.toString(root.get("receipt_reference"),"");return stored.isBlank()?referenceNumber(c,root):stored;
    }
    private boolean matchesReference(ProductionContext c,Map<String,Object> scope,long sku,Map<String,Object> event,String reference){
        var root=associationRoot(c,scope,sku,event);
        return reference.equals(currentReference(c,root))||reference.equals(originalReference(c,event));
    }
    private String referenceNumber(ProductionContext c,Map<String,Object> event){if(event.get("reference_id")==null)return "";return one("SELECT CAST(reference_key AS CHAR) AS number FROM fba_reference WHERE site_id=? AND id=?",c.site(),event.get("reference_id")).get("number").toString();}
    private void validateAllocations(ProductionContext c,Map<String,Object> scope,long sku,String reference,JsonNode allocations,long units,boolean required,boolean post,long event){
        var sources=dispatch(c,scope,sku,reference);long sum=0;var seen=new HashSet<Long>();
        if(!allocations.isMissingNode()&&!allocations.isArray())throw conflict("来源分配格式无效。");
        for(var allocation:allocations){long binding=id(allocation,"binding_id");long amount=allocationUnits(allocation);if(Long.signum(amount)!=Long.signum(units)||!seen.add(binding))throw conflict("来源分配方向无效或重复。");
            var source=sources.stream().filter(s->n(s.get("binding_id"))==binding).findFirst().orElseThrow(()->conflict("来源不属于有效逐票分配。"));
            long received=n(source.get("received_units"));if(received+amount<0||received+amount>n(source.get("units")))throw conflict("超出本票商品待收或已收数量。");
            long all=db.queryForObject("SELECT COALESCE(SUM(units),0) FROM fba_event_allocation WHERE site_id=? AND binding_id=?",Long.class,c.site(),binding);
            long ordinary=db.queryForObject("SELECT COALESCE(SUM(l.qualified_units+l.pending_units+l.defective_units),0) FROM destination_receipt_line l JOIN destination_receipt r ON r.site_id=l.site_id AND r.id=l.receipt_id WHERE l.site_id=? AND l.binding_id=? AND r.status='POSTED'",Long.class,c.site(),binding);
            if(all+ordinary+amount<0||all+ordinary+amount>n(source.get("source_units")))throw conflict("来源余量被其他接收占用，请重新分析。");
            sum=Math.addExact(sum,amount);if(post)db.update("INSERT INTO fba_event_allocation(site_id,event_id,binding_id,units) VALUES(?,?,?,?)",c.site(),event,binding,amount);
        }
        if(required&&sum!=units||!required&&sum!=0)throw conflict("已匹配货件必须完整分配本次数量，独立收货不能伪造来源。");
    }
    Object confirmGroup(ProductionContext c,JsonNode b,String group,String token){
        long batchId=id(b,"batch_id");var batch=batch(c,batchId);revision(batch,b);
        if(!Set.of("DRAFT","PARTIAL").contains(batch.get("status")))throw conflict("批次已结束，不能再次确认实收。");
        var analysis=node(batch.get("receipt_analysis"));if(!analysis.path("analysis_id").asText().equals(b.path("analysis_id").asText()))throw conflict("预览已过期，请保留输入并重新分析。");
        JsonNode selected=null;for(var item:analysis.path("groups"))if(group.equals(item.path("group_id").asText()))selected=item;
        if(selected==null||!selected.path("ready").asBoolean())throw conflict("所选组没有已核实可确认的数量段。");
        var scope=facts.scope(c,n(batch.get("scope_id")));long sku=selected.path("sku_id").asLong();
        if(!dependency(c,scope,sku).equals(selected.path("dependency").asText()))throw conflict("目录、库存、覆盖或来源已变化，请重新分析后确认。");
        long before=db.queryForObject("SELECT COUNT(*) FROM fba_receipt_segment WHERE site_id=? AND batch_id=?",Long.class,c.site(),batchId);
        for(var row:node(batch.get("source_rows")))if(identity(c,scope,row).path("sku_id").asLong()==sku){var segments=oldDecision(batch,row.path("source_row").asLong()).path("segments");if(segments.isArray()&&!segments.isEmpty())validateSegments(c,scope,batch,row,b,segments,true,token);}
        var result=rows("SELECT id,source_row,segment_key,mode,units,event_id,coverage_id FROM fba_receipt_segment WHERE site_id=? AND batch_id=? AND operation_token=? ORDER BY id",c.site(),batchId,token);
        long remaining=0;for(var row:node(batch.get("source_rows")))if(!"HISTORY".equals(oldDecision(batch,row.path("source_row").asLong()).path("decision").asText()))remaining+=Math.max(0,Math.abs(row.path("quantity").asLong())-processed(c,batchId,row.path("source_row").asLong()));
        if(result.isEmpty())throw conflict("没有新增处理数量，请重新分析。");
        db.update("UPDATE fba_receipt_batch SET revision=revision+1,status=? WHERE site_id=? AND id=?",remaining==0?"POSTED":"PARTIAL",c.site(),batchId);
        for(var reference:result)if("COVERED".equals(reference.get("mode"))){for(var part:oldDecision(batch,n(reference.get("source_row"))).path("segments"))if(part.path("segment_key").asText().equals(reference.get("segment_key").toString())){reference.put("coverage_kind",part.path("coverage_kind").asText("STOCKTAKE"));break;}}
        long delta=result.stream().filter(r->Set.of("NEW","CORRECTION").contains(r.get("mode"))).mapToLong(r->n(r.get("units"))).sum();
        inventory.audit(c,"fba_batch",batchId,n(batch.get("revision"))+1,token,"CONFIRM","确认所选收货组",Map.of("processed_segments",before),result);
        return Map.of("group_id",group,"state","SUCCESS","segments",result,"inventory_delta",Long.toString(delta),"batch_revision",Long.toString(n(batch.get("revision"))+1),"remaining_units",Long.toString(remaining));
    }
    private Object link(ProductionContext c,JsonNode b,String token){
        if(b.has("inventory_delta")||b.has("quantity"))throw conflict("补关联不接受库存数量修改。");
        var scope=facts.scope(c,id(b,"scope_id"));var e=one("SELECT * FROM fba_receipt_event WHERE site_id=? AND scope_id=? AND id=? FOR UPDATE",c.site(),scope.get("id"),id(b,"event_id"));
        if(n(e.get("units"))<=0||e.get("correction_of")!=null)throw conflict("请选择原始正向实收补关联，更正不单独建立运输事实。");
        if(n(e.get("linkage_revision"))!=id(b,"expected_revision"))throw conflict("接收关联已变化，请刷新后继续。");
        long sku=n(e.get("sku_id"));facts.currentIdentity(c,scope,b,sku);String reason=required(b,"reason",2000);
        String reference=required(b,"reference_number",255);
        if(b.path("reference_only").asBoolean()){
            if(!b.path("allocations").isMissingNode()&&!b.path("allocations").isEmpty()||!e.get("receipt_reference").toString().isBlank()&&!e.get("receipt_reference").equals(reference))throw conflict("仅补货件号不能覆盖原号码或修改来源分配。");
            db.update("UPDATE fba_receipt_event SET receipt_reference=?,linkage_revision=linkage_revision+1 WHERE site_id=? AND id=?",reference,c.site(),e.get("id"));
            inventory.audit(c,"fba_receipt_link",n(e.get("id")),n(e.get("linkage_revision"))+1,token,"REFERENCE",reason,e,b);
            return Map.of("event_id",e.get("id"),"inventory_delta","0","revision",Long.toString(n(e.get("linkage_revision"))+1));
        }
        var sources=dispatch(c,scope,sku,reference);if(sources.isEmpty())throw conflict("请先补齐真实出货、FBA号及逐票分配。");
        var ref=one("SELECT r.* FROM fba_reference r JOIN production_shipment s ON s.site_id=r.site_id AND s.id=r.shipment_id AND s.status='CONFIRMED' AND s.revision=r.shipment_revision WHERE r.site_id=? AND r.scope_id=? AND r.reference_key=?",c.site(),scope.get("id"),bytes(reference));
        if(!ref.get("shipment_revision").toString().equals(b.path("expected_shipment_revision").asText())||!sources.getFirst().get("dispatch_revision").toString().equals(b.path("expected_dispatch_revision").asText()))throw conflict("出货或逐票分配已变化。");
        String original=e.get("receipt_reference").toString();if(!original.isBlank()&&!original.equals(reference))throw conflict("原接收货件号不同，不能覆盖历史号码。");
        if(e.get("reference_id")!=null&&n(e.get("reference_id"))!=n(ref.get("id")))throw conflict("接收已关联另一货件。");
        long amount=0;for(var allocation:b.path("allocations"))amount=Math.addExact(amount,allocationUnits(allocation));
        boolean reverse=b.path("reverse").asBoolean();if(amount==0||reverse!=(amount<0))throw conflict("关联或撤销数量方向不一致。");
        var originalAllocations=new HashMap<Long,Long>();for(var allocation:treeAllocations(c,n(e.get("id"))))originalAllocations.put(n(allocation.get("binding_id")),n(allocation.get("units")));
        long assigned=originalAllocations.values().stream().mapToLong(Long::longValue).sum();
        if(assigned+amount<0||assigned+amount>facts.receiptNet(c.site(),n(e.get("id"))))throw conflict("超出原实收尚可关联数量。");
        validateAllocations(c,scope,sku,reference,b.path("allocations"),amount,true,false,0);
        for(var allocation:b.path("allocations")){
            long binding=id(allocation,"binding_id"),units=allocationUnits(allocation);
            if(originalAllocations.getOrDefault(binding,0L)+units<0)throw conflict("撤销超过原实收更正后在该来源的关联量。");
            long existing=db.queryForObject("SELECT COALESCE(SUM(units),0) FROM fba_event_allocation WHERE site_id=? AND event_id=? AND binding_id=?",Long.class,c.site(),e.get("id"),binding);
            if(existing+units<0)throw conflict("撤销超过原事件在该来源的关联量。");
            if(existing==0){if(units<0)throw conflict("没有可撤销关联。");db.update("INSERT INTO fba_event_allocation(site_id,event_id,binding_id,units) VALUES(?,?,?,?)",c.site(),e.get("id"),binding,units);}
            else if(existing+units==0)db.update("DELETE FROM fba_event_allocation WHERE site_id=? AND event_id=? AND binding_id=?",c.site(),e.get("id"),binding);
            else db.update("UPDATE fba_event_allocation SET units=units+? WHERE site_id=? AND event_id=? AND binding_id=?",units,c.site(),e.get("id"),binding);
        }
        db.update("UPDATE fba_receipt_event SET reference_id=?,shipment_id=?,receipt_reference=?,linkage_revision=linkage_revision+1 WHERE site_id=? AND id=?",ref.get("id"),ref.get("shipment_id"),reference,c.site(),e.get("id"));
        inventory.audit(c,"fba_receipt_link",n(e.get("id")),n(e.get("linkage_revision"))+1,token,reverse?"REVERSE":"LINK",reason,e,b);
        return Map.of("event_id",e.get("id"),"inventory_delta","0","linked_units",Long.toString(assigned+amount),"revision",Long.toString(n(e.get("linkage_revision"))+1));
    }
    Object events(ProductionContext c,Map<String,String> q){
        var scope=facts.scope(c,Long.parseLong(q.get("scope_id")));
        int page=Integer.parseInt(q.getOrDefault("page","1"));if(page<1)throw conflict("页码无效。");
        var events=rows("WITH RECURSIVE tree AS (SELECT e.id AS root,e.id,e.units FROM fba_receipt_event e WHERE e.site_id=? AND e.scope_id=? AND e.fact_key IS NOT NULL AND e.units>0 AND e.correction_of IS NULL UNION ALL SELECT t.root,e.id,e.units FROM tree t JOIN fba_receipt_event e ON e.correction_of=t.id WHERE e.site_id=?), net AS (SELECT root,SUM(units) AS units FROM tree GROUP BY root), linked AS (SELECT t.root,SUM(a.units) AS units FROM tree t JOIN fba_event_allocation a ON a.event_id=t.id AND a.site_id=? GROUP BY t.root) SELECT e.id,e.sku_id,e.batch_id,e.units,e.receipt_reference,e.business_date,e.evidence,e.linkage_revision,net.units AS net_units,COALESCE(linked.units,0) AS linked_units FROM fba_receipt_event e JOIN net ON net.root=e.id LEFT JOIN linked ON linked.root=e.id WHERE e.site_id=? AND e.scope_id=? ORDER BY e.id DESC LIMIT 50 OFFSET ?",c.site(),scope.get("id"),c.site(),c.site(),c.site(),scope.get("id"),(page-1)*50);
        var references=rows("SELECT CAST(r.reference_key AS CHAR) reference_number,r.shipment_revision,p.revision dispatch_revision FROM fba_reference r JOIN production_shipment s ON s.site_id=r.site_id AND s.id=r.shipment_id AND s.status='CONFIRMED' AND s.revision=r.shipment_revision JOIN fba_reference_dispatch p ON p.site_id=r.site_id AND p.reference_id=r.id WHERE r.site_id=? AND r.scope_id=? ORDER BY r.id",c.site(),scope.get("id"));
        var sourceCache=new HashMap<String,List<Map<String,Object>>>();
        for(var e:events){
            long net=n(e.get("net_units"));
            long assigned=n(e.get("linked_units"));e.put("linkage_status",net<=0?"ENDED":assigned==0?"PENDING":assigned==net?"LINKED":"PARTIAL");
            var targets=new ArrayList<Object>();
            for(var reference:references){
                if(!e.get("receipt_reference").toString().isBlank()&&!e.get("receipt_reference").equals(reference.get("reference_number")))continue;
                String number=reference.get("reference_number").toString();var sources=sourceCache.computeIfAbsent(e.get("sku_id")+":"+number,ignored->dispatch(c,scope,n(e.get("sku_id")),number));if(sources.isEmpty())continue;
                var target=new LinkedHashMap<String,Object>(reference);target.put("bindings",sources);targets.add(target);
            }
            e.put("link_targets",targets);
        }
        return Map.of("items",events,"total",db.queryForObject("SELECT COUNT(*) FROM fba_receipt_event WHERE site_id=? AND scope_id=? AND fact_key IS NOT NULL AND units>0 AND correction_of IS NULL",Long.class,c.site(),scope.get("id")),"page",page);
    }
}
