package com.clsen.dataweb.production;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

/** Uses the paired Python identity authority; Java remains the stock writer. */
final class StoreAccess {
    private final JdbcTemplate db;
    private final CatalogAuthority catalog;
    record Store(long id, Long reportScope) {}
    record Attribution(String state, Long storeId) {}

    StoreAccess(JdbcTemplate db, CatalogAuthority catalog) {
        this.db=db;
        this.catalog=catalog;
    }

    private String authority(String table) {
        return "`"+catalog.schema()+"`."+table;
    }

    String mixedOrderPredicate(ProductionContext c,String table){
        var store=current(c);if(store==null)return "1=1";
        return "("+table+".store_attribution='MIXED' AND EXISTS(SELECT 1 FROM production_order_line mixed_line JOIN production_order_store_demand mixed_demand ON mixed_demand.site_id=mixed_line.site_id AND mixed_demand.order_line_id=mixed_line.id WHERE mixed_line.site_id="+table+".site_id AND mixed_line.order_id="+table+".id AND mixed_line.is_active=TRUE AND mixed_demand.is_active=TRUE AND mixed_demand.store_id="+store.id()+"))";
    }

    String orderReadPredicate(ProductionContext c,String table){return "("+documentPredicate(c,table,false)+" OR "+mixedOrderPredicate(c,table)+" OR ("+table+".store_attribution='UNASSIGNED' AND EXISTS(SELECT 1 FROM production_warehouse factory_wh WHERE factory_wh.site_id="+table+".site_id AND factory_wh.id="+table+".receipt_warehouse_id AND factory_wh.type<>'FBA' AND factory_wh.store_use_mode='ALL')))";}

    void requireUnassignedOrderWarehouse(ProductionContext c,long warehouse) {
        requireWarehouse(c,warehouse);
        if(db.queryForObject("SELECT COUNT(*) FROM production_warehouse WHERE site_id=? AND id=? AND type<>'FBA' AND store_use_mode='ALL' AND status='ACTIVE'",Long.class,c.site(),warehouse)!=1)
            throw new ProductionError(422,"unassigned_order_warehouse_required","未归属加工须选择共用的国内入库仓库，不能使用店铺专仓或FBA仓。");
    }

    private String mixedFullPredicate(ProductionContext c,String table){
        return "NOT EXISTS(SELECT 1 FROM production_order_line whole_line JOIN production_order_store_demand whole_demand ON whole_demand.site_id=whole_line.site_id AND whole_demand.order_line_id=whole_line.id WHERE whole_line.site_id="+table+".site_id AND whole_line.order_id="+table+".id AND NOT EXISTS(SELECT 1 FROM "+authority("business_stores")+" whole_store JOIN "+authority("store_user_access")+" whole_access ON whole_access.site_id=whole_store.site_id AND whole_access.store_id=whole_store.id WHERE whole_store.site_id="+c.site()+" AND whole_store.id=whole_demand.store_id AND whole_store.status='active' AND whole_access.user_id="+c.actor()+" AND whole_access.enabled=1))";
    }

    void requireOrderRead(ProductionContext c,long order){
        if(current(c)==null)return;
        if(db.queryForObject("SELECT COUNT(*) FROM production_order o WHERE o.site_id=? AND o.id=? AND "+orderReadPredicate(c,"o"),Long.class,c.site(),order)!=1)throw new ProductionError(403,"order_store_forbidden","当前店铺无权读取该订单。");
    }

    private String mixedStockPredicate(ProductionContext c,String table){
        return "("+table+".store_attribution='MIXED' AND JSON_LENGTH("+table+".source_store_ids)>1 AND NOT EXISTS(SELECT 1 FROM JSON_TABLE("+table+".source_store_ids,'$[*]' COLUMNS(store_id BIGINT PATH '$')) receipt_stores WHERE NOT EXISTS(SELECT 1 FROM "+authority("business_stores")+" receipt_store JOIN "+authority("store_user_access")+" receipt_access ON receipt_access.site_id=receipt_store.site_id AND receipt_access.store_id=receipt_store.id WHERE receipt_store.site_id="+c.site()+" AND receipt_store.id=receipt_stores.store_id AND receipt_store.status='active' AND receipt_access.user_id="+c.actor()+" AND receipt_access.enabled=1)))";
    }

    private String sourceStoresPredicate(ProductionContext c,String table){
        return "("+table+".source_store_ids IS NOT NULL AND JSON_LENGTH("+table+".source_store_ids)>=1 AND NOT EXISTS(SELECT 1 FROM JSON_TABLE("+table+".source_store_ids,'$[*]' COLUMNS(store_id BIGINT PATH '$')) source_stores WHERE NOT EXISTS(SELECT 1 FROM "+authority("business_stores")+" source_store JOIN "+authority("store_user_access")+" source_access ON source_access.site_id=source_store.site_id AND source_access.store_id=source_store.id WHERE source_store.site_id="+c.site()+" AND source_store.id=source_stores.store_id AND source_store.status='active' AND source_access.user_id="+c.actor()+" AND source_access.enabled=1)))";
    }

    Store current(ProductionContext c) {
        if(!catalog.enabled()) {
            if(c.storeId()!=null)throw new ProductionError(403,"store_authority_unavailable","店铺权限来源尚未接入。");
            return null;
        }
        var activation=db.queryForList("SELECT enabled FROM "+authority("store_activation")+" WHERE site_id=? FOR SHARE",c.site());
        boolean configured=!activation.isEmpty()&&Boolean.parseBoolean(activation.getFirst().get("enabled").toString());
        if(!activation.isEmpty()&&activation.getFirst().get("enabled") instanceof Number n)configured=n.intValue()==1;
        if(!configured){if(c.storeId()==null)return null;throw new ProductionError(409,"store_setup_pending","店铺配置尚未启用。");}
        String liveRoles=c.roles().contains("admin")?"'admin'":c.roles().contains("data_manager")?"'data_manager'":"'admin','data_manager','viewer'";
        if(db.queryForObject("SELECT COUNT(*) FROM "+authority("users")+" store_actor WHERE store_actor.id=? AND store_actor.status='active' AND EXISTS(SELECT 1 FROM "+authority("user_roles")+" store_ur JOIN "+authority("roles")+" store_role ON store_role.id=store_ur.role_id WHERE store_ur.user_id=store_actor.id AND store_role.code IN ("+liveRoles+"))",Long.class,c.actor())!=1)
            throw new ProductionError(403,"store_actor_forbidden","当前账号已停用或没有业务读取角色。");
        String sql="SELECT s.id,r.report_source_scope_id,CASE WHEN d.store_id=s.id THEN 1 ELSE 0 END AS legacy_default FROM "+authority("business_stores")+" s JOIN "+authority("store_user_access")+" a ON a.site_id=s.site_id AND a.store_id=s.id LEFT JOIN "+authority("store_report_scopes")+" r ON r.site_id=s.site_id AND r.store_id=s.id LEFT JOIN "+authority("store_legacy_defaults")+" d ON d.site_id=s.site_id WHERE s.site_id=? AND a.user_id=? AND a.enabled=1 AND s.status='active'";
        var args=new ArrayList<Object>(List.of(c.site(),c.actor()));
        if(c.storeId()!=null){sql+=" AND s.id=?";args.add(c.storeId());}
        var found=db.queryForList(sql,args.toArray());
        if(c.storeId()==null&&found.size()>1){
            var defaults=found.stream().filter(r->((Number)r.get("legacy_default")).intValue()==1).toList();
            if(defaults.size()!=1)throw new ProductionError(409,"store_selection_required","请明确选择本次使用的店铺。");
            found=defaults;
        }
        if(found.isEmpty())throw new ProductionError(403,"store_forbidden","当前账号无权使用该店铺，或店铺已停用。");
        if(found.size()!=1)throw new ProductionError(409,"store_selection_required","请明确选择本次使用的店铺。");
        var row=found.getFirst();
        return new Store(((Number)row.get("id")).longValue(),row.get("report_source_scope_id")==null?null:((Number)row.get("report_source_scope_id")).longValue());
    }

    String warehousePredicate(ProductionContext c, String warehouseExpression) {
        Store store=current(c);
        if(store==null)return "1=1";
        String scope=store.reportScope()==null?"FALSE":"store_fba.report_source_scope_id="+store.reportScope();
        String bound=store.reportScope()==null?"FALSE":"store_wh.fba_report_source_scope_id="+store.reportScope();
        String fba="store_fba.site_id="+c.site()+" AND store_fba.warehouse_id="+warehouseExpression;
        String warehouse="store_wh.site_id="+c.site()+" AND store_wh.id="+warehouseExpression;
        return "EXISTS(SELECT 1 FROM production_warehouse store_wh WHERE "+warehouse+" AND ((store_wh.type<>'FBA' AND (store_wh.store_use_mode='ALL' OR EXISTS(SELECT 1 FROM warehouse_store_members store_member WHERE store_member.site_id=store_wh.site_id AND store_member.warehouse_id=store_wh.id AND store_member.store_id="+store.id()+"))) OR (store_wh.type='FBA' AND "+bound+" AND NOT EXISTS(SELECT 1 FROM fba_scope store_fba WHERE "+fba+" AND NOT ("+scope+")))))";
    }

    void requireShipment(ProductionContext c,long shipment) {
        if(current(c)==null)return;
        var rows=db.queryForList("SELECT store_id,store_attribution FROM production_shipment WHERE site_id=? AND id=?",c.site(),shipment);
        if(rows.isEmpty())throw new ProductionError(404,"shipment_not_found","当前站点没有此出货批次。");
        requireDocument(c,rows.getFirst(),false);
    }

    void requireDestinationBinding(ProductionContext c,long binding) {
        if(current(c)==null)return;
        var rows=db.queryForList("SELECT b.shipment_id,s.destination_id FROM destination_shipment_binding b JOIN production_shipment s ON s.site_id=b.site_id AND s.id=b.shipment_id WHERE b.site_id=? AND b.id=?",c.site(),binding);
        if(rows.isEmpty())throw new ProductionError(404,"binding_not_found","箱来源不存在。");
        requireShipment(c,((Number)rows.getFirst().get("shipment_id")).longValue());
        if(rows.getFirst().get("destination_id")!=null)requireWarehouse(c,((Number)rows.getFirst().get("destination_id")).longValue());
    }

    void requireOrder(ProductionContext c,long order) {
        if(current(c)==null)return;
        var rows=db.queryForList("SELECT store_id,store_attribution FROM production_order WHERE site_id=? AND id=?",c.site(),order);
        if(rows.isEmpty())throw new ProductionError(404,"order_not_found","当前站点没有此订单。");
        requireDocument(c,rows.getFirst(),false);
    }

    void requireFbaReference(ProductionContext c,long reference) {
        if(current(c)==null)return;
        var rows=db.queryForList("SELECT s.report_source_scope_id,s.warehouse_id,r.shipment_id FROM fba_reference r JOIN fba_scope s ON s.site_id=r.site_id AND s.id=r.scope_id WHERE r.site_id=? AND r.id=?",c.site(),reference);
        if(rows.isEmpty())throw new ProductionError(404,"fba_reference_not_found","货件引用不存在。");
        var row=rows.getFirst();
        requireReportScope(c,((Number)row.get("report_source_scope_id")).longValue());
        requireWarehouse(c,((Number)row.get("warehouse_id")).longValue());
        if(row.get("shipment_id")!=null)requireShipment(c,((Number)row.get("shipment_id")).longValue());
    }

    void requireReportScope(ProductionContext c,long reportScope) {
        Store store=current(c);
        if(store!=null && !Objects.equals(store.reportScope(),reportScope))
            throw new ProductionError(403,"fba_store_forbidden","该FBA范围不属于当前有权店铺的报表来源。");
    }

    void requireNewFbaWarehouse(ProductionContext c,long warehouse,long reportScope) {
        requireReportScope(c,reportScope);
        requireWarehouse(c,warehouse);
        if(db.queryForObject("SELECT COUNT(*) FROM fba_scope WHERE site_id=? AND warehouse_id=? AND report_source_scope_id<>?",Long.class,c.site(),warehouse,reportScope)>0)
            throw new ProductionError(409,"fba_warehouse_store_conflict","不同卖家须使用独立FBA逻辑仓，不能通过更换货主共享同一FBA仓。");
    }

    Attribution newDocument(ProductionContext c,JsonNode input,boolean allowUnassigned) {
        Store store=current(c);
        if(store==null)return new Attribution("LEGACY_UNKNOWN",null);
        String selected=ProductionService.text(input,"store_attribution",24);
        if(!allowUnassigned&&selected.isEmpty())selected="BOUND";
        if(selected.equals("UNASSIGNED")&&allowUnassigned){
            if(input.hasNonNull("store_id"))throw new ProductionError(422,"store_attribution_invalid","无店铺货物不能同时绑定店铺。");
            return new Attribution("UNASSIGNED",null);
        }
        if(!selected.equals("BOUND"))throw new ProductionError(422,"store_attribution_required","请明确选择店铺货物或无店铺货物。");
        if(input.hasNonNull("store_id")&&ProductionService.positive(input.get("store_id"),"店铺")!=store.id())
            throw new ProductionError(403,"document_store_forbidden","单据店铺与当前有权店铺不一致。");
        return new Attribution("BOUND",store.id());
    }

    String documentPredicate(ProductionContext c,String table,boolean allowUnassigned) {
        Store store=current(c);
        if(store==null)return "1=1";
        return "(("+table+".store_attribution='BOUND' AND "+table+".store_id="+store.id()+")"
            +" OR "+(allowUnassigned?mixedStockPredicate(c,table):"("+mixedOrderPredicate(c,table)+" AND "+mixedFullPredicate(c,table)+")")
            +(allowUnassigned?" OR "+table+".store_attribution='UNASSIGNED'":"")
            +" OR ("+table+".store_attribution='LEGACY_UNKNOWN' AND EXISTS(SELECT 1 FROM "+authority("store_legacy_defaults")+" store_legacy WHERE store_legacy.site_id="+c.site()+" AND store_legacy.store_id="+store.id()+")))";
    }

    String stockPredicate(ProductionContext c,String table) {
        if(current(c)==null)return "1=1";
        String own=warehousePredicate(c,table+".warehouse_id");
        return own+switch(table){
            case "inventory_document" -> " AND "+documentPredicate(c,table,true);
            case "inventory_loan" -> " AND EXISTS(SELECT 1 FROM inventory_document store_doc WHERE store_doc.site_id="+table+".site_id AND store_doc.id="+table+".document_id AND "+documentPredicate(c,"store_doc",true)+")";
            case "inventory_plan" -> " AND ("+table+".loan_id IS NULL OR EXISTS(SELECT 1 FROM inventory_loan store_loan JOIN inventory_document store_doc ON store_doc.site_id=store_loan.site_id AND store_doc.id=store_loan.document_id WHERE store_loan.site_id="+table+".site_id AND store_loan.id="+table+".loan_id AND "+documentPredicate(c,"store_doc",true)+"))";
            case "inventory_reservation" -> " AND EXISTS(SELECT 1 FROM production_order_line store_line JOIN production_order store_order ON store_order.site_id=store_line.site_id AND store_order.id=store_line.order_id WHERE store_line.site_id="+table+".site_id AND store_line.id="+table+".order_line_id AND "+documentPredicate(c,"store_order",false)+")";
            case "inventory_hold" -> "";
            default -> throw new IllegalArgumentException("Unsupported stock resource");
        };
    }

    String stockHistoryPredicate(ProductionContext c,String revision) {
        if(current(c)==null)return "1=1";
        var kinds=new ArrayList<String>();
        for(var item:Map.of("stock","inventory_document","loan","inventory_loan","plan","inventory_plan","reservation","inventory_reservation","hold","inventory_hold").entrySet()){
            String table=item.getValue();
            kinds.add("("+revision+".document_kind='"+item.getKey()+"' AND EXISTS(SELECT 1 FROM "+table+" WHERE "+table+".site_id="+revision+".site_id AND "+table+".id="+revision+".document_id AND "+stockPredicate(c,table)+"))");
        }
        kinds.add("("+revision+".document_kind IN ('opening','identity') AND "+warehousePredicate(c,revision+".document_id")+")");
        kinds.add("("+revision+".document_kind='destination' AND EXISTS(SELECT 1 FROM "+"destination_receipt store_receipt JOIN production_shipment store_shipment ON store_shipment.site_id=store_receipt.site_id AND store_shipment.id=store_receipt.shipment_id WHERE store_receipt.site_id="+revision+".site_id AND store_receipt.id="+revision+".document_id AND "+documentPredicate(c,"store_shipment",false)+" AND "+warehousePredicate(c,"store_receipt.warehouse_id")+"))");
        kinds.add("("+revision+".document_kind='destsettlement' AND EXISTS(SELECT 1 FROM destination_receipt_settlement store_settlement JOIN destination_shipment_binding store_binding ON store_binding.site_id=store_settlement.site_id AND store_binding.id=store_settlement.binding_id JOIN production_shipment store_shipment ON store_shipment.site_id=store_binding.site_id AND store_shipment.id=store_binding.shipment_id WHERE store_settlement.site_id="+revision+".site_id AND store_settlement.id="+revision+".document_id AND "+documentPredicate(c,"store_shipment",false)+" AND "+warehousePredicate(c,"store_shipment.destination_id")+"))");
        return "("+String.join(" OR ",kinds)+")";
    }

    Map<Long,Map<String,Object>> productOwners(ProductionContext c) {
        var result=new HashMap<Long,Map<String,Object>>();
        if(current(c)==null)return result;
        for(var row:db.queryForList("SELECT k.id AS sku_id,o.attribution,o.store_id,o.revision,s.display_name AS store_name FROM "+authority("product_skus")+" k LEFT JOIN "+authority("product_sku_ownership")+" o ON o.site_id=k.site_id AND o.sku_id=k.id LEFT JOIN "+authority("business_stores")+" s ON s.site_id=o.site_id AND s.id=o.store_id WHERE k.site_id=?",c.site()))result.put(Long.parseLong(row.get("sku_id").toString()),row);
        return result;
    }

    Set<String> styleIds(ProductionContext c,long store) {
        return new HashSet<>(db.queryForList("SELECT DISTINCT k.style_id FROM "+authority("product_sku_ownership")+" o JOIN "+authority("product_skus")+" k ON k.site_id=o.site_id AND k.id=o.sku_id WHERE o.site_id=? AND o.store_id=? AND o.attribution='BOUND'",String.class,c.site(),store));
    }

    void requireProduct(ProductionContext c,long sku,Long store,boolean unassigned) {
        if(current(c)==null)return;
        var owners=db.queryForList("SELECT o.attribution,o.store_id FROM "+authority("product_skus")+" k JOIN "+authority("product_sku_ownership")+" o ON o.site_id=k.site_id AND o.sku_id=k.id WHERE k.site_id=? AND k.id=? FOR SHARE",c.site(),sku);
        if(owners.isEmpty())throw new ProductionError(409,"product_ownership_pending","商品归属尚待核对，本次未保存。");
        var owner=owners.getFirst();
        if(unassigned){if(!"UNASSIGNED".equals(owner.get("attribution")))throw new ProductionError(403,"product_store_forbidden","无店铺单据只能使用明确无店铺的SKU。");return;}
        if(!"BOUND".equals(owner.get("attribution"))||store!=null&&!store.toString().equals(Objects.toString(owner.get("store_id"),"")))throw new ProductionError(403,"product_store_forbidden","SKU不属于该行店铺，不能跨店使用。");
        long identity=Long.parseLong(owner.get("store_id").toString());
        current(new ProductionContext(c.site(),c.actor(),c.roles(),c.actorName(),identity));
    }

    long productOwnershipRevision(ProductionContext c,long sku) {
        return db.queryForObject("SELECT revision FROM "+authority("product_sku_ownership")+" WHERE site_id=? AND sku_id=? FOR SHARE",Long.class,c.site(),sku);
    }

    void requireFbaDestination(ProductionContext c,long warehouse,long owner) {
        long mismatch=db.queryForObject("SELECT COUNT(*) FROM production_warehouse w WHERE w.site_id=? AND w.id=? AND w.type='FBA' AND EXISTS(SELECT 1 FROM fba_scope s WHERE s.site_id=w.site_id AND s.warehouse_id=w.id) AND NOT EXISTS(SELECT 1 FROM fba_scope s WHERE s.site_id=w.site_id AND s.warehouse_id=w.id AND s.owner_id=?)",Long.class,c.site(),warehouse,owner);
        if(mismatch>0)throw new ProductionError(409,"destination_inventory_scope_conflict","目的FBA库存范围与本批来源不一致，请核对目的仓设置后再确认；本次未扣库存。");
    }

    Long selectedStoreId(ProductionContext c){var store=current(c);return store==null?null:store.id();}

    void requireCommandStore(ProductionContext c,Object originalStore) {
        var store=current(c);
        if(store==null)return;
        if(originalStore!=null&&Long.toString(store.id()).equals(originalStore.toString()))return;
        if(originalStore==null&&db.queryForObject("SELECT COUNT(*) FROM "+authority("store_legacy_defaults")+" WHERE site_id=? AND store_id=?",Long.class,c.site(),store.id())==1)return;
        throw new ProductionError(403,"command_store_forbidden","原操作不属于当前店铺或明确保留的历史范围，请回到原店铺核对。");
    }

    void requireFbaScope(ProductionContext c,long scope) {
        if(current(c)==null)return;
        var rows=db.queryForList("SELECT report_source_scope_id,warehouse_id FROM fba_scope WHERE site_id=? AND id=?",c.site(),scope);
        if(rows.isEmpty())throw new ProductionError(404,"fba_scope_not_found","FBA库存范围不存在。");
        requireReportScope(c,((Number)rows.getFirst().get("report_source_scope_id")).longValue());
        requireWarehouse(c,((Number)rows.getFirst().get("warehouse_id")).longValue());
    }

    void requireFbaBatch(ProductionContext c,long batch) {
        if(current(c)==null)return;
        var rows=db.queryForList("SELECT scope_id FROM fba_receipt_batch WHERE site_id=? AND id=?",c.site(),batch);
        if(rows.isEmpty())throw new ProductionError(404,"fba_batch_not_found","FBA原件批次不存在。");
        requireFbaScope(c,((Number)rows.getFirst().get("scope_id")).longValue());
    }

    String sourcePredicate(ProductionContext c,String table) {
        Store store=current(c);
        if(store==null)return "1=1";
        return "("+table+".store_id="+store.id()+" OR ("+table+".document_kind='orders' AND EXISTS(SELECT 1 FROM production_order source_order WHERE source_order.site_id="+table+".site_id AND source_order.id="+table+".document_id AND (source_order.store_attribution='UNASSIGNED' OR (source_order.store_attribution='BOUND' AND source_order.store_id="+store.id()+" AND EXISTS(SELECT 1 FROM production_revision assignment WHERE assignment.site_id=source_order.site_id AND assignment.document_kind='orders' AND assignment.document_id=source_order.id AND assignment.operation_kind='ASSIGN_STORE'))) AND "+orderReadPredicate(c,"source_order")+")) OR "+sourceStoresPredicate(c,table)+" OR ("+table+".store_id IS NULL AND "+table+".source_store_ids IS NULL AND EXISTS(SELECT 1 FROM "+authority("store_legacy_defaults")+" source_legacy WHERE source_legacy.site_id="+c.site()+" AND source_legacy.store_id="+store.id()+")))";
    }

    void requireDocument(ProductionContext c,Map<String,Object> document,boolean allowUnassigned) {
        Store store=current(c);
        if(store==null)return;
        String state=Objects.toString(document.get("store_attribution"),"LEGACY_UNKNOWN");
        if(state.equals("MIXED")){
            if(document.get("source_store_ids")!=null){
                var values=new tools.jackson.databind.ObjectMapper().readTree(document.get("source_store_ids").toString());
                var required=new ArrayList<Long>();for(var value:values)required.add(value.asLong());
                new OrderStores(db,this,new tools.jackson.databind.ObjectMapper()).requireAll(c,required,document.get("warehouse_id")==null?null:Long.parseLong(document.get("warehouse_id").toString()));return;
            }
            Object id=document.getOrDefault("order_id",document.get("id"));
            if(id!=null){requireOrderRead(c,Long.parseLong(id.toString()));new OrderStores(db,this,new tools.jackson.databind.ObjectMapper()).requireFull(c,Long.parseLong(id.toString()));return;}
            throw new ProductionError(403,"order_store_forbidden","当前店铺没有该混合订单的有效需求。");
        }
        if(state.equals("BOUND")&&Objects.toString(document.get("store_id"),"").equals(Long.toString(store.id())))return;
        if(state.equals("UNASSIGNED")&&allowUnassigned)return;
        // This grants only the explicitly retained legacy access path. It does
        // not relabel unknown domestic history as belonging to that store.
        if(state.equals("LEGACY_UNKNOWN")&&db.queryForObject("SELECT COUNT(*) FROM "+authority("store_legacy_defaults")+" WHERE site_id=? AND store_id=?",Long.class,c.site(),store.id())==1)return;
        throw new ProductionError(403,"document_store_forbidden","该单据不属于当前店铺或明确保留的历史访问范围。");
    }

    void requireDocument(ProductionContext c,JsonNode document,boolean allowUnassigned) {
        var fields=new HashMap<String,Object>();
        if(document.hasNonNull("store_id"))fields.put("store_id",document.path("store_id").asText());
        if(document.hasNonNull("store_attribution"))fields.put("store_attribution",document.path("store_attribution").asText());
        for(String key:List.of("id","order_id","warehouse_id","source_store_ids"))if(document.hasNonNull(key))fields.put(key,key.equals("source_store_ids")?document.path(key).toString():document.path(key).asText());
        requireDocument(c,fields,allowUnassigned);
    }

    void retainAttribution(Map<String,Object> original,JsonNode input) {
        for(String key:List.of("store_id","store_attribution"))if(input.has(key)){
            String supplied=input.path(key).isNull()?"":input.path(key).asText();
            if(!supplied.equals(Objects.toString(original.get(key),"")))
                throw new ProductionError(409,"document_store_immutable","原单据店铺标记保留；一般数量更正不能改变来源归属。");
        }
    }

    void requireWarehouse(ProductionContext c,long warehouse) {
        if(warehouse<1)throw new ProductionError(422,"warehouse_invalid","请选择有效仓库。");
        if(current(c)==null)return;
        String predicate=warehousePredicate(c,Long.toString(warehouse));
        if(db.queryForObject("SELECT COUNT(*) FROM (SELECT ? AS warehouse_id) chosen WHERE "+predicate,Long.class,warehouse)==0)
            throw new ProductionError(403,"warehouse_store_forbidden","当前账号和店铺无权使用该仓库；无店铺货物同样需要仓库权限。");
    }

    List<String> warehouseMembers(long site,long warehouse) {
        return db.queryForList("SELECT store_id FROM warehouse_store_members WHERE site_id=? AND warehouse_id=? ORDER BY store_id",Long.class,site,warehouse).stream().map(Object::toString).toList();
    }

    void saveWarehouseSettings(ProductionContext c,long warehouse,JsonNode input) {
        if(!input.has("store_use_mode")&&!input.has("store_ids"))return;
        if(!catalog.enabled())throw new ProductionError(409,"store_authority_unavailable","请先接入店铺权限来源。");
        String mode=ProductionService.text(input,"store_use_mode",16);
        if(!Set.of("ALL","SELECTED").contains(mode)||!input.path("store_ids").isArray())throw new ProductionError(422,"warehouse_store_settings_invalid","请选择全部店铺或指定店铺，并提供明确的店铺清单。");
        var stores=new TreeSet<Long>();
        for(JsonNode value:input.path("store_ids")) {
            long store=ProductionService.positive(value,"可用店铺");
            if(!stores.add(store))throw new ProductionError(422,"duplicate_store","可用店铺不能重复。");
            if(db.queryForObject("SELECT COUNT(*) FROM "+authority("business_stores")+" WHERE site_id=? AND id=?",Long.class,c.site(),store)!=1)
                throw new ProductionError(422,"store_not_found","所选店铺不存在或不属于当前站点。");
        }
        if(mode.equals("ALL")&&!stores.isEmpty())throw new ProductionError(422,"warehouse_store_settings_invalid","全部店铺模式不能同时保存指定店铺清单。");
        var existing=db.queryForList("SELECT store_use_mode FROM production_warehouse WHERE site_id=? AND id=? FOR UPDATE",c.site(),warehouse);
        if(existing.size()!=1)throw new ProductionError(404,"warehouse_not_found","仓库不存在。");
        var previous=new TreeSet<Long>();
        for(String store:warehouseMembers(c.site(),warehouse))previous.add(Long.parseLong(store));
        if(mode.equals(existing.getFirst().get("store_use_mode"))&&stores.equals(previous))return;
        if(!c.roles().contains("admin"))throw new ProductionError(403,"role_forbidden","只有管理员可以设置仓库可用店铺。");
        if(db.queryForObject("SELECT COUNT(*) FROM fba_scope WHERE site_id=? AND warehouse_id=?",Long.class,c.site(),warehouse)>0)
            throw new ProductionError(409,"fba_store_scope_fixed","FBA仓沿卖家来源范围独立管理，不能设置为共享国内仓。");
        db.update("UPDATE production_warehouse SET store_use_mode=? WHERE site_id=? AND id=?",mode,c.site(),warehouse);
        db.update("DELETE FROM warehouse_store_members WHERE site_id=? AND warehouse_id=?",c.site(),warehouse);
        for(long store:stores)db.update("INSERT INTO warehouse_store_members(site_id,warehouse_id,store_id) VALUES(?,?,?)",c.site(),warehouse,store);
    }
    Object setupPreview(ProductionContext c){
        if(!c.roles().contains("admin"))throw new ProductionError(403,"role_forbidden","仅管理员可核对首次店铺配置。");
        if(!catalog.enabled())throw new ProductionError(409,"store_authority_unavailable","商品权限来源尚未接入。");
        String schema="`"+catalog.schema()+"`.";
        var blockers=new ArrayList<String>();
        var scopes=db.queryForList("SELECT f.id,f.warehouse_id,f.report_source_scope_id,w.fba_report_source_scope_id,w.type,w.store_use_mode FROM fba_scope f JOIN production_warehouse w ON w.site_id=f.site_id AND w.id=f.warehouse_id WHERE f.site_id=? ORDER BY f.id",c.site());
        for(var scope:scopes){
            long source=Long.parseLong(scope.get("report_source_scope_id").toString());
            var bound=db.queryForList("SELECT b.store_id FROM "+schema+"store_report_scopes b JOIN "+schema+"business_stores s ON s.site_id=b.site_id AND s.id=b.store_id WHERE b.site_id=? AND b.report_source_scope_id=? AND s.status='active'",c.site(),source);
            if(bound.size()!=1)blockers.add("FBA范围 "+scope.get("id")+" 尚未绑定有效店铺来源。");
            if(!Objects.equals(scope.get("fba_report_source_scope_id"),scope.get("report_source_scope_id")))blockers.add("FBA仓绑定与现有接收范围不一致。");
            if(!"FBA".equals(scope.get("type")))blockers.add("FBA范围仓库类型不正确。");
        }
        var warehouses=db.queryForList("SELECT id,type,store_use_mode,revision FROM production_warehouse WHERE site_id=? ORDER BY id",c.site());
        var members=db.queryForList("SELECT warehouse_id,store_id FROM warehouse_store_members WHERE site_id=? ORDER BY warehouse_id,store_id",c.site());
        var legacy=db.queryForList("SELECT store_id FROM "+schema+"store_legacy_defaults WHERE site_id=?",c.site());
        // Preserve explicit selected-warehouse access for every store with
        // existing business; ALL remains the normal shared-domestic setting.
        for(var warehouse:warehouses)if(!"FBA".equals(warehouse.get("type"))&&"SELECTED".equals(warehouse.get("store_use_mode"))){
            if(!legacy.isEmpty()&&members.stream().noneMatch(m->m.get("warehouse_id").toString().equals(warehouse.get("id").toString())&&m.get("store_id").toString().equals(legacy.getFirst().get("store_id").toString())))blockers.add("国内仓 "+warehouse.get("id")+" 尚未保留原业务默认店铺的访问。");
            if(members.stream().noneMatch(m->m.get("warehouse_id").toString().equals(warehouse.get("id").toString())))blockers.add("国内仓 "+warehouse.get("id")+" 未选择可用店铺。");
        }
        return Map.of("blockers",blockers,"fba_scopes",scopes,"warehouses",warehouses,"members",members);
    }

}
