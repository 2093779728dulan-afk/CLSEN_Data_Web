package com.clsen.dataweb.production;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Explicit scope activation and current-basis preview; no second inventory ledger. */
final class FbaSalesAccounting {
    static final String BOOK="FBA_REPORT_BOOK";
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final InventoryService inventory;
    FbaSalesAccounting(JdbcTemplate db,ObjectMapper json,InventoryService inventory){this.db=db;this.json=json;this.inventory=inventory;}
    static boolean enabled(JdbcTemplate db,long site,InventoryService.Key key){
        return db.queryForObject("SELECT COUNT(*) FROM fba_scope s JOIN production_warehouse w ON w.site_id=s.site_id AND w.id=s.warehouse_id WHERE s.site_id=? AND s.warehouse_id=? AND s.owner_id=? AND s.sales_accounting_mode=? AND w.type='FBA' AND w.status='ACTIVE'",Long.class,site,key.warehouse(),key.owner(),BOOK)>0;
    }
    Map<String,Object> preview(ProductionContext c,JsonNode input){
        c.requireWrite();long scope=InventoryService.positive(input,"scope_id");
        var scopes=db.queryForList("SELECT * FROM fba_scope WHERE site_id=? AND id=?",c.site(),scope);
        if(scopes.size()!=1)throw InventoryService.error(404,"fba_scope_conflict","当前FBA范围不存在。");
        var s=scopes.getFirst();long warehouse=InventoryService.n(s.get("warehouse_id")),owner=InventoryService.n(s.get("owner_id"));
        FbaInventoryStore.requireScope(db,c.site(),warehouse,owner);
        inventory.validateReportPublications(c,s,input);
        if(!s.get("report_source_scope_id").toString().equals(input.path("_report_source_scope_id").asText())||!input.path("_trusted_report_sales").isArray())throw InventoryService.error(409,"fba_report_reference_invalid","缺少同范围已发布日报依据。");
        var seen=new HashSet<String>();var changes=new TreeMap<Long,Long>();
        var sourceSkus=new HashSet<Long>();var sourceDates=new HashMap<Long,Set<String>>();
        var snapshots=new FbaInventoryStore(db,json,inventory).snapshotCutoffs(c,s);
        for(var sale:input.path("_trusted_report_sales")){
            long sku=InventoryService.positive(sale,"sku_id"),units=InventoryService.number(sale,"report_units");
            String day=sale.path("business_date").asText();InventoryService.day(day);
            if(!seen.add(day+":"+sku)||sale.path("report_version_ids").isEmpty())throw InventoryService.error(409,"fba_report_reference_invalid","日报日期、SKU或发布版本不完整。");
            if(!InventoryService.day(day).isAfter(InventoryService.day(s.get("cutoff_on").toString())))throw InventoryService.error(409,"before_opening_cutoff","日报早于有效期初。");
            inventory.identity(c.site(),input,sku);
            if(db.queryForObject("SELECT COUNT(*) FROM fba_identity WHERE site_id=? AND scope_id=? AND sku_id=? AND tracked=TRUE",Long.class,c.site(),scope,sku)!=1)throw InventoryService.error(409,"fba_not_tracked","日报SKU尚未启用。");
            sourceSkus.add(sku);sourceDates.computeIfAbsent(sku,k->new TreeSet<>()).add(day);
            if(day.compareTo(snapshots.getOrDefault(sku+":QUALIFIED",""))<=0)continue;
            long manual=db.queryForObject("SELECT COALESCE(SUM(l.units),0) FROM fba_action a JOIN fba_action_line l ON l.site_id=a.site_id AND l.action_id=a.id WHERE a.site_id=? AND a.scope_id=? AND a.status='POSTED' AND a.kind='FULFILLMENT' AND a.business_date=? AND l.sku_id=? AND JSON_EXTRACT(a.payload,'$.report_sales_key') IS NULL",Long.class,c.site(),scope,day,sku);
            long posted=0;
            for(var a:db.queryForList("SELECT payload FROM fba_action WHERE site_id=? AND scope_id=? AND status='POSTED' AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.report_sales_key'))=?",c.site(),scope,"report-sales:"+day+":"+sku))posted=InventoryService.total(posted,json.readTree(a.get("payload").toString()).path("lines").get(0).path("units").asLong());
            changes.merge(sku,InventoryService.subtract(posted,Math.max(0,InventoryService.subtract(units,manual))),InventoryService::total);
        }
        if(input.path("_report_sales_complete").asBoolean())for(var prior:db.queryForList("SELECT payload,business_date FROM fba_action WHERE site_id=? AND scope_id=? AND status='POSTED' AND JSON_EXTRACT(payload,'$.report_sales_key') IS NOT NULL",c.site(),scope)){
            var payload=json.readTree(prior.get("payload").toString());long sku=payload.path("report_sales").path("sku_id").asLong();String day=prior.get("business_date").toString();
            if(seen.contains(day+":"+sku)||day.compareTo(snapshots.getOrDefault(sku+":QUALIFIED",""))<=0)continue;
            inventory.identity(c.site(),input,sku);sourceSkus.add(sku);sourceDates.computeIfAbsent(sku,k->new TreeSet<>()).add(day);
            changes.merge(sku,payload.path("lines").get(0).path("units").asLong(),InventoryService::total);
        }
        var lines=new ArrayList<Map<String,Object>>();var balances=new ArrayList<Object>();
        long delta=0,negative=0,deficit=0;
        for(long sku:new TreeSet<>(sourceSkus)){
            var rows=db.queryForList("SELECT * FROM inventory_balance WHERE site_id=? AND warehouse_id=? AND owner_id=? AND sku_id=?",c.site(),warehouse,owner,sku);
            if(rows.size()!=1)throw InventoryService.error(409,"inventory_not_ready","日报SKU尚未建立库存基准。");
            var b=rows.getFirst();balances.add(b);long before=InventoryService.n(b.get("qualified_units")),change=changes.getOrDefault(sku,0L),after=InventoryService.total(before,change);
            if(change==0)continue;
            if(after<0){negative++;deficit=InventoryService.total(deficit,InventoryService.subtract(0,after));}
            delta=InventoryService.total(delta,change);
            lines.add(Map.of("sku_id",Long.toString(sku),"before",Long.toString(before),"delta",Long.toString(change),"after",Long.toString(after),"report_dates",sourceDates.get(sku)));
        }
        var basis=new LinkedHashMap<String,Object>();basis.put("scope",s);basis.put("balances",balances);basis.put("reports",input.path("_trusted_report_sales"));basis.put("publications",input.path("_report_publications"));basis.put("sales_complete",input.path("_report_sales_complete"));basis.put("snapshots",snapshots);
        basis.put("actions",db.queryForList("SELECT id,revision,status,payload FROM fba_action WHERE site_id=? AND scope_id=? AND kind='FULFILLMENT' ORDER BY id",c.site(),scope));
        basis.put("holds",db.queryForList("SELECT * FROM inventory_hold WHERE site_id=? AND warehouse_id=? AND owner_id=? ORDER BY id",c.site(),warehouse,owner));
        basis.put("reservations",db.queryForList("SELECT * FROM inventory_reservation WHERE site_id=? AND warehouse_id=? AND owner_id=? ORDER BY id",c.site(),warehouse,owner));
        return Map.of("scope_id",Long.toString(scope),"mode",s.get("sales_accounting_mode").toString(),"basis",inventory.commandFingerprint("fba-sales-preview",json.valueToTree(basis)),"lines",lines,"inventory_delta",Long.toString(delta),"negative_skus",Long.toString(negative),"deficit_units",Long.toString(deficit));
    }
    void enable(ProductionContext c,JsonNode input,String token){
        var result=preview(c,input);
        if(!result.get("basis").equals(input.path("expected_basis").asText()))throw InventoryService.error(409,"fba_sales_preview_stale","日报、盘点、余额或占用已变化，请刷新预览。");
        if(BOOK.equals(result.get("mode")))throw InventoryService.error(409,"fba_sales_accounting_enabled","当前范围已经启用，请直接更新库存。");
        long scope=InventoryService.positive(input,"scope_id");String reason=InventoryService.text(input,"reason",2000);
        if(reason.isBlank())throw InventoryService.error(422,"reason_required","请保留本次记账依据。");
        db.update("UPDATE fba_scope SET sales_accounting_mode=?,revision=revision+1 WHERE site_id=? AND id=?",BOOK,c.site(),scope);
        db.update("UPDATE inventory_balance b JOIN fba_scope s ON s.site_id=b.site_id AND s.warehouse_id=b.warehouse_id AND s.owner_id=b.owner_id SET b.quantity_policy=? WHERE s.site_id=? AND s.id=?",BOOK,c.site(),scope);
        long revision=db.queryForObject("SELECT revision FROM fba_scope WHERE site_id=? AND id=?",Long.class,c.site(),scope);
        inventory.audit(c,"fba_scope",scope,revision,token,"REPORT_BOOK_ENABLE",reason,result,Map.of("sales_accounting_mode",BOOK));
    }
}
