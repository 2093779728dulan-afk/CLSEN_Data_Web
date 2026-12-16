package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

/** Uses only the existing guarded disposable TLS MySQL fixture. */
class FbaReceiptTrackingDatabaseTest {
    FbaUnifiedReceiptsDatabaseTest f;
    JdbcTemplate db;
    long track;
    @BeforeAll static void connect(){FbaUnifiedReceiptsDatabaseTest.connect();}
    @BeforeEach void setup()throws Exception{
        f=new FbaUnifiedReceiptsDatabaseTest();f.setup();db=FbaUnifiedReceiptsDatabaseTest.db;
        track=create("SIM-HISTORY-A").path("tracking").path("id").asLong();
    }
    JsonNode create(String reference){return f.call("fba-receipt-track-create",Map.of("scope_id",f.scope,"reference_number",reference,"reason","SIM historical tracking only"));}
    JsonNode detail(){return FbaUnifiedReceiptsDatabaseTest.json.valueToTree(FbaUnifiedReceiptsDatabaseTest.tx.execute(t->f.inventory.read(f.actor,"fba-receipt-tracking",Map.of("scope_id",Long.toString(f.scope),"tracking_id",Long.toString(track)))));}
    JsonNode command(String action,Map<String,?> extra){
        var body=new HashMap<String,Object>(extra);body.put("scope_id",Long.toString(f.scope));body.put("tracking_id",Long.toString(track));body.put("expected_revision",detail().path("tracking").path("revision").asText());body.put("reason","SIM explicit evidence, stock unchanged");return f.call("fba-receipt-track-"+action,body);
    }
    long record(String quantity){return command("record",Map.of("sku_id","1001","business_date","2026-11-05","quality","QUALIFIED","units",quantity)).path("items").get(0).path("id").asLong();}
    Map<String,Object> reviewBody(long entry,long units,String mode){
        var detail=detail();JsonNode row=detail.path("items").valueStream().filter(x->x.path("id").asLong()==entry).findFirst().orElseThrow();
        var body=new HashMap<String,Object>();body.put("entry_id",Long.toString(entry));body.put("units",Long.toString(units));body.put("mode",mode);body.put("expected_scope_revision",detail.path("scope_revision").asText());body.put("expected_balance_revision",row.path("balance_revision").asText());return body;
    }
    long count(){f.countSku(1001,"20","2026-11-21");return db.queryForObject("SELECT MAX(id) FROM inventory_document WHERE site_id=?",Long.class,f.site);}
    JsonNode covered(long entry,long units,long document,boolean distinct){
        var body=reviewBody(entry,units,"COVERED");body.put("basis_document_id",Long.toString(document));body.put("expected_basis_revision",basisRevision(document));body.put("included_confirmed",true);body.put("distinct_occurrence_confirmed",distinct);return command("review",body);
    }
    String basisRevision(long doc){return db.queryForObject("SELECT revision FROM inventory_document WHERE site_id=? AND id=?",String.class,f.site,doc);}
    long net(){return db.queryForObject("SELECT COALESCE(SUM(confirmed_units),0) FROM fba_receipt_track_entry WHERE site_id=? AND track_id=?",Long.class,f.site,track);}
    @Test void zeroEffectPartialConfirmationAndReversalPreserveInventory(){
        long entry=record("7"),doc=count();var balance=db.queryForList("SELECT * FROM inventory_balance WHERE site_id=?",f.site);var events=db.queryForList("SELECT * FROM inventory_event WHERE site_id=?",f.site);
        assertTrue(detail().path("sku_totals").get(0).path("report_period_units").isNull());
        covered(entry,3,doc,false);assertEquals(3,net());assertEquals("3",detail().path("items").get(0).path("processed_units").asText());
        covered(entry,4,doc,false);assertEquals(7,net());
        command("reverse",Map.of("entry_id",Long.toString(entry),"business_date","2026-11-22"));assertEquals(0,net());
        assertThrows(ProductionError.class,()->covered(entry,1,doc,false));
        assertEquals(balance,db.queryForList("SELECT * FROM inventory_balance WHERE site_id=?",f.site));assertEquals(events,db.queryForList("SELECT * FROM inventory_event WHERE site_id=?",f.site));assertEquals(0,f.events());
    }
    @Test void duplicatesStayPendingAndExplicitSameDoesNotCountTwice(){
        long first=record("5"),doc=count();covered(first,5,doc,false);long duplicate=record("5");
        assertEquals("tracking_occurrence_ambiguous",assertThrows(ProductionError.class,()->covered(duplicate,5,doc,false)).code);assertEquals(5,net());
        var same=reviewBody(duplicate,5,"SAME");same.put("same_entry_id",Long.toString(first));command("review",same);assertEquals(5,net());
        long distinct=record("5");covered(distinct,5,doc,true);assertEquals(10,net());
        command("reverse",Map.of("entry_id",Long.toString(duplicate),"business_date","2026-11-22"));
        command("reverse",Map.of("entry_id",Long.toString(first),"business_date","2026-11-22"));assertEquals(5,net());
    }
    @Test void negativeNeedsOriginalAndCannotExceedItsRemainingQuantity(){
        long first=record("3"),doc=count();covered(first,3,doc,false);long negative=record("-4");
        assertEquals("tracking_correction_required",assertThrows(ProductionError.class,()->covered(negative,1,doc,true)).code);
        var correction=reviewBody(negative,4,"COVERED");correction.putAll(Map.of("basis_document_id",Long.toString(doc),"expected_basis_revision",basisRevision(doc),"included_confirmed",true,"distinct_occurrence_confirmed",true,"correction_of",Long.toString(first)));
        assertEquals("tracking_correction_exceeded",assertThrows(ProductionError.class,()->command("review",correction)).code);
        correction.put("units","2");command("review",correction);assertEquals(1,net());assertEquals(0,f.events());
        assertThrows(ProductionError.class,()->command("reverse",Map.of("entry_id",Long.toString(first),"business_date","2026-11-22")));
        command("reverse",Map.of("entry_id",Long.toString(negative),"business_date","2026-11-22"));assertEquals(3,net());
        command("reverse",Map.of("entry_id",Long.toString(first),"business_date","2026-11-22"));assertEquals(0,net());
    }
    @Test void basisChangesInvalidateReadAndConfirmationWithoutCreatingStock(){
        long entry=record("4"),doc=count();var old=reviewBody(entry,2,"COVERED");old.putAll(Map.of("basis_document_id",Long.toString(doc),"expected_basis_revision",basisRevision(doc),"included_confirmed",true));
        db.update("UPDATE fba_scope SET revision=revision+1 WHERE site_id=? AND id=?",f.site,f.scope);
        assertEquals("tracking_stock_changed",assertThrows(ProductionError.class,()->command("review",old)).code);
        covered(entry,2,doc,false);db.update("UPDATE inventory_document SET revision=revision+1 WHERE site_id=? AND id=?",f.site,doc);
        assertTrue(detail().path("proof_stale").asBoolean());assertTrue(detail().path("sku_totals").get(0).path("confirmed_received_units").isNull());
        assertEquals("tracking_basis_changed",assertThrows(ProductionError.class,()->covered(entry,2,doc,false)).code);
        command("reverse",Map.of("entry_id",Long.toString(entry),"business_date","2026-11-22"));assertFalse(detail().path("proof_stale").asBoolean());assertEquals(0,net());
    }
    @Test void unmatchedRowsStayVisibleWithoutBlockingUnrelatedMatchedRows(){
        var good=new HashMap<String,Object>(f.reportRow(2,"5"));var goodRaw=new HashMap<String,Object>((Map<String,Object>)good.get("raw"));goodRaw.put("Reference ID","SIM-HISTORY-A");good.put("raw",goodRaw);
        var bad=new HashMap<String,Object>(good);bad.put("source_row",3);var badRaw=new HashMap<String,Object>(goodRaw);badRaw.put("FNSKU","SIM-UNKNOWN");bad.put("raw",badRaw);
        var invalid=new HashMap<String,Object>(good);invalid.put("source_row",4);
        var batch=f.call("fba-uploads",Map.of("scope_id",f.scope,"filename","SIM-mixed.csv","file_base64",Base64.getEncoder().encodeToString("SIM mixed".getBytes()),"_parsed",Map.of("rows",List.of(good,bad,invalid),"issues",List.of(Map.of("row",4,"code","fba_date_mismatch","message","SIM invalid source date")))));
        command("import",Map.of("batch_id",batch.path("id").asText(),"expected_batch_revision",batch.path("revision").asText()));
        assertEquals(1,detail().path("total").asInt());assertEquals("3",detail().path("tracking").path("sources").get(0).path("issues").get(0).path("source_row").asText());assertEquals("fba_date_mismatch",detail().path("tracking").path("sources").get(0).path("issues").get(1).path("code").asText());assertEquals(0,f.events());
    }
    JsonNode report(String bytes,String reference){
        var row=new HashMap<String,Object>(f.reportRow(2,"5"));var raw=new HashMap<String,Object>((Map<String,Object>)row.get("raw"));raw.put("Reference ID",reference);row.put("raw",raw);
        return f.call("fba-uploads",Map.of("scope_id",f.scope,"filename","SIM.csv","file_base64",Base64.getEncoder().encodeToString(bytes.getBytes()),"_parsed",Map.of("rows",List.of(row),"issues",List.of())));
    }
    @Test void reportImportIsRepeatableAndDifferentFilesRemainEvidenceNotStock(){
        var batch=report("SIM original","SIM-HISTORY-A");command("import",Map.of("batch_id",batch.path("id").asText(),"expected_batch_revision",batch.path("revision").asText()));
        command("import",Map.of("batch_id",batch.path("id").asText(),"expected_batch_revision",batch.path("revision").asText()));assertEquals(1,detail().path("total").asInt());
        var changed=report("SIM reordered original","SIM-HISTORY-A");command("import",Map.of("batch_id",changed.path("id").asText(),"expected_batch_revision",changed.path("revision").asText()));
        assertEquals(2,detail().path("total").asInt());assertEquals(0,net());assertEquals("1",detail().path("items").get(0).path("candidate_count").asText());assertTrue(detail().path("sku_totals").get(0).path("report_period_units").isNull());
        long entry=detail().path("items").get(0).path("id").asLong(),doc=count();covered(entry,5,doc,true);
        assertEquals("tracking_already_processed",assertThrows(ProductionError.class,()->FbaReceiptTrackingStore.requireUnprocessed(db,f.actor,f.scope,changed.path("id").asLong(),2,String.format("%064d",5))).code);assertEquals(0,f.events());
    }
    @Test void onlyCurrentScopeIdentitiesAndTwoHistoricalShipmentsAreAllowed(){
        create("SIM-HISTORY-B");assertEquals("tracking_historical_limit",assertThrows(ProductionError.class,()->create("SIM-HISTORY-C")).code);
        assertThrows(ProductionError.class,()->command("record",Map.of("sku_id","9001","business_date","2026-11-05","quality","QUALIFIED","units","2")));
        var value=f.body(Map.of("scope_id",Long.toString(f.scope),"reference_number","SIM-OTHER","reason","SIM"));var viewer=new ProductionContext(f.site,2,Set.of("viewer"),"SIM");
        assertThrows(ProductionError.class,()->FbaUnifiedReceiptsDatabaseTest.tx.execute(t->f.inventory.command(viewer,"fba-receipt-track-create",value,value.path("operation_token").asText())));
        assertThrows(ProductionError.class,()->FbaUnifiedReceiptsDatabaseTest.tx.execute(t->f.inventory.read(new ProductionContext(f.site+1,1,Set.of("data_manager"),"SIM"),"fba-receipt-tracking",Map.of("scope_id",Long.toString(f.scope),"tracking_id",Long.toString(track)))));
    }
    @Test void oneMixedReportGroupsBothTrackedShipmentsWithoutStockWrites(){
        long second=create("SIM-HISTORY-B").path("tracking").path("id").asLong();
        var first=new HashMap<String,Object>(f.reportRow(2,"5"));var raw=new HashMap<String,Object>((Map<String,Object>)first.get("raw"));raw.put("Reference ID","SIM-HISTORY-A");first.put("raw",raw);
        var other=new HashMap<String,Object>(f.reportRow(3,"-1"));var otherRaw=new HashMap<String,Object>((Map<String,Object>)other.get("raw"));otherRaw.put("Reference ID","SIM-HISTORY-B");other.put("raw",otherRaw);
        var batch=f.call("fba-uploads",Map.of("scope_id",f.scope,"filename","SIM-two-tracks.csv","file_base64",Base64.getEncoder().encodeToString("SIM two tracked refs".getBytes()),"_parsed",Map.of("rows",List.of(first,other),"issues",List.of())));
        command("import",Map.of("batch_id",batch.path("id").asText(),"expected_batch_revision",batch.path("revision").asText(),"include_tracked_references",true,"expected_tracking_revisions",Map.of(Long.toString(second),"1")));
        assertEquals(1,detail().path("total").asInt());assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM fba_receipt_track_entry WHERE site_id=? AND track_id=?",Long.class,f.site,second));assertEquals(0,net());assertEquals(0,f.events());
    }
    @Test void sameOperationAndCompetingKeysConfirmOnlyOnce()throws Exception{
        long entry=record("5"),doc=count();var input=reviewBody(entry,5,"COVERED");input.putAll(Map.of("basis_document_id",Long.toString(doc),"expected_basis_revision",basisRevision(doc),"included_confirmed",true,"scope_id",Long.toString(f.scope),"tracking_id",Long.toString(track),"expected_revision",detail().path("tracking").path("revision").asText(),"reason","SIM concurrency"));
        var value=f.body(input);var pool=Executors.newFixedThreadPool(2);
        try{var result=pool.invokeAll(List.of(()->f.command("fba-receipt-track-review",value),()->f.command("fba-receipt-track-review",value)));assertEquals(FbaUnifiedReceiptsDatabaseTest.json.readTree(result.get(0).get().toString()),FbaUnifiedReceiptsDatabaseTest.json.readTree(result.get(1).get().toString()));}finally{pool.shutdownNow();}
        assertEquals(5,net());assertEquals(0,f.events());assertThrows(ProductionError.class,()->f.call("fba-receipt-track-review",input));
    }
    @Test void localBrowserFixtureContainsOnlyFictionalPendingEvidence(){
        track=create("SIM-BROWSER").path("tracking").path("id").asLong();record("5");count();
        f.dispatchPlan(f.currentReference(),"0",List.of(Map.of("binding_id",Long.toString(f.binding),"units","100"),Map.of("binding_id",Long.toString(f.secondBinding),"units","20")));
        assertEquals(0,net());assertEquals(0,f.events());assertEquals(20,f.balance(1001));
    }
    @Test void linkingExistingReceiptDoesNotBlockItsRealCorrectionOrReuseStaleProof(){
        db.update("DELETE FROM fba_reference WHERE site_id=?",f.site);track=create("SIM-REF").path("tracking").path("id").asLong();f.reference();
        var received=f.confirm(f.draft(List.of(f.line("1",1001,"5",f.binding))));
        var original=db.queryForMap("SELECT id,CAST(event_key AS CHAR CHARACTER SET utf8mb4) event_key FROM fba_receipt_event WHERE site_id=?",f.site);
        long entry=record("5");var link=reviewBody(entry,5,"EXISTING");link.put("event_id",original.get("id").toString());command("review",link);assertEquals(5,net());assertEquals(5,f.balance(1001));assertEquals(1,f.events());
        var report=f.upload("SIM explicit original correction","-1");
        var saved=f.call("fba-batch-save",Map.of("batch_id",report.path("id").asText(),"expected_revision",report.path("revision").asText(),"reason","SIM original stock correction","decisions",List.of(Map.of("source_row","2","decision","NEW","event_key","SIM-original-correction","correction_of",original.get("event_key").toString(),"allocations",List.of(Map.of("binding_id",Long.toString(f.binding),"units","-1")),"reason","SIM correction of actual receipt"))));
        f.call("fba-batch-confirm",Map.of("batch_id",saved.path("id").asText(),"expected_revision",saved.path("revision").asText(),"source_rows",List.of("2"),"reason","SIM correction"));
        assertEquals(4,f.balance(1001));assertTrue(detail().path("proof_stale").asBoolean());
        long pending=record("1");var same=reviewBody(pending,1,"SAME");same.put("same_entry_id",Long.toString(entry));assertEquals("tracking_basis_changed",assertThrows(ProductionError.class,()->command("review",same)).code);
        var staleLink=reviewBody(pending,1,"EXISTING");staleLink.put("event_id",original.get("id").toString());assertEquals("tracking_event_changed",assertThrows(ProductionError.class,()->command("review",staleLink)).code);
    }
    @Test void secondRecordPageKeepsItsSkusCompleteTotals(){
        for(int i=0;i<51;i++)db.update("INSERT INTO fba_receipt_track_entry(site_id,track_id,sku_id,business_date,quality,units,source_kind,fingerprint,evidence,decisions,actor_id) VALUES(?,?,1001,'2026-11-05','QUALIFIED',1,'MANUAL',?,'SIM pagination fixture','[]',1)",f.site,track,String.format("%064d",i));
        var second=FbaUnifiedReceiptsDatabaseTest.json.valueToTree(FbaUnifiedReceiptsDatabaseTest.tx.execute(t->f.inventory.read(f.actor,"fba-receipt-tracking",Map.of("scope_id",Long.toString(f.scope),"tracking_id",Long.toString(track),"page","2"))));
        assertEquals(1,second.path("items").size());assertEquals(1,second.path("sku_totals").size());assertEquals("51",second.path("sku_totals").get(0).path("pending_review_units").asText());assertEquals(0,f.events());
    }
    @Test void partialReceiptCanContinueAfterItsReportAliasWithoutAFalseNewOccurrence(){
        long original=record("5"),doc=count();covered(original,3,doc,false);long alias=record("5");
        var same=reviewBody(alias,3,"SAME");same.put("same_entry_id",Long.toString(original));command("review",same);
        var remainder=reviewBody(alias,2,"SAME");remainder.put("same_entry_id",Long.toString(original));
        assertEquals("tracking_duplicate_exceeded",assertThrows(ProductionError.class,()->command("review",remainder)).code);
        covered(original,2,doc,false);command("review",remainder);assertEquals(5,net());assertEquals(20,f.balance(1001));assertEquals(0,f.events());
    }
}
