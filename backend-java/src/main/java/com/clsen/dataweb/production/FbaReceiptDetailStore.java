package com.clsen.dataweb.production;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

/** Bounded receipt views: outbound bindings and receipt facts, never current stock. */
final class FbaReceiptDetailStore {
    private final JdbcTemplate db;
    private final StoreAccess access;
    FbaReceiptDetailStore(JdbcTemplate db){this(db,null);}
    FbaReceiptDetailStore(JdbcTemplate db,StoreAccess access){this.db=db;this.access=access;}
    private long number(String value){try{long n=Long.parseLong(value);if(n>0)return n;}catch(RuntimeException ignored){}throw new ProductionError(422,"invalid_receipt_scope","请选择明确的仓库、货主和货件或订单。");}
    private List<Map<String,Object>> rows(String sql,Object...args){return db.queryForList(sql,args).stream().map(DestinationReceiptStore::normalized).toList();}
    Object read(ProductionContext c,Map<String,String> q){
        if(access!=null&&q.containsKey("warehouse_id"))access.requireWarehouse(c,number(q.get("warehouse_id")));
        if(!q.getOrDefault("reference_id","").isBlank()&&q.getOrDefault("view","matrix").equals("matrix")&&q.getOrDefault("order_id","").isBlank())return new FbaDispatchPlanStore(db,access).referenceDetails(c,q);
        long warehouse=number(q.get("warehouse_id")),owner=number(q.get("owner_id"));
        var scopes=rows("SELECT id,revision FROM fba_scope WHERE site_id=? AND warehouse_id=? AND owner_id=?",c.site(),warehouse,owner);
        if(scopes.size()!=1)throw new ProductionError(404,"fba_scope_missing","FBA仓库范围尚未就绪。");
        long scope=number(scopes.getFirst().get("id").toString());
        String shipment=q.getOrDefault("shipment_id",""),order=q.getOrDefault("order_id",""),reference=q.getOrDefault("reference_id","");
        if(shipment.isBlank()&&order.isBlank())throw new ProductionError(422,"receipt_context_required","请选择货件或来源订单后查看验收。");
        if(!shipment.isBlank())number(shipment);if(!order.isBlank())number(order);
        String where="s.site_id=? AND s.destination_id=? AND s.owner_id=? AND s.status='CONFIRMED'";
        var args=new ArrayList<Object>(List.of(c.site(),warehouse,owner));
        if(!shipment.isBlank()){where+=" AND s.id=?";args.add(shipment);}
        String allocation="";
        if(!order.isBlank()){
            allocation=" JOIN production_shipment_allocation a ON a.site_id=x.site_id AND a.source_line_id=x.id AND a.is_active=TRUE JOIN production_order_line ol ON ol.site_id=a.site_id AND ol.id=a.order_line_id";
            where+=" AND ol.order_id=?";args.add(order);
        }
        if(db.queryForObject("SELECT COUNT(*) FROM production_shipment s JOIN production_shipment_source_line x ON x.site_id=s.site_id AND x.shipment_id=s.id AND x.is_active=TRUE"+allocation+" WHERE "+where,Long.class,args.toArray())==0)
            throw new ProductionError(404,"receipt_context_missing","当前范围没有明确的已发货来源。");
        boolean split=false;
        if(!reference.isBlank()){
            number(reference);
            var refs=rows("SELECT shipment_id FROM fba_reference WHERE site_id=? AND scope_id=? AND id=?",c.site(),scope,reference);
            if(refs.size()!=1||!refs.getFirst().get("shipment_id").toString().equals(shipment))throw new ProductionError(409,"reference_scope_conflict","货件与当前出货范围不一致。");
            split=db.queryForObject("SELECT COUNT(*) FROM fba_reference WHERE site_id=? AND scope_id=? AND shipment_id=?",Long.class,c.site(),scope,shipment)>1;
        }
        String orderBinding=order.isBlank()?"":" AND (b.allocation_id=a.id OR b.allocation_id IS NULL AND a.units=x.actual_units AND (SELECT COUNT(*) FROM production_shipment_allocation z WHERE z.site_id=x.site_id AND z.source_line_id=x.id AND z.is_active=TRUE)=1)";
        String expected=order.isBlank()?"x.actual_units":"a.units";
        String refFilter=reference.isBlank()?"":" AND e.reference_id="+number(reference);
        String base="""
            WITH source_facts AS (
             SELECT s.id shipment_id,x.sku_id,COALESCE(i.style_id,x.sku_id) style_id,MAX(x.sku_label) sku_label,
            """+expected+" expected, SUM(COALESCE(b.units,0)) mapped, SUM(COALESCE(received.units,0)) received, SUM(COALESCE(settled.units,0)) settled\n"+"""
             FROM production_shipment s
             JOIN production_shipment_source_line x ON x.site_id=s.site_id AND x.shipment_id=s.id AND x.is_active=TRUE
            """+allocation+"\n"+"""
             LEFT JOIN fba_scope f ON f.site_id=s.site_id AND f.warehouse_id=s.destination_id AND f.owner_id=s.owner_id
             LEFT JOIN fba_identity i ON i.site_id=f.site_id AND i.scope_id=f.id AND i.sku_id=x.sku_id
             LEFT JOIN destination_shipment_binding b ON b.site_id=x.site_id AND b.source_line_id=x.id AND b.is_active=TRUE AND b.shipment_revision=s.revision
            """+orderBinding+"\n LEFT JOIN (SELECT v.site_id,v.binding_id,SUM(v.units) units FROM fba_event_allocation v JOIN fba_receipt_event e ON e.site_id=v.site_id AND e.id=v.event_id WHERE 1=1"+refFilter+" GROUP BY v.site_id,v.binding_id) received ON received.site_id=b.site_id AND received.binding_id=b.id\n"+"""
             LEFT JOIN (SELECT site_id,binding_id,SUM(units) units FROM destination_receipt_settlement WHERE status='ACTIVE' GROUP BY site_id,binding_id) settled ON settled.site_id=b.site_id AND settled.binding_id=b.id
             WHERE
            """+where+" GROUP BY "+(order.isBlank()?"x.id":"a.id")+",s.id,x.sku_id,i.style_id,"+expected+"\n), facts AS (SELECT * FROM source_facts"+(order.isBlank()?" UNION ALL SELECT DISTINCT e.shipment_id,e.sku_id,COALESCE(i.style_id,e.sku_id) style_id,COALESCE(i.seller_sku_raw,CAST(e.sku_id AS CHAR)) sku_label,0 expected,0 mapped,0 received,0 settled FROM fba_receipt_event e LEFT JOIN fba_identity i ON i.site_id=e.site_id AND i.scope_id=e.scope_id AND i.sku_id=e.sku_id WHERE e.site_id="+c.site()+" AND e.scope_id="+scope+refFilter+" AND EXISTS(SELECT 1 FROM source_facts f WHERE f.shipment_id=e.shipment_id) AND NOT EXISTS(SELECT 1 FROM source_facts f WHERE f.shipment_id=e.shipment_id AND f.sku_id=e.sku_id)":"")+"), grouped AS (SELECT sku_id,style_id,MAX(sku_label) sku_label,SUM(expected) shipped_units,CASE WHEN SUM(mapped=expected)=COUNT(*) THEN SUM(received) ELSE NULL END received_units,CASE WHEN SUM(mapped=expected)=COUNT(*) THEN SUM(settled) ELSE NULL END settled_units FROM facts GROUP BY sku_id,style_id), unassigned AS (SELECT e.sku_id,SUM(e.units-COALESCE((SELECT SUM(v.units) FROM fba_event_allocation v WHERE v.site_id=e.site_id AND v.event_id=e.id),0)) units FROM fba_receipt_event e WHERE e.site_id="+c.site()+" AND e.scope_id="+scope+refFilter+" AND EXISTS(SELECT 1 FROM facts f WHERE f.shipment_id=e.shipment_id AND f.sku_id=e.sku_id) GROUP BY e.sku_id), adjusted AS (SELECT g.sku_id,g.style_id,g.sku_label,g.shipped_units,"+(order.isBlank()?"g.received_units+COALESCE(u.units,0)":"CASE WHEN COALESCE(u.units,0)=0 THEN g.received_units ELSE NULL END")+" received_units,g.settled_units,COALESCE(u.units,0) unattributed_received_units FROM grouped g LEFT JOIN unassigned u ON u.sku_id=g.sku_id), selected AS (SELECT *,shipped_units-received_units-settled_units pending_units FROM adjusted WHERE 1=1";
        String sku=q.getOrDefault("sku_id","");if(!sku.isBlank()){number(sku);base+=" AND sku_id=?";args.add(sku);}
        String searchSkus=q.getOrDefault("search_sku_ids","");
        if(q.getOrDefault("search_empty","0").equals("1"))base+=" AND 1=0";
        if(!searchSkus.isBlank()){
            String[] ids=searchSkus.split(",");if(ids.length>1000)throw new ProductionError(422,"receipt_search_too_broad","匹配规格过多，请缩小查找范围。");
            for(String id:ids)number(id);base+=" AND sku_id IN ("+String.join(",",Collections.nCopies(ids.length,"?"))+")";args.addAll(List.of(ids));
        }
        String query=q.getOrDefault("q","").trim();if(!query.isBlank()){base+=" AND sku_label LIKE ?";args.add("%"+query+"%");}
        String state=q.getOrDefault("state","all");
        base+=switch(state){case "all"->"";case "active"->" AND (received_units IS NULL OR shipped_units-received_units-settled_units<>0)";case "review"->" AND (received_units IS NULL OR shipped_units-received_units-settled_units<0)";default->throw new ProductionError(422,"invalid_receipt_state","验收筛选无效。");};
        base+=") ";
        var summary=rows(base+"SELECT COALESCE(SUM(shipped_units),0) shipped_units,CASE WHEN COUNT(received_units)=COUNT(*) THEN COALESCE(SUM(received_units),0) ELSE NULL END received_units,CASE WHEN COUNT(pending_units)=COUNT(*) THEN COALESCE(SUM(GREATEST(pending_units,0)),0) ELSE NULL END pending_units,CASE WHEN COUNT(pending_units)=COUNT(*) THEN COALESCE(SUM(GREATEST(-pending_units,0)),0) ELSE NULL END overreceived_units,COALESCE(SUM(unattributed_received_units),0) unattributed_received_units,CASE WHEN COUNT(settled_units)=COUNT(*) THEN COALESCE(SUM(settled_units),0) ELSE NULL END settled_units,COUNT(*) sku_count FROM selected",args.toArray()).getFirst();
        if(split){summary.put("shipped_units",null);summary.put("pending_units",null);summary.put("settled_units",null);summary.put("overreceived_units",null);}
        int page=(int)number(q.getOrDefault("page","1"));if(page>1000000)throw new ProductionError(422,"invalid_page","页码无效。");
        String view=q.getOrDefault("view","matrix");
        var result=new LinkedHashMap<String,Object>();result.put("summary",summary);result.put("scope_revision",scopes.getFirst().get("revision"));result.put("as_of",java.time.Instant.now().toString());result.put("page",page);result.put("reference_allocation_unknown",split);result.put("view",view);
        if(view.equals("sku-events")){
            if(sku.isBlank())throw new ProductionError(422,"receipt_sku_required","请选择具体SKU查看记录。");
            events(c,q,scope,result,page,shipment,order,reference,sku);return result;
        }
        if(!view.equals("matrix"))throw new ProductionError(422,"invalid_receipt_view","验收查看方式无效。");
        long total=db.queryForObject(base+"SELECT COUNT(DISTINCT style_id) FROM selected",Long.class,args.toArray());
        var paged=new ArrayList<Object>(args);paged.add((page-1)*20);
        var items=rows(base+"SELECT s.* FROM selected s JOIN (SELECT DISTINCT style_id FROM selected ORDER BY style_id LIMIT 20 OFFSET ?) p ON p.style_id=s.style_id ORDER BY s.style_id,s.sku_id LIMIT 1001",paged.toArray());
        if(items.size()>1000)throw new ProductionError(422,"receipt_scope_too_large","当前款式规格过多，请缩小查找范围。");
        if(split)for(var item:items){item.put("shipped_units",null);item.put("pending_units",null);item.put("settled_units",null);}
        result.put("items",items);result.put("total",total);result.put("page_size",20);return result;
    }
    private void events(ProductionContext c,Map<String,String> q,long scope,Map<String,Object> result,int page,String shipment,String order,String reference,String sku){
        var args=new ArrayList<Object>(List.of(c.site(),scope,sku));
        String filter="e.site_id=? AND e.scope_id=? AND e.sku_id=?";
        if(!shipment.isBlank()){filter+=" AND e.shipment_id=?";args.add(shipment);}
        if(!reference.isBlank()){filter+=" AND e.reference_id=?";args.add(reference);}
        String assigned="e.units";
        if(!order.isBlank()){
            assigned="(SELECT SUM(v.units) FROM fba_event_allocation v JOIN destination_shipment_binding b ON b.site_id=v.site_id AND b.id=v.binding_id JOIN production_shipment_allocation a ON a.site_id=b.site_id AND (a.id=b.allocation_id OR b.allocation_id IS NULL AND a.source_line_id=b.source_line_id AND a.units=b.units AND (SELECT COUNT(*) FROM production_shipment_allocation z WHERE z.site_id=a.site_id AND z.source_line_id=a.source_line_id AND z.is_active=TRUE)=1) JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id WHERE v.site_id=e.site_id AND v.event_id=e.id AND a.is_active=TRUE AND l.order_id="+number(order)+")";
            filter+=" AND "+assigned+" IS NOT NULL";
        }
        String from=q.getOrDefault("from_on",""),to=q.getOrDefault("to_on","");
        String quality="(SELECT quality FROM inventory_event i WHERE i.site_id=e.site_id AND i.document_kind='fba_receipt' AND i.document_id=e.id LIMIT 1)";
        result.put("quality_totals",rows("SELECT "+quality+" quality,SUM("+assigned+") units FROM fba_receipt_event e WHERE "+filter+" GROUP BY quality",args.toArray()));
        for(String day:List.of(from,to))if(!day.isBlank())try{java.time.LocalDate.parse(day);}catch(java.time.DateTimeException ex){throw new ProductionError(422,"receipt_date_invalid","请选择有效业务日期。");}
        if(!from.isBlank()){filter+=" AND e.business_date>=?";args.add(from);}if(!to.isBlank()){filter+=" AND e.business_date<=?";args.add(to);}
        if(!from.isBlank()&&!to.isBlank()&&from.compareTo(to)>0)throw new ProductionError(422,"receipt_date_invalid","开始日期不能晚于结束日期。");
        long total=db.queryForObject("SELECT COUNT(*) FROM fba_receipt_event e WHERE "+filter,Long.class,args.toArray());
        var paging=new ArrayList<Object>(args);paging.add((page-1)*50);
        var events=rows("SELECT e.id,e.batch_id,e.business_date,e.occurred_local,e.created_at,(SELECT i.actor_name FROM inventory_event i WHERE i.site_id=e.site_id AND i.document_kind='fba_receipt' AND i.document_id=e.id LIMIT 1) actor_name,e.source_kind,e.evidence,e.correction_of,"+assigned+" units,CAST(r.reference_key AS CHAR CHARACTER SET utf8mb4) reference_number,(SELECT quality FROM inventory_event i WHERE i.site_id=e.site_id AND i.document_kind='fba_receipt' AND i.document_id=e.id LIMIT 1) quality FROM fba_receipt_event e LEFT JOIN fba_reference r ON r.site_id=e.site_id AND r.id=e.reference_id WHERE "+filter+" ORDER BY e.business_date DESC,e.id DESC LIMIT 50 OFFSET ?",paging.toArray());
        if(!events.isEmpty()){
            var ids=new ArrayList<Object>(List.of(c.site()));events.forEach(event->ids.add(event.get("id")));
            var linkArgs=new ArrayList<Object>(ids);linkArgs.addAll(ids);
            String marks=String.join(",",Collections.nCopies(events.size(),"?"));
            var links=rows("SELECT v.event_id,v.batch_id,v.source_row,v.units,b.filename,'COVERAGE' relation FROM fba_report_coverage v JOIN fba_receipt_batch b ON b.site_id=v.site_id AND b.id=v.batch_id WHERE v.site_id=? AND v.event_id IN ("+marks+") UNION ALL SELECT v.event_id,v.batch_id,v.source_row,v.confirmed_units units,b.filename,'SAME' relation FROM fba_receipt_resolution v JOIN fba_receipt_batch b ON b.site_id=v.site_id AND b.id=v.batch_id WHERE v.site_id=? AND v.event_id IN ("+marks+") AND v.decision='SAME' ORDER BY batch_id,source_row",linkArgs.toArray());
            var orders=rows("SELECT v.event_id,l.order_id,COALESCE(NULLIF(o.business_number,''),o.system_number) order_number,SUM(v.units) units FROM fba_event_allocation v JOIN destination_shipment_binding b ON b.site_id=v.site_id AND b.id=v.binding_id JOIN production_shipment_allocation a ON a.site_id=b.site_id AND a.is_active=TRUE AND (a.id=b.allocation_id OR b.allocation_id IS NULL AND a.source_line_id=b.source_line_id AND a.units=b.units AND (SELECT COUNT(*) FROM production_shipment_allocation z WHERE z.site_id=a.site_id AND z.source_line_id=a.source_line_id AND z.is_active=TRUE)=1) JOIN production_order_line l ON l.site_id=a.site_id AND l.id=a.order_line_id JOIN production_order o ON o.site_id=l.site_id AND o.id=l.order_id WHERE v.site_id=? AND v.event_id IN ("+String.join(",",Collections.nCopies(events.size(),"?"))+")"+(order.isBlank()?"":" AND l.order_id="+number(order))+" GROUP BY v.event_id,l.order_id,o.business_number,o.system_number",ids.toArray());
            for(var event:events){event.put("report_links",links.stream().filter(link->link.get("event_id").equals(event.get("id"))).toList());event.put("order_allocations",orders.stream().filter(item->item.get("event_id").equals(event.get("id"))).toList());}
        }
        result.put("items",events);result.put("total",total);result.put("page_size",50);result.put("period_units",rows("SELECT COALESCE(SUM("+assigned+"),0) units FROM fba_receipt_event e WHERE "+filter,args.toArray()).getFirst().get("units"));
    }
}
