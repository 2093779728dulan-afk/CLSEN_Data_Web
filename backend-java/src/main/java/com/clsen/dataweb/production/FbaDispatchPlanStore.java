package com.clsen.dataweb.production;

import java.util.*;
import java.math.BigInteger;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

/** Outbound attribution only. Saving a plan never posts an inventory event. */
final class FbaDispatchPlanStore {
    private static final String CURRENT_PLAN="EXISTS(SELECT 1 FROM production_revision v WHERE v.site_id=r.site_id AND v.document_kind='fba_dispatch' AND v.document_id=r.id AND v.revision=p.revision AND JSON_UNQUOTE(JSON_EXTRACT(v.after_value,'$.expected_shipment_revision'))=CAST(r.shipment_revision AS CHAR))";
    private final JdbcTemplate db;
    private final StoreAccess access;
    FbaDispatchPlanStore(JdbcTemplate db){this(db,null);}
    FbaDispatchPlanStore(JdbcTemplate db,StoreAccess access){this.db=db;this.access=access;}
    private List<Map<String,Object>> rows(String sql,Object... args){return db.queryForList(sql,args).stream().map(DestinationReceiptStore::normalized).toList();}
    private long positive(String value){try{long n=Long.parseLong(value);if(n>0)return n;}catch(RuntimeException ignored){}throw new ProductionError(422,"invalid_dispatch_plan","请选择有效的出货、货件及商品来源。");}
    private long n(Object value){return Long.parseLong(value.toString());}
    private Map<String,Object> context(ProductionContext c,long shipment,boolean lock){
        if(access!=null)access.requireShipment(c,shipment);
        var found=rows("SELECT p.id,p.revision,p.destination_id,p.owner_id,f.id scope_id FROM production_shipment p JOIN fba_scope f ON f.site_id=p.site_id AND f.warehouse_id=p.destination_id AND f.owner_id=p.owner_id WHERE p.site_id=? AND p.id=? AND p.status='CONFIRMED'"+(lock?" FOR UPDATE":""),c.site(),shipment);
        if(found.size()!=1)throw new ProductionError(404,"fba_shipment_missing","请选择已确认的FBA出货。");
        return found.getFirst();
    }
    Object read(ProductionContext c,Map<String,String> q){
        long shipment=positive(q.get("shipment_id"));var ctx=context(c,shipment,false);
        if(q.containsKey("warehouse_id")&&n(ctx.get("destination_id"))!=positive(q.get("warehouse_id"))||q.containsKey("owner_id")&&n(ctx.get("owner_id"))!=positive(q.get("owner_id")))throw new ProductionError(409,"fba_scope_conflict","出货与当前仓库或货主不一致。");
        var bindings=rows("SELECT b.id,b.sku_id,b.carton_id,b.units,x.sku_label,COALESCE(NULLIF(o.business_number,''),o.system_number) order_number,COALESCE((SELECT SUM(d.units) FROM fba_reference_dispatch_line d JOIN fba_reference r ON r.site_id=d.site_id AND r.id=d.reference_id WHERE d.site_id=b.site_id AND d.binding_id=b.id AND r.shipment_revision=p.revision),0) assigned_units FROM destination_shipment_binding b JOIN production_shipment p ON p.site_id=b.site_id AND p.id=b.shipment_id JOIN production_shipment_source_line x ON x.site_id=b.site_id AND x.id=b.source_line_id LEFT JOIN production_shipment_allocation a ON a.site_id=b.site_id AND a.id=b.allocation_id LEFT JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id LEFT JOIN production_order o ON o.site_id=l.site_id AND o.id=l.order_id WHERE b.site_id=? AND b.shipment_id=? AND b.shipment_revision=p.revision AND b.is_active=TRUE ORDER BY b.id LIMIT 501",c.site(),shipment);
        if(bindings.size()>500)throw new ProductionError(422,"dispatch_plan_too_large","本批超过500条来源，请按出货批次核对。");
        var refs=rows("SELECT r.id,CAST(r.reference_key AS CHAR CHARACTER SET utf8mb4) reference_number,COALESCE(p.revision,0) revision FROM fba_reference r LEFT JOIN fba_reference_dispatch p ON p.site_id=r.site_id AND p.reference_id=r.id WHERE r.site_id=? AND r.shipment_id=? AND r.shipment_revision=? ORDER BY r.id",c.site(),shipment,ctx.get("revision"));
        var lines=rows("SELECT d.reference_id,d.binding_id,d.units FROM fba_reference_dispatch_line d JOIN fba_reference r ON r.site_id=d.site_id AND r.id=d.reference_id JOIN destination_shipment_binding b ON b.site_id=d.site_id AND b.id=d.binding_id AND b.is_active=TRUE AND b.shipment_revision=r.shipment_revision WHERE r.site_id=? AND r.shipment_id=? AND r.shipment_revision=? ORDER BY d.reference_id,d.binding_id",c.site(),shipment,ctx.get("revision"));
        var transport=rows("SELECT carrier,tracking_number FROM shipment_transport WHERE site_id=? AND shipment_id=?",c.site(),shipment);
        var result=new LinkedHashMap<String,Object>(ctx);result.put("shipment_id",Long.toString(shipment));result.put("shipment_revision",ctx.get("revision"));result.put("bindings",bindings);result.put("references",refs);result.put("lines",lines);result.put("transport",transport.isEmpty()?null:transport.getFirst());return result;
    }
    Object receiptQuantities(ProductionContext c,long shipment) {
        if(access!=null)access.requireShipment(c,shipment);
        var refs=rows("SELECT r.id,CASE WHEN "+CURRENT_PLAN+" THEN COALESCE(p.revision,0) ELSE 0 END revision FROM fba_reference r JOIN production_shipment s ON s.site_id=r.site_id AND s.id=r.shipment_id AND s.revision=r.shipment_revision LEFT JOIN fba_reference_dispatch p ON p.site_id=r.site_id AND p.reference_id=r.id WHERE r.site_id=? AND r.shipment_id=?",c.site(),shipment);
        var quantities=rows("""
            WITH refs AS (SELECT r.id FROM fba_reference r JOIN production_shipment s ON s.site_id=r.site_id AND s.id=r.shipment_id AND s.revision=r.shipment_revision WHERE r.site_id=? AND r.shipment_id=?),
            planned AS (SELECT d.reference_id,b.sku_id,SUM(d.units) units FROM fba_reference_dispatch_line d JOIN refs r ON r.id=d.reference_id JOIN destination_shipment_binding b ON b.site_id=d.site_id AND b.id=d.binding_id WHERE d.site_id=? AND b.is_active=TRUE GROUP BY d.reference_id,b.sku_id),
            actual AS (SELECT e.reference_id,e.sku_id,SUM(CASE WHEN e.fact_key IS NULL THEN e.units ELSE COALESCE((SELECT SUM(v.units) FROM fba_event_allocation v WHERE v.site_id=e.site_id AND v.event_id=e.id),0) END) units FROM fba_receipt_event e JOIN refs r ON r.id=e.reference_id WHERE e.site_id=? AND e.shipment_id=? GROUP BY e.reference_id,e.sku_id),
            closed AS (SELECT d.reference_id,b.sku_id,SUM(z.units) units,MAX(d.units<>b.units OR EXISTS(SELECT 1 FROM fba_reference_dispatch_line other WHERE other.site_id=b.site_id AND other.binding_id=b.id AND other.reference_id<>d.reference_id) OR EXISTS(SELECT 1 FROM fba_event_allocation v JOIN fba_receipt_event e ON e.site_id=v.site_id AND e.id=v.event_id WHERE v.site_id=b.site_id AND v.binding_id=b.id AND (e.reference_id IS NULL OR e.reference_id<>d.reference_id))) ambiguous FROM fba_reference_dispatch_line d JOIN refs r ON r.id=d.reference_id JOIN destination_shipment_binding b ON b.site_id=d.site_id AND b.id=d.binding_id JOIN destination_receipt_settlement z ON z.site_id=b.site_id AND z.binding_id=b.id AND z.status='ACTIVE' WHERE d.site_id=? AND b.is_active=TRUE GROUP BY d.reference_id,b.sku_id),
            keys_sku AS (SELECT reference_id,sku_id FROM planned UNION SELECT reference_id,sku_id FROM actual)
            SELECT k.reference_id,k.sku_id,COALESCE(p.units,0) shipped_units,COALESCE(a.units,0) received_units,
             CASE WHEN COALESCE(z.ambiguous,0)=0 THEN COALESCE(z.units,0) ELSE NULL END settled_units,
             CASE WHEN COALESCE(z.ambiguous,0)=0 THEN COALESCE(p.units,0)-COALESCE(a.units,0)-COALESCE(z.units,0) ELSE NULL END pending_units
            FROM keys_sku k LEFT JOIN planned p ON p.reference_id=k.reference_id AND p.sku_id=k.sku_id LEFT JOIN actual a ON a.reference_id=k.reference_id AND a.sku_id=k.sku_id LEFT JOIN closed z ON z.reference_id=k.reference_id AND z.sku_id=k.sku_id
            """,c.site(),shipment,c.site(),c.site(),shipment,c.site());
        var bindings=rows("SELECT d.reference_id,d.binding_id,d.units,COALESCE((SELECT SUM(a.units) FROM fba_event_allocation a JOIN fba_receipt_event e ON e.site_id=a.site_id AND e.id=a.event_id WHERE a.site_id=d.site_id AND a.binding_id=d.binding_id AND e.reference_id=d.reference_id),0) received_units FROM fba_reference_dispatch_line d JOIN fba_reference r ON r.site_id=d.site_id AND r.id=d.reference_id JOIN production_shipment s ON s.site_id=r.site_id AND s.id=r.shipment_id AND s.revision=r.shipment_revision WHERE r.site_id=? AND r.shipment_id=?",c.site(),shipment);
        return Map.of("references",refs,"quantities",quantities,"bindings",bindings);
    }
    Object save(ProductionContext c,JsonNode b,String token,InventoryService inventory){
        long shipment=positive(b.path("shipment_id").asText()),reference=positive(b.path("reference_link_id").asText());
        var ctx=context(c,shipment,true);
        if(!ctx.get("scope_id").toString().equals(b.path("scope_id").asText()))throw new ProductionError(409,"fba_scope_conflict","货件范围已变化，请重新读取。");
        if(!ctx.get("revision").toString().equals(b.path("expected_shipment_revision").asText()))throw new ProductionError(409,"revision_conflict","出货已变化，请重新读取。");
        var scope=rows("SELECT warehouse_id,owner_id FROM fba_scope WHERE site_id=? AND id=?",c.site(),ctx.get("scope_id")).getFirst();
        FbaInventoryStore.requireScope(db,c.site(),n(scope.get("warehouse_id")),n(scope.get("owner_id")));
        var refs=rows("SELECT id FROM fba_reference WHERE site_id=? AND id=? AND shipment_id=? AND scope_id=? AND shipment_revision=? FOR UPDATE",c.site(),reference,shipment,ctx.get("scope_id"),ctx.get("revision"));
        if(refs.size()!=1)throw new ProductionError(409,"reference_scope_conflict","货件与当前出货不一致。");
        var before=rows("SELECT revision FROM fba_reference_dispatch WHERE site_id=? AND reference_id=? FOR UPDATE",c.site(),reference);
        long revision=before.isEmpty()?0:n(before.getFirst().get("revision"));
        if(!Long.toString(revision).equals(b.path("expected_revision").asText()))throw new ProductionError(409,"revision_conflict","货件发运分配已变化，请重新读取后核对。");
        if(!b.path("lines").isArray()||b.path("lines").size()>500)throw new ProductionError(422,"invalid_dispatch_lines","每次最多核对500条来源。");
        String reason=b.path("reason").asText().trim();if(reason.isEmpty()||reason.length()>2000)throw new ProductionError(422,"dispatch_reason_required","请填写核对依据。");
        var quantities=new LinkedHashMap<Long,Long>();
        for(var line:b.path("lines")){
            long binding=positive(line.path("binding_id").asText()),units=positive(line.path("units").asText());
            if(quantities.putIfAbsent(binding,units)!=null)throw new ProductionError(422,"duplicate_dispatch_binding","同一商品来源不能重复填写。");
            var found=rows("SELECT units FROM destination_shipment_binding WHERE site_id=? AND id=? AND shipment_id=? AND shipment_revision=? AND is_active=TRUE FOR UPDATE",c.site(),binding,shipment,ctx.get("revision"));
            if(found.size()!=1)throw new ProductionError(409,"dispatch_binding_conflict","商品来源已变化，请重新读取。");
            long other=db.queryForObject("SELECT COALESCE(SUM(d.units),0) FROM fba_reference_dispatch_line d JOIN fba_reference r ON r.site_id=d.site_id AND r.id=d.reference_id WHERE d.site_id=? AND d.binding_id=? AND d.reference_id<>? AND r.shipment_revision=?",Long.class,c.site(),binding,reference,ctx.get("revision"));
            if(units>n(found.getFirst().get("units"))-other)throw new ProductionError(409,"dispatch_quantity_exceeded","此来源已分配给其他货件，请核对本票数量。");
        }
        var oldLines=rows("SELECT binding_id,units FROM fba_reference_dispatch_line WHERE site_id=? AND reference_id=? ORDER BY binding_id",c.site(),reference);
        if(revision==0)db.update("INSERT INTO fba_reference_dispatch(site_id,reference_id,revision,actor_id,actor_name,reason) VALUES(?,?,1,?,?,?)",c.site(),reference,c.actor(),c.actorName(),reason);
        else db.update("UPDATE fba_reference_dispatch SET revision=revision+1,actor_id=?,actor_name=?,reason=?,updated_at=CURRENT_TIMESTAMP(6) WHERE site_id=? AND reference_id=?",c.actor(),c.actorName(),reason,c.site(),reference);
        db.update("DELETE FROM fba_reference_dispatch_line WHERE site_id=? AND reference_id=?",c.site(),reference);
        quantities.forEach((binding,units)->db.update("INSERT INTO fba_reference_dispatch_line(site_id,reference_id,binding_id,units) VALUES(?,?,?,?)",c.site(),reference,binding,units));
        inventory.audit(c,"fba_dispatch",reference,revision+1,token,"ALLOCATE",reason,Map.of("lines",oldLines),b);
        return read(c,Map.of("shipment_id",Long.toString(shipment)));
    }

    Object referenceDetails(ProductionContext c,Map<String,String> q){
        if(access!=null)access.requireFbaReference(c,positive(q.get("reference_id")));
        long shipment=positive(q.get("shipment_id")),reference=positive(q.get("reference_id"));
        var ctx=context(c,shipment,false);
        if(!ctx.get("destination_id").toString().equals(q.get("warehouse_id"))||!ctx.get("owner_id").toString().equals(q.get("owner_id")))throw new ProductionError(409,"fba_scope_conflict","仓库或货主与货件不一致。");
        if(db.queryForObject("SELECT COUNT(*) FROM fba_reference WHERE site_id=? AND id=? AND scope_id=? AND shipment_id=? AND shipment_revision=?",Long.class,c.site(),reference,ctx.get("scope_id"),shipment,ctx.get("revision"))!=1)throw new ProductionError(409,"reference_scope_conflict","货件与出货不一致。");
        boolean known=db.queryForObject("SELECT COUNT(*) FROM fba_reference_dispatch p JOIN fba_reference r ON r.site_id=p.site_id AND r.id=p.reference_id WHERE r.site_id=? AND r.id=? AND "+CURRENT_PLAN,Long.class,c.site(),reference)==1;
        String sql="""
            WITH sources AS (
              SELECT b.sku_id,MAX(x.sku_label) sku_label FROM destination_shipment_binding b
              JOIN production_shipment_source_line x ON x.site_id=b.site_id AND x.id=b.source_line_id
              WHERE b.site_id=? AND b.shipment_id=? AND b.shipment_revision=? AND b.is_active=TRUE GROUP BY b.sku_id
            ), planned AS (
              SELECT b.sku_id,SUM(d.units) units FROM fba_reference_dispatch_line d
              JOIN destination_shipment_binding b ON b.site_id=d.site_id AND b.id=d.binding_id
              WHERE d.site_id=? AND d.reference_id=? AND b.is_active=TRUE AND b.shipment_revision=? GROUP BY b.sku_id
            ), actual AS (
              SELECT e.sku_id,SUM(CASE WHEN e.fact_key IS NULL THEN e.units ELSE COALESCE((SELECT SUM(v.units) FROM fba_event_allocation v WHERE v.site_id=e.site_id AND v.event_id=e.id),0) END) units FROM fba_receipt_event e WHERE e.site_id=? AND e.reference_id=? AND e.shipment_id=? GROUP BY e.sku_id
            ), closed AS (
              SELECT b.sku_id,SUM(z.units) units,
              MAX(d.units<>b.units OR EXISTS(SELECT 1 FROM fba_reference_dispatch_line other WHERE other.site_id=b.site_id AND other.binding_id=b.id AND other.reference_id<>d.reference_id) OR EXISTS(SELECT 1 FROM fba_event_allocation v JOIN fba_receipt_event e ON e.site_id=v.site_id AND e.id=v.event_id WHERE v.site_id=b.site_id AND v.binding_id=b.id AND (e.reference_id IS NULL OR e.reference_id<>d.reference_id))) ambiguous
              FROM fba_reference_dispatch_line d JOIN destination_shipment_binding b ON b.site_id=d.site_id AND b.id=d.binding_id
              JOIN destination_receipt_settlement z ON z.site_id=b.site_id AND z.binding_id=b.id AND z.status='ACTIVE'
              WHERE d.site_id=? AND d.reference_id=? AND b.is_active=TRUE AND b.shipment_revision=? GROUP BY b.sku_id
            ), sku_keys AS (SELECT sku_id FROM sources UNION SELECT sku_id FROM actual)
            SELECT k.sku_id,COALESCE(i.style_id,k.sku_id) style_id,COALESCE(s.sku_label,CAST(k.sku_id AS CHAR)) sku_label,
              COALESCE(p.units,0) shipped_units,COALESCE(a.units,0) received_units,COALESCE(z.units,0) settled_units,COALESCE(z.ambiguous,0) ambiguous
            FROM sku_keys k LEFT JOIN sources s ON s.sku_id=k.sku_id LEFT JOIN planned p ON p.sku_id=k.sku_id
            LEFT JOIN actual a ON a.sku_id=k.sku_id LEFT JOIN closed z ON z.sku_id=k.sku_id
            LEFT JOIN fba_identity i ON i.site_id=? AND i.scope_id=? AND i.sku_id=k.sku_id ORDER BY style_id,k.sku_id LIMIT 1001
            """;
        var all=rows(sql,c.site(),shipment,ctx.get("revision"),c.site(),reference,ctx.get("revision"),c.site(),reference,shipment,c.site(),reference,ctx.get("revision"),c.site(),ctx.get("scope_id"));
        if(all.size()>1000)throw new ProductionError(422,"receipt_scope_too_large","当前货件超过1000个规格，请拆分出货批次。");
        var selected=new ArrayList<Map<String,Object>>();
        String state=q.getOrDefault("state","all"),sku=q.getOrDefault("sku_id",""),search=q.getOrDefault("q","").trim();
        if(!Set.of("all","active","review").contains(state))throw new ProductionError(422,"invalid_receipt_state","验收筛选无效。");
        Set<String> matches=q.getOrDefault("search_sku_ids","").isBlank()?Set.of():Set.copyOf(Arrays.asList(q.get("search_sku_ids").split(",")));
        for(var row:all){
            BigInteger shipped=new BigInteger(row.get("shipped_units").toString()),received=new BigInteger(row.get("received_units").toString()),settled=new BigInteger(row.get("settled_units").toString());
            boolean ambiguous=!row.get("ambiguous").toString().equals("0");
            row.put("shipped_units",known?shipped.toString():null);row.put("settled_units",known&&!ambiguous?settled.toString():null);
            BigInteger pending=known&&!ambiguous?shipped.subtract(received).subtract(settled):null;row.put("pending_units",pending==null?null:pending.toString());
            if(known&&shipped.signum()==0&&received.signum()==0&&settled.signum()==0)continue;
            if(!sku.isBlank()&&!row.get("sku_id").toString().equals(sku)||q.getOrDefault("search_empty","0").equals("1"))continue;
            if(!matches.isEmpty()&&!matches.contains(row.get("sku_id").toString()))continue;
            if(matches.isEmpty()&&!search.isBlank()&&!row.get("sku_label").toString().contains(search))continue;
            if(state.equals("active")&&pending!=null&&pending.signum()==0||state.equals("review")&&pending!=null&&pending.signum()>=0)continue;
            selected.add(row);
        }
        var summary=new LinkedHashMap<String,Object>();
        for(String field:List.of("shipped_units","received_units","settled_units","pending_units")){
            BigInteger total=BigInteger.ZERO;boolean unknown=!known&&!field.equals("received_units");
            for(var row:selected){if(row.get(field)==null){unknown=true;break;}BigInteger value=new BigInteger(row.get(field).toString());total=total.add(field.equals("pending_units")?value.max(BigInteger.ZERO):value);}
            summary.put(field,unknown?null:total.toString());
        }
        summary.put("sku_count",Integer.toString(selected.size()));summary.put("unattributed_received_units","0");
        summary.put("overreceived_units",selected.stream().anyMatch(row->row.get("pending_units")==null)?null:selected.stream().map(row->new BigInteger(row.get("pending_units").toString()).negate().max(BigInteger.ZERO)).reduce(BigInteger.ZERO,BigInteger::add).toString());
        var styles=selected.stream().map(row->row.get("style_id").toString()).distinct().toList();long pageValue=positive(q.getOrDefault("page","1"));if(pageValue>1000000)throw new ProductionError(422,"invalid_page","页码无效。");int page=(int)pageValue;
        var pageStyles=styles.stream().skip((long)(page-1)*20).limit(20).toList();
        var result=new LinkedHashMap<String,Object>();result.put("summary",summary);result.put("scope_revision",ctx.get("revision"));result.put("page",page);result.put("page_size",20);result.put("total",styles.size());result.put("as_of",java.time.Instant.now().toString());result.put("view","matrix");result.put("reference_allocation_unknown",!known);result.put("items",selected.stream().filter(row->pageStyles.contains(row.get("style_id").toString())).toList());return result;
    }

    Object currentTransitSources(ProductionContext c,Map<String,Object> scope,java.time.LocalDate asOf) {
        var args=new ArrayList<Object>(List.of(asOf,c.site(),asOf));
        String filter=access==null?"":" AND "+access.documentPredicate(c,"s",false)+" AND "+access.warehousePredicate(c,"f.warehouse_id");if(scope!=null){filter+=" AND f.warehouse_id=? AND f.owner_id=?";args.add(scope.get("warehouse_id"));args.add(scope.get("owner_id"));}
        args.add(c.site());args.add(asOf);
        return rows("""
            WITH refs AS (
              SELECT r.id,r.site_id,r.shipment_id,r.shipment_revision,CAST(r.reference_key AS CHAR CHARACTER SET utf8mb4) reference_number,s.business_date,COALESCE(NULLIF(s.business_number,''),s.system_number) business_number,p.revision plan_revision,
                COALESCE((SELECT e.event_kind FROM shipment_transport t JOIN shipment_transport_event e ON e.site_id=t.site_id AND e.transport_id=t.id WHERE t.site_id=s.site_id AND t.shipment_id=s.id AND LEFT(e.occurred_local,10)<=? ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1),'UNREGISTERED') transport_status
              FROM fba_reference r JOIN fba_scope f ON f.site_id=r.site_id AND f.id=r.scope_id
              JOIN production_shipment s ON s.site_id=r.site_id AND s.id=r.shipment_id AND s.revision=r.shipment_revision AND s.status='CONFIRMED' AND s.destination_id=f.warehouse_id AND s.owner_id=f.owner_id
              LEFT JOIN fba_reference_dispatch p ON p.site_id=r.site_id AND p.reference_id=r.id AND
            """+CURRENT_PLAN+"""
              WHERE r.site_id=? AND s.business_date<=?
            """+filter+"""
            ), planned AS (
              SELECT r.id reference_id,b.sku_id,SUM(d.units) units FROM refs r
              JOIN fba_reference_dispatch_line d ON d.site_id=r.site_id AND d.reference_id=r.id
              JOIN destination_shipment_binding b ON b.site_id=d.site_id AND b.id=d.binding_id AND b.is_active=TRUE AND b.shipment_revision=r.shipment_revision
              WHERE r.plan_revision IS NOT NULL GROUP BY r.id,b.sku_id
            ), actual AS (
              SELECT e.reference_id,e.sku_id,SUM(CASE WHEN e.fact_key IS NULL THEN e.units ELSE COALESCE((SELECT SUM(v.units) FROM fba_event_allocation v WHERE v.site_id=e.site_id AND v.event_id=e.id),0) END) units FROM fba_receipt_event e JOIN refs r ON r.site_id=e.site_id AND r.id=e.reference_id
              WHERE e.site_id=? AND e.business_date<=? GROUP BY e.reference_id,e.sku_id
            ), closed AS (
              SELECT r.id reference_id,b.sku_id,SUM(z.units) units,
                MAX(d.units<>b.units OR EXISTS(SELECT 1 FROM fba_reference_dispatch_line other WHERE other.site_id=b.site_id AND other.binding_id=b.id AND other.reference_id<>r.id)) ambiguous
              FROM refs r JOIN fba_reference_dispatch_line d ON d.site_id=r.site_id AND d.reference_id=r.id
              JOIN destination_shipment_binding b ON b.site_id=d.site_id AND b.id=d.binding_id AND b.is_active=TRUE AND b.shipment_revision=r.shipment_revision
              JOIN destination_receipt_settlement z ON z.site_id=b.site_id AND z.binding_id=b.id AND z.status='ACTIVE'
              WHERE r.plan_revision IS NOT NULL GROUP BY r.id,b.sku_id
            ), sku_keys AS (
              SELECT r.id reference_id,x.sku_id FROM refs r JOIN production_shipment_source_line x ON x.site_id=r.site_id AND x.shipment_id=r.shipment_id AND x.is_active=TRUE
              UNION SELECT reference_id,sku_id FROM actual
            )
            SELECT r.shipment_id,r.id reference_id,r.business_date,r.business_number,r.shipment_revision revision,r.reference_number,k.sku_id,
              COALESCE(p.units,0) actual_units,COALESCE(p.units,0) registered_units,
              CASE WHEN r.plan_revision IS NULL OR COALESCE(z.ambiguous,0)<>0 THEN -1 ELSE COALESCE(p.units,0) END mapped,
              COALESCE(a.units,0) received,COALESCE(a.units,0) received_units,
              COALESCE(z.units,0) settled,COALESCE(z.units,0) settled_units,
              CASE WHEN z.units IS NULL THEN 0 ELSE 1 END settlement_history,TRUE fba_registered,r.transport_status
            FROM sku_keys k JOIN refs r ON r.id=k.reference_id LEFT JOIN planned p ON p.reference_id=r.id AND p.sku_id=k.sku_id
            LEFT JOIN actual a ON a.reference_id=r.id AND a.sku_id=k.sku_id LEFT JOIN closed z ON z.reference_id=r.id AND z.sku_id=k.sku_id
            ORDER BY r.shipment_id,r.id,k.sku_id
            """,args.toArray());
    }
    Object followup(ProductionContext c,Map<String,String> q){
        long warehouse=positive(q.get("warehouse_id")),owner=positive(q.get("owner_id")),page=positive(q.getOrDefault("page","1"));
        if(page>1000000)throw new ProductionError(422,"invalid_page","页码无效。");
        String node=q.getOrDefault("node",""),state=q.getOrDefault("state","active"),search=q.getOrDefault("q","").trim(),order=q.getOrDefault("order_id",""),sku=q.getOrDefault("sku_id","");
        if(!Set.of("","UNREGISTERED","REGISTERED","DISPATCHED","IN_TRANSIT","ARRIVED","SIGNED","EXCEPTION").contains(node)||!Set.of("all","active","pending","partial","complete").contains(state))throw new ProductionError(422,"invalid_filter","筛选无效。");
        var args=new ArrayList<Object>(List.of(c.site(),warehouse,owner));
        String filter=access==null?"":" AND "+access.documentPredicate(c,"s",false);
        if(access!=null)access.requireWarehouse(c,warehouse);
        if(!order.isBlank()){filter+=" AND EXISTS(SELECT 1 FROM production_shipment_source_line x JOIN production_shipment_allocation a ON a.site_id=x.site_id AND a.source_line_id=x.id AND a.is_active=TRUE JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id WHERE x.site_id=s.site_id AND x.shipment_id=s.id AND x.is_active=TRUE AND l.order_id=?)";args.add(positive(order));}
        String base="""
            WITH shipments AS (
             SELECT s.*,w.name source_name,f.id scope_id,t.estimated_arrival,
               COALESCE((SELECT e.event_kind FROM shipment_transport_event e WHERE e.site_id=t.site_id AND e.transport_id=t.id ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1),CASE WHEN t.id IS NULL THEN 'UNREGISTERED' ELSE 'REGISTERED' END) transport_status
             FROM production_shipment s LEFT JOIN production_warehouse w ON w.site_id=s.site_id AND w.id=s.warehouse_id
             JOIN fba_scope f ON f.site_id=s.site_id AND f.warehouse_id=s.destination_id AND f.owner_id=s.owner_id
             LEFT JOIN shipment_transport t ON t.site_id=s.site_id AND t.shipment_id=s.id
             WHERE s.site_id=? AND s.destination_id=? AND s.owner_id=? AND s.status='CONFIRMED'
            """+filter+"""
            ), slots AS (
             SELECT s.*,r.id reference_id,CAST(r.reference_key AS CHAR CHARACTER SET utf8mb4) reference_number,p.revision plan_revision,
               (SELECT COUNT(*) FROM fba_reference other WHERE other.site_id=s.site_id AND other.shipment_id=s.id AND other.shipment_revision=s.revision) reference_count
             FROM shipments s LEFT JOIN fba_reference r ON r.site_id=s.site_id AND r.shipment_id=s.id AND r.shipment_revision=s.revision
             LEFT JOIN fba_reference_dispatch p ON p.site_id=r.site_id AND p.reference_id=r.id AND
            """+CURRENT_PLAN+"""
             UNION ALL
             SELECT s.*,NULL,NULL,NULL,(SELECT COUNT(*) FROM fba_reference r WHERE r.site_id=s.site_id AND r.shipment_id=s.id AND r.shipment_revision=s.revision)
             FROM shipments s WHERE EXISTS(SELECT 1 FROM fba_reference r WHERE r.site_id=s.site_id AND r.shipment_id=s.id AND r.shipment_revision=s.revision)
               AND EXISTS(SELECT 1 FROM fba_receipt_event e WHERE e.site_id=s.site_id AND e.shipment_id=s.id AND e.reference_id IS NULL)
            ), source_units AS (
             SELECT x.shipment_id,x.sku_id,SUM(x.actual_units) units FROM production_shipment_source_line x JOIN shipments s ON s.site_id=x.site_id AND s.id=x.shipment_id WHERE x.is_active=TRUE GROUP BY x.shipment_id,x.sku_id
            ), plan_units AS (
             SELECT b.shipment_id,d.reference_id,b.sku_id,SUM(d.units) units FROM fba_reference_dispatch_line d JOIN destination_shipment_binding b ON b.site_id=d.site_id AND b.id=d.binding_id JOIN shipments s ON s.site_id=b.site_id AND s.id=b.shipment_id AND s.revision=b.shipment_revision WHERE b.is_active=TRUE GROUP BY b.shipment_id,d.reference_id,b.sku_id
            ), received_units AS (
             SELECT e.shipment_id,e.reference_id,e.sku_id,SUM(CASE WHEN e.fact_key IS NULL THEN e.units ELSE COALESCE((SELECT SUM(v.units) FROM fba_event_allocation v WHERE v.site_id=e.site_id AND v.event_id=e.id),0) END) units FROM fba_receipt_event e JOIN shipments s ON s.site_id=e.site_id AND s.id=e.shipment_id GROUP BY e.shipment_id,e.reference_id,e.sku_id
            ), closed AS (
             SELECT b.shipment_id,b.sku_id,SUM(z.units) units FROM destination_receipt_settlement z JOIN destination_shipment_binding b ON b.site_id=z.site_id AND b.id=z.binding_id JOIN shipments s ON s.site_id=b.site_id AND s.id=b.shipment_id AND s.revision=b.shipment_revision WHERE z.status='ACTIVE' AND b.is_active=TRUE GROUP BY b.shipment_id,b.sku_id
            ), reference_closed AS (
             SELECT d.reference_id,b.sku_id,SUM(z.units) units,MAX(d.units<>b.units OR EXISTS(SELECT 1 FROM fba_reference_dispatch_line other WHERE other.site_id=b.site_id AND other.binding_id=b.id AND other.reference_id<>d.reference_id) OR EXISTS(SELECT 1 FROM fba_event_allocation v JOIN fba_receipt_event e ON e.site_id=v.site_id AND e.id=v.event_id WHERE v.site_id=b.site_id AND v.binding_id=b.id AND (e.reference_id IS NULL OR e.reference_id<>d.reference_id))) ambiguous
             FROM fba_reference_dispatch_line d JOIN destination_shipment_binding b ON b.site_id=d.site_id AND b.id=d.binding_id
             JOIN shipments s ON s.site_id=b.site_id AND s.id=b.shipment_id AND s.revision=b.shipment_revision
             JOIN destination_receipt_settlement z ON z.site_id=b.site_id AND z.binding_id=b.id AND z.status='ACTIVE'
             WHERE b.is_active=TRUE GROUP BY d.reference_id,b.sku_id
            ), sku_keys AS (
             SELECT s.id shipment_id,COALESCE(s.reference_id,0) reference_id,x.sku_id FROM slots s JOIN source_units x ON x.shipment_id=s.id
             UNION SELECT e.shipment_id,COALESCE(e.reference_id,0),e.sku_id FROM received_units e
            ), quantities AS (
             SELECT s.id,s.business_number,s.system_number,s.source_name,s.reference_id,s.reference_number,s.transport_status,s.estimated_arrival,k.sku_id,
               CASE WHEN s.reference_id IS NULL AND s.reference_count>0 THEN NULL WHEN s.reference_id IS NULL THEN COALESCE(x.units,0) WHEN s.plan_revision IS NULL THEN NULL ELSE COALESCE(p.units,0) END shipped,
               COALESCE(e.units,0) received,
               CASE WHEN s.reference_id IS NULL AND s.reference_count>0 THEN NULL WHEN s.reference_id IS NULL THEN COALESCE(z.units,0) WHEN rz.ambiguous=1 THEN NULL ELSE COALESCE(rz.units,0) END settled
             FROM slots s JOIN sku_keys k ON k.shipment_id=s.id AND k.reference_id=COALESCE(s.reference_id,0)
             LEFT JOIN source_units x ON x.shipment_id=s.id AND x.sku_id=k.sku_id LEFT JOIN plan_units p ON p.reference_id=s.reference_id AND p.sku_id=k.sku_id
             LEFT JOIN received_units e ON e.shipment_id=s.id AND COALESCE(e.reference_id,0)=COALESCE(s.reference_id,0) AND e.sku_id=k.sku_id
             LEFT JOIN closed z ON z.shipment_id=s.id AND z.sku_id=k.sku_id LEFT JOIN reference_closed rz ON rz.reference_id=s.reference_id AND rz.sku_id=k.sku_id WHERE 1=1
            """;
        if(!sku.isBlank()){base+=" AND k.sku_id=?";args.add(positive(sku));}
        base+="""
            ), grouped AS (
             SELECT id,COALESCE(NULLIF(business_number,''),system_number) label,reference_id,COALESCE(reference_number,'') reference_numbers,source_name source_names,transport_status,estimated_arrival,
               CASE WHEN COUNT(shipped)=COUNT(*) THEN SUM(shipped) ELSE NULL END shipped_units,SUM(received) received_units,
               CASE WHEN COUNT(shipped)=COUNT(*) AND COUNT(settled)=COUNT(*) THEN SUM(GREATEST(shipped-received-settled,0)) ELSE NULL END pending_units,
               CASE WHEN COUNT(shipped)=COUNT(*) AND COUNT(settled)=COUNT(*) THEN SUM(GREATEST(received+settled-shipped,0)) ELSE NULL END overreceived_units,
               CASE WHEN COUNT(settled)=COUNT(*) THEN SUM(settled) ELSE NULL END settled_units,1 shipment_count
             FROM quantities GROUP BY id,business_number,system_number,reference_id,reference_number,source_name,transport_status,estimated_arrival
            ), selected AS (SELECT * FROM grouped WHERE 1=1
            """;
        if(!node.isBlank()){base+=node.equals("IN_TRANSIT")?" AND transport_status IN ('DISPATCHED','IN_TRANSIT')":" AND transport_status=?";if(!node.equals("IN_TRANSIT"))args.add(node);}
        if(!search.isBlank()){base+=" AND (label LIKE ? OR reference_numbers LIKE ? OR EXISTS(SELECT 1 FROM production_shipment_source_line x WHERE x.site_id=? AND x.shipment_id=grouped.id AND x.is_active=TRUE AND x.sku_label LIKE ?))";args.addAll(List.of("%"+search+"%","%"+search+"%",c.site(),"%"+search+"%"));}
        String registration=q.getOrDefault("registration","registered");
        if(!Set.of("registered","pending").contains(registration))throw new ProductionError(422,"invalid_filter","请选择已登记货件或待补资料。");
        base+=registration.equals("pending")?" AND (reference_id IS NULL OR shipped_units IS NULL)":" AND reference_id IS NOT NULL";
        base+=switch(state){case "active"->" AND (pending_units IS NULL OR pending_units>0 OR overreceived_units>0)";case "pending"->" AND received_units=0";case "partial"->" AND received_units>0 AND (pending_units IS NULL OR pending_units>0)";case "complete"->" AND pending_units=0 AND overreceived_units=0 AND received_units+settled_units=shipped_units";default->"";};base+=") ";
        long total=db.queryForObject(base+"SELECT COUNT(*) FROM selected",Long.class,args.toArray());
        var paging=new ArrayList<Object>(args);paging.add((page-1)*20);
        var items=rows(base+"SELECT selected.*,GREATEST(COALESCE((SELECT SUM(x.units) FROM source_units x WHERE x.shipment_id=selected.id),0)-COALESCE((SELECT SUM(p.units) FROM plan_units p WHERE p.shipment_id=selected.id),0),0) unassigned_units FROM selected ORDER BY id DESC,reference_id LIMIT 20 OFFSET ?",paging.toArray());
        if(!items.isEmpty()){
            var ids=items.stream().map(item->item.get("id")).distinct().toList();var orderArgs=new ArrayList<Object>(List.of(c.site()));orderArgs.addAll(ids);String marks=String.join(",",Collections.nCopies(ids.size(),"?"));
            var orders=rows("SELECT DISTINCT x.shipment_id,d.reference_id,o.id order_id,COALESCE(NULLIF(o.business_number,''),o.system_number) order_number FROM production_shipment_source_line x JOIN production_shipment_allocation a ON a.site_id=x.site_id AND a.source_line_id=x.id AND a.is_active=TRUE JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id JOIN production_order o ON o.site_id=l.site_id AND o.id=l.order_id LEFT JOIN destination_shipment_binding b ON b.site_id=x.site_id AND b.source_line_id=x.id AND b.allocation_id=a.id AND b.is_active=TRUE LEFT JOIN fba_reference_dispatch_line d ON d.site_id=b.site_id AND d.binding_id=b.id WHERE x.site_id=? AND x.shipment_id IN ("+marks+") AND x.is_active=TRUE",orderArgs.toArray());
            for(var item:items){item.put("references",item.get("reference_id")==null?List.of():List.of(Map.of("id",item.get("reference_id"),"reference_number",item.get("reference_numbers"))));item.put("orders",orders.stream().filter(row->row.get("shipment_id").equals(item.get("id"))&&(item.get("reference_id")==null||Objects.equals(row.get("reference_id"),item.get("reference_id")))).toList());}
        }
        return Map.of("items",items,"page",page,"page_size",20,"total",total,"group","reference");
    }
}
