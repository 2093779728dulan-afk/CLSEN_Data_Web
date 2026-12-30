package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import tools.jackson.databind.ObjectMapper;

class StoreBusinessSourceTest {
    @Test void sameExternalEventNumberDoesNotDeduplicateAcrossDifferentSellers() {
        var db=mock(JdbcTemplate.class);var json=new ObjectMapper();
        when(db.queryForObject("SELECT DATABASE()",String.class)).thenReturn("clsen_orders_qa_sku_20261015");
        when(db.queryForList(contains("store_activation"),eq(1L))).thenReturn(List.of(Map.of("enabled",1)));
        when(db.queryForObject(contains("store_actor"),eq(Long.class),eq(7L))).thenReturn(1L);
        when(db.queryForObject(contains("h.operation_kind='ASSIGN_STORE'"),eq(Long.class),eq(1L),anyString(),anyLong())).thenReturn(0L);
        for(long store:List.of(11L,12L)){
            when(db.queryForList(contains("SELECT s.id"),eq(1L),eq(7L),eq(store))).thenReturn(List.of(Map.of("id",store,"report_source_scope_id",store+10,"legacy_default",0)));
            when(db.queryForObject(contains("store_legacy_defaults WHERE"),eq(Long.class),eq(1L),eq(store))).thenReturn(0L);
        }
        var service=new ProductionService(db,json,"catalog_transactional","clsen_data_test_production_catalog_20261015","24");
        var input=json.readTree("{\"source_system\":\"SIM\",\"source_event_kind\":\"ORDER\",\"external_event_id\":\"SAME-123\",\"business_date\":\"2026-12-18\",\"lines\":[{\"sku_id\":\"24\",\"expected_units\":\"3\"}]}");
        service.checkSource(new ProductionContext(1,7,Set.of("data_manager"),"SIM",11L),"orders",input);
        service.checkSource(new ProductionContext(1,7,Set.of("data_manager"),"SIM",12L),"orders",input);
        var key=ArgumentCaptor.forClass(Object.class);
        verify(db,times(2)).query(contains("SELECT document_id,content_hash FROM production_business_source"),any(RowMapper.class),eq(1L),eq("orders"),key.capture());
        assertEquals(2,key.getAllValues().size());
        assertNotEquals(key.getAllValues().get(0),key.getAllValues().get(1));
    }
}
