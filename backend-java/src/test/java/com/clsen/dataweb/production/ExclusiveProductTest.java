package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class ExclusiveProductTest {
    private final JdbcTemplate db=mock(JdbcTemplate.class);
    private final CatalogAuthority authority=mock(CatalogAuthority.class);
    private final ProductionContext context=new ProductionContext(1,1,Set.of("admin"),"Synthetic manager",1L);
    private StoreAccess access(Map<String,Object> owner) {
        when(authority.schema()).thenReturn("synthetic_catalog");
        var access=spy(new StoreAccess(db,authority));
        doReturn(new StoreAccess.Store(1,null)).when(access).current(any());
        when(db.queryForList(contains("product_style_ownership"),eq(1L),eq(10L))).thenReturn(owner.isEmpty()?List.of():List.of(owner));
        return access;
    }
    @Test void ownedSkuCannotBeUsedByAnotherStoreEvenWithAnAdminRole() {
        var access=access(Map.of("attribution","BOUND","store_id",1L));
        assertDoesNotThrow(()->access.requireProduct(context,10,1L,false));
        assertEquals(403,assertThrows(ProductionError.class,()->access.requireProduct(context,10,2L,false)).status);
    }
    @Test void explicitUnassignedIsSeparateFromAnUnknownProduct() {
        var access=access(Map.of("attribution","UNASSIGNED"));
        assertDoesNotThrow(()->access.requireProduct(context,10,null,true));
        assertEquals(403,assertThrows(ProductionError.class,()->access.requireProduct(context,10,1L,false)).status);
        var pending=access(Map.of());
        assertEquals(409,assertThrows(ProductionError.class,()->pending.requireProduct(context,10,null,true)).status);
    }
    @Test void unassignedDocumentsCannotRelabelOwnedSkus() {
        var access=access(Map.of("attribution","BOUND","store_id",1L));
        assertEquals(403,assertThrows(ProductionError.class,()->access.requireProduct(context,10,null,true)).status);
    }
    @Test void initializedFbaDestinationMustUseTheSourceInventoryScope() {
        var access=new StoreAccess(db,authority);
        when(db.queryForObject(contains("NOT EXISTS(SELECT 1 FROM fba_scope"),eq(Long.class),eq(1L),eq(12L),eq(1L))).thenReturn(1L);
        assertEquals(409,assertThrows(ProductionError.class,()->access.requireFbaDestination(context,12,1)).status);
        when(db.queryForObject(contains("NOT EXISTS(SELECT 1 FROM fba_scope"),eq(Long.class),eq(1L),eq(12L),eq(11L))).thenReturn(0L);
        assertDoesNotThrow(()->access.requireFbaDestination(context,12,11));
    }
}
