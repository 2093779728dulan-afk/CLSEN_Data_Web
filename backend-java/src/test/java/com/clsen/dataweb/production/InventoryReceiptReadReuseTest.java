package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import java.util.*;
import java.lang.reflect.InvocationTargetException;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class InventoryReceiptReadReuseTest {
    final JdbcTemplate db=mock(JdbcTemplate.class);
    final ObjectMapper json=new ObjectMapper();
    final ProductionContext actor=new ProductionContext(1,7,Set.of("data_manager"),"SIM receipt",1L);
    final InventoryService stock=new InventoryService(db,json,"demo_fixed");
    final StoreAccess access=mock(StoreAccess.class);
    final Set<Long> missing=new HashSet<>(),wrongSku=new HashSet<>();
    InventoryReceiptReadReuseTest() throws Exception {
        var field=InventoryService.class.getDeclaredField("storeAccess");field.setAccessible(true);field.set(stock,access);
        when(db.query(anyString(),org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<Map<String,Object>>>any(),any(Object[].class))).thenAnswer(call->{
            String sql=call.getArgument(0);
            if(!sql.startsWith("SELECT o.store_id,o.store_attribution"))return List.of();
            Object[] args=(Object[])call.getRawArguments()[2];
            assertEquals(1L,((Number)args[0]).longValue());
            assertTrue(args.length<=501);
            var rows=new ArrayList<Map<String,Object>>();
            for(int i=1;i<args.length;i++){
                long line=((Number)args[i]).longValue();if(missing.contains(line))continue;
                rows.add(new LinkedHashMap<>(Map.of("order_id",line==501?11L:10L,"order_line_id",line,"sku_id",wrongSku.contains(line)?999L:line,"store_id",1L,"store_attribution","BOUND","order_status","CONFIRMED","is_active",true,"expected_units","5")));
            }
            Collections.reverse(rows);return rows;
        });
    }
    @SuppressWarnings("unchecked")
    List<Map<String,Object>> sources(int count) throws Exception {
        var lines=json.createArrayNode();
        for(int i=1;i<=count;i++)lines.add(json.valueToTree(Map.of("sku_id",Integer.toString(i),"purpose","PRODUCTION_RECEIPT","units","5","production_allocations",List.of(Map.of("order_line_id",Integer.toString(i),"units","5")))));
        var method=InventoryService.class.getDeclaredMethod("productionSources",ProductionContext.class,String.class,JsonNode.class,boolean.class);method.setAccessible(true);
        return (List<Map<String,Object>>)method.invoke(stock,actor,"IN",lines,true);
    }
    @Test void checksEachSourceOrderOnceWhileRetainingAllFiveHundredAllocations() throws Exception {
        var result=sources(500);assertEquals(500,result.size());assertEquals("500",result.getLast().get("order_line_id"));
        verify(db,times(1)).query(startsWith("SELECT o.store_id,o.store_attribution"),org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<Map<String,Object>>>any(),any(Object[].class));
        verify(access,times(1)).requireDocument(eq(actor),anyMap(),eq(false));
        sources(500);verify(access,times(2)).requireDocument(eq(actor),anyMap(),eq(false));
        verify(db,times(2)).query(startsWith("SELECT o.store_id,o.store_attribution"),org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<Map<String,Object>>>any(),any(Object[].class));
    }
    @Test void stillChecksAnotherOrderAndPropagatesItsRejection() throws Exception {
        doAnswer(call->{if(((Number)((Map<?,?>)call.getArgument(1)).get("order_id")).longValue()==11L)throw new ProductionError(403,"document_store_forbidden","SIM other store");return null;}).when(access).requireDocument(eq(actor),anyMap(),eq(false));
        var failure=assertThrows(InvocationTargetException.class,()->sources(501));assertInstanceOf(ProductionError.class,failure.getCause());assertEquals(403,((ProductionError)failure.getCause()).status);
    }
    @Test void boundsEachReadToFiveHundredAndKeepsAllocationOrder() throws Exception {
        var result=sources(501);assertEquals(501,result.size());assertEquals("1",result.getFirst().get("order_line_id"));assertEquals("501",result.getLast().get("order_line_id"));
        verify(db,times(2)).query(startsWith("SELECT o.store_id,o.store_attribution"),org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<Map<String,Object>>>any(),any(Object[].class));
    }
    @Test void missingSourceStillRejectsTheReceipt() {
        missing.add(2L);var failure=assertThrows(InvocationTargetException.class,()->sources(2));assertInstanceOf(ProductionError.class,failure.getCause());assertEquals(409,((ProductionError)failure.getCause()).status);
    }
    @Test void differentSkuStillRejectsTheReceipt() {
        wrongSku.add(2L);var failure=assertThrows(InvocationTargetException.class,()->sources(2));assertInstanceOf(ProductionError.class,failure.getCause());assertEquals(409,((ProductionError)failure.getCause()).status);
    }
}
