package com.clsen.dataweb.production;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Evidence for the explicitly selected historical shipments; never an inventory writer. */
final class FbaReceiptTrackingStore {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final InventoryService inventory;
    FbaReceiptTrackingStore(JdbcTemplate db,ObjectMapper json,InventoryService inventory) {
        this.db=db;this.json=json;this.inventory=inventory;
    }
    private static long id(JsonNode body,String key){return InventoryService.positive(body,key);}
    private static long n(Object value){return InventoryService.n(value);}
    private static ProductionError fail(String code,String message){return new ProductionError(409,code,message);}
    private static String required(JsonNode body,String key,int length){
        String value=InventoryService.text(body,key,length);
        if(value.isBlank())throw new ProductionError(422,"tracking_field_required","请填写货件、日期、数量及核对依据。");
        return value;
    }
    private List<Map<String,Object>> rows(String sql,Object...args){return db.queryForList(sql,args).stream().map(DestinationReceiptStore::normalized).toList();}
    private Map<String,Object> one(String sql,Object...args){
        var found=rows(sql,args);if(found.size()!=1)throw fail("tracking_scope_conflict","记录不存在或不属于当前范围。");return found.getFirst();
    }
    private JsonNode node(Object value){return json.readTree(value.toString());}
    private static byte[] bytes(String value){return value.getBytes(StandardCharsets.UTF_8);}
    private String hash(String value){
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes(value)));}
        catch(java.security.NoSuchAlgorithmException error){throw new IllegalStateException(error);}
    }
    private Map<String,Object> scope(ProductionContext c,long scope){
        var result=one("SELECT * FROM fba_scope WHERE site_id=? AND id=?",c.site(),scope);
        inventory.storeAccess().requireReportScope(c,n(result.get("report_source_scope_id")));
        inventory.storeAccess().requireWarehouse(c,n(result.get("warehouse_id")));
        FbaInventoryStore.requireScope(db,c.site(),n(result.get("warehouse_id")),n(result.get("owner_id")));return result;
    }
    private Map<String,Object> track(ProductionContext c,long id){return one("SELECT *,CAST(reference_key AS CHAR CHARACTER SET utf8mb4) reference_number FROM fba_receipt_track WHERE site_id=? AND id=?",c.site(),id);}
    private void revision(Map<String,Object> track,JsonNode body){
        if(n(track.get("revision"))!=id(body,"expected_revision"))throw fail("tracking_revision_conflict","跟踪记录已变化，请重新读取；已填写内容仍可保留。");
    }
    private String day(String value){
        LocalDate date=InventoryService.day(value);
        if(date.isAfter(LocalDate.now(ZoneId.of("America/Los_Angeles"))))throw fail("tracking_date_invalid","收货日期不能晚于站点当前日期。");return date.toString();
    }
    private Map<String,Object> identity(ProductionContext c,Map<String,Object> scope,JsonNode body,long sku){
        inventory.storeIdentity(c,body,sku);
        return one("SELECT sku_id,style_id,seller_sku_raw seller_sku FROM fba_identity WHERE site_id=? AND scope_id=? AND sku_id=?",c.site(),scope.get("id"),sku);
    }
    private long signed(JsonNode body,String field){
        String value=required(body,field,10);
        if(!value.matches("-?[1-9][0-9]{0,8}"))throw new ProductionError(422,"tracking_quantity_invalid","数量须为非零整数，最多9位。");return Long.parseLong(value);
    }
    private int page(Map<String,String> query){
        try {int page=Integer.parseInt(query.getOrDefault("page","1"));if(page<1||page>1000000)throw new NumberFormatException();return page;}
        catch(NumberFormatException error){throw new ProductionError(422,"invalid_page","页码无效。");}
    }
    private static String staleProof(){return """
        EXISTS(SELECT 1 FROM JSON_TABLE(e.decisions,'$[*]' COLUMNS(
          mode VARCHAR(16) PATH '$.mode',basis_id BIGINT PATH '$.basis_document_id',
          basis_revision BIGINT PATH '$.basis_revision',event_id BIGINT PATH '$.event_id'
        )) proof LEFT JOIN inventory_document basis ON basis.site_id=e.site_id AND basis.id=proof.basis_id
        WHERE (proof.mode='COVERED' AND (basis.id IS NULL OR basis.status<>'POSTED' OR basis.revision<>proof.basis_revision))
          OR (proof.mode='EXISTING' AND (SELECT COALESCE(SUM(changed.units),0) FROM fba_receipt_event changed WHERE changed.site_id=e.site_id AND changed.correction_of=proof.event_id)<>0))
        """;}
    Object read(ProductionContext c,Map<String,String> query){
        long scopeId=ProductionService.positive(json.getNodeFactory().textNode(query.getOrDefault("scope_id","")),"FBA范围");
        var scope=scope(c,scopeId);String selected=query.getOrDefault("tracking_id","");
        if(selected.isEmpty()){
            var items=rows("""
            SELECT t.id,t.scope_id,t.revision,t.sources,CAST(t.reference_key AS CHAR CHARACTER SET utf8mb4) reference_number,
              COALESCE(SUM(e.confirmed_units),0) confirmed_received_units,
              COALESCE(SUM(CASE WHEN e.reversal_of IS NULL AND r.id IS NULL AND e.ended=FALSE THEN ABS(e.units)-e.processed_units ELSE 0 END),0) pending_review_units,
              COUNT(DISTINCT e.sku_id) sku_count
            FROM fba_receipt_track t LEFT JOIN fba_receipt_track_entry e ON e.site_id=t.site_id AND e.track_id=t.id
            LEFT JOIN fba_receipt_track_entry r ON r.site_id=e.site_id AND r.reversal_of=e.id
            WHERE t.site_id=? AND t.scope_id=? GROUP BY t.id ORDER BY t.id
            """,c.site(),scopeId);
            var stale=rows("SELECT DISTINCT e.track_id FROM fba_receipt_track_entry e JOIN fba_receipt_track t ON t.site_id=e.site_id AND t.id=e.track_id WHERE e.site_id=? AND t.scope_id=? AND NOT EXISTS(SELECT 1 FROM fba_receipt_track_entry r WHERE r.site_id=e.site_id AND r.reversal_of=e.id) AND "+staleProof(),c.site(),scopeId);
            for(var item:items){boolean invalid=stale.stream().anyMatch(x->x.get("track_id").equals(item.get("id")));item.put("proof_stale",invalid);if(invalid)item.put("confirmed_received_units",null);int unresolved=0;for(var source:node(item.remove("sources")))unresolved+=source.path("issues").size();item.put("pending_issue_rows",Integer.toString(unresolved));}
            return Map.of("items",items,"inventory_delta","0");
        }
        long selectedId=ProductionService.positive(json.getNodeFactory().textNode(selected),"历史货件");var track=track(c,selectedId);
        if(n(track.get("scope_id"))!=scopeId)throw fail("tracking_scope_conflict","货件不属于当前FBA范围。");
        int page=page(query);long total=db.queryForObject("SELECT COUNT(*) FROM fba_receipt_track_entry WHERE site_id=? AND track_id=?",Long.class,c.site(),selectedId);
        var entries=rows("""
            SELECT e.*,i.seller_sku_raw seller_sku,COALESCE(b.revision,0) balance_revision,r.id reversed_by,
              (SELECT COUNT(*) FROM fba_receipt_track_entry x WHERE x.site_id=e.site_id AND x.track_id=e.track_id
                 AND x.sku_id=e.sku_id AND x.business_date=e.business_date AND x.quality=e.quality AND SIGN(x.units)=SIGN(e.units)
                 AND x.id<>e.id AND x.ended=FALSE AND x.reversal_of IS NULL) candidate_count
            FROM fba_receipt_track_entry e JOIN fba_identity i ON i.site_id=e.site_id AND i.scope_id=? AND i.sku_id=e.sku_id
            LEFT JOIN inventory_balance b ON b.site_id=e.site_id AND b.warehouse_id=? AND b.owner_id=? AND b.sku_id=e.sku_id
            LEFT JOIN fba_receipt_track_entry r ON r.site_id=e.site_id AND r.reversal_of=e.id
            WHERE e.site_id=? AND e.track_id=? ORDER BY e.id DESC LIMIT 50 OFFSET ?
            """,scopeId,scope.get("warehouse_id"),scope.get("owner_id"),c.site(),selectedId,(page-1)*50);
        var documents=rows("SELECT id,revision,business_date,reason,line_items FROM inventory_document WHERE site_id=? AND warehouse_id=? AND owner_id=? AND kind='ADJUST' AND status='POSTED' ORDER BY business_date DESC,id DESC",c.site(),scope.get("warehouse_id"),scope.get("owner_id"));
        var candidates=rows("SELECT id,sku_id,quality,business_date,confirmed_units FROM fba_receipt_track_entry e WHERE site_id=? AND track_id=? AND confirmed_units<>0 AND ended=FALSE AND reversal_of IS NULL AND NOT EXISTS(SELECT 1 FROM fba_receipt_track_entry r WHERE r.site_id=e.site_id AND r.reversal_of=e.id) ORDER BY id",c.site(),selectedId);
        var events=rows("SELECT e.id,e.sku_id,e.units,e.business_date,v.quality FROM fba_receipt_event e JOIN fba_reference r ON r.site_id=e.site_id AND r.id=e.reference_id JOIN inventory_event v ON v.site_id=e.site_id AND v.document_kind='fba_receipt' AND v.document_id=e.id WHERE e.site_id=? AND e.scope_id=? AND r.reference_key=? ORDER BY e.id",c.site(),scopeId,track.get("reference_key"));
        for(var entry:entries){
            entry.put("decisions",node(entry.get("decisions")));entry.put("inventory_delta","0");
            var coverage=new ArrayList<Object>();
            for(var doc:documents)if(doc.get("business_date").toString().compareTo(entry.get("business_date").toString())>=0){
                for(var line:node(doc.get("line_items")))if(line.path("sku_id").asText().equals(entry.get("sku_id"))&&line.path("quality").asText().equals(entry.get("quality"))&&line.path("purpose").asText().equals("COUNT")){
                    coverage.add(Map.of("id",doc.get("id"),"revision",doc.get("revision"),"business_date",doc.get("business_date"),"reason",doc.get("reason")));break;
                }
            }
            entry.put("coverage_candidates",coverage);
            entry.put("same_candidates",candidates.stream().filter(x->!x.get("id").equals(entry.get("id"))&&x.get("sku_id").equals(entry.get("sku_id"))&&x.get("quality").equals(entry.get("quality"))).toList());
            entry.put("event_candidates",events.stream().filter(x->x.get("sku_id").equals(entry.get("sku_id"))&&x.get("quality").equals(entry.get("quality"))).toList());
        }
        var stale=rows("SELECT e.id FROM fba_receipt_track_entry e WHERE e.site_id=? AND e.track_id=? AND e.ended=FALSE AND NOT EXISTS(SELECT 1 FROM fba_receipt_track_entry r WHERE r.site_id=e.site_id AND r.reversal_of=e.id) AND "+staleProof(),c.site(),selectedId);
        for(var entry:entries)entry.put("proof_stale",stale.stream().anyMatch(x->x.get("id").equals(entry.get("id"))));
        var result=new LinkedHashMap<String,Object>();result.put("tracking",track);result.put("scope_revision",scope.get("revision"));
        result.put("items",entries);result.put("page",page);result.put("page_size",50);result.put("total",total);result.put("inventory_delta","0");
        result.put("shipped_units",null);result.put("pending_units",null);
        var pageSkus=entries.stream().map(row->row.get("sku_id")).distinct().toList();
        var totalArgs=new ArrayList<Object>(List.of(scopeId,c.site(),selectedId));totalArgs.addAll(pageSkus);
        String skuFilter=pageSkus.isEmpty()?" AND FALSE ":" AND e.sku_id IN ("+String.join(",",Collections.nCopies(pageSkus.size(),"?"))+") ";
        var totals=rows("""
            SELECT e.sku_id,i.seller_sku_raw seller_sku,SUM(e.confirmed_units) confirmed_received_units,
              CASE WHEN COUNT(DISTINCT e.batch_id)=1 THEN SUM(CASE WHEN e.source_kind='REPORT' THEN e.units ELSE 0 END) ELSE NULL END report_period_units,
              SUM(CASE WHEN e.reversal_of IS NULL AND r.id IS NULL AND e.ended=FALSE THEN ABS(e.units)-e.processed_units ELSE 0 END) pending_review_units
            FROM fba_receipt_track_entry e JOIN fba_identity i ON i.site_id=e.site_id AND i.scope_id=? AND i.sku_id=e.sku_id
            LEFT JOIN fba_receipt_track_entry r ON r.site_id=e.site_id AND r.reversal_of=e.id
            WHERE e.site_id=? AND e.track_id=?
            """+skuFilter+" GROUP BY e.sku_id,i.seller_sku_raw ORDER BY e.sku_id",totalArgs.toArray());
        if(!stale.isEmpty())for(var totalRow:totals)totalRow.put("confirmed_received_units",null);
        result.put("sku_totals",totals);result.put("proof_stale",!stale.isEmpty());track.put("sources",node(track.get("sources")));track.remove("reference_key");return result;
    }
    Object command(ProductionContext c,String command,JsonNode body,String token){
        var scope=scope(c,id(body,"scope_id"));long trackId;
        if(command.equals("fba-receipt-track-create")){
            String reference=required(body,"reference_number",255),reason=required(body,"reason",2000);
            if(!reference.equals(reference.strip()))throw fail("tracking_reference_invalid","货件号前后不能包含空白。");
            var existing=rows("SELECT id FROM fba_receipt_track WHERE site_id=? AND scope_id=? AND reference_key=?",c.site(),scope.get("id"),bytes(reference));
            if(!existing.isEmpty())return read(c,Map.of("scope_id",scope.get("id").toString(),"tracking_id",existing.getFirst().get("id").toString()));
            if(db.queryForObject("SELECT COUNT(*) FROM fba_receipt_track WHERE site_id=? AND scope_id=?",Long.class,c.site(),scope.get("id"))>=2)
                throw fail("tracking_historical_limit","当前只跟踪两票历史货件；后续货件请走正常出货和收货记录。");
            if(db.queryForObject("SELECT COUNT(*) FROM fba_reference WHERE site_id=? AND scope_id=? AND reference_key=?",Long.class,c.site(),scope.get("id"),bytes(reference))>0)
                throw fail("tracking_registered_shipment","货件已有系统出货关联，请从正常接收入口继续。");
            db.update("INSERT INTO fba_receipt_track(site_id,scope_id,reference_key,evidence,sources,actor_id) VALUES(?,?,?,?,'[]',?)",c.site(),scope.get("id"),bytes(reference),reason,c.actor());
            trackId=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        }else{
            trackId=id(body,"tracking_id");var track=track(c,trackId);
            if(n(track.get("scope_id"))!=n(scope.get("id")))throw fail("tracking_scope_conflict","货件与当前FBA范围不一致。");revision(track,body);
            switch(command){
                case "fba-receipt-track-record" -> record(c,scope,track,body);
                case "fba-receipt-track-import" -> {
                    if(!body.path("include_tracked_references").asBoolean())importReport(c,scope,track,body);
                    else {
                        long batchId=id(body,"batch_id");var source=one("SELECT scope_id,source_rows FROM fba_receipt_batch WHERE site_id=? AND id=?",c.site(),batchId);
                        if(n(source.get("scope_id"))!=n(scope.get("id")))throw fail("tracking_report_scope","报告与当前账号不一致。");
                        var references=new HashSet<String>();for(var row:node(source.get("source_rows")))references.add(row.path("raw").path("Reference ID").asText());
                        int groups=0;
                        for(var candidate:rows("SELECT id FROM fba_receipt_track WHERE site_id=? AND scope_id=? ORDER BY id",c.site(),scope.get("id"))){
                            var target=track(c,n(candidate.get("id")));if(!references.contains(target.get("reference_number")))continue;
                            if(n(target.get("id"))!=trackId){
                                long expected=ProductionService.positive(body.path("expected_tracking_revisions").get(target.get("id").toString()),"其他货件修订");
                                if(expected!=n(target.get("revision")))throw fail("tracking_revision_conflict","另一货件跟踪记录已变化，请重新分析，原文件和填写保留。");
                            }
                            importReport(c,scope,target,body);groups++;
                            if(n(target.get("id"))!=trackId){
                                db.update("UPDATE fba_receipt_track SET revision=revision+1 WHERE site_id=? AND id=?",c.site(),target.get("id"));
                                inventory.audit(c,"fba_track",n(target.get("id")),n(target.get("revision"))+1,token,"IMPORT",required(body,"reason",2000),null,json.valueToTree(Map.of("batch_id",Long.toString(batchId))));
                            }
                        }
                        if(groups==0)throw fail("tracking_reference_missing","报告没有已选择跟踪的两票货件；其他原行保留，请走对应正常收货路径。");
                    }
                }
                case "fba-receipt-track-review" -> review(c,scope,track,body,token);
                case "fba-receipt-track-reverse" -> reverse(c,scope,track,body);
                default -> throw new ProductionError(404,"not_found","跟踪操作不存在。");
            }
            db.update("UPDATE fba_receipt_track SET revision=revision+1 WHERE site_id=? AND id=?",c.site(),trackId);
        }
        var after=track(c,trackId);var audit=(tools.jackson.databind.node.ObjectNode)body.deepCopy();
        for(String field:body.properties().stream().map(Map.Entry::getKey).filter(x->x.startsWith("_")).toList())audit.remove(field);
        inventory.audit(c,"fba_track",trackId,n(after.get("revision")),token,command,required(body,"reason",2000),null,audit);
        return read(c,Map.of("scope_id",scope.get("id").toString(),"tracking_id",Long.toString(trackId)));
    }
    private void insert(ProductionContext c,long track,long sku,String date,String quality,long amount,String kind,Long batch,Integer row,String fingerprint,String evidence,Long correction){
        db.update("INSERT INTO fba_receipt_track_entry(site_id,track_id,sku_id,business_date,quality,units,source_kind,batch_id,source_row,fingerprint,evidence,decisions,correction_of,actor_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,'[]',?,?)",
            c.site(),track,sku,date,quality,amount,kind,batch,row,fingerprint,evidence,correction,c.actor());
    }
    private void record(ProductionContext c,Map<String,Object> scope,Map<String,Object> track,JsonNode body){
        long sku=id(body,"sku_id"),amount=signed(body,"units");identity(c,scope,body,sku);
        String date=day(required(body,"business_date",10)),quality=required(body,"quality",16);
        if(!Set.of("QUALIFIED","PENDING","DEFECTIVE").contains(quality))throw fail("tracking_quality_invalid","请选择合格、待检或不可售状态。");
        Long correction=body.hasNonNull("correction_of")?id(body,"correction_of"):null;
        insert(c,n(track.get("id")),sku,date,quality,amount,"MANUAL",null,null,hash(track.get("id")+":"+sku+":"+date+":"+quality+":"+amount),required(body,"reason",2000),correction);
    }
    private void importReport(ProductionContext c,Map<String,Object> scope,Map<String,Object> track,JsonNode body){
        long batchId=id(body,"batch_id");var batch=one("SELECT scope_id,revision,source_rows,source_issues,source_kind FROM fba_receipt_batch WHERE site_id=? AND id=?",c.site(),batchId);
        if(n(batch.get("scope_id"))!=n(scope.get("id"))||!"REPORT".equals(batch.get("source_kind")))throw fail("tracking_report_scope","请选择本账号的原始收货报告。");
        if(n(batch.get("revision"))!=id(body,"expected_batch_revision"))throw fail("tracking_report_stale","报告已变化，请重新读取。");
        var identityMap=new HashMap<String,Long>();
        for(var item:rows("SELECT sku_id,HEX(seller_sku) seller,HEX(fnsku) fn,HEX(asin) asin FROM fba_identity WHERE site_id=? AND scope_id=?",c.site(),scope.get("id")))identityMap.put(item.get("seller")+":"+item.get("fn")+":"+item.get("asin"),n(item.get("sku_id")));
        var existingRows=new HashSet<Long>();for(var item:rows("SELECT source_row FROM fba_receipt_track_entry WHERE site_id=? AND batch_id=?",c.site(),batchId))existingRows.add(n(item.get("source_row")));
        var verifiedSkus=new HashSet<Long>();
        int matched=0;var issues=new ArrayList<Object>();
        for(var row:node(batch.get("source_rows"))){
            var raw=row.path("raw");if(!raw.path("Reference ID").asText().equals(track.get("reference_number")))continue;matched++;
            int line=row.path("source_row").asInt();
            if(existingRows.contains((long)line))continue;
            JsonNode sourceIssue=null;
            for(var issue:node(batch.get("source_issues")))if(issue.path("row").asInt()==line||issue.path("row").asInt()==0){sourceIssue=issue;break;}
            if(sourceIssue!=null){issues.add(Map.of("source_row",Integer.toString(line),"seller_sku",raw.path("MSKU").asText(),"code",sourceIssue.path("code").asText(),"message",sourceIssue.path("message").asText()));continue;}
            try {
            if(!raw.path("Event Type").asText().equals("Receipts"))throw fail("tracking_event_type","非接收行，请在原报告核对。");
            String identityKey=HexFormat.of().formatHex(Base64.getDecoder().decode(row.path("seller_match").asText())).toUpperCase(Locale.ROOT)+":"+HexFormat.of().formatHex(bytes(raw.path("FNSKU").asText())).toUpperCase(Locale.ROOT)+":"+HexFormat.of().formatHex(bytes(raw.path("ASIN").asText())).toUpperCase(Locale.ROOT);
            Long resolved=identityMap.get(identityKey);
            if(resolved==null)throw fail("tracking_identity_pending","第"+line+"行商品身份尚未唯一确认，请在原报告核对。");
            long sku=resolved;if(verifiedSkus.add(sku))inventory.storeIdentity(c,body,sku);
            if(!raw.path("Store").asText().isEmpty()&&!raw.path("Store").asText().equals(scope.get("store_evidence")))throw fail("tracking_report_scope","原报告店铺与当前账号不一致。");
            String quality=switch(raw.path("Disposition").asText()){case "","SELLABLE"->"QUALIFIED";case "PENDING"->"PENDING";case "CUSTOMER_DAMAGED","DEFECTIVE","CARRIER_DAMAGED","WAREHOUSE_DAMAGED","DISTRIBUTOR_DAMAGED","EXPIRED","UNSELLABLE"->"DEFECTIVE";default->"";};
            if(quality.isEmpty())throw fail("tracking_quality_invalid","第"+line+"行库存状态需要核对。");
            insert(c,n(track.get("id")),sku,day(row.path("business_date").asText()),quality,signed(row,"quantity"),"REPORT",batchId,line,row.path("fingerprint").asText(),required(body,"reason",2000),null);
            }catch(ProductionError issue){issues.add(Map.of("source_row",Integer.toString(line),"seller_sku",raw.path("MSKU").asText(),"code",issue.code,"message",issue.getMessage()));}
        }
        if(matched==0)throw fail("tracking_reference_missing","报告中没有该货件号；其他货件原行保持不变。");
        var sources=json.createArrayNode();for(var previous:node(track.get("sources")))if(previous.path("batch_id").asLong()!=batchId)sources.add(previous);
        sources.add(json.valueToTree(Map.of("batch_id",Long.toString(batchId),"batch_revision",batch.get("revision"),"matched_rows",Integer.toString(matched),"issues",issues)));
        db.update("UPDATE fba_receipt_track SET sources=? WHERE site_id=? AND id=?",json.writeValueAsString(sources),c.site(),track.get("id"));
    }
    private Map<String,Object> entry(ProductionContext c,long track,long entry){return one("SELECT * FROM fba_receipt_track_entry WHERE site_id=? AND track_id=? AND id=?",c.site(),track,entry);}
    private void review(ProductionContext c,Map<String,Object> scope,Map<String,Object> track,JsonNode body,String token){
        var entry=entry(c,n(track.get("id")),id(body,"entry_id"));long sku=n(entry.get("sku_id"));identity(c,scope,body,sku);
        if(Boolean.parseBoolean(entry.get("ended").toString())||entry.get("reversal_of")!=null||db.queryForObject("SELECT COUNT(*) FROM fba_receipt_track_entry WHERE site_id=? AND reversal_of=?",Long.class,c.site(),entry.get("id"))>0)throw fail("tracking_reversed","已撤销记录不能再次确认。");
        long amount=id(body,"units"),remaining=Math.abs(n(entry.get("units")))-n(entry.get("processed_units"));
        if(amount>remaining)throw fail("tracking_quantity_exceeded","本次数量超过该原行未处理量。");
        if(n(scope.get("revision"))!=id(body,"expected_scope_revision"))throw fail("tracking_stock_changed","库存范围已变化，请重新分析并保留填写。");
        if(db.queryForObject("SELECT COUNT(*) FROM fba_receipt_track_entry e WHERE e.site_id=? AND e.track_id=? AND e.id=? AND "+staleProof(),Long.class,c.site(),track.get("id"),entry.get("id"))>0)
            throw fail("tracking_basis_changed","原处理依据已更正或撤销，请先撤销跟踪确认并重新核对，不能继续累计。");
        long balanceRevision=db.queryForObject("SELECT COALESCE((SELECT revision FROM inventory_balance WHERE site_id=? AND warehouse_id=? AND owner_id=? AND sku_id=?),0)",Long.class,c.site(),scope.get("warehouse_id"),scope.get("owner_id"),sku);
        if(balanceRevision!=InventoryService.number(body,"expected_balance_revision"))throw fail("tracking_stock_changed","该SKU库存已变化，请重新读取后确认。");
        String mode=required(body,"mode",16);var decision=new LinkedHashMap<String,Object>();long signed=Long.signum(n(entry.get("units")))*amount;
        if(mode.equals("SAME")){
            var original=entry(c,n(track.get("id")),id(body,"same_entry_id"));
            if(Boolean.parseBoolean(original.get("ended").toString())||n(original.get("id"))==n(entry.get("id"))||n(original.get("sku_id"))!=sku||!original.get("quality").equals(entry.get("quality"))||Long.signum(n(original.get("confirmed_units")))!=Long.signum(signed)||Math.abs(n(original.get("confirmed_units")))<amount)
                throw fail("tracking_duplicate_target","原收货的商品、状态及已确认数量不匹配。");
            if(db.queryForObject("SELECT COUNT(*) FROM fba_receipt_track_entry WHERE site_id=? AND reversal_of=?",Long.class,c.site(),original.get("id"))>0)throw fail("tracking_duplicate_target","原收货已撤销，请重新核对。");
            if(db.queryForObject("SELECT COUNT(*) FROM fba_receipt_track_entry e WHERE e.site_id=? AND e.id=? AND "+staleProof(),Long.class,c.site(),original.get("id"))>0)throw fail("tracking_basis_changed","原收货依据已变化，请先核对原记录，不能继续关联报告。");
            String sourceFilter=entry.get("batch_id")==null?"e.id=?":"e.batch_id=?";long linked=0;
            for(var alias:rows("SELECT e.decisions FROM fba_receipt_track_entry e WHERE e.site_id=? AND e.track_id=? AND "+sourceFilter+" AND e.ended=FALSE AND NOT EXISTS(SELECT 1 FROM fba_receipt_track_entry r WHERE r.site_id=e.site_id AND r.reversal_of=e.id)",c.site(),track.get("id"),entry.get("batch_id")==null?entry.get("id"):entry.get("batch_id")))
                for(var previous:node(alias.get("decisions")))if(previous.path("mode").asText().equals("SAME")&&previous.path("same_entry_id").asLong()==n(original.get("id")))linked+=Math.abs(previous.path("units").asLong());
            if(linked+amount>Math.abs(n(original.get("confirmed_units"))))throw fail("tracking_duplicate_exceeded","这份来源已关联的数量加本次量超过原已核实收货，请先核对原收货的剩余部分。");
            decision.put("same_entry_id",original.get("id"));
        }else if(mode.equals("COVERED")){
            if(!body.path("included_confirmed").asBoolean())throw fail("tracking_coverage_required","请核实该数量确实包含在所选盘点中，未知时保留待核。");
            long doc=id(body,"basis_document_id");var basis=one("SELECT revision,business_date,line_items FROM inventory_document WHERE site_id=? AND id=? AND warehouse_id=? AND owner_id=? AND kind='ADJUST' AND status='POSTED'",c.site(),doc,scope.get("warehouse_id"),scope.get("owner_id"));
            if(n(basis.get("revision"))!=id(body,"expected_basis_revision")||basis.get("business_date").toString().compareTo(entry.get("business_date").toString())<0)
                throw fail("tracking_coverage_stale","盘点修订或截止日期不匹配，请重新核对。");
            boolean matched=false;for(var line:node(basis.get("line_items")))if(line.path("sku_id").asLong()==sku&&line.path("quality").asText().equals(entry.get("quality"))&&line.path("purpose").asText().equals("COUNT"))matched=true;
            if(!matched)throw fail("tracking_coverage_required","该盘点没有覆盖此SKU及库存状态。");
            decision.put("basis_document_id",Long.toString(doc));decision.put("basis_revision",basis.get("revision"));
        }else if(mode.equals("EXISTING")){
            long event=id(body,"event_id");var original=one("SELECT e.*,v.quality,CAST(r.reference_key AS CHAR CHARACTER SET utf8mb4) reference_number FROM fba_receipt_event e JOIN fba_reference r ON r.site_id=e.site_id AND r.id=e.reference_id JOIN inventory_event v ON v.site_id=e.site_id AND v.document_kind='fba_receipt' AND v.document_id=e.id WHERE e.site_id=? AND e.scope_id=? AND e.id=?",c.site(),scope.get("id"),event);
            if(n(original.get("sku_id"))!=sku||Long.signum(n(original.get("units")))!=Long.signum(signed)||Math.abs(n(original.get("units")))<amount||!original.get("quality").equals(entry.get("quality"))||!original.get("business_date").equals(entry.get("business_date"))||!original.get("reference_number").equals(track.get("reference_number")))throw fail("tracking_event_conflict","原接收事件的货件、SKU、状态、日期或数量不一致。");
            if(db.queryForObject("SELECT COUNT(*) FROM fba_receipt_event WHERE site_id=? AND correction_of=?",Long.class,c.site(),event)>0)throw fail("tracking_event_changed","原接收已有更正，请先核对完整事件关系；不能把更正后的数量当作另一笔收货。");
            long linked=0;for(var item:rows("SELECT e.decisions FROM fba_receipt_track_entry e WHERE site_id=? AND track_id=? AND ended=FALSE AND NOT EXISTS(SELECT 1 FROM fba_receipt_track_entry r WHERE r.site_id=e.site_id AND r.reversal_of=e.id)",c.site(),track.get("id")))for(var d:node(item.get("decisions")))if(d.path("event_id").asLong()==event)linked+=Math.abs(d.path("units").asLong());
            if(linked+amount>Math.abs(n(original.get("units"))))throw fail("tracking_event_processed","原接收事件已关联，不能重复累计。");decision.put("event_id",Long.toString(event));
        }else throw fail("tracking_mode_invalid","请选择已计入盘点、关联原接收或同次报告；新入库请走正常接收。");
        long candidates=db.queryForObject("SELECT COUNT(*) FROM fba_receipt_track_entry WHERE site_id=? AND track_id=? AND sku_id=? AND business_date=? AND quality=? AND SIGN(units)=? AND id<>? AND reversal_of IS NULL",Long.class,c.site(),track.get("id"),sku,entry.get("business_date"),entry.get("quality"),Long.signum(n(entry.get("units"))),entry.get("id"));
        if(!mode.equals("SAME")&&n(entry.get("confirmed_units"))==0&&candidates>0&&!body.path("distinct_occurrence_confirmed").asBoolean())throw fail("tracking_occurrence_ambiguous","存在同日同SKU记录，请关联原收货或明确不同次收货的依据。");
        Long correction=null;
        if(body.hasNonNull("correction_of"))correction=id(body,"correction_of");
        else if(entry.get("correction_of")!=null)correction=n(entry.get("correction_of"));
        if(signed<0&&!mode.equals("SAME")){
            if(correction==null)throw fail("tracking_correction_required","负数必须选择原正向收货，不能与同表正数自动相抵。");
            var original=entry(c,n(track.get("id")),correction);
            long adjusted=db.queryForObject("SELECT COALESCE(SUM(e.confirmed_units+COALESCE(r.confirmed_units,0)),0) FROM fba_receipt_track_entry e LEFT JOIN fba_receipt_track_entry r ON r.site_id=e.site_id AND r.reversal_of=e.id WHERE e.site_id=? AND e.correction_of=?",Long.class,c.site(),correction);
            if(n(original.get("sku_id"))!=sku||!original.get("quality").equals(entry.get("quality"))||n(original.get("confirmed_units"))<=0||n(original.get("confirmed_units"))+adjusted+signed<0||entry.get("business_date").toString().compareTo(original.get("business_date").toString())<0)
                throw fail("tracking_correction_exceeded","更正对象或剩余可更正数量不匹配。");
        }
        decision.put("mode",mode);decision.put("units",Long.toString(signed));decision.put("reason",required(body,"reason",2000));decision.put("operation_token",token);
        var decisions=(tools.jackson.databind.node.ArrayNode)node(entry.get("decisions"));decisions.add(json.valueToTree(decision));
        db.update("UPDATE fba_receipt_track_entry SET processed_units=processed_units+?,confirmed_units=confirmed_units+?,decisions=?,correction_of=? WHERE site_id=? AND id=?",amount,mode.equals("SAME")?0:signed,json.writeValueAsString(decisions),correction,c.site(),entry.get("id"));
    }
    private void reverse(ProductionContext c,Map<String,Object> scope,Map<String,Object> track,JsonNode body){
        var original=entry(c,n(track.get("id")),id(body,"entry_id"));identity(c,scope,body,n(original.get("sku_id")));
        String reverseDate=day(required(body,"business_date",10));
        if(reverseDate.compareTo(original.get("business_date").toString())<0)throw fail("tracking_date_invalid","撤销日期不能早于原收货日期。");
        if(Boolean.parseBoolean(original.get("ended").toString()))throw fail("tracking_reversed","原核对决定已撤销。");
        if(n(original.get("confirmed_units"))==0&&n(original.get("processed_units"))>0){
            db.update("UPDATE fba_receipt_track_entry SET ended=TRUE WHERE site_id=? AND id=?",c.site(),original.get("id"));return;
        }
        if(n(original.get("confirmed_units"))==0||original.get("reversal_of")!=null||db.queryForObject("SELECT COUNT(*) FROM fba_receipt_track_entry e WHERE site_id=? AND (reversal_of=? OR correction_of=? AND NOT EXISTS(SELECT 1 FROM fba_receipt_track_entry r WHERE r.site_id=e.site_id AND r.reversal_of=e.id))",Long.class,c.site(),original.get("id"),original.get("id"))>0)
            throw fail("tracking_reversal_dependency","记录没有已确认量、已撤销或存在后续更正，请先核对后续记录。");
        for(var item:rows("SELECT decisions FROM fba_receipt_track_entry WHERE site_id=? AND track_id=? AND ended=FALSE",c.site(),track.get("id")))for(var d:node(item.get("decisions")))if(d.path("same_entry_id").asLong()==n(original.get("id")))throw fail("tracking_reversal_dependency","该记录已有报告关联，请先撤销关联决定。");
        long amount=-n(original.get("confirmed_units"));
        db.update("INSERT INTO fba_receipt_track_entry(site_id,track_id,sku_id,business_date,quality,units,processed_units,confirmed_units,source_kind,fingerprint,evidence,decisions,reversal_of,actor_id) VALUES(?,?,?,?,?,?,?,?,'REVERSAL',?,?,'[]',?,?)",c.site(),track.get("id"),original.get("sku_id"),reverseDate,original.get("quality"),amount,Math.abs(amount),amount,original.get("fingerprint"),required(body,"reason",2000),original.get("id"),c.actor());
    }
    static void requireUnprocessed(JdbcTemplate db,ProductionContext c,long scope,long batch,long row,String fingerprint){
        if(db.queryForObject("""
            SELECT COUNT(*) FROM fba_receipt_track_entry e JOIN fba_receipt_track t ON t.site_id=e.site_id AND t.id=e.track_id
            WHERE e.site_id=? AND t.scope_id=? AND (e.batch_id=? AND e.source_row=? OR e.fingerprint=?)
            AND e.processed_units>0 AND e.ended=FALSE
            AND NOT EXISTS(SELECT 1 FROM fba_receipt_track_entry r WHERE r.site_id=e.site_id AND r.reversal_of=e.id)
            """,Long.class,c.site(),scope,batch,row,fingerprint)>0)
            throw fail("tracking_already_processed","该收货已在历史跟踪中处理，请核对原记录，不能再次确认入库。");
    }
    static void requireNoHistoricalCandidate(JdbcTemplate db,ProductionContext c,long scope,String reference,long sku,String date){
        if(db.queryForObject("""
            SELECT COUNT(*) FROM fba_receipt_track_entry e JOIN fba_receipt_track t ON t.site_id=e.site_id AND t.id=e.track_id
            WHERE t.site_id=? AND t.scope_id=? AND t.reference_key=? AND e.sku_id=? AND e.business_date=?
              AND e.processed_units>0 AND e.ended=FALSE AND e.reversal_of IS NULL
              AND NOT EXISTS(SELECT 1 FROM fba_receipt_track_entry r WHERE r.site_id=e.site_id AND r.reversal_of=e.id)
            """,Long.class,c.site(),scope,bytes(reference),sku,date)>0)
            throw fail("tracking_occurrence_ambiguous","同货件同日同SKU已有历史处理依据，请核对是否同次收货；不能凭新文件或改用手工重复入库。");
    }
}
