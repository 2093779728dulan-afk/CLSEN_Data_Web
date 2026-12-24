package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

class FbaBatchReadReuseTest {
    final JdbcTemplate db=mock(JdbcTemplate.class);
    final ObjectMapper json=new ObjectMapper();
    final InventoryService inventory=mock(InventoryService.class);
    final StoreAccess access=mock(StoreAccess.class);
    final ProductionContext actor=new ProductionContext(1,7,Set.of("data_manager"),"SIM batch",1L);
    final FbaInventoryStore facts=new FbaInventoryStore(db,json,inventory);
    final List<Map<String,Object>> source=new ArrayList<>();
    final List<Map<String,Object>> decisions=new ArrayList<>();
    FbaBatchReadReuseTest(){
        when(inventory.storeAccess()).thenReturn(access);
        when(db.queryForList(anyString(),any(Object[].class))).thenAnswer(call->{
            String sql=call.getArgument(0);
            if(sql.startsWith("SELECT id,scope_id,filename,digest,source_rows"))return List.of(Map.of("id",1L,"scope_id",1L,"filename","SIM.csv","digest","a".repeat(64),"source_rows",json.writeValueAsString(source),"source_issues","[]","decisions",json.writeValueAsString(decisions),"status","DRAFT","revision",1L,"source_kind","REPORT"));
            if(sql.startsWith("SELECT * FROM fba_scope"))return List.of(Map.of("id",1L,"warehouse_id",2L,"owner_id",1L,"report_source_scope_id",1L,"simulated",true));
            if(sql.startsWith("SELECT opening_metadata"))return List.of(Map.of("opening_metadata","{}"));
            if(sql.startsWith("SELECT sku_id,style_id,seller_sku_raw"))return List.of(Map.of("sku_id",1001L,"style_id",10L,"seller_sku","SIM-A","tracked",true,"catalog_version","1:1"));
            if(sql.startsWith("SELECT b.id,b.source_line_id"))return List.of(Map.of("id",9L,"sku_id",1001L,"units",100L,"received_units",0L));
            return List.of();
        });
    }
    void row(int i,String fnsku,String reference,String disposition){source.add(Map.of("source_row",i,"fingerprint",String.format("%064d",i),"seller_match",Base64.getEncoder().encodeToString("SIM-A".getBytes()),"quantity","1","business_date","2026-12-22","occurred_at","2026-12-22T12:00:00-08:00","raw",Map.of("FNSKU",fnsku,"ASIN","SIM-ASIN","MSKU","SIM-A","Reference ID",reference,"Disposition",disposition,"Event Type","Receipts")));}
    long queries(String prefix){return mockingDetails(db).getInvocations().stream().filter(call->call.getMethod().getName().equals("queryForList")&&((String)call.getArgument(0)).stripLeading().startsWith(prefix)).count();}
    @Test void retainsAllRowsButReadsRepeatedIdentityAndReferenceOncePerBatch(){
        for(int i=2;i<=101;i++)row(i,"FN-A","FBA-A","SELLABLE");
        var result=facts.batch(actor,1);assertEquals(100,((List<?>)result.get("rows")).size());
        assertEquals(1,queries("SELECT sku_id,style_id,seller_sku_raw"));assertEquals(1,queries("SELECT b.id,b.source_line_id"));assertEquals(1,queries("WITH RECURSIVE receipt_tree"));
        facts.batch(actor,1);assertEquals(2,queries("SELECT sku_id,style_id,seller_sku_raw"));
    }
    @Test void separatesIdentityReferenceAndQualityAndStillChecksScope(){
        row(2,"FN-A","FBA-A","SELLABLE");row(3,"FN-B","FBA-A","SELLABLE");row(4,"FN-A","FBA-B","SELLABLE");row(5,"FN-A","FBA-A","CUSTOMER_DAMAGED");
        assertEquals(4,((List<?>)facts.batch(actor,1).get("rows")).size());assertEquals(2,queries("SELECT sku_id,style_id,seller_sku_raw"));assertEquals(2,queries("SELECT b.id,b.source_line_id"));assertEquals(3,queries("WITH RECURSIVE receipt_tree"));
        doThrow(new ProductionError(403,"scope_forbidden","SIM revoked")).when(access).requireReportScope(actor,1L);assertEquals(403,assertThrows(ProductionError.class,()->facts.batch(actor,1)).status);
    }
    @Test void preservesSavedHistoryAndCorrectionOnTheirExactSourceRows(){
        row(2,"FN-A","FBA-A","SELLABLE");row(3,"FN-A","FBA-A","SELLABLE");row(4,"FN-A","FBA-A","SELLABLE");
        decisions.add(Map.of("source_row","2","decision","HISTORY","history_before","2026-12-23","reason","SIM history evidence"));
        decisions.add(Map.of("source_row","3","decision","PENDING","correction_of","SIM earlier receipt"));
        var result=facts.batch(actor,1);
        var rows=(List<Map<String,Object>>)result.get("rows");
        assertEquals("HISTORY",rows.get(0).get("posting_block"));assertEquals("SIM history evidence",rows.get(0).get("history_reason"));
        assertEquals("CORRECTION",rows.get(1).get("ledger_kind"));assertEquals("RECEIPT",rows.get(2).get("ledger_kind"));assertEquals("1",result.get("history_rows"));
    }

}
