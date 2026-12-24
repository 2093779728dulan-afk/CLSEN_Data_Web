package com.clsen.dataweb.production;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/** Production metadata only. Each order and its batch receipt commit together. */
@Service
public class OrderProductionService {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final ProductionService production;
    private final TransactionTemplate write;
    private final TransactionTemplate read;
    public OrderProductionService(JdbcTemplate db,ObjectMapper json,ProductionService production,PlatformTransactionManager manager) {
        this.db=db;this.json=json;this.production=production;
        write=new TransactionTemplate(manager);write.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        read=new TransactionTemplate(manager);read.setReadOnly(true);read.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
    }
    private List<Map<String,Object>> rows(String sql,Object... args){return db.queryForList(sql,args).stream().map(DestinationReceiptStore::normalized).toList();}
    private static String str(Map<String,Object> row,String key){return Objects.toString(row.get(key),"");}
    private static BigInteger num(Map<String,Object> row,String key){return new BigInteger(str(row,key));}
    private static String marks(int count){return String.join(",",Collections.nCopies(count,"?"));}
    private static Map<String,Object> error(ProductionError e){return Map.of("code",e.code,"message",e.getMessage(),"status",e.status);}
    private void lock(long site){db.update("INSERT INTO inventory_site_lock(site_id) VALUES(?) ON DUPLICATE KEY UPDATE site_id=site_id",site);db.queryForList("SELECT site_id FROM inventory_site_lock WHERE site_id=? FOR UPDATE",site);}
    private String hash(Object value){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json.writeValueAsString(value).getBytes(StandardCharsets.UTF_8)));}catch(java.security.NoSuchAlgorithmException e){throw new IllegalStateException(e);}}

    public Object pending(ProductionContext context,Map<String,String> query){return read.execute(tx->pendingIn(context,query));}
    private Object pendingIn(ProductionContext c,Map<String,String> q){
        int page=integer(q,"page",1,1,Integer.MAX_VALUE),size=integer(q,"page_size",5,1,50);
        String view=q.getOrDefault("view","pending");if(!Set.of("pending","review","all").contains(view))throw new ProductionError(422,"invalid_view","待入库查询类型无效。");
        var args=new ArrayList<Object>(List.of(c.site(),c.site(),c.site()));
        StringBuilder filter=new StringBuilder(" WHERE o.status='CONFIRMED'");
        if(production.storeAccess().current(c)!=null)filter.append(" AND ").append(production.storeAccess().documentPredicate(c,"o",false));
        String factory=q.getOrDefault("factory","");if(factory.equals("unknown"))filter.append(" AND o.factory_id IS NULL");else if(!factory.isEmpty()){filter.append(" AND o.factory_id=?");args.add(id(factory,"工厂"));}
        String term=q.getOrDefault("q","").strip();if(term.length()>200)throw new ProductionError(422,"invalid_query","搜索内容过长。");
        if(!term.isEmpty()){filter.append(" AND CONCAT_WS(' ',o.system_number,o.business_number,f.sku_label) LIKE ?");args.add("%"+term+"%");}
        for(String field:List.of("from","to")){String value=q.getOrDefault(field,"");if(!value.isEmpty()){try{LocalDate.parse(value);}catch(RuntimeException e){throw new ProductionError(422,"invalid_date","筛选日期无效。");}filter.append(" AND o.business_date"+(field.equals("from")?">=":"<=")+"?");args.add(value);}}
        String u="(CAST(f.produced_units AS DECIMAL(65,0))-f.received_units-f.production_direct_units)";
        String base="SELECT f.*,o.revision AS order_revision,o.system_number,o.business_number,o.factory_id,o.business_date,o.receipt_warehouse_id,o.receipt_owner_id,CASE WHEN "+ProductionService.completedSql("o")+" THEN 'COMPLETED' ELSE 'OPEN' END AS production_completion_state,"+u+" AS unreceived FROM ("+ProductionService.orderLineFactsSql()+") f JOIN production_order o ON o.site_id=f.site_id AND o.id=f.order_id"+filter;
        String pending="unreceived>0 AND tracking_state='OPEN'",review="unreceived IS NULL OR unreceived<0 OR (tracking_state='CLOSED' AND unreceived>0)";
        var summary=rows("SELECT COUNT(DISTINCT CASE WHEN "+pending+" THEN order_id END) AS order_count,COALESCE(SUM(CASE WHEN "+pending+" THEN 1 ELSE 0 END),0) AS line_count,COALESCE(SUM(CASE WHEN "+pending+" THEN unreceived ELSE 0 END),0) AS pending_units,COALESCE(SUM(CASE WHEN "+review+" THEN 1 ELSE 0 END),0) AS review_line_count FROM ("+base+") facts",args.toArray()).getFirst();
        String condition=view.equals("all")?"1=1":view.equals("review")?"("+review+")":pending;
        long total=db.queryForObject("SELECT COUNT(*) FROM ("+base+") facts WHERE "+condition,Long.class,args.toArray());
        var paging=new ArrayList<>(args);paging.add(size);paging.add(((long)page-1)*size);
        var items=rows("SELECT * FROM ("+base+") facts WHERE "+condition+" ORDER BY CASE WHEN production_completion_state='COMPLETED' THEN 0 ELSE 1 END,business_date,order_id,id LIMIT ? OFFSET ?",paging.toArray()).stream().map(row->{var item=new LinkedHashMap<>(row);item.put("order_line_id",row.get("id"));item.put("order_number",str(row,"business_number").isBlank()?row.get("system_number"):row.get("business_number"));item.put("production_unreceived_units",row.get("unreceived"));item.remove("unreceived");return item;}).toList();
        return Map.of("summary",summary,"items",items,"page",page,"page_size",size,"total",total,"view",view);
    }
    private static long id(String value,String field){try{if(!value.matches("[1-9][0-9]{0,18}"))throw new NumberFormatException();return Long.parseLong(value);}catch(RuntimeException e){throw new ProductionError(422,"invalid_integer",field+"无效。");}}
    private static int integer(Map<String,String> q,String field,int fallback,int min,int max){try{int value=Integer.parseInt(q.getOrDefault(field,Integer.toString(fallback)));if(value<min||value>max)throw new NumberFormatException();return value;}catch(RuntimeException e){throw new ProductionError(422,"invalid_page","分页范围无效。");}}
    private String intent(JsonNode input){
        String value=input.has("intent")?ProductionService.text(input,"intent",32):"CORRECTION";
        if(!Set.of("CORRECTION","WITHDRAW_MISREPORT").contains(value))throw new ProductionError(422,"invalid_correction_intent","生产更正方式无效。");
        return value;
    }
    private List<JsonNode> orders(JsonNode input){
        intent(input);
        if(!input.isObject()||!input.path("orders").isArray()||input.path("orders").isEmpty()||input.path("orders").size()>50)throw new ProductionError(422,"invalid_orders","请选择1至50张订单。");
        String date=ProductionService.text(input,"effective_date",10);try{LocalDate.parse(date);}catch(RuntimeException e){throw new ProductionError(422,"invalid_date","请填写有效更正日期。");}
        if(ProductionService.text(input,"reason",2000).isBlank())throw new ProductionError(422,"reason_required","请填写生产更正原因。");
        var result=new ArrayList<JsonNode>();var seen=new HashSet<Long>();int count=0;
        for(var order:input.path("orders")){
            long id=ProductionService.positive(order.get("order_id"),"订单");if(!seen.add(id))throw new ProductionError(422,"duplicate_order","同一订单不能重复提交。");
            ProductionService.positive(order.get("expected_revision"),"订单修订");
            if(!order.path("lines").isArray()||order.path("lines").isEmpty())throw new ProductionError(422,"invalid_lines","请选择需要更正的产品。");
            count+=order.path("lines").size();result.add(order);
        }
        if(count>500)throw new ProductionError(422,"invalid_lines","一次最多更正500项产品，请分批核对。");return result;
    }
    private record Facts(Map<String,Map<String,Object>> headers,Map<String,List<Map<String,Object>>> lines,Map<String,List<Map<String,Object>>> sources){}
    private Facts facts(ProductionContext c,List<JsonNode> input){
        var ids=input.stream().map(o->(Object)ProductionService.positive(o.get("order_id"),"订单")).toList();
        var args=new ArrayList<Object>();args.add(c.site());args.addAll(ids);
        var headers=new LinkedHashMap<String,Map<String,Object>>();rows("SELECT * FROM production_order WHERE site_id=? AND id IN ("+marks(ids.size())+")",args.toArray()).forEach(o->headers.put(str(o,"id"),o));
        var lines=new LinkedHashMap<String,List<Map<String,Object>>>();ProductionService.orderLinesFor(db,c.site(),ids).forEach(l->lines.computeIfAbsent(str(l,"order_id"),k->new ArrayList<>()).add(l));
        var sources=new LinkedHashMap<String,List<Map<String,Object>>>();
        rows("SELECT l.order_id,d.id,d.revision,d.status,x.order_line_id,x.units FROM inventory_document d JOIN JSON_TABLE(d.line_items,'$[*]' COLUMNS(purpose VARCHAR(32) PATH '$.purpose',NESTED PATH '$.production_allocations[*]' COLUMNS(order_line_id BIGINT PATH '$.order_line_id',units VARCHAR(19) PATH '$.units'))) x ON TRUE JOIN production_order_line l ON l.site_id=d.site_id AND l.id=x.order_line_id WHERE d.site_id=? AND d.kind='IN' AND x.purpose='PRODUCTION_RECEIPT' AND l.order_id IN ("+marks(ids.size())+") ORDER BY d.id,x.order_line_id,x.units",args.toArray()).forEach(v->sources.computeIfAbsent(str(v,"order_id"),k->new ArrayList<>()).add(v));
        rows("SELECT l.order_id,s.id,s.revision,s.status,x.id AS source_id,x.is_active,a.order_line_id,a.units,a.is_active AS allocation_active FROM production_shipment_allocation a JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id JOIN production_shipment_source_line x ON x.site_id=a.site_id AND x.id=a.source_line_id JOIN production_shipment s ON s.site_id=x.site_id AND s.id=x.shipment_id WHERE a.site_id=? AND x.fulfillment_mode='PRODUCTION_DIRECT' AND l.order_id IN ("+marks(ids.size())+") ORDER BY s.id,x.id,a.id",args.toArray()).forEach(v->sources.computeIfAbsent(str(v,"order_id"),k->new ArrayList<>()).add(v));
        return new Facts(headers,lines,sources);
    }
    private String correctionReason(JsonNode input,JsonNode order){
        StringBuilder value=new StringBuilder(intent(input).equals("WITHDRAW_MISREPORT")?"撤回生产误报：":"").append(ProductionService.text(input,"reason",2000));
        for(var line:order.path("lines")){String note=ProductionService.text(line,"reason",500).strip();if(!note.isEmpty())value.append("\n订单产品 ").append(line.path("order_line_id").asText()).append("：").append(note);}
        if(value.length()>2000)throw new ProductionError(422,"reason_too_long","本订单更正说明超过2000字，请缩短逐产品备注。");return value.toString();
    }
    private Map<String,Object> group(ProductionContext c,JsonNode input,JsonNode order,Facts facts){
        String id=order.path("order_id").asText();var result=new LinkedHashMap<String,Object>();result.put("order_id",id);var changed=new ArrayList<Map<String,Object>>();result.put("lines",changed);
        try{
            var header=facts.headers().get(id);if(header==null)throw new ProductionError(404,"document_not_found","订单不存在或不在当前站点。");
            new OrderStores(db,production.storeAccess(),json).requireFull(c,Long.parseLong(id));
            result.put("order_number",str(header,"business_number").isBlank()?header.get("system_number"):header.get("business_number"));
            result.put("current_revision",header.get("revision"));
            result.put("current_lines",facts.lines().getOrDefault(id,List.of()));
            if(!str(header,"status").equals("CONFIRMED"))throw new ProductionError(409,"invalid_state","只有已确认订单可更正生产。");
            if(!str(header,"revision").equals(order.path("expected_revision").asText()))throw new ProductionError(409,"revision_conflict","订单已变更，请重新核对版本。");
            correctionReason(input,order);
            var existing=facts.lines().getOrDefault(id,List.of());var seen=new HashSet<String>();boolean any=false;
            for(var line:order.path("lines")){
                String lineId=Long.toString(ProductionService.positive(line.get("order_line_id"),"订单产品"));
                if(!seen.add(lineId))throw new ProductionError(422,"duplicate_order_line","同一订单产品不能重复更正。");
                var target=existing.stream().filter(l->str(l,"id").equals(lineId)).findFirst().orElseThrow(()->new ProductionError(409,"order_link_invalid","产品不属于当前有效订单明细。"));
                if(!str(target,"sku_id").equals(line.path("sku_id").asText()))throw new ProductionError(409,"sku_scope_invalid","产品身份已变化，请重新选择。");
                if(!str(target,"tracking_state").equals("OPEN"))throw new ProductionError(409,"tracking_closed","本产品跟进已关闭，请先恢复或核对。");
                boolean withdrawal=intent(input).equals("WITHDRAW_MISREPORT");
                long quantity;
                if(withdrawal){
                    if(!line.has("withdraw_units")||line.has("produced_units")||line.has("produced_delta"))throw new ProductionError(422,"progress_mode_conflict","撤回误报只能填写本次撤回数量，不能同时填写累计或新增数量。");
                    if(target.get("produced_units")==null)throw new ProductionError(409,"production_unknown","生产累计尚未登记，请核对原生产记录。");
                    long withdrawn=ProductionService.positive(line.get("withdraw_units"),"本次撤回数量");
                    BigInteger before=num(target,"produced_units"),available=before.subtract(num(target,"received_units")).subtract(num(target,"production_direct_units"));
                    if(available.signum()<0)throw new ProductionError(409,"production_quantity_review","生产量低于有效入库或直发，需先核对原单据。");
                    if(BigInteger.valueOf(withdrawn).compareTo(available)>0)throw new ProductionError(409,"withdrawal_exceeds_pending","本次撤回超过当前待入库数量，不能撤回已经入库或直发的部分。");
                    quantity=before.subtract(BigInteger.valueOf(withdrawn)).longValueExact();
                }else{
                    if(!line.has("produced_units")||line.has("produced_delta")||line.has("withdraw_units"))throw new ProductionError(422,"progress_mode_conflict","批量更正请填写真实累计数量。");
                    quantity=ProductionService.progressQuantity(target,line,ProductionService.text(input,"reason",2000));
                }
                var item=new LinkedHashMap<String,Object>();item.put("order_line_id",lineId);item.put("sku_id",target.get("sku_id"));item.put("sku_label",target.get("sku_label"));item.put("reason",ProductionService.text(line,"reason",500));item.put("before_produced_units",target.get("produced_units"));item.put("after_produced_units",Long.toString(quantity));item.put("received_units",target.get("received_units"));item.put("production_direct_units",target.get("production_direct_units"));item.put("before_unreceived_units",target.get("production_unreceived_units"));
                if(withdrawal)item.put("withdraw_units",line.path("withdraw_units").asText());
                BigInteger unreceived=BigInteger.valueOf(quantity).subtract(num(target,"received_units")).subtract(num(target,"production_direct_units"));item.put("after_unreceived_units",unreceived.toString());changed.add(item);
                if(!Long.toString(quantity).equals(str(target,"produced_units"))){if(unreceived.signum()<0)throw new ProductionError(409,"production_below_consumed","更正累计低于有效入库及生产直发数量，请核对原单据，不会自动调整库存。");any=true;}
            }
            String source=hash(facts.sources().getOrDefault(id,List.of()));result.put("source_fingerprint",source);
            result.put("preview_hash",hash(List.of(c.site(),intent(input),order.path("expected_revision").asText(),source,changed,ProductionService.text(input,"effective_date",10),ProductionService.text(input,"reason",2000))));
            result.put("status",any?"READY":"NO_CHANGE");result.put("inventory_delta","0");
        }catch(ProductionError e){result.put("status","REJECTED");result.put("issue",error(e));}
        return result;
    }
    public Object preview(ProductionContext c,JsonNode input){c.requireWrite();var selected=orders(input);return read.execute(tx->{var facts=facts(c,selected);return Map.of("groups",selected.stream().map(o->group(c,input,o,facts)).toList(),"inventory_delta","0");});}
    private ObjectNode parent(ProductionContext c,String key,JsonNode input){
        lock(c.site());var stored=production.begin(c,"order-production/corrections",key,input);
        if(stored.get("result")!=null){var value=(ObjectNode)json.readTree(stored.get("result").toString());if(!value.path("kind").asText().equals("PRODUCTION_CORRECTIONS"))throw new ProductionError(409,"idempotency_content_conflict","操作ID已用于其他业务。");return value;}
        var value=json.createObjectNode();var request=value.putObject("request");request.put("intent",intent(input));request.put("effective_date",ProductionService.text(input,"effective_date",10));request.put("reason",ProductionService.text(input,"reason",2000));request.set("orders",input.path("orders").deepCopy());value.put("kind","PRODUCTION_CORRECTIONS");value.put("operation_token",key);value.put("status","RUNNING");value.put("inventory_delta","0");var groups=value.putArray("groups");
        for(var order:input.path("orders")){var g=groups.addObject();g.put("order_id",order.path("order_id").asText());g.put("child_operation_token",UUID.randomUUID().toString());g.put("status","NOT_PROCESSED");}
        production.complete(c,key,value);return value;
    }
    private void summary(ObjectNode value){int applied=0,rejected=0,unchanged=0,pending=0;for(var g:value.path("groups")){switch(g.path("status").asText()){case "APPLIED"->applied++;case "REJECTED"->rejected++;case "NO_CHANGE"->unchanged++;default->pending++;}}value.put("status",pending>0?"RUNNING":rejected>0?"PARTIAL":"COMPLETED");value.set("counts",json.valueToTree(Map.of("applied",applied,"rejected",rejected,"no_change",unchanged,"not_processed",pending)));}
    public Object confirm(ProductionContext c,String key,JsonNode input){
        c.requireWrite();var selected=orders(input);ObjectNode state=write.execute(tx->parent(c,key,input));
        for(int index=0;index<selected.size();index++){
            final int position=index;JsonNode order=selected.get(index);
            if(!state.path("groups").get(index).path("status").asText().equals("NOT_PROCESSED"))continue;
            try{
                state=write.execute(tx->{var current=parent(c,key,input);var outcome=(ObjectNode)current.path("groups").get(position);if(!outcome.path("status").asText().equals("NOT_PROCESSED"))return current;
                    var checked=group(c,input,order,facts(c,List.of(order)));
                    if(checked.get("status").equals("REJECTED")){outcome.set("issue",json.valueToTree(checked.get("issue")));outcome.put("status","REJECTED");}
                    else if(!Objects.equals(checked.get("preview_hash"),ProductionService.text(order,"preview_hash",64)))throw new ProductionError(409,"analysis_stale","入库、直发或生产来源已变化，请保留填写并重新核对。");
                    else if(checked.get("status").equals("NO_CHANGE"))outcome.put("status","NO_CHANGE");
                    else{
                        String child=outcome.path("child_operation_token").asText();var body=json.createObjectNode();body.put("operation_token",child);body.put("expected_revision",order.path("expected_revision").asText());body.put("effective_date",ProductionService.text(input,"effective_date",10));body.put("reason",correctionReason(input,order));body.put("progress_intent","CORRECTION");body.set("_catalog",input.path("_catalog"));var lines=body.putArray("lines");for(var line:json.valueToTree(checked.get("lines"))){var l=lines.addObject();l.put("order_line_id",line.path("order_line_id").asText());l.put("produced_units",line.path("after_produced_units").asText());}
                        var saved=json.valueToTree(production.command(c,"orders",ProductionService.positive(order.get("order_id"),"订单"),"production-progress",child,body));outcome.put("status","APPLIED");outcome.put("revision",saved.path("revision").asText());outcome.set("lines",json.valueToTree(checked.get("lines")));
                    }
                    summary(current);production.complete(c,key,current);return current;
                });
            }catch(ProductionError e){if(e.status>=500)throw e;state=write.execute(tx->{var current=parent(c,key,input);var outcome=(ObjectNode)current.path("groups").get(position);if(outcome.path("status").asText().equals("NOT_PROCESSED")){outcome.put("status","REJECTED");outcome.set("issue",json.valueToTree(error(e)));}summary(current);production.complete(c,key,current);return current;});}
        }
        return state;
    }
}
