package com.clsen.dataweb.production;

import java.math.BigInteger;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Different stores use different SKU lines in one physical factory order. */
final class OrderStores {
    private final JdbcTemplate db;
    private final StoreAccess access;
    private final ObjectMapper json;
    OrderStores(JdbcTemplate db,StoreAccess access,ObjectMapper json){this.db=db;this.access=access;this.json=json;}
    private static long n(Object value){return Long.parseLong(value.toString());}
    private ProductionContext at(ProductionContext c,long store){return new ProductionContext(c.site(),c.actor(),c.roles(),c.actorName(),store);}
    private ProductionError invalid(String code,String message){return new ProductionError(422,code,message);}

    List<Long> stores(long site,long order){
        return db.queryForList("SELECT DISTINCT d.store_id FROM production_order_store_demand d JOIN production_order_line l ON l.site_id=d.site_id AND l.id=d.order_line_id WHERE l.site_id=? AND l.order_id=? ORDER BY d.store_id",Long.class,site,order);
    }

    void requireAll(ProductionContext c,Collection<Long> stores,Long warehouse){
        if(stores.isEmpty())throw new ProductionError(409,"order_store_demands_required","混合订单尚无有效店铺需求，请核对原订单。");
        for(long store:stores){var selected=at(c,store);access.current(selected);if(warehouse!=null)access.requireWarehouse(selected,warehouse);}
    }

    void requireFull(ProductionContext c,long order){
        var rows=db.queryForList("SELECT store_attribution,receipt_warehouse_id FROM production_order WHERE site_id=? AND id=?",c.site(),order);
        if(rows.isEmpty())throw new ProductionError(404,"order_not_found","订单不存在。");
        var row=rows.getFirst();
        if("MIXED".equals(row.get("store_attribution")))requireAll(c,stores(c.site(),order),row.get("receipt_warehouse_id")==null?null:n(row.get("receipt_warehouse_id")));
        else {var original=db.queryForMap("SELECT * FROM production_order WHERE site_id=? AND id=?",c.site(),order);boolean unassigned="UNASSIGNED".equals(original.get("store_attribution"));access.requireDocument(c,original,unassigned);if(unassigned)access.requireUnassignedOrderWarehouse(c,n(original.get("receipt_warehouse_id")));}
    }

    Set<Long> requestedStores(ProductionContext c,JsonNode body){
        var selected=access.current(c);var result=new TreeSet<Long>();
        if(selected==null)return result;
        if("UNASSIGNED".equals(body.path("store_attribution").asText())){
            access.newDocument(c,body,true);
            ProductionService.positive(body.get("factory_id"),"生产工厂");
            if(body.hasNonNull("destination_id")||!body.path("destination").asText().isBlank())throw invalid("unassigned_order_destination","未归属加工暂不指定店铺发货目的地，归店后再办理出货。");
            access.requireUnassignedOrderWarehouse(c,ProductionService.positive(body.get("receipt_warehouse_id"),"计划入库仓库"));
            for(var line:body.path("lines")){
                if(line.has("store_demands")&&!line.path("store_demands").isEmpty())throw invalid("unassigned_order_demands","未归属加工不能填写店铺需求。");
                access.requireProduct(c,ProductionService.positive(line.get("sku_id"),"SKU"),null,true);
            }
            return result;
        }
        for(var line:body.path("lines"))if(line.has("store_demands")){
            if(!line.path("store_demands").isArray())throw invalid("order_store_demands_invalid","店铺需求必须是明确的明细集合。");
            for(var demand:line.path("store_demands"))result.add(ProductionService.positive(demand.get("store_id"),"需求店铺"));
        }else result.add(selected.id());
        if(!result.isEmpty()&&!result.contains(selected.id()))throw new ProductionError(403,"order_store_context_conflict","订单须包含当前店铺，请切换至实际下单店铺。");
        for(long store:result)access.current(at(c,store));
        return result;
    }

    StoreAccess.Attribution attribution(ProductionContext c,JsonNode body){
        var stores=requestedStores(c,body);
        if("UNASSIGNED".equals(body.path("store_attribution").asText()))return access.newDocument(c,body,true);
        if(stores.isEmpty())return access.newDocument(c,body,false);
        boolean mixed=stores.size()>1||"MIXED".equals(body.path("store_attribution").asText());
        if(mixed)return new StoreAccess.Attribution("MIXED",null);
        return access.newDocument(c,body,false);
    }

    void save(ProductionContext c,long order,JsonNode body,boolean confirmed){
        var current=access.current(c);if(current==null)return;
        var involved=requestedStores(c,body);
        if("UNASSIGNED".equals(body.path("store_attribution").asText())){
            if(!"UNASSIGNED".equals(db.queryForObject("SELECT store_attribution FROM production_order WHERE site_id=? AND id=?",String.class,c.site(),order)))throw invalid("document_store_immutable","不能通过数量更正把店铺订单改为未归属加工。");
            if(db.queryForObject("SELECT COUNT(*) FROM production_order_store_demand d JOIN production_order_line l ON l.site_id=d.site_id AND l.id=d.order_line_id WHERE l.site_id=? AND l.order_id=?",Long.class,c.site(),order)!=0)throw invalid("unassigned_order_demands","原单已有店铺需求，不能改为未归属加工。");
            return;
        }
        if(involved.isEmpty())throw invalid("order_store_demands_required","请至少明确一个店铺需求。");
        Long warehouse=body.hasNonNull("receipt_warehouse_id")?ProductionService.positive(body.get("receipt_warehouse_id"),"收货仓"):db.queryForObject("SELECT receipt_warehouse_id FROM production_order WHERE site_id=? AND id=?",Long.class,c.site(),order);
        requireAll(c,involved,warehouse);
        String state=Objects.toString(db.queryForObject("SELECT store_attribution FROM production_order WHERE site_id=? AND id=?",String.class,c.site(),order),"");
        boolean mixed=state.equals("MIXED");
        if(!mixed&&involved.size()!=1)throw invalid("order_store_mode_required","多店需求须明确选择同单多店模式。");
        for(var line:body.path("lines")){
            long sku=ProductionService.positive(line.get("sku_id"),"SKU");
            long parent=db.queryForObject("SELECT id FROM production_order_line WHERE site_id=? AND order_id=? AND sku_id=? AND is_active=TRUE",Long.class,c.site(),order,sku);
            var supplied=new ArrayList<JsonNode>();
            if(line.has("store_demands"))for(var demand:line.path("store_demands"))supplied.add(demand);
            else if(!mixed){var demand=json.createObjectNode();demand.put("store_id",Long.toString(current.id()));demand.put("expected_units",line.path("expected_units").asText());if(body.hasNonNull("destination_id"))demand.set("destination_id",body.get("destination_id"));supplied.add(demand);}
            else if(confirmed)throw invalid("order_store_demands_required","混合订单每个SKU须明确店铺需求。");
            if(supplied.size()!=1)throw invalid("exclusive_sku_store_required","每个SKU行只能归属一家店铺；不同店铺请使用各自SKU分行。");
            access.requireProduct(c,sku,ProductionService.positive(supplied.getFirst().get("store_id"),"商品店铺"),false);
            var seen=new HashSet<Long>();BigInteger total=BigInteger.ZERO;
            for(var demand:supplied){
                long store=ProductionService.positive(demand.get("store_id"),"需求店铺");
                if(!seen.add(store))throw invalid("duplicate_store_demand","同一SKU的同一家店铺不能重复。");
                long units=ProductionService.positive(demand.get("expected_units"),"店铺需求数量");total=total.add(BigInteger.valueOf(units));
                Long destination=demand.hasNonNull("destination_id")?ProductionService.positive(demand.get("destination_id"),"店铺目的仓"):null;
                if(destination!=null)access.requireWarehouse(at(c,store),destination);
                var old=db.queryForList("SELECT id,expected_units,tracking_state FROM production_order_store_demand WHERE site_id=? AND order_line_id=? AND store_id=?",c.site(),parent,store);
                if(!old.isEmpty()){
                    long identity=n(old.getFirst().get("id"));
                    if("CLOSED".equals(old.getFirst().get("tracking_state"))&&n(old.getFirst().get("expected_units"))!=units)throw new ProductionError(409,"store_demand_closed","请先恢复该店需求跟进，再修改数量。");
                    if(db.queryForObject("SELECT COUNT(*) FROM production_shipment_allocation WHERE site_id=? AND store_demand_id=? AND is_active=TRUE",Long.class,c.site(),identity)>0&&db.queryForObject("SELECT COUNT(*) FROM production_order_store_demand WHERE site_id=? AND id=? AND NOT(destination_id <=> ?)",Long.class,c.site(),identity,destination)>0)
                        throw new ProductionError(409,"store_demand_destination_in_use","该店需求已有出货引用，请先核对下游，不能直接改变目的仓。");
                    db.update("UPDATE production_order_store_demand SET expected_units=?,destination_id=?,is_active=TRUE WHERE site_id=? AND id=?",units,destination,c.site(),identity);
                }else db.update("INSERT INTO production_order_store_demand(site_id,order_line_id,store_id,expected_units,destination_id) VALUES(?,?,?,?,?)",c.site(),parent,store,units,destination);
            }
            db.update("UPDATE production_shipment_allocation a JOIN production_shipment_source_line x ON x.site_id=a.site_id AND x.id=a.source_line_id JOIN production_shipment h ON h.site_id=x.site_id AND h.id=x.shipment_id JOIN production_order_store_demand d ON d.site_id=a.site_id AND d.order_line_id=a.order_line_id AND d.store_id=h.store_id SET a.store_demand_id=d.id WHERE a.site_id=? AND a.order_line_id=? AND a.store_demand_id IS NULL AND h.store_attribution='BOUND'",c.site(),parent);
            BigInteger expected=new BigInteger(line.path("expected_units").asText());
            if(total.compareTo(expected)>0||(confirmed&&!total.equals(expected)))throw invalid("order_store_quantity_mismatch","分店需求合计须与该SKU订单数量一致；未分配部分只能保留草稿。");
            for(var old:db.queryForList("SELECT id,store_id FROM production_order_store_demand WHERE site_id=? AND order_line_id=? AND is_active=TRUE",c.site(),parent))if(!seen.contains(n(old.get("store_id")))){
                if(db.queryForObject("SELECT COUNT(*) FROM production_shipment_allocation WHERE site_id=? AND store_demand_id=?",Long.class,c.site(),old.get("id"))>0)throw new ProductionError(409,"store_demand_in_use","店铺需求已有出货引用，须保留原明细并按原关闭流程处理。");
                db.update("UPDATE production_order_store_demand SET is_active=FALSE WHERE site_id=? AND id=?",c.site(),old.get("id"));
            }
        }
    }

    void bindLegacyAllocations(ProductionContext c,long order,Long originalStore){
        if(originalStore!=null)db.update("UPDATE production_shipment_allocation a JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id JOIN production_order_store_demand d ON d.site_id=l.site_id AND d.order_line_id=l.id AND d.store_id=? SET a.store_demand_id=d.id WHERE l.site_id=? AND l.order_id=? AND a.store_demand_id IS NULL",originalStore,c.site(),order);
        if("MIXED".equals(db.queryForObject("SELECT store_attribution FROM production_order WHERE site_id=? AND id=?",String.class,c.site(),order))&&db.queryForObject("SELECT COUNT(*) FROM production_shipment_allocation a JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id WHERE l.site_id=? AND l.order_id=? AND a.store_demand_id IS NULL",Long.class,c.site(),order)>0)throw new ProductionError(409,"historical_demand_review_required","旧出货尚无可证明的店铺需求关联，请先核对；不能猜分到新店铺。");
    }

    List<Map<String,Object>> demands(ProductionContext c,long line){
        var rows=db.queryForList("""
            SELECT d.*,COALESCE(a.shipped_units,0) AS actual_units
            FROM production_order_store_demand d LEFT JOIN (
             SELECT a.store_demand_id,SUM(a.units) shipped_units
             FROM production_shipment_allocation a
             JOIN production_shipment_source_line x ON x.site_id=a.site_id AND x.id=a.source_line_id
             JOIN production_shipment s ON s.site_id=x.site_id AND s.id=x.shipment_id
             WHERE a.site_id=? AND a.is_active=TRUE AND x.is_active=TRUE AND s.status='CONFIRMED'
             GROUP BY a.store_demand_id
            ) a ON a.store_demand_id=d.id
            WHERE d.site_id=? AND d.order_line_id=? AND d.is_active=TRUE ORDER BY d.store_id
            """,c.site(),c.site(),line);
        return rows.stream().map(DestinationReceiptStore::normalized).toList();
    }

    Long allocation(ProductionContext c,long line,JsonNode input){
        var current=access.current(c);if(current==null)return null;
        var order=db.queryForMap("SELECT o.id,o.store_attribution FROM production_order o JOIN production_order_line l ON l.site_id=o.site_id AND l.order_id=o.id WHERE l.site_id=? AND l.id=?",c.site(),line);
        if("UNASSIGNED".equals(order.get("store_attribution")))throw new ProductionError(409,"unassigned_order_dispatch_forbidden","未归属加工须先确认商品及订单店铺，不能直接关联店铺出货。");
        var choices=db.queryForList("SELECT id FROM production_order_store_demand WHERE site_id=? AND order_line_id=? AND store_id=? AND is_active=TRUE AND tracking_state='OPEN'",Long.class,c.site(),line,current.id());
        if(choices.isEmpty()){
            if("MIXED".equals(order.get("store_attribution")))throw new ProductionError(403,"store_demand_forbidden","当前店铺没有该订单行的有效需求。");
            access.requireOrder(c,n(order.get("id")));return null;
        }
        long selected=choices.getFirst();
        if(input.hasNonNull("store_demand_id")&&ProductionService.positive(input.get("store_demand_id"),"店铺需求")!=selected)throw new ProductionError(403,"store_demand_forbidden","店铺需求与当前店铺或订单行不一致。");
        if("MIXED".equals(order.get("store_attribution"))&&!input.hasNonNull("store_demand_id"))throw invalid("store_demand_required","混合订单出货须明确关联本店需求。");
        return selected;
    }

    @SuppressWarnings("unchecked")
    void attach(ProductionContext c,Map<String,Object> document){
        if(access.current(c)==null)return;
        if("UNASSIGNED".equals(document.get("store_attribution"))){document.put("order_view","factory");document.put("can_manage_order",true);}
        for(var line:(List<Map<String,Object>>)document.getOrDefault("lines",List.of()))line.put("store_demands",demands(c,n(line.get("id"))));
        if("MIXED".equals(document.get("store_attribution"))){document.put("store_ids",stores(c.site(),n(document.get("id"))).stream().map(Object::toString).toList());document.put("order_view","factory");document.put("can_manage_order",true);}
    }

    @SuppressWarnings("unchecked")
    void project(ProductionContext c,Map<String,Object> document,boolean factory){
        if(!"MIXED".equals(document.get("store_attribution")))return;
        long order=n(document.get("id"));
        if(factory){requireFull(c,order);document.put("order_view","factory");document.put("can_manage_order",true);return;}
        long store=access.current(c).id();
        boolean fullAvailable=true;try{requireFull(c,order);}catch(ProductionError denied){if(denied.status!=403)throw denied;fullAvailable=false;}
        var visible=new ArrayList<Map<String,Object>>();
        for(var original:(List<Map<String,Object>>)document.getOrDefault("lines",List.of())){
            var own=demands(c,n(original.get("id"))).stream().filter(d->n(d.get("store_id"))==store).findFirst();if(own.isEmpty())continue;
            var line=new LinkedHashMap<>(original);var demand=own.get();
            line.put("expected_units",demand.get("expected_units"));line.put("actual_units",demand.get("actual_units"));line.put("closed_units",demand.get("closed_units"));line.put("tracking_state",demand.get("tracking_state"));
            line.put("store_demand_id",demand.get("id"));line.put("destination_id",demand.get("destination_id"));line.put("store_demands",List.of(demand));visible.add(line);
        }
        ProductionService.quantities(document,visible);
        var headers=Set.of("id","site_id","system_number","business_number","business_date","status","revision","factory_id","factory_name","receipt_warehouse_id","receipt_owner_id","store_attribution","created_at","updated_at","lines","expected_units","actual_units","difference_units","closed_units","pending_units","overage_units","tracking_state");
        document.keySet().removeIf(key->!headers.contains(key));
        for(var line:visible)for(String field:List.of("produced_units","planned_production_units","received_units","production_unreceived_units","production_plan_reason","production_direct_units","production_status"))line.put(field,null);
        for(String field:List.of("history","receipts","shipments","notes","store_ids","source_signature","source_content_hash","source_system","source_event_kind","external_event_id","source_batch","manual_source_note","source_digest","source_snapshot","production_completion_ready","production_completion_state","fulfillment_lines","route_groups","transport","production_plan_reason"))document.remove(field);
        document.put("received_units",null);document.put("destination_id",null);document.put("order_view","store");document.put("can_manage_order",false);document.put("shared_production",true);
        document.put("store_id",Long.toString(store));document.put("factory_view_available",fullAvailable);
        document.put("shipments",db.queryForList("SELECT DISTINCT s.id,s.system_number,s.business_number,s.business_date,s.status,s.revision FROM production_shipment s JOIN production_shipment_source_line x ON x.site_id=s.site_id AND x.shipment_id=s.id JOIN production_shipment_allocation a ON a.site_id=x.site_id AND a.source_line_id=x.id JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id WHERE l.site_id=? AND l.order_id=? AND x.is_active=TRUE AND a.is_active=TRUE AND "+access.documentPredicate(c,"s",false)+" ORDER BY s.id DESC",c.site(),order).stream().map(DestinationReceiptStore::normalized).toList());
    }

    void tracking(ProductionContext c,long order,JsonNode input,boolean close){
        requireFull(c,order);var selected=new HashSet<Long>();for(var value:input.path("store_demand_ids"))selected.add(ProductionService.positive(value,"店铺需求"));
        var lineIds=new HashSet<Long>();for(var value:input.path("line_ids"))lineIds.add(ProductionService.positive(value,"订单行"));
        int changed=0;
        for(var line:db.queryForList("SELECT id FROM production_order_line WHERE site_id=? AND order_id=? AND is_active=TRUE",c.site(),order)){
            long identity=n(line.get("id"));if(!lineIds.isEmpty()&&!lineIds.contains(identity))continue;
            for(var demand:demands(c,identity)){
                long id=n(demand.get("id"));if(!selected.isEmpty()&&!selected.contains(id))continue;
                if(Objects.equals(demand.get("tracking_state"),close?"CLOSED":"OPEN"))continue;
                long pending=Math.max(0,n(demand.get("expected_units"))-n(demand.get("actual_units")));
                db.update("UPDATE production_order_store_demand SET tracking_state=?,closed_units=? WHERE site_id=? AND id=?",close?"CLOSED":"OPEN",close?pending:0,c.site(),id);changed++;
            }
            var current=demands(c,identity);boolean closed=current.stream().allMatch(d->"CLOSED".equals(d.get("tracking_state")));
            BigInteger quantity=current.stream().map(d->new BigInteger(d.get("closed_units").toString())).reduce(BigInteger.ZERO,BigInteger::add);
            db.update("UPDATE production_order_line SET tracking_state=?,closed_units=?,closed_at="+(closed?"CURRENT_TIMESTAMP(6)":"NULL")+" WHERE site_id=? AND id=?",closed?"CLOSED":"OPEN",quantity.longValueExact(),c.site(),identity);
        }
        if(changed==0)throw new ProductionError(409,"tracking_unchanged","选定店铺需求跟进状态未改变，请重新读取。");
        db.update("UPDATE production_order SET revision=revision+1 WHERE site_id=? AND id=?",c.site(),order);
    }
}
