package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import java.lang.reflect.Method;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import tools.jackson.databind.ObjectMapper;

class InventoryPreviewAvailabilityTest {
    final JdbcTemplate db=mock(JdbcTemplate.class);
    final InventoryService inventory=new InventoryService(db,new ObjectMapper(),"demo_fixed");
    final CatalogAuthority authority=mock(CatalogAuthority.class);
    final Set<Long> missing=new HashSet<>(),pending=new HashSet<>();
    long units=20;
    InventoryPreviewAvailabilityTest() throws Exception {
        var field=InventoryService.class.getDeclaredField("catalogAuthority");field.setAccessible(true);field.set(inventory,authority);
        when(authority.enabled()).thenReturn(true);
        when(authority.permits(eq(1L),anyLong())).thenAnswer(c->!pending.contains((Long)c.getArgument(1)));
        when(authority.permittedSkus(eq(1L),anyCollection())).thenAnswer(c->{Collection<Long> ids=c.getArgument(1);var result=new HashSet<>(ids);result.removeAll(pending);return result;});
        when(db.query(anyString(),org.mockito.ArgumentMatchers.<RowMapper<Map<String,Object>>>any(),any(Object[].class))).thenAnswer(c->{
            String sql=c.getArgument(0);Object[] args=(Object[])c.getRawArguments()[2];
            assertEquals(1L,((Number)args[0]).longValue());
            long warehouse=((Number)args[1]).longValue(),owner=((Number)args[2]).longValue();
            if(sql.startsWith("SELECT * FROM inventory_scope"))return warehouse==3?List.of():List.of(new LinkedHashMap<>(Map.of("warehouse_id",Long.toString(warehouse),"owner_id",Long.toString(owner),"cutoff_on","2026-12-01","source_reference","SIM")));
            var ids=new ArrayList<Long>();for(int i=3;i<args.length;i++)ids.add(((Number)args[i]).longValue());
            assertTrue(ids.size()<=500);
            var rows=new ArrayList<Map<String,Object>>();
            for(long sku:ids){
                if(sql.startsWith("SELECT * FROM inventory_balance")){
                    if(missing.contains(sku))continue;
                    var row=new LinkedHashMap<String,Object>();row.put("warehouse_id",Long.toString(warehouse));row.put("owner_id",Long.toString(owner));row.put("sku_id",Long.toString(sku));row.put("qualified_units",Long.toString(units));row.put("pending_units","2");row.put("defective_units","1");row.put("unassessed_units","0");row.put("revision","1");rows.add(row);
                }else{
                    long amount=sql.contains("inventory_hold")?sku%3:sql.contains("inventory_reservation")?sku%2:sku%5;
                    rows.add(new LinkedHashMap<>(Map.of("warehouse_id",Long.toString(warehouse),"owner_id",Long.toString(owner),"sku_id",Long.toString(sku),"units",Long.toString(amount))));
                    if(sql.contains("inventory_loan"))assertTrue(sql.contains("is_active=TRUE"));
                }
            }
            Collections.reverse(rows);return rows;
        });
        when(db.queryForObject(anyString(),eq(Long.class),any(Object[].class))).thenAnswer(c->{
            String sql=c.getArgument(0);Object[] args=(Object[])c.getRawArguments()[2];long sku=((Number)args[3]).longValue();
            return sql.contains("inventory_hold")?sku%3:sql.contains("inventory_reservation")?sku%2:sku%5;
        });
    }
    @SuppressWarnings("unchecked")
    Map<InventoryService.Key,Map<String,Object>> batch(Collection<InventoryService.Key> keys) throws Exception {
        Method m=InventoryService.class.getDeclaredMethod("previewAvailability",long.class,Collection.class);m.setAccessible(true);
        return (Map<InventoryService.Key,Map<String,Object>>)m.invoke(inventory,1L,keys);
    }
    @SuppressWarnings("unchecked")
    Map<String,Object> single(InventoryService.Key key) throws Exception {
        Method m=InventoryService.class.getDeclaredMethod("available",long.class,InventoryService.Key.class,String.class);m.setAccessible(true);
        return (Map<String,Object>)m.invoke(inventory,1L,key,"");
    }
    @Test void matchesExistingAvailabilityForAllFiveHundredRows() throws Exception {
        var keys=new ArrayList<InventoryService.Key>();for(long i=1;i<=500;i++)keys.add(new InventoryService.Key(1,1,i));
        var actual=batch(keys);assertEquals(500,actual.size());
        verify(db,times(5)).query(anyString(),org.mockito.ArgumentMatchers.<RowMapper<Map<String,Object>>>any(),any(Object[].class));
        verify(authority,times(1)).permittedSkus(eq(1L),anyCollection());
        for(var key:keys)assertEquals(single(key),actual.get(key));
    }
    @Test void retainsPendingIdentityMissingBalanceAndMissingScope() throws Exception {
        missing.add(2L);pending.add(3L);
        var keys=List.of(new InventoryService.Key(1,1,1),new InventoryService.Key(1,1,2),new InventoryService.Key(1,1,3),new InventoryService.Key(3,1,4));
        var actual=batch(keys);for(var key:keys)assertEquals(single(key),actual.get(key));
        assertNull(actual.get(keys.get(2)).get("free_available_units"));
    }
    @Test void boundsQueriesAndSeparatesWarehouseAndOwner() throws Exception {
        var keys=new ArrayList<InventoryService.Key>();for(long i=1;i<=501;i++)keys.add(new InventoryService.Key(1,1,i));
        keys.add(new InventoryService.Key(2,2,1));keys.add(keys.getFirst());
        var actual=batch(keys);assertEquals(502,actual.size());
        verify(db,times(15)).query(anyString(),org.mockito.ArgumentMatchers.<RowMapper<Map<String,Object>>>any(),any(Object[].class));
        for(var key:keys)assertEquals(single(key),actual.get(key));
    }
    @Test void reReadsFactsAndIdentityOnTheNextCall() throws Exception {
        var key=new InventoryService.Key(1,1,1);assertEquals("23",batch(List.of(key)).get(key).get("on_hand_units"));
        units=8;pending.add(1L);var second=batch(List.of(key)).get(key);
        assertEquals("11",second.get("on_hand_units"));assertNull(second.get("free_available_units"));
        verify(authority,times(2)).permittedSkus(1L,List.of(1L));
    }
    @Test void emptyInputDoesNotQuery() throws Exception {assertTrue(batch(List.of()).isEmpty());verifyNoInteractions(db,authority);}
}
