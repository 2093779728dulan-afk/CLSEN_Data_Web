package com.clsen.dataweb.production;
import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
class FbaUnifiedReceiptsDatabaseTest {
    static JdbcTemplate db;
    static TransactionTemplate tx;
    static ObjectMapper json;
    InventoryService inventory;
    ProductionContext actor;
    long site,scope,shipment,binding,secondBinding;
    static final Map<String,Object> CATALOG=Map.of( "1001",Map.of("sku_id","1001","style_id","2001","code","SIM-BLACK-L","label","SIM-BLACK-L","status","active","catalog_version","DEMO_LOCAL_ONLY-v1"), "1002",Map.of("sku_id","1002","style_id","2001","code","SIM-BLACK-M","label","SIM-BLACK-M","status","active","catalog_version","DEMO_LOCAL_ONLY-v1"));
    @BeforeAll static void connect() {
        String url=System.getenv("FBA_TEST_JDBC_URL");
        if(url==null||!url.startsWith("jdbc:mysql://127.0.0.1:")||!url.contains("/clsen_fba_contract?"))throw new IllegalStateException("Explicit owned FBA test schema required");
        Flyway.configure().dataSource(url,System.getenv("FBA_TEST_MIGRATION_USER"),System.getenv("FBA_TEST_MIGRATION_PASSWORD")).load().migrate();
        var source=new DriverManagerDataSource(url,System.getenv("FBA_TEST_RUNTIME_USER"),System.getenv("FBA_TEST_RUNTIME_PASSWORD"));
        db=new JdbcTemplate(source);
        tx=new TransactionTemplate(new DataSourceTransactionManager(source));
        json=new ObjectMapper();
    }
    @BeforeEach void setup()throws Exception {
        site=2_000_000_000L+Math.abs(UUID.randomUUID().getMostSignificantBits()%1_000_000_000L);
        actor=new ProductionContext(site,1,Set.of("data_manager"),"SIMULATED unified receipt test");
        inventory=new InventoryService(db,json,"demo_fixed");
        var enabled=InventoryService.class.getDeclaredField("fbaEnabled");
        enabled.setAccessible(true);
        enabled.setBoolean(inventory,true);
        tx.executeWithoutResult(t-> {
            db.update("INSERT INTO production_warehouse(site_id,id,name,type,country,profile) VALUES(?,2,'SIM FBA','FBA','US',?)",site,"{\"seller_account\":\"SIM\",\"marketplace\":\"amazon_us\"}");
            db.update("INSERT INTO production_shipment(site_id,system_number,status,destination_id,destination_type,owner_id,cartons) VALUES(?,'SIM-SHIP','CONFIRMED',2,'FBA',1,'[]')",site);
            shipment=last();
            binding=source(1001,100);
            secondBinding=source(1002,20);
        });
        var init=new LinkedHashMap<String,Object>();
        init.putAll(Map.of("warehouse_id","2","owner_id","1","owner_name","SIM owner","seller_account","SIM","marketplace","amazon_us","report_source_scope_id","1","store_evidence","SIM store","cutoff_on","2026-10-01","reason","SIM explicit zero opening"));
        init.putAll(Map.of("explicit_zero_opening",true,"simulated",true,"_fba_scope",Map.of("id","1","seller_account","SIM","marketplace","amazon_us"),"_fba_identities",Map.of("1001",Map.of("seller_sku","SIM-BLACK-L","match",Base64.getEncoder().encodeToString("SIM-BLACK-L".getBytes())),"1002",Map.of("seller_sku","SIM-BLACK-M","match",Base64.getEncoder().encodeToString("SIM-BLACK-M".getBytes()))),"identities",List.of(Map.of("sku_id","1001","seller_sku","SIM-BLACK-L","fnsku","SIM-FN1","asin","SIM-AS1","reason","SIM identity"),Map.of("sku_id","1002","seller_sku","SIM-BLACK-M","fnsku","SIM-FN2","asin","SIM-AS2","reason","SIM identity"))));
        scope=call("fba-scopes",init).path("scopes").get(0).path("id").asLong();
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM fba_identity WHERE site_id=? AND scope_id=? AND tracked=TRUE",Long.class,site,scope));
        call("fba-tracking",Map.of("scope_id",scope,"expected_revision","1","sku_ids",List.of("1001","1002"),"reason","SIM tracked"));
        reference();
    }
    Map<String,Object> currentReportBody(String source,String day,String expected) {
        var row=new LinkedHashMap<String,Object>();row.put("sku_id","1001");row.put("seller_sku","SIM-BLACK-L");row.put("source_row","2");row.put("available","17");row.put("on_hand",null);row.put("reserved",null);row.put("unsellable",null);
        return Map.of("scope_id",scope,"source_id",source,"expected_latest_id",expected,"report_confirmed",true,"reason","SIM dated inventory report, not another receipt","_verified_current_inventory",Map.of("source_id",source,"scope_id",Long.toString(scope),"snapshot_on",day,"catalog_version","DEMO_LOCAL_ONLY-v1","rows",List.of(row),"excluded_rows",List.of()));
    }
    @Test void currentPolicyReportsNeverPostStockAndChooseLatestReportDate() {
        var original=db.queryForList("SELECT * FROM inventory_balance WHERE site_id=? ORDER BY sku_id",site);long count=events();
        var input=body(currentReportBody("b".repeat(64),"2026-11-21","0"));var saved=command("fba-inventory-report",input);assertEquals(saved,command("fba-inventory-report",input));
        String latest=saved.path("latest").path("id").asText();assertEquals("17",saved.path("latest").path("rows").get(0).path("available").asText());assertTrue(saved.path("latest").path("rows").get(0).path("on_hand").isNull());
        var older=call("fba-inventory-report",currentReportBody("c".repeat(64),"2026-11-20",latest));assertEquals(latest,older.path("latest").path("id").asText());assertEquals(2,older.path("history").size());
        assertEquals(2,call("fba-inventory-report",currentReportBody("c".repeat(64),"2026-11-20",latest)).path("history").size());
        assertEquals("fba_inventory_report_conflict",assertThrows(ProductionError.class,()->call("fba-inventory-report",currentReportBody("d".repeat(64),"2026-11-22","0"))).code);
        var forged=new HashMap<String,Object>(currentReportBody("d".repeat(64),"2026-11-22",latest));forged.remove("_verified_current_inventory");assertThrows(ProductionError.class,()->call("fba-inventory-report",forged));
        assertEquals(original,db.queryForList("SELECT * FROM inventory_balance WHERE site_id=? ORDER BY sku_id",site));assertEquals(count,events());
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM fba_receipt_event WHERE site_id=?",Long.class,site));
    }
    @Test void currentPolicyRegisteredQuantitiesUseConfirmedManifest() {
        db.update("UPDATE production_shipment SET business_date=? WHERE site_id=? AND id=?",java.time.LocalDate.now(java.time.ZoneId.of("America/Los_Angeles")),site,shipment);
        var store=new WarehouseTransitStore(db,json,inventory);
        var unknown=json.valueToTree(tx.execute(t->store.summary(actor,java.time.Instant.now())));
        assertEquals(2,unknown.path("totals").path("unknown_sources").asInt());
        long reference=currentReference();dispatchPlan(reference,"0",List.of(Map.of("binding_id",Long.toString(binding),"units","60")));
        var partial=json.valueToTree(tx.execute(t->store.summary(actor,java.time.Instant.now())));assertEquals("60",partial.path("totals").path("unregistered_units").asText());
        dispatchPlan(reference,"1",List.of(Map.of("binding_id",Long.toString(binding),"units","100"),Map.of("binding_id",Long.toString(secondBinding),"units","20")));
        var known=json.valueToTree(tx.execute(t->store.summary(actor,java.time.Instant.now())));
        assertEquals(0,known.path("totals").path("unknown_sources").asInt());assertEquals("120",known.path("totals").path("unregistered_units").asText());
        var source=json.valueToTree(tx.execute(t->new FbaDispatchPlanStore(db).currentTransitSources(actor,Map.of("warehouse_id","2","owner_id","1"),java.time.LocalDate.now())));
        assertEquals("100",source.get(0).path("registered_units").asText());assertTrue(Set.of("1","true").contains(source.get(0).path("fba_registered").asText()));
    }
    @Test void currentPolicyKeepsUnregisteredShipmentsInPendingOnly() {
        db.update("DELETE FROM fba_reference WHERE site_id=? AND shipment_id=?",site,shipment);
        assertEquals(0,referenceFollowup().path("items").size());
        var pending=json.valueToTree(tx.execute(t->inventory.read(actor,"warehouse-transit",Map.of("projection","followup","group","reference","registration","pending","warehouse_id","2","owner_id","1","state","all"))));
        assertEquals(1,pending.path("items").size());assertTrue(pending.path("items").get(0).path("reference_id").isNull());
    }
    void transitCoverageFixture() {
        var source=Map.of("source_kind","REAL_SOURCE","source_id","a".repeat(64),"snapshot_on","2026-10-01","rows",List.of(Map.of("sku_id","1001","source_row","2","transit_units","10"),Map.of("sku_id","1002","source_row","3","transit_units","8")));
        db.update("UPDATE inventory_scope SET opening_metadata=? WHERE site_id=? AND warehouse_id=2 AND owner_id=1",json.writeValueAsString(Map.of("quantity_basis","FBA_REAL_SNAPSHOT","snapshot",source)),site);
    }
    Map<String,Object> transitCoverageBody(long amount,long expected) {
        return Map.of("scope_id",scope,"source_id","a".repeat(64),"_verified_historical_source","a".repeat(64),"business_date","2026-11-21","included_confirmed",true,"reason","SIM inventory already includes these units","lines",List.of(Map.of("sku_id","1001","source_row","2","units",Long.toString(amount),"expected_settled",Long.toString(expected))));
    }
    long transitNet() {return json.valueToTree(tx.execute(t->inventory.read(actor,"fba-scopes/"+scope,Map.of()))).path("transit_receipts").valueStream().mapToLong(v->v.path("units").asLong()).sum();}
    @Test void transitCoverageDoesNotChangeStockAndCanBeReversed() {
        transitCoverageFixture();var stock=db.queryForList("SELECT * FROM inventory_balance WHERE site_id=? ORDER BY sku_id",site);long events=db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,site);
        var input=body(transitCoverageBody(6,0));var first=command("fba-transit-settle",input);
        assertEquals("0",first.path("inventory_delta").asText());assertEquals(first,command("fba-transit-settle",input));assertEquals(6,transitNet());
        assertEquals("fba_transit_revision_conflict",assertThrows(ProductionError.class,()->call("fba-transit-settle",transitCoverageBody(6,0))).code);
        assertEquals("fba_historical_quantity_conflict",assertThrows(ProductionError.class,()->call("fba-transit-settle",transitCoverageBody(5,6))).code);
        var reverse=new HashMap<String,Object>(transitCoverageBody(6,6));reverse.put("reversal_confirmed",true);reverse.put("lines",List.of(Map.of("sku_id","1001","source_row","2","units","6","expected_settled","6","coverage_id",first.path("lines").get(0).path("id").asText())));
        call("fba-transit-reverse",reverse);assertEquals(0,transitNet());
        var repeated=new HashMap<String,Object>(reverse);repeated.put("lines",List.of(Map.of("sku_id","1001","source_row","2","units","6","expected_settled","0","coverage_id",first.path("lines").get(0).path("id").asText())));
        assertEquals("fba_transit_reversal_conflict",assertThrows(ProductionError.class,()->call("fba-transit-reverse",repeated)).code);
        call("fba-transit-settle",transitCoverageBody(10,0));assertEquals(10,transitNet());
        assertEquals(stock,db.queryForList("SELECT * FROM inventory_balance WHERE site_id=? ORDER BY sku_id",site));assertEquals(events,db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,site));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM fba_receipt_event WHERE site_id=?",Long.class,site));
    }
    @Test void transitCoverageChecksScopeIdentityAndRollsBackWholeCommand() throws Exception {
        transitCoverageFixture();
        var future=new HashMap<String,Object>(transitCoverageBody(1,0));future.put("business_date",java.time.LocalDate.now(java.time.ZoneId.of("America/Los_Angeles")).plusDays(1).toString());
        assertEquals("fba_transit_date_invalid",assertThrows(ProductionError.class,()->call("fba-transit-settle",future)).code);
        var missing=new HashMap<String,Object>(transitCoverageBody(1,0));missing.put("included_confirmed",false);
        assertEquals("fba_transit_confirmation_required",assertThrows(ProductionError.class,()->call("fba-transit-settle",missing)).code);
        var forged=new HashMap<String,Object>(transitCoverageBody(1,0));forged.put("_verified_historical_source","wrong");
        assertEquals("fba_historical_source_conflict",assertThrows(ProductionError.class,()->call("fba-transit-settle",forged)).code);
        var atomic=new HashMap<String,Object>(transitCoverageBody(1,0));atomic.put("lines",List.of(Map.of("sku_id","1001","source_row","2","units","1","expected_settled","0"),Map.of("sku_id","1002","source_row","wrong","units","1","expected_settled","0")));
        assertThrows(ProductionError.class,()->call("fba-transit-settle",atomic));assertEquals(0,transitNet());
        var stale=(tools.jackson.databind.node.ObjectNode)body(transitCoverageBody(1,0));((tools.jackson.databind.node.ObjectNode)stale.path("_catalog").path("1001")).put("status","inactive");
        assertThrows(ProductionError.class,()->command("fba-transit-settle",stale));
        var viewer=new ProductionContext(site,2,Set.of("viewer"),"SIM viewer");var input=body(transitCoverageBody(1,0));
        assertThrows(ProductionError.class,()->tx.execute(t->inventory.command(viewer,"fba-transit-settle",input,input.path("operation_token").asText())));
        var foreign=new HashMap<String,Object>(transitCoverageBody(1,0));foreign.put("scope_id",scope+999999);
        assertThrows(ProductionError.class,()->call("fba-transit-settle",foreign));
        var pool=Executors.newFixedThreadPool(2);
        try {
            var results=pool.invokeAll(List.of(()->{try{call("fba-transit-settle",transitCoverageBody(6,0));return "ok";}catch(ProductionError e){return e.code;}},()->{try{call("fba-transit-settle",transitCoverageBody(6,0));return "ok";}catch(ProductionError e){return e.code;}}));
            assertEquals(Set.of("ok","fba_transit_revision_conflict"),Set.of(results.get(0).get(),results.get(1).get()));assertEquals(6,transitNet());
        } finally {pool.shutdownNow();}
    }
    long last() {
        return db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
    }
    long source(long sku,long units) {
        db.update("INSERT INTO production_shipment_source_line(site_id,shipment_id,sku_id,sku_label,catalog_version,actual_units) VALUES(?,?,?,'SIM','DEMO_LOCAL_ONLY-v1',?)",site,shipment,sku,units);
        long source=last();
        db.update("INSERT INTO destination_shipment_binding(site_id,shipment_id,source_line_id,carton_id,sku_id,units,shipment_revision,actor_id,actor_name,reason) VALUES(?,?,?,'',?,?,1,1,'SIM','SIM source')",site,shipment,source,sku,units);
        return last();
    }
    JsonNode body(Map<String,?> values) {
        var result=(tools.jackson.databind.node.ObjectNode)json.valueToTree(values);
        for(var entry:values.entrySet())if(entry.getValue() instanceof Number)result.put(entry.getKey(),entry.getValue().toString());
        result.put("operation_token",UUID.randomUUID().toString());
        result.set("_catalog",json.valueToTree(CATALOG));
        if(result.path("draft_payload").isObject()&&!result.path("draft_payload").has("reference_link_id")){
            var references=db.queryForList("SELECT id FROM fba_reference WHERE site_id=? AND shipment_id=?",site,shipment);
            if(references.size()==1)((tools.jackson.databind.node.ObjectNode)result.path("draft_payload")).put("reference_link_id",references.getFirst().get("id").toString());
        }
        return result;
    }
    JsonNode command(String path,JsonNode value) {
        return json.valueToTree(tx.execute(t->inventory.command(actor,path,value,value.path("operation_token").asText())));
    }
    JsonNode call(String path,Map<String,?> values) {
        return command(path,body(values));
    }
    long balance(long sku) {
        return db.queryForObject("SELECT qualified_units FROM inventory_balance WHERE site_id=? AND warehouse_id=2 AND owner_id=1 AND sku_id=?",Long.class,site,sku);
    }
    long events() {
        return db.queryForObject("SELECT COUNT(*) FROM fba_receipt_event WHERE site_id=?",Long.class,site);
    }
    Map<String,Object> line(String id,long sku,String quantity,long source) {
        return new LinkedHashMap<>(Map.of("line_id",id,"sku_id",Long.toString(sku),"quantity",quantity,"selected",true,"allocations",quantity.equals("0")?List.of():List.of(Map.of("binding_id",Long.toString(source),"units",quantity))));
    }
    JsonNode draft(List<Map<String,Object>> lines) {
        return call("fba-unified-save",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","draft_payload",Map.of("business_date","2026-11-05","reason","SIM actual warehouse acceptance","lines",lines)));
    }
    JsonNode confirm(JsonNode draft) {
        return call("fba-unified-confirm",Map.of("batch_id",draft.path("id").asText(),"expected_revision",draft.path("revision").asText()));
    }
    @Test void ledgerTotalsIncludeOpeningCountAndItsReversal() {
        tx.executeWithoutResult(t->inventory.recordFbaOpening(actor,new InventoryService.Key(2,1,1001),10,UUID.randomUUID().toString(),"SIM opening","2026-10-01"));
        var current=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-state",Map.of("warehouse_id","2"))));
        assertEquals("10",current.path("ledger_totals").get(0).path("units").asText());
        call("fba-stocktake",Map.of("scope_id",Long.toString(scope),"expected_revision",scopeRevision(),"business_date","2026-12-05","reason","SIM closing count","lines",List.of(Map.of("sku_id","1001","units","12","balance_revision",db.queryForObject("SELECT revision FROM inventory_balance WHERE site_id=? AND warehouse_id=2 AND owner_id=1 AND sku_id=1001",String.class,site)))));
        var counted=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-state",Map.of("warehouse_id","2"))));
        assertEquals("12",counted.path("ledger_totals").get(0).path("units").asText());
        long document=db.queryForObject("SELECT MAX(id) FROM inventory_document WHERE site_id=?",Long.class,site);
        call("documents/"+document+"/reverse",Map.of("expected_revision","2","warehouse_id","2","owner_id","1","reason","SIM reverse count"));
        var reversed=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-state",Map.of("warehouse_id","2"))));
        assertEquals("10",reversed.path("ledger_totals").get(0).path("units").asText());
        assertEquals(10,balance(1001));
        for(var total:reversed.path("ledger_totals"))assertEquals(Long.toString(scope),total.path("scope_id").asText());
    }
    @Test void historicalReportExcludesOnlyUnprocessedRowsBeforeCutoffAndRetainsFacts() {
        var originals=new ArrayList<Map<String,Object>>();
        originals.add(reportRow(2,"10"));originals.add(reportRow(3,"-1"));
        var sameDay=new LinkedHashMap<>(reportRow(4,"3"));sameDay.put("business_date","2026-12-05");originals.add(sameDay);
        var later=new LinkedHashMap<>(reportRow(5,"4"));later.put("business_date","2026-12-06");originals.add(later);
        originals.add(reportRow(6,"2"));
        var request=Map.of("scope_id",Long.toString(scope),"filename","SIM mixed historical.csv","file_base64",Base64.getEncoder().encodeToString("SIM unchanged original".getBytes()),"_parsed",Map.of("rows",originals,"issues",List.of()));
        var report=call("fba-uploads",request);
        var decisions=new ArrayList<Map<String,Object>>();
        decisions.add(Map.of("source_row","2","decision","NEW","event_key","SIM original receipt","reason","SIM actual physical receipt","allocations",List.of(Map.of("binding_id",Long.toString(binding),"units","10"))));
        for(int i=3;i<=6;i++)decisions.add(Map.of("source_row",Integer.toString(i),"decision","PENDING"));
        var saved=call("fba-batch-save",Map.of("batch_id",report.path("id").asText(),"expected_revision","1","decisions",decisions,"reason","SIM partial receipt"));
        var posted=call("fba-batch-confirm",Map.of("batch_id",saved.path("id").asText(),"expected_revision",saved.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM confirm original receipt"));
        long beforeEvents=events();
        var archive=body(Map.of("batch_id",report.path("id").asText(),"expected_revision",posted.path("revision").asText(),"history_before","2026-12-05","reason","SIM user closing baseline; keep previous reports as history"));
        var result=command("fba-batch-history",archive);
        assertEquals(result,command("fba-batch-history",archive));
        assertEquals("PARTIAL",result.path("status").asText());assertEquals("2",result.path("history_rows").asText());assertEquals("2",result.path("pending_rows").asText());
        assertEquals(1,result.path("resolved").size());assertEquals(beforeEvents,events());assertEquals(10,balance(1001));
        assertEquals("HISTORY",result.path("rows").get(1).path("posting_block").asText());assertNotEquals("HISTORY",result.path("rows").get(2).path("posting_block").asText());
        var duplicate=call("fba-uploads",request);assertTrue(duplicate.path("exact_file_duplicate").asBoolean());assertEquals("2",duplicate.path("history_rows").asText());
        assertEquals("fba_history_read_only",assertThrows(ProductionError.class,()->call("fba-batch-confirm",Map.of("batch_id",report.path("id").asText(),"expected_revision",result.path("revision").asText(),"source_rows",List.of("3"),"reason","SIM cannot receive archived negative row"))).code);
        var forged=(tools.jackson.databind.node.ArrayNode)result.path("decisions").deepCopy();((tools.jackson.databind.node.ObjectNode)forged.get(1)).put("decision","NEW");
        assertEquals("fba_history_read_only",assertThrows(ProductionError.class,()->call("fba-batch-save",Map.of("batch_id",report.path("id").asText(),"expected_revision",result.path("revision").asText(),"decisions",forged,"reason","SIM cannot reactivate history"))).code);
        assertEquals("fba_revision_conflict",assertThrows(ProductionError.class,()->call("fba-batch-history",Map.of("batch_id",report.path("id").asText(),"expected_revision",posted.path("revision").asText(),"history_before","2026-12-05","reason","SIM stale"))).code);
        var state=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-state",Map.of("warehouse_id","2"))));
        var summary=state.path("batches").get(0);assertEquals("2",summary.path("history_rows").asText());assertEquals("2",summary.path("pending_rows").asText());
        assertEquals(beforeEvents,events());assertEquals(10,balance(1001));
    }
    @ParameterizedTest @CsvSource({"false","true"})
    void mixedHistoricalReportEndsAfterRemainingRowsAreConfirmed(boolean unified) {
        var old=new LinkedHashMap<>(reportRow(2,"2"));old.put("business_date","2026-11-02");
        var report=call("fba-uploads",Map.of("scope_id",scope,"filename","SIM mixed completion.csv","file_base64",Base64.getEncoder().encodeToString("SIM mixed completion".getBytes()),"_parsed",Map.of("rows",List.of(old,reportRow(3,"3")),"issues",List.of())));
        var archived=call("fba-batch-history",Map.of("batch_id",report.path("id").asText(),"expected_revision","1","history_before","2026-11-03","reason","SIM baseline"));
        assertEquals(0,balance(1001));assertEquals(0,events());
        if(unified) {
            var active=line("1",1001,"3",binding);active.put("batch_id",report.path("id").asText());active.put("source_row","3");
            confirm(draft(List.of(active)));
        } else {
            var decisions=(tools.jackson.databind.node.ArrayNode)archived.path("decisions").deepCopy();
            var active=decisions.addObject();active.put("source_row","3");active.put("decision","NEW");active.put("event_key","SIM active after history");active.put("reason","SIM actual receipt");
            active.putArray("allocations").addObject().put("binding_id",Long.toString(binding)).put("units","3");
            var saved=call("fba-batch-save",Map.of("batch_id",report.path("id").asText(),"expected_revision",archived.path("revision").asText(),"decisions",decisions,"reason","SIM keep history and review active row"));
            call("fba-batch-confirm",Map.of("batch_id",report.path("id").asText(),"expected_revision",saved.path("revision").asText(),"source_rows",List.of("3"),"reason","SIM actual active receipt"));
        }
        var state=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-state",Map.of("warehouse_id","2"))));
        JsonNode summary=null;for(var batch:state.path("batches"))if(batch.path("id").asText().equals(report.path("id").asText()))summary=batch;
        assertNotNull(summary);assertEquals("ABANDONED",summary.path("status").asText());assertEquals("0",summary.path("pending_rows").asText());assertEquals("1",summary.path("history_rows").asText());
        assertEquals(3,balance(1001));assertEquals(1,events());
    }
    @Test void whollyHistoricalReportEndsWithoutAnyReceiptOrBalanceChange() {
        var report=upload("SIM historical report","4");
        var result=call("fba-batch-history",Map.of("batch_id",report.path("id").asText(),"expected_revision","1","history_before","2026-12-05","reason","SIM closing baseline"));
        assertEquals("ABANDONED",result.path("status").asText());assertEquals("1",result.path("history_rows").asText());assertEquals("0",result.path("pending_rows").asText());
        assertTrue(result.path("resolved").isEmpty());assertEquals(0,events());assertEquals(0,balance(1001));
        assertEquals("HISTORY",result.path("history").get(result.path("history").size()-1).path("operation_kind").asText());
    }
    @Test void historyDecisionRequiresWriteRoleOwnSiteAndValidDate() {
        var report=upload("SIM permission history","4");
        var request=body(Map.of("batch_id",report.path("id").asText(),"expected_revision","1","history_before","2026-12-05","reason","SIM history permission"));
        var viewer=new ProductionContext(site,1,Set.of("viewer"),"SIM viewer");
        assertThrows(ProductionError.class,()->tx.execute(t->inventory.command(viewer,"fba-batch-history",request,request.path("operation_token").asText())));
        var otherSite=new ProductionContext(site+1,1,Set.of("data_manager"),"SIM other site");
        assertThrows(ProductionError.class,()->tx.execute(t->inventory.command(otherSite,"fba-batch-history",request,request.path("operation_token").asText())));
        assertEquals("fba_history_date_invalid",assertThrows(ProductionError.class,()->call("fba-batch-history",Map.of("batch_id",report.path("id").asText(),"expected_revision","1","history_before","2026-02-30","reason","SIM invalid date"))).code);
        assertEquals(0,events());assertEquals(0,balance(1001));
    }
    void reference() {
        if(db.queryForObject("SELECT COUNT(*) FROM fba_reference WHERE site_id=? AND scope_id=? AND reference_key=?",Long.class,site,scope,"SIM-REF".getBytes())>0)return;
        call("fba-references",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","reference_id","SIM-REF","reason","SIM confirmed platform reference"));
    }
    Map<String,Object> reportRow(int number,String quantity) {
        return Map.of("source_row",number,"raw",Map.of("MSKU","SIM-BLACK-L","FNSKU","SIM-FN1","ASIN","SIM-AS1","Store","SIM store","Country","US","Reference ID","SIM-REF","Event Type","Receipts","Disposition","SELLABLE","Date and Time","2026-11-05T10:00:00-08:00"),"quantity",quantity,"occurred_at","2026-11-05T10:00:00-08:00","business_date","2026-11-05","seller_match",Base64.getEncoder().encodeToString("SIM-BLACK-L".getBytes()),"fingerprint",String.format("%064d",Integer.parseInt(quantity)),"same_file_candidates",List.of());
    }
    JsonNode upload(String file,String quantity) {
        return call("fba-uploads",Map.of("scope_id",scope,"filename",file+".csv","file_base64",Base64.getEncoder().encodeToString(file.getBytes()),"_parsed",Map.of("rows",List.of(reportRow(2,quantity)),"issues",List.of())));
    }
    JsonNode followup(Map<String,String> extra) {
        var query=new HashMap<String,String>(Map.of("warehouse_id","2","owner_id","1","state","all"));
        query.putAll(extra);
        return json.valueToTree(tx.execute(t->new FbaInboundFollowupStore(db).read(actor,query)));
    }
    JsonNode variant(String file,String change) {
        var row=new LinkedHashMap<String,Object>(reportRow(2,change.equals("quantity")?"45":"40"));
        var raw=new LinkedHashMap<String,Object>((Map<String,Object>)row.get("raw"));
        raw.put("Title",change.equals("title")?"SIM updated title":"SIM original title");
        if(change.equals("reconciled"))raw.put("Reconciled Quantity","39");
        if(change.equals("date")){raw.put("Date and Time","2026-11-06T10:00:00-08:00");row.put("business_date","2026-11-06");row.put("occurred_at","2026-11-06T10:00:00-08:00");}
        row.put("raw",raw);row.put("fingerprint",String.format("%064x",file.hashCode()&0x7fffffff));
        return call("fba-uploads",Map.of("scope_id",scope,"filename",file+".csv","file_base64",Base64.getEncoder().encodeToString(file.getBytes()),"_parsed",Map.of("rows",List.of(row),"issues",List.of())));
    }
    Map<String,Object> reportLine(JsonNode report) {
        var line=line("1",1001,report.path("rows").get(0).path("quantity").asText(),binding);
        line.put("batch_id",report.path("id").asText());line.put("source_row","2");return line;
    }
    @ParameterizedTest @CsvSource({"title,true","reconciled,true","quantity,false","date,false"})
    void businessReviewRequiresAnExplicitDecisionForChangedReports(String change,boolean sameAllowed) {
        var original=variant("SIM-original-report","original");confirm(draft(List.of(reportLine(original))));
        var updated=variant("SIM-changed-"+change,change);
        var candidate=updated.path("rows").get(0).path("business_candidates").get(0);
        assertEquals(sameAllowed,candidate.path("same_allowed").asBoolean());
        var line=reportLine(updated);var pending=draft(List.of(line));
        assertThrows(ProductionError.class,()->confirm(pending));assertEquals(40,balance(1001));
        if(sameAllowed){line.put("decision","SAME");line.put("existing_event_id",candidate.path("id").asText());line.put("allocations",List.of());confirm(draft(List.of(line)));assertEquals(40,balance(1001));assertEquals(1,events());}
        else{line.put("independent_occurrence",true);assertThrows(ProductionError.class,()->confirm(draft(List.of(line))));line.put("independent_reason","SIM separate physical arrival checked against receipt document");confirm(draft(List.of(line)));assertEquals(change.equals("quantity")?85:80,balance(1001));}
    }


    @Test void businessReviewRechecksTwoDraftsAtConfirmation() {
        var first=variant("SIM-first-draft","original");var second=variant("SIM-second-draft","title");
        var firstDraft=draft(List.of(reportLine(first)));var secondDraft=draft(List.of(reportLine(second)));
        confirm(firstDraft);assertThrows(ProductionError.class,()->confirm(secondDraft));assertEquals(40,balance(1001));assertEquals(1,events());
    }
    @Test void businessReviewIncludesLegacyResolutionsWithoutConfirmedUnits() {
        var original=variant("SIM-legacy-original","original");confirm(draft(List.of(reportLine(original))));
        db.update("UPDATE fba_receipt_resolution SET confirmed_units=NULL,source_fingerprint=NULL WHERE site_id=?",site);
        var updated=variant("SIM-legacy-title","title");var candidate=updated.path("rows").get(0).path("business_candidates").get(0);assertTrue(candidate.path("same_allowed").asBoolean());
        var line=reportLine(updated);line.put("decision","SAME");line.put("existing_event_id",candidate.path("id").asText());line.put("allocations",List.of());confirm(draft(List.of(line)));assertEquals(40,balance(1001));assertEquals(1,events());
        var history=receiptDetail(Map.of("view","sku-events","sku_id","1001"));assertEquals(2,history.path("items").get(0).path("report_links").size());
    }
    JsonNode receiptDetail(Map<String,String> extra) {
        var query=new HashMap<String,String>(Map.of("warehouse_id","2","owner_id","1","shipment_id",Long.toString(shipment)));query.putAll(extra);
        return json.valueToTree(tx.execute(t->new FbaReceiptDetailStore(db).read(actor,query)));
    }
    @Test void receiptDetailsKeepUnexpectedSkuAndDoNotOffsetOtherPendingGoods() {
        db.update("UPDATE destination_shipment_binding SET is_active=FALSE WHERE site_id=? AND id=?",site,secondBinding);
        db.update("UPDATE production_shipment_source_line SET is_active=FALSE WHERE site_id=? AND sku_id=1002",site);
        var row=new LinkedHashMap<String,Object>(reportRow(2,"3"));
        var raw=new LinkedHashMap<String,Object>((Map<String,Object>)row.get("raw"));raw.put("MSKU","SIM-BLACK-M");raw.put("FNSKU","SIM-FN2");raw.put("ASIN","SIM-AS2");row.put("raw",raw);row.put("seller_match",Base64.getEncoder().encodeToString("SIM-BLACK-M".getBytes()));
        var report=call("fba-uploads",Map.of("scope_id",scope,"filename","SIM unexpected SKU.csv","file_base64",Base64.getEncoder().encodeToString("SIM unexpected SKU".getBytes()),"_parsed",Map.of("rows",List.of(row),"issues",List.of())));
        var decision=Map.of("source_row","2","decision","NEW","event_key","SIM-unexpected-sku","reason","SIM physical report unexpectedly received another SKU","source_excess_units","3","source_excess_reason","SIM checked original platform and packing difference","allocations",List.of());
        var saved=call("fba-batch-save",Map.of("batch_id",report.path("id").asText(),"expected_revision","1","reason","SIM explicit difference","decisions",List.of(decision)));
        call("fba-batch-confirm",Map.of("batch_id",saved.path("id").asText(),"expected_revision",saved.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM verified original report"));
        var detail=receiptDetail(Map.of());assertEquals(2,detail.path("items").size());assertEquals("3",detail.path("summary").path("received_units").asText());assertEquals("100",detail.path("summary").path("pending_units").asText());assertEquals("3",detail.path("summary").path("overreceived_units").asText());
        var list=followup(Map.of()).path("items").get(0);assertEquals("3",list.path("received_units").asText());assertEquals("100",list.path("pending_units").asText());assertEquals("3",list.path("overreceived_units").asText());
    }
    @Test void receiptDetailsKeepZeroReceiptsAndSeparateEventsFromReportEvidence() {
        confirm(draft(List.of(line("1",1001,"40",binding))));
        var detail=receiptDetail(Map.of());assertEquals("120",detail.path("summary").path("shipped_units").asText());assertEquals("40",detail.path("summary").path("received_units").asText());assertEquals(2,detail.path("items").size());
        var eventsView=receiptDetail(Map.of("view","sku-events","sku_id","1001","from_on","2026-11-05","to_on","2026-11-05"));assertEquals(1,eventsView.path("items").size());assertEquals("40",eventsView.path("period_units").asText());
        assertThrows(ProductionError.class,()->receiptDetail(Map.of("owner_id","2")));
        assertThrows(ProductionError.class,()->receiptDetail(Map.of("order_id","99999999")));
        assertThrows(ProductionError.class,()->receiptDetail(Map.of("view","sku-events","sku_id","1001","from_on","2026-11-06","to_on","2026-11-05")));
        call("fba-references",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","reference_id","SIM-SECOND","reason","SIM multiple references"));
        String first=db.queryForObject("SELECT id FROM fba_reference WHERE site_id=? AND scope_id=? AND reference_key=?",Long.class,site,scope,"SIM-REF".getBytes()).toString();
        var split=receiptDetail(Map.of("reference_id",first));assertTrue(split.path("summary").path("shipped_units").isNull());assertTrue(split.path("summary").path("pending_units").isNull());assertEquals("40",split.path("summary").path("received_units").asText());
    }
    long followupOrder(String name,long source,long units) {
        db.update("INSERT INTO production_order(site_id,system_number,business_number,status) VALUES(?,?,?,'CONFIRMED')",site,name,name);
        long order=last();
        db.update("INSERT INTO production_order_line(site_id,order_id,sku_id,sku_label,catalog_version,expected_units) VALUES(?,?,1001,'SIM','DEMO_LOCAL_ONLY-v1',?)",site,order,units);
        long line=last();
        db.update("INSERT INTO production_shipment_allocation(site_id,source_line_id,order_line_id,units) VALUES(?,?,?,?)",site,source,line,units);
        return order;
    }
    @Test void followupKeepsExplicitOrderReceiptsAndDoesNotMultiplyReferences() {
        tx.executeWithoutResult(t->{
            long source=db.queryForObject("SELECT source_line_id FROM destination_shipment_binding WHERE id=?",Long.class,binding);
            followupOrder("SIM-ORDER-A",source,60);
            followupOrder("SIM-ORDER-B",source,40);
            long a=db.queryForObject("SELECT id FROM production_shipment_allocation WHERE site_id=? AND source_line_id=? ORDER BY id LIMIT 1",Long.class,site,source);
            long b=db.queryForObject("SELECT id FROM production_shipment_allocation WHERE site_id=? AND source_line_id=? ORDER BY id DESC LIMIT 1",Long.class,site,source);
            db.update("UPDATE destination_shipment_binding SET units=60,allocation_id=? WHERE id=?",a,binding);
            db.update("INSERT INTO destination_shipment_binding(site_id,shipment_id,source_line_id,allocation_id,carton_id,sku_id,units,shipment_revision,actor_id,actor_name,reason) VALUES(?,?,?,?, '',1001,40,1,1,'SIM','SIM split')",site,shipment,source,b);
        });
        confirm(draft(List.of(line("1",1001,"30",binding))));
        call("fba-references",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","reference_id","SIM-REF-SECOND","reason","SIM multi reference"));
        var shipments=followup(Map.of()).path("items");
        assertEquals(1,shipments.size());assertEquals("120",shipments.get(0).path("shipped_units").asText());
        var destination=json.valueToTree(tx.execute(t->new DestinationReceiptStore(db,json,inventory).state(actor,shipment)));
        assertEquals("30",destination.path("bindings").get(0).path("received_units").asText());assertEquals("SIM-ORDER-A",destination.path("bindings").get(0).path("order_number").asText());
        assertEquals("30",shipments.get(0).path("received_units").asText());assertEquals(2,shipments.get(0).path("references").size());
        var orders=followup(Map.of("group","order")).path("items");assertEquals(2,orders.size());
        for(var order:orders){boolean first=order.path("label").asText().equals("SIM-ORDER-A");assertEquals(first?"60":"40",order.path("shipped_units").asText());assertEquals(first?"30":"0",order.path("received_units").asText());}
        assertEquals("100",followup(Map.of("sku_id","1001")).path("items").get(0).path("shipped_units").asText());
        long orderA=db.queryForObject("SELECT id FROM production_order WHERE site_id=? AND business_number='SIM-ORDER-A'",Long.class,site);
        var detail=receiptDetail(Map.of("order_id",Long.toString(orderA),"sku_id","1001"));assertEquals("60",detail.path("summary").path("shipped_units").asText());assertEquals("30",detail.path("summary").path("received_units").asText());
        var history=receiptDetail(Map.of("order_id",Long.toString(orderA),"sku_id","1001","view","sku-events"));assertEquals("30",history.path("period_units").asText());assertEquals(1,history.path("items").get(0).path("order_allocations").size());assertEquals("SIM-ORDER-A",history.path("items").get(0).path("order_allocations").get(0).path("order_number").asText());

        assertEquals(0,followup(Map.of("owner_id","999")).path("items").size());
        assertEquals(0,followup(Map.of("q","missing-fictional-order")).path("items").size());
        assertEquals(1,followup(Map.of("q","SIM-ORDER-A")).path("items").size());
    }
    @Test void followupReceiptPreviewIncludesReceiptsInAnotherWarehouse() {
        long orderLine=tx.execute(t->{
            for(long warehouse:List.of(3L,4L)){
                db.update("INSERT INTO production_warehouse(site_id,id,name,type,country) VALUES(?,?,'SIM own warehouse','OWN','CN')",site,warehouse);
                db.update("INSERT INTO inventory_scope(site_id,warehouse_id,owner_id,warehouse_name,owner_name,cutoff_on,source_reference,opening_token) VALUES(?,?,1,'SIM own','SIM owner','2026-10-01',?,?)",site,warehouse,"SIM-CROSS-"+warehouse,UUID.randomUUID().toString());
                db.update("INSERT INTO inventory_balance(site_id,warehouse_id,owner_id,sku_id,sku_label,catalog_version) VALUES(?,?,1,1001,'SIM','DEMO_LOCAL_ONLY-v1')",site,warehouse);
            }
            db.update("INSERT INTO production_order(site_id,system_number,status) VALUES(?,'SIM-CROSS-ORDER','CONFIRMED')",site);long order=last();
            db.update("INSERT INTO production_order_line(site_id,order_id,sku_id,sku_label,catalog_version,expected_units,produced_units) VALUES(?,?,1001,'SIM','DEMO_LOCAL_ONLY-v1',100,120)",site,order);return last();
        });
        var drafts=new ArrayList<JsonNode>();var previews=new ArrayList<JsonNode>();
        for(String warehouse:List.of("3","4")){
            var draft=call("documents",Map.of("kind","IN","warehouse_id",warehouse,"owner_id","1","business_date","2026-11-05","reason","SIM actual receipt","lines",List.of(Map.of("sku_id","1001","units","1","quality","QUALIFIED","purpose","PRODUCTION_RECEIPT","production_allocations",List.of(Map.of("order_line_id",Long.toString(orderLine),"units","1"))))));
            drafts.add(draft);previews.add(call("documents/"+draft.path("id").asText()+"/preview",Map.of("expected_revision",draft.path("revision").asText())));
        }
        call("documents/"+drafts.get(1).path("id").asText()+"/confirm",Map.of("expected_revision",drafts.get(1).path("revision").asText(),"preview_hash",previews.get(1).path("preview_hash").asText()));
        assertEquals("inventory_revision_conflict",assertThrows(ProductionError.class,()->call("documents/"+drafts.get(0).path("id").asText()+"/confirm",Map.of("expected_revision",drafts.get(0).path("revision").asText(),"preview_hash",previews.get(0).path("preview_hash").asText()))).code);
    }
    @Test void followupBatchBindingsReuseConfirmedAllocations() {
        tx.executeWithoutResult(t->{
            long source=db.queryForObject("SELECT source_line_id FROM destination_shipment_binding WHERE id=?",Long.class,binding);
            followupOrder("SIM-BATCH-A",source,60);followupOrder("SIM-BATCH-B",source,40);
            db.update("UPDATE production_shipment SET dispatch_purpose='WAREHOUSE_DISPATCH',cartons=NULL WHERE site_id=? AND id=?",site,shipment);
            new DestinationReceiptBindingStore(db,json).syncBatch(actor,shipment,1,"CONFIRMED");
            assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM destination_shipment_binding WHERE site_id=? AND shipment_id=? AND sku_id=1001 AND is_active=TRUE AND allocation_id IS NOT NULL",Long.class,site,shipment));
        });
        var orders=followup(Map.of("group","order")).path("items");assertEquals(2,orders.size());
        for(var order:orders)assertEquals("0",order.path("received_units").asText());
    }
    @Test void followupDoesNotGuessSharedSkuAllocationOrCallSettlementsReceipts() {
        tx.executeWithoutResult(t->{
            long source=db.queryForObject("SELECT source_line_id FROM destination_shipment_binding WHERE id=?",Long.class,binding);
            followupOrder("SIM-UNKNOWN-A",source,60);followupOrder("SIM-UNKNOWN-B",source,40);
        });
        var orders=followup(Map.of("group","order")).path("items");
        assertEquals(2,orders.size());for(var order:orders)assertTrue(order.path("received_units").isNull());
        assertEquals("0",followup(Map.of()).path("items").get(0).path("received_units").asText());
        assertEquals(0,followup(Map.of("page","2")).path("items").size());
        assertEquals("invalid_state",assertThrows(ProductionError.class,()->followup(Map.of("state","invalid"))).code);
        tx.executeWithoutResult(t->db.update("INSERT INTO destination_receipt_settlement(site_id,binding_id,units,reason,actor_id,actor_name,operation_token) SELECT site_id,id,units,'SIM verified difference',1,'SIM',? FROM destination_shipment_binding WHERE site_id=? AND shipment_id=? AND is_active=TRUE",UUID.randomUUID().toString(),site,shipment));
        var settled=followup(Map.of()).path("items").get(0);assertEquals("0",settled.path("received_units").asText());assertEquals("120",settled.path("settled_units").asText());
        assertEquals(0,followup(Map.of("state","active")).path("items").size());
    }
    @Test void originalReportExcessKeepsInventoryAndSourceAllocationSeparate() {
        reference();
        var report=upload("SIM-original-over-receipt","102");
        var decision=new LinkedHashMap<String,Object>(Map.of("source_row","2","decision","NEW","event_key","SIM-original-excess","reason","SIM original report received 102 against 100 shipped","allocations",List.of(Map.of("binding_id",Long.toString(binding),"units","100"))));
        var saved=call("fba-batch-save",Map.of("batch_id",report.path("id").asText(),"expected_revision","1","reason","SIM source difference","decisions",List.of(decision)));
        assertEquals("fba_allocation_invalid",assertThrows(ProductionError.class,()->call("fba-batch-confirm",Map.of("batch_id",saved.path("id").asText(),"expected_revision",saved.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM missing excess decision"))).code);
        assertEquals(0,balance(1001));
        decision.put("source_excess_units","3");
        decision.put("source_excess_reason","SIM original report differs from packing list");
        var wrong=call("fba-batch-save",Map.of("batch_id",saved.path("id").asText(),"expected_revision",saved.path("revision").asText(),"reason","SIM invalid difference","decisions",List.of(decision)));
        assertThrows(ProductionError.class,()->call("fba-batch-confirm",Map.of("batch_id",wrong.path("id").asText(),"expected_revision",wrong.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM invalid difference")));
        decision.put("source_excess_units","2");
        var valid=call("fba-batch-save",Map.of("batch_id",wrong.path("id").asText(),"expected_revision",wrong.path("revision").asText(),"reason","SIM verified difference","decisions",List.of(decision)));
        var command=body(Map.of("batch_id",valid.path("id").asText(),"expected_revision",valid.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM original receipt quantity remains 102"));
        var posted=command("fba-batch-confirm",command);
        assertEquals(posted,command("fba-batch-confirm",command));
        assertEquals(102,balance(1001));
        var receipt=receiptDetail(Map.of());assertEquals("102",receipt.path("summary").path("received_units").asText());assertEquals("20",receipt.path("summary").path("pending_units").asText());assertEquals("2",receipt.path("summary").path("overreceived_units").asText());
        var excessSku=receiptDetail(Map.of("sku_id","1001"));assertEquals("-2",excessSku.path("items").get(0).path("pending_units").asText());

        assertEquals(100,db.queryForObject("SELECT SUM(units) FROM fba_event_allocation WHERE site_id=? AND binding_id=?",Long.class,site,binding));
        assertEquals(0,balance(1002));
        assertEquals(1,events());
    }
    @Test void missingReferenceKeepsDraftButRequiresExplicitReferenceBeforePosting() {
        db.update("DELETE FROM fba_reference WHERE site_id=?",site);
        var draft=draft(List.of(line("1",1001,"60",binding),line("2",1002,"4",secondBinding),line("3",1002,"0",secondBinding)));
        assertEquals(0,balance(1001));
        assertEquals(0,events());
        var restored=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-batches/"+draft.path("id").asText(),Map.of())));
        assertEquals("60",restored.path("draft_payload").path("lines").get(0).path("quantity").asText());
        var payload=body(Map.of("batch_id",draft.path("id").asText(),"expected_revision",draft.path("revision").asText()));
        var missingCommand=payload;
        assertEquals("fba_reference_required",assertThrows(ProductionError.class,()->command("fba-unified-confirm",missingCommand)).code);
        reference();
        var resumed=call("fba-unified-save",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","batch_id",draft.path("id").asText(),"expected_revision",draft.path("revision").asText(),"draft_payload",json.convertValue(restored.path("draft_payload"),Map.class)));
        payload=body(Map.of("batch_id",resumed.path("id").asText(),"expected_revision",resumed.path("revision").asText()));
        var posted=command("fba-unified-confirm",payload);
        assertEquals("64",posted.path("added_units").asText());
        assertEquals(posted,command("fba-unified-confirm",payload));
        assertEquals(60,balance(1001));
        assertEquals(4,balance(1002));
        assertEquals(2,events());
        var fact=db.queryForMap("SELECT reference_id,occurred_at,time_precision,shipment_id,business_date FROM fba_receipt_event WHERE site_id=? AND sku_id=1001",site);
        assertNotNull(fact.get("reference_id"));
        assertNull(fact.get("occurred_at"));
        assertEquals("DAY",fact.get("time_precision"));
        assertEquals(shipment,((Number)fact.get("shipment_id")).longValue());
        var state=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-state",Map.of("warehouse_id","2"))));
        assertEquals("64",state.path("shipment_totals").get(0).path("received_units").asText());
        var over=draft(List.of(line("1",1002,"1",secondBinding),line("2",1001,"41",binding)));
        assertEquals("fba_receipt_exceeds_source",assertThrows(ProductionError.class,()->confirm(over)).code);
        assertEquals(4,balance(1002));
        assertEquals(2,events());
        var viewer=new ProductionContext(site,2,Set.of("viewer"),"SIM viewer");
        var value=body(Map.of("batch_id",over.path("id").asText(),"expected_revision","1"));
        assertEquals("role_forbidden",assertThrows(ProductionError.class,()->tx.execute(t->inventory.command(viewer,"fba-unified-confirm",value,value.path("operation_token").asText()))).code);
    }
    @ParameterizedTest @CsvSource( {
        "60,60,0","100,60,40","40,0,40"
    }) void reportCoveragePostsOnlyConfirmedNewQuantity(String reportUnits,String linked,String added) {
        confirm(draft(List.of(line("1",1001,"60",binding))));
        long manual=db.queryForObject("SELECT id FROM fba_receipt_event WHERE site_id=?",Long.class,site);
        reference();
        var report=upload("SIM-report",reportUnits);
        var line=line("1",1001,reportUnits,binding);
        line.put("batch_id",report.path("id").asText());
        line.put("source_row","2");
        line.put("receipt_links",linked.equals("0")?List.of():List.of(Map.of("event_id",Long.toString(manual),"units",linked)));
        line.put("independent_occurrence",linked.equals("0"));
        line.put("allocations",added.equals("0")?List.of():List.of(Map.of("binding_id",Long.toString(binding),"units",added)));
        var posted=confirm(draft(List.of(line)));
        assertEquals(added,posted.path("added_units").asText());
        assertEquals(linked,posted.path("linked_units").asText());
        assertEquals(60+Long.parseLong(added),balance(1001));
        var current=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-state",Map.of("warehouse_id","2"))));
        assertEquals(linked.equals("0")?0:1,current.path("receipt_links").size());
        var duplicate=upload("SIM-second-file",reportUnits);
        long original=db.queryForObject("SELECT event_id FROM fba_receipt_resolution WHERE site_id=? AND batch_id=? AND source_row=2",Long.class,site,report.path("id").asLong());
        call("fba-batch-save",Map.of("batch_id",duplicate.path("id").asText(),"expected_revision","1","reason","SIM same platform event","decisions",List.of(Map.of("source_row","2","decision","SAME","existing_event_id",Long.toString(original),"reason","SIM exact report event"))));
        long count=events();
        call("fba-batch-confirm",Map.of("batch_id",duplicate.path("id").asText(),"expected_revision","2","source_rows",List.of("2"),"reason","SIM duplicate evidence only"));
        assertEquals(count,events());
        assertFalse(duplicate.path("rows").get(0).path("existing_candidates").isEmpty());
        if(!linked.equals("0")) {
            var attempted=line("1",1001,"1",binding);
            attempted.put("batch_id",upload("SIM-extra-report","1").path("id").asText());
            attempted.put("source_row","2");
            attempted.put("receipt_links",List.of(Map.of("event_id",Long.toString(manual),"units","1")));
            attempted.put("allocations",List.of());
            var bad=draft(List.of(attempted));
            assertEquals("fba_coverage_invalid",assertThrows(ProductionError.class,()->confirm(bad)).code);
            assertEquals(count,events());
        }
    }
    @Test void importedEditAndManualRowCommitAtomicallyWithImmutableSource() {
        reference();
        var report=upload("SIM-original-10","10");
        var imported=line("1",1001,"8",binding);
        imported.put("batch_id",report.path("id").asText());
        imported.put("source_row","2");
        var missing=draft(List.of(imported));
        assertThrows(ProductionError.class,()->confirm(missing));
        assertEquals(0,events());
        imported.put("adjustment_reason","SIM actual count eight");
        var posted=confirm(draft(List.of(imported,line("2",1002,"2",secondBinding))));
        assertEquals("10",posted.path("added_units").asText());
        assertEquals(8,balance(1001));
        assertEquals(2,balance(1002));
        var source=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-batches/"+report.path("id").asText(),Map.of())));
        assertEquals("10",source.path("rows").get(0).path("quantity").asText());
        assertEquals("8",source.path("decisions").get(0).path("quantity").asText());
        assertArrayEquals("SIM-original-10".getBytes(),tx.execute(t->inventory.fbaOriginal(actor,report.path("id").asLong())));
    }
    @Test void concurrentDraftsShareTheCurrentSourceCapacity()throws Exception {
        var a=draft(List.of(line("1",1001,"60",binding)));
        var b=draft(List.of(line("1",1001,"60",binding)));
        var start=new CountDownLatch(1);
        var pool=Executors.newFixedThreadPool(2);
        try {
            var futures=List.of(pool.submit(()-> {
                start.await();
                try {
                    confirm(a);
                    return "posted";
                }
                catch(ProductionError ex) {
                    return ex.code;
                }
            }),pool.submit(()-> {
                start.await();
                try {
                    confirm(b);
                    return "posted";
                }
                catch(ProductionError ex) {
                    return ex.code;
                }
            }));
            start.countDown();
            var results=List.of(futures.get(0).get(20,TimeUnit.SECONDS),futures.get(1).get(20,TimeUnit.SECONDS));
            assertTrue(results.contains("posted"));
            assertTrue(results.contains("fba_receipt_exceeds_source"));
            assertEquals(60,balance(1001));
            assertEquals(1,events());
        }
        finally {
            pool.shutdownNow();
        }
    }
    @Test void multiShipmentOriginalRetainsOtherRowsAndRejectsCrossSource() {
        reference();
        var outside=new LinkedHashMap<String,Object>(reportRow(3,"2"));
        var raw=(tools.jackson.databind.node.ObjectNode)json.valueToTree(outside.get("raw"));
        raw.put("Reference ID","OTHER-REF");
        outside.put("raw",raw);
        var report=call("fba-uploads",Map.of("scope_id",Long.toString(scope),"filename","SIM-multi.csv","file_base64",Base64.getEncoder().encodeToString("SIM multi original".getBytes()),"_parsed",Map.of("rows",List.of(reportRow(2,"10"),outside),"issues",List.of())));
        var selected=line("1",1001,"10",binding);
        selected.put("batch_id",report.path("id").asText());
        selected.put("source_row","2");
        confirm(draft(List.of(selected)));
        var current=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-batches/"+report.path("id").asText(),Map.of())));
        assertEquals(2,current.path("rows").size());
        assertEquals(1,current.path("resolved").size());
        assertEquals("PARTIAL",current.path("status").asText());
        selected.put("source_row","3");
        selected.put("quantity","2");
        selected.put("allocations",List.of(Map.of("binding_id",Long.toString(binding),"units","2")));
        var wrong=draft(List.of(selected));
        assertThrows(ProductionError.class,()->confirm(wrong));
        assertEquals(10,balance(1001));
    }
    @Test void linkedManualReceiptCorrectionCannotInvalidateReportCoverage() {
        var manualDraft=draft(List.of(line("1",1001,"60",binding)));
        confirm(manualDraft);
        reference();
        long event=db.queryForObject("SELECT id FROM fba_receipt_event WHERE site_id=?",Long.class,site);
        var report=upload("SIM linked evidence","60");
        var selected=line("1",1001,"60",binding);
        selected.put("batch_id",report.path("id").asText());
        selected.put("source_row","2");
        selected.put("allocations",List.of());
        selected.put("receipt_links",List.of(Map.of("event_id",Long.toString(event),"units","60")));
        confirm(draft(List.of(selected)));
        var correction=new LinkedHashMap<String,Object>(reportRow(2,"1"));
        correction.put("quantity","-1");
        correction.put("fingerprint","b".repeat(64));
        var source=call("fba-uploads",Map.of("scope_id",Long.toString(scope),"filename","SIM-negative.csv","file_base64",Base64.getEncoder().encodeToString("SIM negative evidence".getBytes()),"_parsed",Map.of("rows",List.of(correction),"issues",List.of())));
        call("fba-batch-save",Map.of("batch_id",source.path("id").asText(),"expected_revision","1","reason","SIM negative correction","decisions",List.of(Map.of("source_row","2","decision","NEW","event_key","SIM-negative","correction_of","manual-"+manualDraft.path("id").asText()+"-1","reason","SIM correction","allocations",List.of(Map.of("binding_id",Long.toString(binding),"units","-1"))))));
        assertEquals("fba_coverage_dependency",assertThrows(ProductionError.class,()->call("fba-batch-confirm",Map.of("batch_id",source.path("id").asText(),"expected_revision","2","source_rows",List.of("2"),"reason","SIM correction blocked by coverage"))).code);
        assertEquals(60,balance(1001));
        assertEquals(1,events());
    }
    @Test void restoredCorrectionRetainsTheFullManualCoverageCapacity() {
        var original=draft(List.of(line("1",1001,"60",binding)));
        confirm(original);
        reference();
        String originalKey="manual-"+original.path("id").asText()+"-1";
        for(var correction:List.of(Map.of("quantity","-1","key","SIM-minus","target",originalKey),Map.of("quantity","1","key","SIM-plus","target","SIM-minus"))) {
            var row=new LinkedHashMap<String,Object>(reportRow(2,"1"));
            row.put("quantity",correction.get("quantity"));
            row.put("fingerprint",correction.get("key").equals("SIM-minus")?"c".repeat(64):"d".repeat(64));
            var report=call("fba-uploads",Map.of("scope_id",Long.toString(scope),"filename","SIM-correction.csv","file_base64",Base64.getEncoder().encodeToString(correction.get("key").getBytes()),"_parsed",Map.of("rows",List.of(row),"issues",List.of())));
            call("fba-batch-save",Map.of("batch_id",report.path("id").asText(),"expected_revision","1","reason","SIM correction evidence","decisions",List.of(Map.of("source_row","2","decision","NEW","event_key",correction.get("key"),"correction_of",correction.get("target"),"independent_occurrence",true,"reason","SIM correction evidence","allocations",List.of(Map.of("binding_id",Long.toString(binding),"units",correction.get("quantity")))))));
            call("fba-batch-confirm",Map.of("batch_id",report.path("id").asText(),"expected_revision","2","source_rows",List.of("2"),"reason","SIM correction evidence"));
        }
        assertEquals(60,balance(1001));
        assertEquals("60",upload("SIM later full report","60").path("rows").get(0).path("receipt_candidates").get(0).path("uncovered_units").asText());
    }

    void removeNewIdentity() {
        db.update("DELETE FROM fba_identity WHERE site_id=? AND scope_id=? AND sku_id=1002",site,scope);
        db.update("DELETE FROM inventory_balance WHERE site_id=? AND warehouse_id=2 AND owner_id=1 AND sku_id=1002",site);
    }
    @Test void automaticallyConnectsReviewedProductWithinDraftTransactionAndReplays() {
        removeNewIdentity();
        var failed=body(Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1",
            "_auto_setup",autoSetup(),"draft_payload",Map.of("business_date","2026-11-05","reason","SIM auto draft",
            "lines",List.of(line("1",1002,"4",secondBinding),line("1",1001,"1",binding)))));
        assertThrows(ProductionError.class,()->command("fba-unified-save",failed));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM fba_identity WHERE site_id=? AND scope_id=? AND sku_id=1002",Long.class,site,scope));
        assertEquals(0,events());
        var valid=body(Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1",
            "_auto_setup",autoSetup(),"draft_payload",Map.of("business_date","2026-11-05","reason","SIM auto draft",
            "lines",List.of(line("1",1002,"4",secondBinding)))));
        var saved=command("fba-unified-save",valid);
        ((tools.jackson.databind.node.ObjectNode)valid).remove("_auto_setup");
        assertEquals(saved,command("fba-unified-save",valid));
        assertEquals(0,balance(1002));
        var confirmed=confirm(saved);
        assertEquals("4",confirmed.path("added_units").asText());
        assertEquals(4,balance(1002));
        assertEquals(1,events());
    }
    @Test void failedReceiptRollsBackAutomaticProductSetup() {
        removeNewIdentity();
        var over=draft(List.of(line("1",1002,"21",secondBinding)));
        var input=body(Map.of("batch_id",over.path("id").asText(),"expected_revision",over.path("revision").asText(),"_auto_setup",autoSetup()));
        assertEquals("fba_receipt_exceeds_source",assertThrows(ProductionError.class,()->command("fba-unified-confirm",input)).code);
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM fba_identity WHERE site_id=? AND scope_id=? AND sku_id=1002",Long.class,site,scope));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM inventory_balance WHERE site_id=? AND warehouse_id=2 AND owner_id=1 AND sku_id=1002",Long.class,site));
        assertEquals(0,events());
    }
    @Test void reportUploadAutomaticallyConnectsReviewedProductWithoutPostingStock() {
        removeNewIdentity();
        var row=new LinkedHashMap<String,Object>(reportRow(2,"6"));
        row.put("raw",Map.of("MSKU","SIM-BLACK-M","FNSKU","SIM-FN2","ASIN","SIM-AS2","Store","SIM store","Country","US","Reference ID","SIM-REF","Event Type","Receipts","Disposition","SELLABLE","Date and Time","2026-11-05T10:00:00-08:00"));
        row.put("seller_match",Base64.getEncoder().encodeToString("SIM-BLACK-M".getBytes()));
        var input=body(Map.of("scope_id",scope,"filename","SIM-first-product.csv","file_base64",Base64.getEncoder().encodeToString("SIM first product source".getBytes()),"_auto_setup",autoSetup(),"_parsed",Map.of("rows",List.of(row),"issues",List.of())));
        var uploaded=command("fba-uploads",input);
        assertEquals("1002",uploaded.path("rows").get(0).path("identity").path("sku_id").asText());
        assertEquals("true",uploaded.path("rows").get(0).path("identity").path("tracked").asText());
        assertEquals(0,balance(1002));
        assertEquals(0,events());
        ((tools.jackson.databind.node.ObjectNode)input).remove("_auto_setup");
        assertEquals(uploaded,command("fba-uploads",input));
    }
    Map<String,Object> autoSetup() {
        var setup=extension();
        setup.put("catalog_version","DEMO_LOCAL_ONLY-v1");
        return setup;
    }
    Map<String,Object> extension() {
        return new LinkedHashMap<>(Map.of("scope_id",Long.toString(scope),"expected_revision",db.queryForObject("SELECT revision FROM fba_scope WHERE site_id=? AND id=?",Long.class,site,scope),
            "store_evidence","SIM store","explicit_zero_opening",true,"identities_confirmed",true,"reason","SIM connect existing master SKU",
            "_fba_scope",Map.of("id","1","seller_account","SIM"),
            "_fba_identities",Map.of("1002",Map.of("seller_sku","SIM-BLACK-M","match",Base64.getEncoder().encodeToString("SIM-BLACK-M".getBytes()))),
            "identities",List.of(Map.of("sku_id","1002","seller_sku","SIM-BLACK-M","fnsku","SIM-FN2","asin","SIM-AS2","reason","SIM retained source"))));
    }
    @Test void connectsExistingSkuAndResumesTheOriginalReceiptDraft() {
        confirm(draft(List.of(line("1",1001,"10",binding))));
        removeNewIdentity();
        var original=draft(List.of(line("1",1002,"4",secondBinding)));
        assertEquals("fba_not_tracked",assertThrows(ProductionError.class,()->confirm(original)).code);
        var input=body(extension());
        var connected=command("fba-extend-identities",input);
        assertEquals(connected,command("fba-extend-identities",input));
        assertEquals(10,balance(1001)); assertEquals(0,balance(1002)); assertEquals(1,events());
        confirm(original);
        assertEquals(10,balance(1001)); assertEquals(4,balance(1002)); assertEquals(2,events());
    }
    @Test void rejectsUnconfirmedZeroAndRollsBackPartiallyConnectedRows() {
        removeNewIdentity();
        var missing=extension(); missing.put("explicit_zero_opening",false);
        assertEquals("fba_opening_required",assertThrows(ProductionError.class,()->call("fba-extend-identities",missing)).code);
        var conflict=extension();
        var lines=new ArrayList<Object>((List<?>)conflict.get("identities"));
        lines.add(Map.of("sku_id","1001","seller_sku","SIM-BLACK-L","fnsku","SIM-FN1","asin","SIM-AS1","reason","SIM existing"));
        conflict.put("identities",lines);
        conflict.put("_fba_identities",Map.of("1001",Map.of("seller_sku","SIM-BLACK-L","match",Base64.getEncoder().encodeToString("SIM-BLACK-L".getBytes())),"1002",Map.of("seller_sku","SIM-BLACK-M","match",Base64.getEncoder().encodeToString("SIM-BLACK-M".getBytes()))));
        assertEquals("fba_identity_exists",assertThrows(ProductionError.class,()->call("fba-extend-identities",conflict)).code);
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM fba_identity WHERE site_id=? AND scope_id=? AND sku_id=1002",Long.class,site,scope));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM inventory_balance WHERE site_id=? AND warehouse_id=2 AND owner_id=1 AND sku_id=1002",Long.class,site));
        var stale=extension(); stale.put("expected_revision","1");
        assertEquals("fba_revision_conflict",assertThrows(ProductionError.class,()->call("fba-extend-identities",stale)).code);
        var viewer=new ProductionContext(site,2,Set.of("viewer"),"SIM viewer");
        var input=body(extension());
        assertEquals("role_forbidden",assertThrows(ProductionError.class,()->tx.execute(t->inventory.command(viewer,"fba-extend-identities",input,input.path("operation_token").asText()))).code);
    }

    JsonNode classificationState() {
        return json.valueToTree(tx.execute(t->inventory.read(actor,"fba-state",Map.of("warehouse_id","2"))));
    }
    JsonNode classification() { return classificationState().path("classification_summary").path(Long.toString(scope)); }
    long scopeRevision() { return db.queryForObject("SELECT revision FROM fba_scope WHERE site_id=? AND id=?",Long.class,site,scope); }
    JsonNode adjust(String target,List<Map<String,Object>> lines) {
        return call("fba-quality",Map.of("scope_id",scope,"expected_revision",scopeRevision(),"from_quality",target.equals("DEFECTIVE")?"QUALIFIED":"DEFECTIVE","target_quality",target,"business_date","2026-11-06","reason","SIM physical check","lines",lines));
    }
    JsonNode correct(JsonNode origin,String target,String quantity) {
        return call("fba-classification-correct",Map.of("scope_id",scope,"expected_revision",scopeRevision(),"sku_id",origin.path("sku_id").asText(),"origin_event_id",origin.path("origin_event_id").asText(),"from_reason",origin.path("reason_code").asText(),"reason_code",target,"units",quantity,"reason","SIM verified classification"));
    }
    @Test void classificationsConserveBalancesRestoreByReasonAndRollbackInvalidBatches() throws Exception {
        confirm(draft(List.of(line("1",1001,"20",binding),line("2",1002,"5",secondBinding))));
        adjust("DEFECTIVE",List.of(Map.of("sku_id","1001","units","3","reason_code","WAREHOUSE_DAMAGED"),Map.of("sku_id","1002","units","2","reason_code","DEFECTIVE")));
        adjust("DEFECTIVE",List.of(Map.of("sku_id","1001","units","2","reason_code","CUSTOMER_DAMAGED")));
        assertTrue(classification().path("ready").asBoolean());
        assertEquals("3",classification().path("totals").path("WAREHOUSE_DAMAGED").asText());
        assertThrows(ProductionError.class,()->adjust("QUALIFIED",List.of(Map.of("sku_id","1001","units","1"))));
        adjust("QUALIFIED",List.of(Map.of("sku_id","1001","units","1","reason_allocations",List.of(Map.of("reason_code","CUSTOMER_DAMAGED","units","1")))));
        assertEquals("1",classification().path("totals").path("CUSTOMER_DAMAGED").asText());
        assertThrows(ProductionError.class,()->adjust("QUALIFIED",List.of(Map.of("sku_id","1001","units","2","reason_allocations",List.of(Map.of("reason_code","CUSTOMER_DAMAGED","units","2"))))));
        long before=db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,site);
        assertThrows(ProductionError.class,()->adjust("DEFECTIVE",List.of(Map.of("sku_id","1001","units","1","reason_code","OTHER"),Map.of("sku_id","1002","units","1","reason_code","WRONG"))));
        assertEquals(before,db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,site));
        var origin=classification().path("items").get(0);
        correct(origin,"CARRIER_DAMAGED","1");
        assertEquals(before,db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,site));
        assertEquals("1",classification().path("totals").path("CARRIER_DAMAGED").asText());
        var details=json.valueToTree(tx.execute(t->inventory.read(actor,"fba-classifications",Map.of("scope_id",Long.toString(scope),"view","history","page_size","2"))));
        assertEquals(2,details.path("items").size());assertTrue(details.path("total").asInt()>2);
        var command=body(Map.of("scope_id",scope,"expected_revision",scopeRevision(),"from_quality","QUALIFIED","target_quality","DEFECTIVE","business_date","2026-11-06","reason","SIM idempotent","lines",List.of(Map.of("sku_id","1001","units","1","reason_code","DEFECTIVE"))));
        assertEquals(command("fba-quality",command),command("fba-quality",command));
        var viewer=new ProductionContext(site,2,Set.of("viewer"),"SIM viewer");
        assertEquals("role_forbidden",assertThrows(ProductionError.class,()->tx.execute(t->inventory.command(viewer,"fba-quality",command,command.path("operation_token").asText()))).code);
        var other=new ProductionContext(site+1,2,Set.of("viewer"),"SIM other site");
        assertThrows(ProductionError.class,()->tx.execute(t->inventory.read(other,"fba-classifications",Map.of("scope_id",Long.toString(scope)))));
        var gate=new CountDownLatch(1);long revision=scopeRevision();
        try(var pool=Executors.newFixedThreadPool(2)) {
            var tasks=new ArrayList<Future<Boolean>>();
            for(int i=0;i<2;i++)tasks.add(pool.submit(()-> {gate.await();try {call("fba-quality",Map.of("scope_id",scope,"expected_revision",revision,"from_quality","QUALIFIED","target_quality","DEFECTIVE","business_date","2026-11-06","reason","SIM concurrent classification","lines",List.of(Map.of("sku_id","1001","units","1","reason_code","DEFECTIVE"))));return true;}catch(ProductionError e){assertEquals("fba_revision_conflict",e.code);return false;}}));
            gate.countDown();assertNotEquals(tasks.get(0).get(20,TimeUnit.SECONDS),tasks.get(1).get(20,TimeUnit.SECONDS));
        }
        var current=classification();long sum=0;for(var value:current.path("totals"))sum+=value.asLong();
        assertEquals(db.queryForObject("SELECT SUM(defective_units) FROM inventory_balance WHERE site_id=?",Long.class,site),sum);
    }
    @Test void reportReasonChangesAndQuantityRevisionsPreserveManualDecisions() {
        var returned=new LinkedHashMap<String,Object>(Map.of("sku_id","1001","units","3","quality","DEFECTIVE","reason_code","WAREHOUSE_DAMAGED","raw_disposition","WAREHOUSE_DAMAGED","customer_order_ref","SIM-ORDER","source_event_ref","report-return:SIM","occurred_at","2026-11-06T10:00:00-08:00","report_version_id","101"));
        var sync=new LinkedHashMap<String,Object>(Map.of("scope_id",scope,"_report_source_scope_id","1","_trusted_report_returns",List.of(returned),"_report_set_complete",true,"report_version_ids",List.of("101"),"reason","SIM published actual return"));
        call("fba-report-sync",sync);long count=db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,site);
        call("fba-report-sync",sync);assertEquals(count,db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,site));
        returned.put("reason_code","DEFECTIVE");returned.put("raw_disposition","DEFECTIVE");returned.put("report_version_id","102");
        call("fba-report-sync",sync);assertEquals(count,db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,site));assertEquals("3",classification().path("totals").path("DEFECTIVE").asText());
        correct(classification().path("items").get(0),"CUSTOMER_DAMAGED","3");
        returned.put("reason_code","CARRIER_DAMAGED");returned.put("raw_disposition","CARRIER_DAMAGED");returned.put("report_version_id","103");returned.put("units","4");
        call("fba-report-sync",sync);
        assertTrue(classification().path("ready").asBoolean(),classification().toString());
        assertEquals("3",classification().path("totals").path("CUSTOMER_DAMAGED").asText());
        assertEquals("1",classification().path("totals").path("CARRIER_DAMAGED").asText());
        assertEquals(1,classification().path("pending").size());
        returned.put("units","5");returned.put("report_version_id","104");call("fba-report-sync",sync);
        assertEquals(1,classification().path("pending").size(),"Superseded report origins must leave the current review queue");
        var review=classification().path("pending").get(0);
        call("fba-classification-correct",Map.of("scope_id",scope,"expected_revision",scopeRevision(),"sku_id","1001","review_id",review.path("id").asText(),"accept_report",false,"reason","SIM retain manual decision"));
        assertTrue(classification().path("pending").isEmpty());
        returned.put("reason_code","WAREHOUSE_DAMAGED");returned.put("raw_disposition","WAREHOUSE_DAMAGED");returned.put("report_version_id","105");
        call("fba-report-sync",sync);review=classification().path("pending").get(0);
        call("fba-classification-correct",Map.of("scope_id",scope,"expected_revision",scopeRevision(),"sku_id","1001","review_id",review.path("id").asText(),"accept_report",true,"reason","SIM accept current original evidence"));
        assertTrue(classification().path("pending").isEmpty());assertEquals("5",classification().path("totals").path("WAREHOUSE_DAMAGED").asText());
        sync.put("_trusted_report_returns",List.of());call("fba-report-sync",sync);assertEquals("0",classification().path("totals").path("WAREHOUSE_DAMAGED").asText());
    }
    @Test void legacyBalancesCanBeClassifiedAndRestoredWithoutInventingStockEvents() {
        db.update("UPDATE inventory_balance SET defective_units=5 WHERE site_id=? AND sku_id=1001",site);
        assertEquals("5",classification().path("totals").path("UNCLASSIFIED").asText());
        correct(classification().path("items").get(0),"DEFECTIVE","2");
        assertEquals("3",classification().path("totals").path("UNCLASSIFIED").asText());
        adjust("QUALIFIED",List.of(Map.of("sku_id","1001","units","2","reason_allocations",List.of(Map.of("reason_code","DEFECTIVE","units","2")))));
        assertEquals("0",classification().path("totals").path("DEFECTIVE").asText());assertEquals(2,balance(1001));
    }

    JsonNode classifiedReceipt(String key,String quantity,String correction) {
        var row=new LinkedHashMap<String,Object>(reportRow(2,quantity));
        var raw=(tools.jackson.databind.node.ObjectNode)json.valueToTree(row.get("raw"));raw.put("Disposition","WAREHOUSE_DAMAGED");row.put("raw",raw);row.put("quality","DEFECTIVE");
        var uploaded=call("fba-uploads",Map.of("scope_id",scope,"filename",key+".csv","file_base64",Base64.getEncoder().encodeToString(key.getBytes()),"_parsed",Map.of("rows",List.of(row),"issues",List.of())));
        var decision=Map.of("source_row","2","decision","NEW","event_key",key,"correction_of",correction,"independent_occurrence",true,"reason","SIM source correction","allocations",List.of(Map.of("binding_id",Long.toString(binding),"units",quantity)));
        var saved=call("fba-batch-save",Map.of("batch_id",uploaded.path("id").asText(),"expected_revision","1","reason","SIM damaged receipt source","decisions",List.of(decision)));
        return call("fba-batch-confirm",Map.of("batch_id",saved.path("id").asText(),"expected_revision",saved.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM checked damaged goods"));
    }
    @Test void receiptCorrectionsInheritReasonsAndRetainManualSourceConflicts() {
        reference();classifiedReceipt("SIM-damage","3","");
        assertEquals("3",classification().path("totals").path("WAREHOUSE_DAMAGED").asText());
        correct(classification().path("items").get(0),"CUSTOMER_DAMAGED","3");
        classifiedReceipt("SIM-damage-minus","-2","SIM-damage");
        assertEquals("1",classification().path("totals").path("CUSTOMER_DAMAGED").asText());
        classifiedReceipt("SIM-damage-plus-one","1","SIM-damage-minus");
        classifiedReceipt("SIM-damage-plus-two","1","SIM-damage-minus");
        var result=classification();assertTrue(result.path("ready").asBoolean(),result.toString());
        assertEquals("3",result.path("totals").path("CUSTOMER_DAMAGED").asText());
        assertEquals("0",result.path("totals").path("WAREHOUSE_DAMAGED").asText());assertEquals(2,result.path("pending").size());
    }

    void countSku(long sku,String units,String date) {
        call("fba-stocktake",Map.of("scope_id",scope,"expected_revision",
            new FbaInventoryStore(db,json,inventory).scopeContext(actor,scope) instanceof Map<?,?> value ? value.get("revision").toString() : "",
            "business_date",date,"reason","SIM verified physical snapshot",
            "lines",List.of(Map.of("sku_id",Long.toString(sku),"balance_revision",
                db.queryForObject("SELECT revision FROM inventory_balance WHERE site_id=? AND warehouse_id=2 AND owner_id=1 AND sku_id=?",Long.class,site,sku).toString(),
                "units",units))));
    }
    @Test void snapshotCoveredReceiptAndManualIntakeCannotBeAddedAgain() {
        reference();
        countSku(1001,"0","2026-11-06");
        var report=upload("SIM-snapshot-covered","10");
        assertEquals("SNAPSHOT_COVERED",report.path("rows").get(0).path("posting_block").asText());
        assertEquals("2026-11-06",report.path("rows").get(0).path("snapshot_on").asText());
        var saved=call("fba-batch-save",Map.of("batch_id",report.path("id").asText(),"expected_revision","1","reason","SIM retained review",
            "decisions",List.of(Map.of("source_row","2","decision","NEW","event_key","SIM-covered","reason","SIM must not recount","allocations",List.of(Map.of("binding_id",Long.toString(binding),"units","10"))))));
        assertEquals("fba_snapshot_covered",assertThrows(ProductionError.class,()->call("fba-batch-confirm",Map.of("batch_id",saved.path("id").asText(),"expected_revision",saved.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM blocked"))).code);
        assertEquals("fba_snapshot_covered",assertThrows(ProductionError.class,()->confirm(draft(List.of(line("1",1001,"10",binding))))).code);
        assertEquals(0,balance(1001));assertEquals(0,events());
        // Partial snapshots cannot cover another SKU or another quality.
        var other=confirm(draft(List.of(line("1",1002,"4",secondBinding))));
        assertEquals("4",other.path("added_units").asText());assertEquals(4,balance(1002));
        classifiedReceipt("SIM-damage-not-counted","3","");
        assertEquals(3,db.queryForObject("SELECT defective_units FROM inventory_balance WHERE site_id=? AND sku_id=1001",Long.class,site));
    }
    @Test void ledgerNonReceiptsRemainReviewOnlyEvenWithoutParserIssues() {
        reference();
        var row=new LinkedHashMap<String,Object>(reportRow(2,"10"));
        var raw=(tools.jackson.databind.node.ObjectNode)json.valueToTree(row.get("raw"));raw.put("Event Type","CustomerReturns");row.put("raw",raw);
        var uploaded=call("fba-uploads",Map.of("scope_id",scope,"filename","SIM-return.csv","file_base64",Base64.getEncoder().encodeToString("SIM-return".getBytes()),"_parsed",Map.of("rows",List.of(row),"issues",List.of())));
        assertEquals("CUSTOMER_RETURN",uploaded.path("rows").get(0).path("ledger_kind").asText());
        var saved=call("fba-batch-save",Map.of("batch_id",uploaded.path("id").asText(),"expected_revision","1","reason","SIM cannot use receipt writer",
            "decisions",List.of(Map.of("source_row","2","decision","NEW","event_key","SIM-not-receipt","reason","SIM invalid route","allocations",List.of(Map.of("binding_id",Long.toString(binding),"units","10"))))));
        assertEquals("fba_source_issue",assertThrows(ProductionError.class,()->call("fba-batch-confirm",Map.of("batch_id",saved.path("id").asText(),"expected_revision",saved.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM blocked"))).code);
        assertEquals(0,balance(1001));assertEquals(0,events());
    }

    @Test void originalNegativeReceiptCannotBeChangedToPositiveQuantity() {
        reference();var report=upload("SIM-signed-direction","-1");
        var saved=call("fba-batch-save",Map.of("batch_id",report.path("id").asText(),"expected_revision","1","reason","SIM sign regression",
            "decisions",List.of(Map.of("source_row","2","decision","NEW","event_key","SIM-sign-flip","reason","SIM invalid sign","quantity","1","adjustment_reason","SIM still cannot change direction","allocations",List.of(Map.of("binding_id",Long.toString(binding),"units","1"))))));
        assertEquals("fba_quantity_invalid",assertThrows(ProductionError.class,()->call("fba-batch-confirm",Map.of("batch_id",saved.path("id").asText(),"expected_revision",saved.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM blocked"))).code);
        assertEquals(0,balance(1001));assertEquals(0,events());
    }
    @Test void returnAlreadyCoveredByCountCannotBeReversedIntoCurrentStock() {
        reference();confirm(draft(List.of(line("1",1001,"10",binding))));
        var sale=call("fba-actions",Map.of("scope_id",scope,"kind","FULFILLMENT","event_key","SIM-snapshot-sale","occurred_at","2026-11-06T10:00:00-08:00","physical_fact_confirmed",true,"reason","SIM actual sale","lines",List.of(Map.of("sku_id","1001","units","2","source_event_ref","SIM-snapshot-sale-event","customer_order_ref","SIM-order"))));
        var saleAction=sale.path("actions").get(0);
        var returned=call("fba-actions",Map.of("scope_id",scope,"kind","RETURN","event_key","SIM-snapshot-return","fulfillment_id",saleAction.path("id").asText(),"occurred_at","2026-11-07T10:00:00-08:00","physical_fact_confirmed",true,"reason","SIM physical return","lines",List.of(Map.of("sku_id","1001","units","1","quality","QUALIFIED","source_event_ref","SIM-snapshot-return-event","customer_order_ref","SIM-order"))));
        var action=returned.path("actions").get(0);
        countSku(1001,"9","2026-11-08");
        assertEquals("fba_snapshot_covered",assertThrows(ProductionError.class,()->call("fba-action-reverse",Map.of("action_id",action.path("id").asText(),"expected_revision",action.path("revision").asText(),"reason","SIM cannot reverse covered history"))).code);
        assertEquals(9,balance(1001));
    }

    @Test void manualReceiptUsesChosenReferenceAndRejectsCrossReferenceCoverageAndCorrection() {
        call("fba-references",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","reference_id","SIM-SECOND","reason","SIM second platform shipment"));
        long chosen=db.queryForObject("SELECT id FROM fba_reference WHERE site_id=? AND reference_key=?",Long.class,site,"SIM-SECOND".getBytes());
        var saved=call("fba-unified-save",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","draft_payload",Map.of("reference_link_id",Long.toString(chosen),"business_date","2026-11-05","reason","SIM selected second reference","lines",List.of(line("1",1001,"20",binding)))));
        confirm(saved);
        long manual=db.queryForObject("SELECT id FROM fba_receipt_event WHERE site_id=?",Long.class,site);
        assertEquals(chosen,db.queryForObject("SELECT reference_id FROM fba_receipt_event WHERE site_id=?",Long.class,site));
        var report=upload("SIM other shipment evidence","20");
        assertTrue(report.path("rows").get(0).path("receipt_candidates").isEmpty());
        var linked=Map.of("source_row","2","decision","NEW","event_key","SIM bad link","reason","SIM cannot link second reference","receipt_links",List.of(Map.of("event_id",Long.toString(manual),"units","20")),"allocations",List.of());
        var reviewed=call("fba-batch-save",Map.of("batch_id",report.path("id").asText(),"expected_revision","1","decisions",List.of(linked),"reason","SIM review"));
        assertEquals("fba_coverage_invalid",assertThrows(ProductionError.class,()->call("fba-batch-confirm",Map.of("batch_id",reviewed.path("id").asText(),"expected_revision",reviewed.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM reject wrong reference"))).code);
        var negative=upload("SIM wrong reference correction","-1");
        var decision=Map.of("source_row","2","decision","NEW","event_key","SIM bad correction","reason","SIM wrong reference","correction_of","manual-"+saved.path("id").asText()+"-1","allocations",List.of(Map.of("binding_id",Long.toString(binding),"units","-1")));
        var correction=call("fba-batch-save",Map.of("batch_id",negative.path("id").asText(),"expected_revision","1","decisions",List.of(decision),"reason","SIM review"));
        assertEquals("fba_correction_conflict",assertThrows(ProductionError.class,()->call("fba-batch-confirm",Map.of("batch_id",correction.path("id").asText(),"expected_revision",correction.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM reject wrong reference"))).code);
        assertEquals(20,balance(1001));assertEquals(1,events());
    }
    @Test void referencesCanBeCorrectedBeforeReceiptButNotAfterPosting() {
        long link=db.queryForObject("SELECT id FROM fba_reference WHERE site_id=?",Long.class,site);
        var before=draft(List.of(line("1",1001,"10",binding)));
        call("fba-references",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","reference_link_id",Long.toString(link),"expected_reference_number","SIM-REF","reference_id","SIM-CORRECTED","reason","SIM fix reference before acceptance"));
        assertEquals("fba_source_conflict",assertThrows(ProductionError.class,()->confirm(before)).code);
        assertEquals("fba_source_conflict",assertThrows(ProductionError.class,()->call("fba-unified-save",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","batch_id",before.path("id").asText(),"expected_revision",before.path("revision").asText(),"draft_payload",json.convertValue(before.path("draft_payload"),Map.class)))).code);
        var corrected=draft(List.of(line("1",1001,"10",binding)));confirm(corrected);
        assertEquals("fba_reference_in_use",assertThrows(ProductionError.class,()->call("fba-references",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","reference_link_id",Long.toString(link),"expected_reference_number","SIM-CORRECTED","reference_id","SIM-REF","reason","SIM cannot overwrite receipt identity"))).code);
        assertEquals(10,balance(1001));
    }
    @Test void salesCoveredBySnapshotDoNotDeductAgainAndWithdrawalKeepsSnapshot() {
        countSku(1001,"10","2026-11-10");
        var sale=Map.of("sku_id","1001","report_units","3","business_date","2026-11-09","occurred_at","2026-11-09T12:00:00-08:00","report_version_ids",List.of("201"));
        var sync=Map.of("scope_id",scope,"_report_source_scope_id","1","_trusted_report_returns",List.of(),"_trusted_report_sales",List.of(sale),"_report_set_complete",true,"report_version_ids",List.of("201"),"reason","SIM snapshot covers historical sale");
        call("fba-report-sync",sync);call("fba-report-sync",sync);
        assertEquals(10,balance(1001));
        call("fba-report-sync",Map.of("scope_id",scope,"_report_source_scope_id","1","_trusted_report_returns",List.of(),"_trusted_report_sales",List.of(),"_report_set_complete",true,"report_version_ids",List.of(),"reason","SIM withdraw covered historical sale"));
        assertEquals(10,balance(1001));
    }
    @Test void countedExistingReportSaleCanBeRevisedWithoutReversingCountedInventory() {
        countSku(1001,"10","2026-11-08");
        var sale=new LinkedHashMap<String,Object>(Map.of("sku_id","1001","report_units","3","business_date","2026-11-09","occurred_at","2026-11-09T12:00:00-08:00","report_version_ids",List.of("201")));
        var sync=new LinkedHashMap<String,Object>(Map.of("scope_id",scope,"_report_source_scope_id","1","_trusted_report_returns",List.of(),"_trusted_report_sales",List.of(sale),"_report_set_complete",true,"report_version_ids",List.of("201"),"reason","SIM published sale"));
        call("fba-report-sync",sync);assertEquals(7,balance(1001));
        countSku(1001,"10","2026-11-10");sale.put("report_units","4");call("fba-report-sync",sync);
        assertEquals(10,balance(1001));
        sync.put("_trusted_report_sales",List.of());call("fba-report-sync",sync);assertEquals(10,balance(1001));
    }
    @Test void qualityChangeChecksBothSidesOfLatestSnapshot() {
        countSku(1001,"10","2026-11-10");
        for(var direction:List.of(List.of("QUALIFIED","DEFECTIVE"),List.of("DEFECTIVE","QUALIFIED"))){
            assertEquals("fba_snapshot_covered",assertThrows(ProductionError.class,()->call("fba-quality",Map.of("scope_id",scope,"expected_revision",scopeRevision(),"from_quality",direction.get(0),"target_quality",direction.get(1),"business_date","2026-11-09","reason","SIM historical quality change","lines",List.of(Map.of("sku_id","1001","units","2","reason_code","WAREHOUSE_DAMAGED"))))).code);
        }
        assertEquals(10,balance(1001));
    }

    @Test void qualifiedManualReceiptIsNotACandidateForDamagedReportReceipt() {
        confirm(draft(List.of(line("1",1001,"10",binding))));
        classifiedReceipt("SIM-separate-damaged-intake","2","");
        assertEquals(10,balance(1001));
        assertEquals(2,db.queryForObject("SELECT defective_units FROM inventory_balance WHERE site_id=? AND warehouse_id=2 AND owner_id=1 AND sku_id=1001",Long.class,site));
        assertEquals(2,events());
    }

    long currentReference(){return db.queryForObject("SELECT id FROM fba_reference WHERE site_id=? AND shipment_id=? ORDER BY id LIMIT 1",Long.class,site,shipment);}
    JsonNode dispatchPlan(long reference,String revision,List<Map<String,String>> lines){
        return call("fba-dispatch-plan",Map.of("scope_id",Long.toString(scope),"shipment_id",Long.toString(shipment),"expected_shipment_revision","1","reference_link_id",Long.toString(reference),"expected_revision",revision,"reason","SIM actual outbound manifest","lines",lines));
    }
    JsonNode referenceFollowup(){return json.valueToTree(tx.execute(t->inventory.read(actor,"warehouse-transit",Map.of("projection","followup","group","reference","warehouse_id","2","owner_id","1","state","all"))));}
    @Test void dispatchPlansDoNotPostStockAndKeepPerSkuOverageSeparate(){
        confirm(draft(List.of(line("1",1001,"15",binding))));long reference=currentReference();long eventCount=events();long stock=balance(1001);
        dispatchPlan(reference,"0",List.of(Map.of("binding_id",Long.toString(binding),"units","10"),Map.of("binding_id",Long.toString(secondBinding),"units","20")));
        assertEquals(eventCount,events());assertEquals(stock,balance(1001));
        var rows=referenceFollowup().path("items");assertEquals(1,rows.size());assertEquals("30",rows.get(0).path("shipped_units").asText());assertEquals("15",rows.get(0).path("received_units").asText());assertEquals("20",rows.get(0).path("pending_units").asText());assertEquals("5",rows.get(0).path("overreceived_units").asText());
        var detail=json.valueToTree(tx.execute(t->inventory.read(actor,"warehouse-transit",Map.of("projection","receipt-detail","warehouse_id","2","owner_id","1","shipment_id",Long.toString(shipment),"reference_id",Long.toString(reference)))));
        assertEquals("20",detail.path("summary").path("pending_units").asText());assertEquals("5",detail.path("summary").path("overreceived_units").asText());assertFalse(detail.path("reference_allocation_unknown").asBoolean());
    }
    @Test void dispatchReferencesKeepUnknownUntilConfirmedAndRejectOverAllocation(){
        long first=currentReference();assertTrue(referenceFollowup().path("items").get(0).path("shipped_units").isNull());
        call("fba-references",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","reference_id","SIM-SECOND-OUTBOUND","reason","SIM split actual manifest"));
        long second=db.queryForObject("SELECT MAX(id) FROM fba_reference WHERE site_id=? AND shipment_id=?",Long.class,site,shipment);
        dispatchPlan(first,"0",List.of(Map.of("binding_id",Long.toString(binding),"units","60")));
        assertEquals("dispatch_quantity_exceeded",assertThrows(ProductionError.class,()->dispatchPlan(second,"0",List.of(Map.of("binding_id",Long.toString(binding),"units","41")))).code);
        dispatchPlan(second,"0",List.of(Map.of("binding_id",Long.toString(binding),"units","40")));
        var rows=referenceFollowup().path("items");assertEquals(2,rows.size());assertEquals("60",rows.get(0).path("shipped_units").asText());assertEquals("40",rows.get(1).path("shipped_units").asText());assertEquals("20",rows.get(0).path("unassigned_units").asText());
        assertEquals("revision_conflict",assertThrows(ProductionError.class,()->dispatchPlan(first,"0",List.of())).code);
        assertEquals("duplicate_dispatch_binding",assertThrows(ProductionError.class,()->dispatchPlan(first,"1",List.of(Map.of("binding_id",Long.toString(binding),"units","1"),Map.of("binding_id",Long.toString(binding),"units","2")))).code);
        assertEquals(0,events());
    }
    @Test void dispatchPlanIdempotencyScopeAndTransportRegistrationArePreserved(){
        long reference=currentReference();var body=body(Map.of("scope_id",Long.toString(scope),"shipment_id",Long.toString(shipment),"expected_shipment_revision","1","reference_link_id",Long.toString(reference),"expected_revision","0","reason","SIM manifest","lines",List.of(Map.of("binding_id",Long.toString(binding),"units","50"))));
        var first=command("fba-dispatch-plan",body);var replay=command("fba-dispatch-plan",body);assertEquals(first,replay);
        assertEquals(1,db.queryForObject("SELECT revision FROM fba_reference_dispatch WHERE site_id=? AND reference_id=?",Long.class,site,reference));
        assertThrows(ProductionError.class,()->tx.execute(t->inventory.read(new ProductionContext(site+1,1,Set.of("data_manager"),"SIM other site"),"warehouse-transit",Map.of("projection","dispatch-plan","shipment_id",Long.toString(shipment)))));
        db.update("INSERT INTO shipment_transport(site_id,shipment_id,shipment_revision,carrier,tracking_number,source_reference,source_snapshot) VALUES(?,?,1,'SIM carrier','SIM tracking','SIM source','{}')",site,shipment);
        assertEquals("REGISTERED",referenceFollowup().path("items").get(0).path("transport_status").asText());
    }
    @Test void concurrentDispatchPlansCannotAllocateTheSameSourceTwice() throws Exception {
        long first=currentReference();
        call("fba-references",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","reference_id","SIM-CONCURRENT-REF","reason","SIM split outbound"));
        long second=db.queryForObject("SELECT MAX(id) FROM fba_reference WHERE site_id=? AND shipment_id=?",Long.class,site,shipment);
        long beforeEvents=events(),beforeStock=balance(1001);
        var gate=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var futures=new ArrayList<Future<String>>();
            for(long reference:List.of(first,second))futures.add(pool.submit(()->{
                gate.await();
                try {dispatchPlan(reference,"0",List.of(Map.of("binding_id",Long.toString(binding),"units","60")));return "saved";}
                catch(ProductionError error){return error.code;}
            }));
            gate.countDown();
            var outcomes=new ArrayList<String>();
            for(var future:futures)outcomes.add(future.get(30,TimeUnit.SECONDS));
            assertEquals(1,Collections.frequency(outcomes,"saved"));
            assertEquals(1,Collections.frequency(outcomes,"dispatch_quantity_exceeded"));
        }
        assertEquals(60,db.queryForObject("SELECT SUM(units) FROM fba_reference_dispatch_line WHERE site_id=? AND binding_id=?",Long.class,site,binding));
        assertEquals(beforeEvents,events());assertEquals(beforeStock,balance(1001));
    }

    @Test void overviewOptionsRecognizeTheCanonicalAmazonUsScope() {
        var options=json.valueToTree(tx.execute(t->inventory.read(actor,"overview-sheet-options",Map.of())));
        assertEquals(1,options.path("fba").size());
        assertEquals(Long.toString(scope),options.path("fba").get(0).path("id").asText());
    }

    @Test void perReferenceSettlementAgreesBetweenFollowupAndDetails() {
        long first=currentReference();
        call("fba-references",Map.of("scope_id",scope,"shipment_id",shipment,"expected_shipment_revision","1","reference_id","SIM-OTHER-CARTON","reason","SIM separate source"));
        long second=db.queryForObject("SELECT MAX(id) FROM fba_reference WHERE site_id=? AND shipment_id=?",Long.class,site,shipment);
        dispatchPlan(first,"0",List.of(Map.of("binding_id",Long.toString(binding),"units","100")));
        dispatchPlan(second,"0",List.of(Map.of("binding_id",Long.toString(secondBinding),"units","20")));
        db.update("INSERT INTO destination_receipt_settlement(site_id,binding_id,units,reason,actor_id,actor_name,operation_token) VALUES(?,?,100,'SIM closed first carton',1,'SIM',?)",site,binding,UUID.randomUUID().toString());
        var rows=referenceFollowup().path("items");
        assertEquals("0",rows.get(0).path("pending_units").asText());
        assertEquals("100",rows.get(0).path("settled_units").asText());
        assertEquals("20",rows.get(1).path("pending_units").asText());
        var detail=receiptDetail(Map.of("reference_id",Long.toString(first)));
        assertEquals("0",detail.path("summary").path("pending_units").asText());
        var complete=json.valueToTree(tx.execute(t->inventory.read(actor,"warehouse-transit",Map.of("projection","followup","group","reference","warehouse_id","2","owner_id","1","state","complete"))));
        assertEquals(1,complete.path("items").size());
    }

    @Test void receiptAssistanceUsesConfirmedReferenceQuantityAndInvalidatesStalePlans() {
        long reference=currentReference();
        dispatchPlan(reference,"0",List.of(Map.of("binding_id",Long.toString(binding),"units","60")));
        confirm(draft(List.of(line("1",1001,"20",binding))));
        var state=json.valueToTree(tx.execute(t->inventory.read(actor,"destination-state",Map.of("shipment_id",Long.toString(shipment)))));
        var dispatch=state.path("reference_dispatch");assertEquals("1",dispatch.path("references").get(0).path("revision").asText());
        var quantity=dispatch.path("quantities").get(0);assertEquals("60",quantity.path("shipped_units").asText());assertEquals("20",quantity.path("received_units").asText());assertEquals("40",quantity.path("pending_units").asText());
        assertEquals("20",dispatch.path("bindings").get(0).path("received_units").asText());
        // A later source revision is not an authorization to reuse an older allocation.
        db.update("UPDATE production_shipment SET revision=2 WHERE site_id=? AND id=?",site,shipment);
        db.update("UPDATE fba_reference SET shipment_revision=2 WHERE site_id=? AND id=?",site,reference);
        var stale=json.valueToTree(tx.execute(t->inventory.read(actor,"destination-state",Map.of("shipment_id",Long.toString(shipment)))));
        assertEquals("0",stale.path("reference_dispatch").path("references").get(0).path("revision").asText());
        assertTrue(referenceFollowup().path("items").get(0).path("shipped_units").isNull());
    }

}
