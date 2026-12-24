package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.lang.reflect.InvocationTargetException;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class InventoryCutoffReadReuseTest {
    final JdbcTemplate db=mock(JdbcTemplate.class);
    final ObjectMapper json=new ObjectMapper();
    final InventoryService inventory=new InventoryService(db,json,"demo_fixed");
    final StoreAccess access=mock(StoreAccess.class);
    final ProductionContext actor=new ProductionContext(1,7,Set.of("data_manager"),"SIM cutoff",1L);
    String cutoff="2026-12-01";
    InventoryCutoffReadReuseTest() throws Exception {
        var field=InventoryService.class.getDeclaredField("storeAccess");field.setAccessible(true);field.set(inventory,access);
        when(db.query(anyString(),org.mockito.ArgumentMatchers.<RowMapper<Map<String,Object>>>any(),any(Object[].class))).thenAnswer(c->{
            String sql=c.getArgument(0);Object[] args=(Object[])c.getRawArguments()[2];
            assertEquals(1L,args[0]);assertEquals(2L,args[1]);assertEquals(1L,args[2]);
            if(sql.startsWith("SELECT * FROM inventory_scope"))return List.of(Map.of("cutoff_on",cutoff));
            if(sql.startsWith("SELECT * FROM inventory_balance"))return List.of(Map.of("qualified_units","10"));
            return List.of();
        });
    }
    void changes(int size) throws Exception {
        var lines=json.createArrayNode();var catalog=json.createObjectNode();
        for(int i=1;i<=size;i++){
            lines.add(json.valueToTree(Map.of("sku_id",Integer.toString(i),"quality","QUALIFIED","purpose","OTHER","units","1")));
            catalog.set(Integer.toString(i),json.valueToTree(Map.of("status","active","catalog_version","DEMO_LOCAL_ONLY-v1")));
        }
        Map<String,Object> doc=Map.of("kind","IN","warehouse_id","2","owner_id","1","store_id","1","store_attribution","BOUND","business_date","2026-12-22","lines",lines);
        var method=InventoryService.class.getDeclaredMethod("changes",ProductionContext.class,Map.class,JsonNode.class);method.setAccessible(true);
        method.invoke(inventory,actor,doc,json.createObjectNode().set("_catalog",catalog));
    }
    @Test void checksTheSharedCutoffOnceButEveryProductAndReReadsOnNextCommand() throws Exception {
        changes(500);
        verify(db,times(1)).query(startsWith("SELECT * FROM inventory_scope"),org.mockito.ArgumentMatchers.<RowMapper<Map<String,Object>>>any(),any(Object[].class));
        verify(access,times(500)).requireProduct(eq(actor),anyLong(),eq(1L),eq(false));
        cutoff="2026-12-23";var failure=assertThrows(InvocationTargetException.class,()->changes(500));
        assertEquals("before_opening_cutoff",((ProductionError)failure.getCause()).code);
        verify(db,times(2)).query(startsWith("SELECT * FROM inventory_scope"),org.mockito.ArgumentMatchers.<RowMapper<Map<String,Object>>>any(),any(Object[].class));
    }
    @Test void laterProductPermissionFailureStillStopsTheCommand() {
        doThrow(new ProductionError(403,"product_store_forbidden","SIM wrong store")).when(access).requireProduct(actor,2L,1L,false);
        var failure=assertThrows(InvocationTargetException.class,()->changes(3));
        assertEquals(403,((ProductionError)failure.getCause()).status);verify(access,never()).requireProduct(actor,3L,1L,false);
    }
}
