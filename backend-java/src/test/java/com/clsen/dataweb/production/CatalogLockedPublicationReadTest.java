package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import java.util.function.LongFunction;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class CatalogLockedPublicationReadTest {
    final JdbcTemplate db=mock(JdbcTemplate.class);
    final ObjectMapper json=new ObjectMapper();
    final CatalogAuthority authority;
    long version=10;
    final Set<Long> missing=new HashSet<>(),disabled=new HashSet<>();
    CatalogLockedPublicationReadTest(){
        when(db.queryForObject("SELECT DATABASE()",String.class)).thenReturn("clsen_production_test_locked_read");
        authority=new CatalogAuthority(db,json,"catalog_transactional","clsen_data_test_locked_read","approved_catalog");
        when(db.queryForList(anyString(),any(Object[].class))).thenAnswer(c->{
            String sql=c.getArgument(0);Object[] args=(Object[])c.getRawArguments()[1];assertEquals(1L,args[0]);
            if(sql.startsWith("SELECT current_catalog_version_id")){
                assertTrue(sql.contains("LOCK IN SHARE MODE"));
                return List.of(new LinkedHashMap<>(Map.of("current_catalog_version_id",version,"catalog_publication_revision",2L)));
            }
            long sku=((Number)args[2]).longValue();if(missing.contains(sku))return List.of();
            return List.of(Map.of("sku_id",sku,"style_id",23L,"internal_display_sku","SIM-"+sku,"code_status","FORMAL","standard_color","Blue","standard_size","M","sku_status",disabled.contains(sku)?"disabled":"enabled","style_code","SIM","style_status","enabled"));
        });
        clearInvocations(db);
    }
    JsonNode body(String first,String second){return json.valueToTree(Map.of("_catalog",Map.of("1",Map.of("catalog_version",first),"2",Map.of("catalog_version",second))));}
    @SuppressWarnings("unchecked")
    LongFunction<JsonNode> reader(CatalogAuthority source,JsonNode body) throws Exception {
        var method=CatalogAuthority.class.getDeclaredMethod("currentTransactionRead",long.class,JsonNode.class);method.setAccessible(true);
        return (LongFunction<JsonNode>)method.invoke(source,1L,body);
    }
    @Test void locksPublicationOnceAndStillReadsAndValidatesEverySku() throws Exception {
        var b=body("10:2","10:2");var read=reader(authority,b);var first=read.apply(1);var second=read.apply(2);
        verify(db,times(1)).queryForList(startsWith("SELECT current_catalog_version_id"),any(Object[].class));
        verify(db,times(2)).queryForList(contains("WHERE m.site_id=? AND m.catalog_version_id=? AND m.sku_id=?"),any(Object[].class));
        assertEquals(authority.current(1,b,1),first);assertEquals(authority.current(1,b,2),second);
    }
    @Test void nextCommandLocksAndRejectsAnOldClientVersion() throws Exception {
        var b=body("10:2","10:2");reader(authority,b).apply(1);version=11;
        var failure=assertThrows(ProductionError.class,()->reader(authority,b).apply(1));assertEquals("catalog_revision_conflict",failure.code);
        assertEquals("11:2",reader(authority,body("11:2","11:2")).apply(1).path("catalog_version").asText());
        verify(db,times(3)).queryForList(startsWith("SELECT current_catalog_version_id"),any(Object[].class));
    }
    @Test void cachedPointerDoesNotSkipEachSuppliedSkuVersion() throws Exception {
        var read=reader(authority,body("10:2","9:2"));read.apply(1);
        var failure=assertThrows(ProductionError.class,()->read.apply(2));assertEquals("catalog_revision_conflict",failure.code);
        verify(db,times(1)).queryForList(startsWith("SELECT current_catalog_version_id"),any(Object[].class));
    }
    @Test void disabledAndMissingSkusStillReject() throws Exception {
        disabled.add(2L);var read=reader(authority,body("10:2","10:2"));read.apply(1);
        assertEquals("sku_identity_unavailable",assertThrows(ProductionError.class,()->read.apply(2)).code);
        disabled.clear();missing.add(2L);assertEquals("sku_identity_unavailable",assertThrows(ProductionError.class,()->reader(authority,body("10:2","10:2")).apply(2)).code);
    }
    @Test void explicitScopeStillRejectsOtherSkus() throws Exception {
        var source=new CatalogAuthority(db,json,"catalog_transactional","clsen_data_test_locked_read","1");
        var read=reader(source,body("10:2","10:2"));read.apply(1);
        assertEquals("sku_scope_forbidden",assertThrows(ProductionError.class,()->read.apply(2)).code);
    }
    @Test void standaloneDisplayReadsKeepTheirOriginalLifetime(){
        var b=body("10:2","10:2");authority.currentForDisplay(1,b,1);authority.currentForDisplay(1,b,2);
        verify(db,times(2)).queryForList(startsWith("SELECT current_catalog_version_id"),any(Object[].class));
    }
    @Test void creatingTheCommandReaderDoesNotReadAhead() throws Exception {reader(authority,body("10:2","10:2"));verifyNoInteractions(db);}
}
