package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

class CatalogBatchPermissionTest {
    final JdbcTemplate db=mock(JdbcTemplate.class);
    final Set<Long> active=new HashSet<>();
    final CatalogAuthority authority;
    CatalogBatchPermissionTest(){
        when(db.queryForObject("SELECT DATABASE()",String.class)).thenReturn("clsen_production_test_batch_permission");
        authority=new CatalogAuthority(db,new ObjectMapper(),"catalog_transactional","clsen_data_test_batch_permission","approved_catalog");
        for(long i=1;i<=1001;i+=2)active.add(i);
        when(db.queryForList(anyString(),any(Object[].class))).thenAnswer(c->{
            String sql=c.getArgument(0);Object[] args=(Object[])c.getRawArguments()[1];
            assertTrue(sql.contains("p.site_id=?"));assertTrue(sql.contains("r.status='enabled' AND COALESCE(store_sr.status,sr.status)='enabled'"));
            assertTrue(args.length<=501);assertTrue(sql.contains("m.sku_id IN ("));
            var rows=new ArrayList<Map<String,Object>>();
            for(int i=args.length-1;i>=1;i--){long sku=((Number)args[i]).longValue();if(active.contains(sku))rows.add(Map.of("sku_id",sku));}
            return rows;
        });
        clearInvocations(db);
    }
    @SuppressWarnings("unchecked")
    Set<Long> batch(CatalogAuthority source,long site,Collection<Long> ids) throws Exception {
        var method=CatalogAuthority.class.getDeclaredMethod("permittedSkus",long.class,Collection.class);method.setAccessible(true);
        return (Set<Long>)method.invoke(source,site,ids);
    }
    @Test void readsOnlySelectedSkusInOneBoundedQuery() throws Exception {
        var ids=new ArrayList<Long>();for(long i=1;i<=500;i++)ids.add(i);
        var found=batch(authority,1,ids);assertEquals(250,found.size());assertTrue(found.contains(1L));assertFalse(found.contains(2L));
        verify(db,times(1)).queryForList(anyString(),any(Object[].class));
    }
    @Test void deDuplicatesAndSplitsAfterFiveHundred() throws Exception {
        var ids=new ArrayList<Long>();for(long i=1;i<=501;i++)ids.add(i);ids.add(1L);
        assertEquals(251,batch(authority,1,ids).size());verify(db,times(2)).queryForList(anyString(),any(Object[].class));
    }
    @Test void reReadsCurrentMembershipAndPassesEachSite() throws Exception {
        assertEquals(Set.of(1L),batch(authority,1,List.of(1L,2L)));active.remove(1L);
        assertTrue(batch(authority,2,List.of(1L,2L)).isEmpty());
        var args=org.mockito.ArgumentCaptor.forClass(Object[].class);verify(db,times(2)).queryForList(anyString(),args.capture());
        assertEquals(1L,args.getAllValues().get(0)[0]);assertEquals(2L,args.getAllValues().get(1)[0]);
    }
    @Test void explicitSkuScopeRemainsAnIntersectionWithoutReadingWiderCatalog() throws Exception {
        var source=new CatalogAuthority(db,new ObjectMapper(),"catalog_transactional","clsen_data_test_batch_permission","1,2");clearInvocations(db);
        assertEquals(Set.of(1L),batch(source,1,List.of(1L,3L)));verifyNoInteractions(db);
    }
    @Test void emptySelectionDoesNotReadCatalog() throws Exception {assertTrue(batch(authority,1,List.of()).isEmpty());verifyNoInteractions(db);}
}
