package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import tools.jackson.databind.JsonNode;

class FbaNegativeBookDatabaseTest {
    FbaUnifiedReceiptsDatabaseTest f;
    @BeforeAll static void connect(){FbaUnifiedReceiptsDatabaseTest.connect();}
    @BeforeEach void fixture()throws Exception{f=new FbaUnifiedReceiptsDatabaseTest();f.setup();}
    Map<String,Object> sale(long units){return Map.of("sku_id","1001","report_units",Long.toString(units),"business_date","2026-11-06","occurred_at","2026-11-06T23:59:59-08:00","report_version_ids",List.of("77"));}
    Map<String,Object> fields(long units){return new LinkedHashMap<>(Map.of("scope_id",f.scope,"_report_source_scope_id","1","_trusted_report_sales",List.of(sale(units)),"_trusted_report_returns",List.of(),"_report_set_complete",false,"reason","SIM published daily accounting"));}
    JsonNode enableBody(long units){var fields=fields(units);var preview=f.call("fba-sales/preview",fields);fields.put("expected_basis",preview.path("basis").asText());return f.body(fields);}
    JsonNode enable(long units){return f.command("fba-sales-negative-enable",enableBody(units));}
    JsonNode sync(long units){return f.call("fba-report-sync",fields(units));}
    long stockEvents(){return FbaUnifiedReceiptsDatabaseTest.db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,f.site);}
    @Test void explicitActivationPostsNegativeOnceAndPreservesStrictOtherBuckets(){
        var preview=f.call("fba-sales/preview",fields(1));assertEquals("-1",preview.path("inventory_delta").asText());assertEquals(0,f.balance(1001));
        var body=enableBody(1);var first=f.command("fba-sales-negative-enable",body);assertEquals(first,f.command("fba-sales-negative-enable",body));assertEquals(-1,f.balance(1001));
        long count=stockEvents();sync(1);assertEquals(-1,f.balance(1001));assertEquals(count,stockEvents());
        var item=first.path("stock").path("items").valueStream().filter(x->x.path("sku_id").asText().equals("1001")).findFirst().orElseThrow();
        assertEquals("-1",item.path("on_hand_units").asText());assertEquals("0",item.path("free_available_units").asText());
        assertThrows(Exception.class,()->FbaUnifiedReceiptsDatabaseTest.db.update("UPDATE inventory_balance SET pending_units=-1 WHERE site_id=? AND sku_id=1001",f.site));
    }
    @Test void strictModeCannotBeBypassedByClientFlag(){
        var input=fields(1);input.put("allow_negative",true);
        assertEquals("insufficient_available_stock",assertThrows(ProductionError.class,()->f.call("fba-report-sync",input)).code);
        assertEquals(0,f.balance(1001));assertEquals(0,stockEvents());
    }
    @Test void stalePreviewRollsBackScopeModeAndAllSales(){
        var body=enableBody(1);FbaUnifiedReceiptsDatabaseTest.db.update("UPDATE inventory_balance SET revision=revision+1 WHERE site_id=?",f.site);
        assertEquals("fba_sales_preview_stale",assertThrows(ProductionError.class,()->f.command("fba-sales-negative-enable",body)).code);
        assertEquals("STRICT",FbaUnifiedReceiptsDatabaseTest.db.queryForObject("SELECT sales_accounting_mode FROM fba_scope WHERE site_id=? AND id=?",String.class,f.site,f.scope));assertEquals(0,stockEvents());
    }
    @Test void reportRevisionWithdrawalAndPositiveReceiptWorkAcrossZero(){
        enable(3);assertEquals(-3,f.balance(1001));sync(2);assertEquals(-2,f.balance(1001));sync(4);assertEquals(-4,f.balance(1001));
        f.confirm(f.draft(List.of(f.line("1",1001,"1",f.binding))));assertEquals(-3,f.balance(1001));
        sync(0);assertEquals(1,f.balance(1001));
    }
    @Test void ordinaryManualDispatchIsNotAllowedToDeepenNegativeBook(){
        enable(1);var body=new LinkedHashMap<String,Object>(Map.of("physical_fact_confirmed",true,"scope_id",f.scope,"kind","FULFILLMENT","event_key","SIM-real-extra","occurred_at","2026-11-07T12:00:00-08:00","reason","SIM actual extra dispatch","lines",List.of(Map.of("sku_id","1001","units","1","source_event_ref","SIM-real-extra-line","customer_order_ref","SIM-ORDER"))));
        long count=stockEvents();assertEquals("insufficient_available_stock",assertThrows(ProductionError.class,()->f.call("fba-actions",body)).code);assertEquals(-1,f.balance(1001));assertEquals(count,stockEvents());
    }
    @Test void backfilledManualSaleCoveredByDailyDoesNotDebitAgain(){
        enable(1);
        f.call("fba-actions",Map.of("physical_fact_confirmed",true,"scope_id",f.scope,"kind","FULFILLMENT","event_key","SIM-covered","occurred_at","2026-11-06T12:00:00-08:00","reason","SIM covered original sale","lines",List.of(Map.of("sku_id","1001","units","1","source_event_ref","SIM-covered-line","customer_order_ref","SIM-ORDER"))));
        assertEquals(-1,f.balance(1001));sync(1);assertEquals(-1,f.balance(1001));
    }
    @Test void concurrentActivationDifferentKeysDebitsOnlyOnce()throws Exception{
        var a=enableBody(1);var b=enableBody(1);var pool=Executors.newFixedThreadPool(2);
        try{var jobs=pool.invokeAll(List.<Callable<Boolean>>of(()->{try{f.command("fba-sales-negative-enable",a);return true;}catch(ProductionError e){assertEquals("fba_sales_preview_stale",e.code);return false;}},()->{try{f.command("fba-sales-negative-enable",b);return true;}catch(ProductionError e){assertEquals("fba_sales_preview_stale",e.code);return false;}}));assertEquals(1,jobs.stream().filter(j->{try{return j.get();}catch(Exception e){throw new RuntimeException(e);}}).count());}
        finally{pool.shutdownNow();}assertEquals(-1,f.balance(1001));
    }
    @Test void stocktakeZeroCoversOlderReportWithoutGivingStockBackTwice(){
        enable(1);f.countSku(1001,"0","2026-11-07");assertEquals(0,f.balance(1001));sync(0);assertEquals(0,f.balance(1001));
    }

    @Test void negativeBookDoesNotEraseOccupancyOrUnknownQuality(){
        enable(2);
        FbaUnifiedReceiptsDatabaseTest.db.update("INSERT INTO inventory_hold(site_id,warehouse_id,owner_id,sku_id,units,reason) VALUES(?,2,1,1001,1,'SIM prior hold')",f.site);
        var current=FbaUnifiedReceiptsDatabaseTest.json.valueToTree(FbaUnifiedReceiptsDatabaseTest.tx.execute(t->f.inventory.read(f.actor,"fba-state",Map.of("warehouse_id","2"))));
        var item=current.path("stock").path("items").get(0);
        assertEquals("shortage",item.path("state").asText());assertTrue(item.path("free_available_units").isNull());
        FbaUnifiedReceiptsDatabaseTest.db.update("UPDATE inventory_balance SET unassessed_units=1 WHERE site_id=? AND sku_id=1001",f.site);
        assertEquals("inventory_not_ready",assertThrows(ProductionError.class,()->sync(3)).code);assertEquals(-2,f.balance(1001));
    }
    @Test void pendingPhysicalReturnAndQualificationImproveNegativeWithoutRequiringZero(){
        enable(3);
        var input=fields(3);input.put("_trusted_report_returns",List.of(Map.of("sku_id","1001","units","1","quality","PENDING","reason_code","UNCLASSIFIED","source_event_ref","SIM-return","customer_order_ref","SIM-ORDER","occurred_at","2026-11-08T12:00:00-08:00","report_version_ids",List.of("78"))));
        f.call("fba-report-sync",input);assertEquals(-3,f.balance(1001));long count=stockEvents();f.call("fba-report-sync",input);assertEquals(count,stockEvents());
        f.call("fba-quality",Map.of("scope_id",f.scope,"expected_revision",f.scopeRevision(),"from_quality","PENDING","target_quality","QUALIFIED","business_date","2026-11-09","reason","SIM inspected physical return","lines",List.of(Map.of("sku_id","1001","units","1"))));
        assertEquals(-2,f.balance(1001));
        assertThrows(ProductionError.class,()->f.call("fba-quality",Map.of("scope_id",f.scope,"expected_revision",f.scopeRevision(),"from_quality","QUALIFIED","target_quality","PENDING","business_date","2026-11-10","reason","SIM cannot move negative physical quantity","lines",List.of(Map.of("sku_id","1001","units","1")))));
        assertEquals(-2,f.balance(1001));
    }
    @Test void reversingCoveredManualSaleKeepsDailyDebitUnderNegativeBalance(){
        enable(2);
        f.call("fba-actions",Map.of("physical_fact_confirmed",true,"scope_id",f.scope,"kind","FULFILLMENT","event_key","SIM-covered-reverse","occurred_at","2026-11-06T12:00:00-08:00","reason","SIM covered original sale","lines",List.of(Map.of("sku_id","1001","units","1","source_event_ref","SIM-covered-reverse-line","customer_order_ref","SIM-ORDER"))));
        long action=FbaUnifiedReceiptsDatabaseTest.db.queryForObject("SELECT id FROM fba_action WHERE site_id=? AND event_key=?",Long.class,f.site,"SIM-covered-reverse");
        f.call("fba-action-reverse",Map.of("action_id",Long.toString(action),"expected_revision","1","reason","SIM reverse manual duplicate while retaining published daily"));assertEquals(-2,f.balance(1001));sync(2);assertEquals(-2,f.balance(1001));
    }
    @Test void activationRequiresWriteScopeAndCurrentSourceVersions(){
        var body=enableBody(1);var changed=(tools.jackson.databind.node.ObjectNode)body.deepCopy();((tools.jackson.databind.node.ObjectNode)changed.path("_trusted_report_sales").get(0)).set("report_version_ids",FbaUnifiedReceiptsDatabaseTest.json.valueToTree(List.of("78")));
        assertEquals("fba_sales_preview_stale",assertThrows(ProductionError.class,()->f.command("fba-sales-negative-enable",changed)).code);
        var viewer=new ProductionContext(f.site,2,Set.of("viewer"),"SIM viewer");
        assertThrows(ProductionError.class,()->FbaUnifiedReceiptsDatabaseTest.tx.execute(t->f.inventory.command(viewer,"fba-sales-negative-enable",body,body.path("operation_token").asText())));
        var foreign=fields(1);foreign.put("scope_id",f.scope+999999);assertThrows(ProductionError.class,()->f.call("fba-sales/preview",foreign));
        assertEquals(0,f.balance(1001));assertEquals(0,stockEvents());
    }

    @Test void positiveReturnCorrectionUsesWholeCommandNetButCannotRemoveConsumedReceipt(){
        enable(4);
        var line=new LinkedHashMap<String,Object>(Map.of("sku_id","1001","units","1","quality","QUALIFIED","reason_code","UNCLASSIFIED","source_event_ref","SIM-return-correction","customer_order_ref","SIM-ORDER","occurred_at","2026-11-08T12:00:00-08:00","report_version_ids",List.of("78")));
        var input=fields(4);input.put("_trusted_report_returns",List.of(line));f.call("fba-report-sync",input);assertEquals(-3,f.balance(1001));
        line.put("units","2");input.put("_trusted_report_returns",List.of(line));f.call("fba-report-sync",input);assertEquals(-2,f.balance(1001));
        long count=stockEvents();line.put("units","1");input.put("_trusted_report_returns",List.of(line));assertEquals("insufficient_available_stock",assertThrows(ProductionError.class,()->f.call("fba-report-sync",input)).code);assertEquals(-2,f.balance(1001));assertEquals(count,stockEvents());
    }

    @Test void withdrawnSalesStillReverseWhenPhysicalReturnsRemainUnresolved(){
        enable(2);var input=fields(0);input.put("_trusted_report_sales",List.of());input.put("_report_sales_complete",true);
        f.call("fba-report-sync",input);assertEquals(0,f.balance(1001));long count=stockEvents();f.call("fba-report-sync",input);assertEquals(count,stockEvents());
        sync(1);f.countSku(1001,"0","2026-11-07");f.call("fba-report-sync",input);assertEquals(0,f.balance(1001));
    }
    @Test void activationPreviewIncludesUncoveredWithdrawalCreditAndBindsCompleteness(){
        f.confirm(f.draft(List.of(f.line("1",1001,"2",f.binding))));sync(1);assertEquals(1,f.balance(1001));
        var input=fields(0);input.put("_trusted_report_sales",List.of());input.put("_report_sales_complete",true);
        var preview=f.call("fba-sales/preview",input);assertEquals("1",preview.path("inventory_delta").asText());input.put("expected_basis",preview.path("basis").asText());
        input.put("_report_sales_complete",false);assertEquals("fba_sales_preview_stale",assertThrows(ProductionError.class,()->f.call("fba-sales-negative-enable",input)).code);
        input.put("_report_sales_complete",true);f.call("fba-sales-negative-enable",input);assertEquals(2,f.balance(1001));
    }

    @Test void newlyConnectedSkuInheritsEnabledScopePolicyWithoutCreatingStock(){
        enable(1);f.removeNewIdentity();long count=stockEvents();f.call("fba-extend-identities",f.extension());
        assertEquals("FBA_REPORT_BOOK",FbaUnifiedReceiptsDatabaseTest.db.queryForObject("SELECT quantity_policy FROM inventory_balance WHERE site_id=? AND sku_id=1002",String.class,f.site));assertEquals(0,f.balance(1002));assertEquals(count,stockEvents());assertEquals(-1,f.balance(1001));
    }
}
