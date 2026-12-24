package com.clsen.dataweb.production;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

/** Paged inbound follow-up; receipts are attributed only by explicit bindings. */
final class FbaInboundFollowupStore {
    private final JdbcTemplate db;
    private final StoreAccess access;
    FbaInboundFollowupStore(JdbcTemplate db){this(db,null);}
    FbaInboundFollowupStore(JdbcTemplate db,StoreAccess access){this.db=db;this.access=access;}
    Object read(ProductionContext c,Map<String,String> q){
        if(access!=null&&q.containsKey("warehouse_id"))access.requireWarehouse(c,number(q.get("warehouse_id")));
        long warehouse=number(q.get("warehouse_id")),owner=number(q.get("owner_id"));
        if(db.queryForObject("SELECT COUNT(*) FROM production_warehouse WHERE site_id=? AND id=? AND type='FBA'",Long.class,c.site(),warehouse)!=1)throw new ProductionError(404,"warehouse_not_found","请选择FBA仓库。");
        int page=page(q.getOrDefault("page","1")),size=20;
        String group=q.getOrDefault("group","shipment");
        if(!Set.of("shipment","order","reference").contains(group))throw new ProductionError(422,"invalid_group","查看方式无效。");
        if(group.equals("reference"))return new FbaDispatchPlanStore(db,access).followup(c,q);
        boolean orders=group.equals("order");
        String filter=q.getOrDefault("state","active"),search=q.getOrDefault("q","").trim();
        String node=q.getOrDefault("node","");
        if(!Set.of("","EXCEPTION","UNREGISTERED","REGISTERED","IN_TRANSIT","ARRIVED","SIGNED").contains(node))throw new ProductionError(422,"invalid_node","物流筛选无效。");
        if(!Set.of("active","pending","partial","complete","all").contains(filter))throw new ProductionError(422,"invalid_state","筛选无效。");
        String base="""
            WITH b AS (
             SELECT b.source_line_id,b.allocation_id,SUM(b.units) mapped,SUM(COALESCE(e.units,0)) received,SUM(COALESCE(z.units,0)) settled
             FROM destination_shipment_binding b
             JOIN production_shipment s ON s.site_id=b.site_id AND s.id=b.shipment_id AND s.status='CONFIRMED' AND s.revision=b.shipment_revision
             LEFT JOIN (SELECT a.site_id,a.binding_id,SUM(a.units) units FROM fba_event_allocation a GROUP BY a.site_id,a.binding_id) e ON e.site_id=b.site_id AND e.binding_id=b.id
             LEFT JOIN (SELECT site_id,binding_id,SUM(units) units FROM destination_receipt_settlement WHERE status='ACTIVE' GROUP BY site_id,binding_id) z ON z.site_id=b.site_id AND z.binding_id=b.id
             WHERE b.site_id=? AND b.is_active=TRUE GROUP BY b.source_line_id,b.allocation_id
            ), refs AS (
             SELECT r.shipment_id,COUNT(*) reference_count,GROUP_CONCAT(CAST(r.reference_key AS CHAR CHARACTER SET utf8mb4) ORDER BY r.id SEPARATOR ', ') reference_numbers
             FROM fba_reference r JOIN fba_scope f ON f.site_id=r.site_id AND f.id=r.scope_id
             JOIN production_shipment s ON s.site_id=r.site_id AND s.id=r.shipment_id AND s.revision=r.shipment_revision AND s.status='CONFIRMED' AND EXISTS(SELECT 1 FROM fba_reference r WHERE r.site_id=s.site_id AND r.shipment_id=s.id AND r.shipment_revision=s.revision)
             WHERE r.site_id=? AND f.warehouse_id=? AND f.owner_id=? GROUP BY r.shipment_id
            ), shipments AS (
             SELECT s.*,w.name source_name,t.estimated_arrival,
              COALESCE((SELECT e.event_kind FROM shipment_transport_event e WHERE e.site_id=t.site_id AND e.transport_id=t.id ORDER BY e.occurred_at DESC,e.id DESC LIMIT 1),CASE WHEN t.id IS NULL THEN 'UNREGISTERED' ELSE 'REGISTERED' END) transport_status
             FROM production_shipment s LEFT JOIN production_warehouse w ON w.site_id=s.site_id AND w.id=s.warehouse_id
             LEFT JOIN shipment_transport t ON t.site_id=s.site_id AND t.shipment_id=s.id
             WHERE s.site_id=? AND s.destination_id=? AND s.owner_id=? AND s.status='CONFIRMED' AND EXISTS(SELECT 1 FROM fba_reference r WHERE r.site_id=s.site_id AND r.shipment_id=s.id AND r.shipment_revision=s.revision)
            ), actuals AS (
             SELECT e.shipment_id,e.sku_id,SUM(CASE WHEN e.fact_key IS NULL THEN e.units ELSE COALESCE((SELECT SUM(v.units) FROM fba_event_allocation v WHERE v.site_id=e.site_id AND v.event_id=e.id),0) END) received,
              SUM(CASE WHEN e.fact_key IS NOT NULL THEN 0 ELSE e.units-COALESCE((SELECT SUM(v.units) FROM fba_event_allocation v WHERE v.site_id=e.site_id AND v.event_id=e.id),0) END) unassigned
             FROM fba_receipt_event e JOIN shipments s ON s.site_id=e.site_id AND s.id=e.shipment_id
             JOIN fba_scope f ON f.site_id=e.site_id AND f.id=e.scope_id AND f.warehouse_id=s.destination_id AND f.owner_id=s.owner_id
             GROUP BY e.shipment_id,e.sku_id
            ), source_totals AS (
             SELECT s.id shipment_id,x.sku_id,SUM(x.actual_units) shipped FROM shipments s
             JOIN production_shipment_source_line x ON x.site_id=s.site_id AND x.shipment_id=s.id AND x.is_active=TRUE GROUP BY s.id,x.sku_id
            ), closed AS (
             SELECT s.id shipment_id,x.sku_id,SUM(COALESCE(b.settled,0)) settled FROM shipments s
             JOIN production_shipment_source_line x ON x.site_id=s.site_id AND x.shipment_id=s.id AND x.is_active=TRUE
             LEFT JOIN b ON b.source_line_id=x.id GROUP BY s.id,x.sku_id
            ), sku_keys AS (
             SELECT shipment_id,sku_id FROM source_totals UNION SELECT shipment_id,sku_id FROM actuals
            ), progress AS (
             SELECT k.shipment_id,SUM(COALESCE(e.received,0)) received,
              SUM(GREATEST(COALESCE(x.shipped,0)-COALESCE(e.received,0)-COALESCE(z.settled,0),0)) pending,
              SUM(GREATEST(COALESCE(e.received,0)+COALESCE(z.settled,0)-COALESCE(x.shipped,0),0)) overreceived
             FROM sku_keys k LEFT JOIN source_totals x ON x.shipment_id=k.shipment_id AND x.sku_id=k.sku_id
             LEFT JOIN actuals e ON e.shipment_id=k.shipment_id AND e.sku_id=k.sku_id
             LEFT JOIN closed z ON z.shipment_id=k.shipment_id AND z.sku_id=k.sku_id
             WHERE 1=1
            """+(q.getOrDefault("sku_id","").isBlank()?"":" AND k.sku_id="+number(q.get("sku_id")))+"""

             GROUP BY k.shipment_id
            ), facts AS (
            """;
        var args=new ArrayList<Object>(List.of(c.site(),c.site(),warehouse,owner,c.site(),warehouse,owner));
        if(orders)base+="""
             SELECT o.id,COALESCE(NULLIF(o.business_number,''),o.system_number) label,s.id shipment_id,x.sku_id,
             a.units shipped,CASE WHEN SUM(COALESCE(b.mapped,0))=a.units THEN SUM(COALESCE(b.received,0)) ELSE NULL END received,
             COALESCE(r.reference_numbers,'') reference_numbers,s.source_name,s.estimated_arrival,s.transport_status,
             CASE WHEN SUM(COALESCE(b.mapped,0))=a.units THEN SUM(COALESCE(b.settled,0)) ELSE NULL END settled
             FROM shipments s JOIN production_shipment_source_line x ON x.site_id=s.site_id AND x.shipment_id=s.id AND x.is_active=TRUE
             JOIN production_shipment_allocation a ON a.site_id=x.site_id AND a.source_line_id=x.id AND a.is_active=TRUE
             JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id
             JOIN production_order o ON o.site_id=l.site_id AND o.id=l.order_id
             LEFT JOIN b ON b.source_line_id=x.id AND (b.allocation_id=a.id OR b.allocation_id IS NULL AND a.units=x.actual_units AND (SELECT COUNT(*) FROM production_shipment_allocation z WHERE z.site_id=x.site_id AND z.source_line_id=x.id AND z.is_active=TRUE)=1)
             LEFT JOIN refs r ON r.shipment_id=s.id
             WHERE s.site_id=? AND s.destination_id=? AND s.owner_id=? AND s.status='CONFIRMED' AND EXISTS(SELECT 1 FROM fba_reference r WHERE r.site_id=s.site_id AND r.shipment_id=s.id AND r.shipment_revision=s.revision)
            """;
        else base+="""
             SELECT s.id,COALESCE(NULLIF(s.business_number,''),s.system_number) label,s.id shipment_id,x.sku_id,
             x.actual_units shipped,CASE WHEN SUM(COALESCE(b.mapped,0))=x.actual_units THEN SUM(COALESCE(b.received,0)) ELSE NULL END received,
             COALESCE(r.reference_numbers,'') reference_numbers,s.source_name,s.estimated_arrival,s.transport_status,
             CASE WHEN SUM(COALESCE(b.mapped,0))=x.actual_units THEN SUM(COALESCE(b.settled,0)) ELSE NULL END settled
             FROM shipments s JOIN production_shipment_source_line x ON x.site_id=s.site_id AND x.shipment_id=s.id AND x.is_active=TRUE
             LEFT JOIN b ON b.source_line_id=x.id LEFT JOIN refs r ON r.shipment_id=s.id
             WHERE s.site_id=? AND s.destination_id=? AND s.owner_id=? AND s.status='CONFIRMED' AND EXISTS(SELECT 1 FROM fba_reference r WHERE r.site_id=s.site_id AND r.shipment_id=s.id AND r.shipment_revision=s.revision)
            """;
        args.addAll(List.of(c.site(),warehouse,owner));
        String order=q.getOrDefault("order_id","");
        if(!orders&&!order.isBlank()){
            number(order);base+=" AND EXISTS(SELECT 1 FROM production_shipment_allocation a JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id WHERE a.site_id=x.site_id AND a.source_line_id=x.id AND a.is_active=TRUE AND l.order_id=?)";args.add(order);
        }
        String sku=q.getOrDefault("sku_id","");
        if(!sku.isBlank()){number(sku);base+=" AND x.sku_id=?";args.add(sku);}
        if(orders)base+=" GROUP BY a.id,x.sku_id,o.id,o.business_number,o.system_number,s.id,a.units,r.reference_numbers,s.source_name,s.estimated_arrival,s.transport_status";
        if(!orders)base+=" GROUP BY x.id,x.sku_id,s.id,s.business_number,s.system_number,x.actual_units,r.reference_numbers,s.source_name,s.estimated_arrival,s.transport_status";
        base+="""
            ), base_grouped AS (
             SELECT id,label,SUM(shipped) shipped_units,CASE WHEN COUNT(received)=COUNT(*) THEN SUM(received) ELSE NULL END received_units,
             GROUP_CONCAT(DISTINCT reference_numbers SEPARATOR '; ') reference_numbers,COUNT(DISTINCT shipment_id) shipment_count
              ,CASE WHEN COUNT(settled)=COUNT(*) THEN SUM(settled) ELSE NULL END settled_units,
             GROUP_CONCAT(DISTINCT source_name SEPARATOR ', ') source_names,
             CASE WHEN COUNT(DISTINCT transport_status)=1 THEN MAX(transport_status) ELSE 'MIXED' END transport_status,
             MAX(estimated_arrival) estimated_arrival,MAX(transport_status='EXCEPTION') has_exception
             FROM facts GROUP BY id,label
            )
            """;
        String received=orders?"CASE WHEN EXISTS(SELECT 1 FROM facts f JOIN actuals e ON e.shipment_id=f.shipment_id AND e.sku_id=f.sku_id WHERE f.id=g.id AND e.unassigned<>0) THEN NULL ELSE g.received_units END":"CASE WHEN g.received_units IS NULL THEN NULL ELSE COALESCE(p.received,0) END";
        base+=", reviewed AS (SELECT g.*, "+received+" actual_received,"+(orders?"NULL progress_pending,0 progress_over":"p.pending progress_pending,p.overreceived progress_over")+" FROM base_grouped g"+(orders?"":" LEFT JOIN progress p ON p.shipment_id=g.id")+"), grouped AS (SELECT id,label,shipped_units,actual_received received_units,reference_numbers,shipment_count,settled_units,source_names,transport_status,estimated_arrival,has_exception,"+(orders?"shipped_units-actual_received-settled_units":"CASE WHEN actual_received IS NULL THEN NULL ELSE progress_pending END")+" pending_units,CASE WHEN actual_received IS NULL THEN NULL ELSE progress_over END overreceived_units FROM reviewed), selected AS (SELECT * FROM grouped WHERE 1=1";
        if(!node.isEmpty()){base+=" AND EXISTS(SELECT 1 FROM facts f WHERE f.id=grouped.id AND "+(node.equals("IN_TRANSIT")?"f.transport_status IN ('DISPATCHED','IN_TRANSIT')":"f.transport_status=?")+")";if(!node.equals("IN_TRANSIT"))args.add(node);}
        if(!search.isBlank()){
            base+=" AND (label LIKE ? OR reference_numbers LIKE ? OR id IN (SELECT "+(orders?"o.id":"s.id")+" FROM production_shipment s JOIN production_shipment_source_line x ON x.site_id=s.site_id AND x.shipment_id=s.id AND x.is_active=TRUE LEFT JOIN production_shipment_allocation a ON a.site_id=x.site_id AND a.source_line_id=x.id AND a.is_active=TRUE LEFT JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id LEFT JOIN production_order o ON o.site_id=l.site_id AND o.id=l.order_id WHERE s.site_id=? AND (x.sku_label LIKE ? OR o.business_number LIKE ? OR o.system_number LIKE ?)))";
            args.addAll(List.of("%"+search+"%","%"+search+"%",c.site(),"%"+search+"%","%"+search+"%","%"+search+"%"));
        }
        base+=switch(filter){case "active" -> " AND (pending_units IS NULL OR overreceived_units IS NULL OR pending_units<>0 OR overreceived_units<>0)";case "pending" -> " AND (received_units IS NULL OR received_units=0)";case "partial" -> " AND received_units>0 AND pending_units>0";case "complete" -> " AND received_units=shipped_units AND pending_units=0 AND overreceived_units=0";default -> "";};
        base+=") ";long total=db.queryForObject(base+"SELECT COUNT(*) FROM selected",Long.class,args.toArray());
        var paging=new ArrayList<>(args);paging.add(size);paging.add((page-1)*size);
        var items=db.queryForList(base+"SELECT * FROM selected ORDER BY id DESC LIMIT ? OFFSET ?",paging.toArray()).stream().map(DestinationReceiptStore::normalized).toList();
        if(!orders&&!items.isEmpty()){
            var detailArgs=new ArrayList<Object>(List.of(c.site()));items.forEach(item->detailArgs.add(item.get("id")));
            String marks=String.join(",",Collections.nCopies(items.size(),"?"));
            var sources=db.queryForList("SELECT DISTINCT x.shipment_id,o.id AS order_id,COALESCE(NULLIF(o.business_number,''),o.system_number) order_number FROM production_shipment_source_line x JOIN production_shipment_allocation a ON a.site_id=x.site_id AND a.source_line_id=x.id AND a.is_active=TRUE JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id JOIN production_order o ON o.site_id=l.site_id AND o.id=l.order_id WHERE x.site_id=? AND x.shipment_id IN ("+marks+") AND x.is_active=TRUE",detailArgs.toArray());
            var refArgs=new ArrayList<Object>(detailArgs);refArgs.add(warehouse);refArgs.add(owner);
            var refs=db.queryForList("SELECT r.shipment_id,r.id,CAST(r.reference_key AS CHAR CHARACTER SET utf8mb4) reference_number FROM fba_reference r JOIN production_shipment s ON s.site_id=r.site_id AND s.id=r.shipment_id AND s.revision=r.shipment_revision JOIN fba_scope f ON f.site_id=r.site_id AND f.id=r.scope_id WHERE r.site_id=? AND r.shipment_id IN ("+marks+") AND f.warehouse_id=? AND f.owner_id=? ORDER BY r.id",refArgs.toArray());
            for(var item:items){String id=item.get("id").toString();item.put("orders",sources.stream().filter(row->row.get("shipment_id").toString().equals(id)).map(DestinationReceiptStore::normalized).toList());item.put("references",refs.stream().filter(row->row.get("shipment_id").toString().equals(id)).map(DestinationReceiptStore::normalized).toList());}
        }
        return Map.of("items",items,"page",page,"page_size",size,"total",total,"group",orders?"order":"shipment");
    }
    private long number(String value){try{long n=Long.parseLong(value);if(n>0)return n;}catch(RuntimeException ignored){}throw new ProductionError(422,"invalid_scope","请选择仓库及货主。");}
    private int page(String value){long n=number(value);if(n>1000000)throw new ProductionError(422,"invalid_page","页码无效。");return (int)n;}
}
