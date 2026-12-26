package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

class StoreAccessTest {
    final JdbcTemplate db=mock(JdbcTemplate.class);
    final CatalogAuthority catalog=mock(CatalogAuthority.class);
    final ProductionContext context=new ProductionContext(1,7,Set.of("data_manager"),"测试",11L);
    StoreAccess access() {
        when(catalog.enabled()).thenReturn(true);
        when(catalog.schema()).thenReturn("clsen_data_test_stores");
        when(db.queryForList(contains("store_activation"),eq(1L))).thenReturn(List.of(Map.of("enabled",1)));
        when(db.queryForObject(contains("store_actor"),eq(Long.class),eq(7L))).thenReturn(1L);
        when(db.queryForList(contains("SELECT s.id"),eq(1L),eq(7L),eq(11L)))
            .thenReturn(List.of(Map.of("id",11L,"report_source_scope_id",21L,"legacy_default",1)));
        return new StoreAccess(db,catalog);
    }
    @Test void scopeCheckUsesActualSourceEvenWhenWarehouseIsSharedByMistake() {
        var access=access();
        access.requireReportScope(context,21);
        assertEquals("fba_store_forbidden",assertThrows(ProductionError.class,()->access.requireReportScope(context,22)).code);
    }
    @Test void warehousePredicateRequiresAnExistingWarehouseAndUsesDistinctAliases() {
        String sql=access().warehousePredicate(context,"stock_row.warehouse_id");
        assertTrue(sql.startsWith("EXISTS(SELECT 1 FROM production_warehouse store_wh"));
        assertTrue(sql.contains("store_wh.id=stock_row.warehouse_id"));
        assertTrue(sql.contains("store_fba.report_source_scope_id=21"));
        assertTrue(sql.contains("store_wh.fba_report_source_scope_id=21"));
        assertTrue(sql.contains("store_member.store_id=11"));
        assertFalse(sql.contains("NOT EXISTS(SELECT 1 FROM production_warehouse"));
    }
    @Test void changedOwnerCannotEnableAnotherSellerInTheSameLogicalFbaWarehouse() {
        var access=access();
        when(db.queryForObject(contains("FROM (SELECT ? AS warehouse_id)"),eq(Long.class),eq(5L))).thenReturn(1L);
        when(db.queryForObject(contains("report_source_scope_id<>?"),eq(Long.class),eq(1L),eq(5L),eq(21L))).thenReturn(1L);
        assertEquals("fba_warehouse_store_conflict",assertThrows(ProductionError.class,()->access.requireNewFbaWarehouse(context,5,21)).code);
    }
    @Test void UnchangedWarehouseSettingsCanBeSavedByAnExistingDataManager() {
        var access=access();
        when(db.queryForList(contains("SELECT store_use_mode"),eq(1L),eq(5L))).thenReturn(List.of(Map.of("store_use_mode","SELECTED")));
        when(db.queryForList(contains("SELECT store_id"),eq(Long.class),eq(1L),eq(5L))).thenReturn(List.of(11L));
        when(db.queryForObject(contains("AND id=?"),eq(Long.class),eq(1L),eq(11L))).thenReturn(1L);
        var json=new ObjectMapper();
        access.saveWarehouseSettings(context,5,json.readTree("{\"store_use_mode\":\"SELECTED\",\"store_ids\":[\"11\"]}"));
        assertEquals("role_forbidden",assertThrows(ProductionError.class,()->access.saveWarehouseSettings(context,5,json.readTree("{\"store_use_mode\":\"SELECTED\",\"store_ids\":[]}"))).code);
        verify(db,never()).update(anyString(),any(Object[].class));
    }
    @Test void DisabledActorCannotUseAStillPresentMembership() {
        var access=access();
        when(db.queryForObject(contains("store_actor"),eq(Long.class),eq(7L))).thenReturn(0L);
        assertEquals("store_actor_forbidden",assertThrows(ProductionError.class,()->access.current(context)).code);
    }
    @Test void independentStockRequiresAnExplicitChoiceAndKeepsUnassignedDistinct() {
        var access=access();var json=new ObjectMapper();
        assertEquals("store_attribution_required",assertThrows(ProductionError.class,()->access.newDocument(context,json.readTree("{}"),true)).code);
        var unassigned=access.newDocument(context,json.readTree("{\"store_attribution\":\"UNASSIGNED\"}"),true);
        assertEquals("UNASSIGNED",unassigned.state());assertNull(unassigned.storeId());
        var bound=access.newDocument(context,json.readTree("{}"),false);
        assertEquals("BOUND",bound.state());assertEquals(11L,bound.storeId());
        assertEquals("document_store_forbidden",assertThrows(ProductionError.class,()->access.newDocument(context,json.readTree("{\"store_attribution\":\"BOUND\",\"store_id\":\"12\"}"),true)).code);
    }
    @Test void OtherStoreDocumentsAndUnknownHistoryAreNotAuthorizedBySharedStock() {
        var access=access();
        when(db.queryForObject(contains("SELECT COUNT(*) FROM `clsen_data_test_stores`.store_legacy_defaults"),eq(Long.class),eq(1L),eq(11L))).thenReturn(0L);
        assertEquals("document_store_forbidden",assertThrows(ProductionError.class,()->access.requireDocument(context,Map.of("store_attribution","BOUND","store_id",12),true)).code);
        access.requireDocument(context,Map.of("store_attribution","UNASSIGNED"),true);
        assertEquals("document_store_forbidden",assertThrows(ProductionError.class,()->access.requireDocument(context,Map.of("store_attribution","LEGACY_UNKNOWN"),true)).code);
    }
}
