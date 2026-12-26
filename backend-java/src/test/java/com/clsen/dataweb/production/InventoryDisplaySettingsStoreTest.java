package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

class InventoryDisplaySettingsStoreTest {
    final ObjectMapper json = new ObjectMapper();
    final JdbcTemplate db = mock(JdbcTemplate.class);
    final InventoryService inventory = mock(InventoryService.class);
    final StoreAccess access = mock(StoreAccess.class);
    final ProductionContext actor = new ProductionContext(1,7,Set.of("data_manager"),"SIM",11L);
    final List<String> saved = new ArrayList<>();
    InventoryDisplaySettings settings(String initial) {
        when(inventory.storeAccess()).thenReturn(access);
        when(access.current(actor)).thenReturn(new StoreAccess.Store(11L,21L));
        when(access.styleIds(actor,11L)).thenReturn(Set.of("1001","1002"));
        when(db.queryForList(contains("SELECT style_ids,sku_alert_settings"),eq(1L))).thenAnswer(call -> List.of(Map.of("style_ids",initial,"sku_alert_settings","{}","revision","3")));
        when(db.queryForList(contains("product_sku_ownership"),eq(String.class),eq(1L),eq(11L))).thenReturn(List.of("1001","1002"));
        when(db.update(startsWith("INSERT INTO inventory_display_settings"),any(Object[].class))).thenAnswer(call->{saved.add(call.getArgument(2).toString());return 1;});
        return new InventoryDisplaySettings(db,json,inventory);
    }
    String body(String ids) {
        return "{\"expected_revision\":\"3\",\"style_ids\":"+ids+",\"_display_style_ids\":[\"1001\",\"1002\"],\"_catalog\":{\"1\":{\"status\":\"active\",\"style_id\":\"1001\",\"sku_id\":\"1\"},\"2\":{\"status\":\"active\",\"style_id\":\"1002\",\"sku_id\":\"2\"},\"3\":{\"status\":\"active\",\"style_id\":\"2001\",\"sku_id\":\"3\"}}}";
    }
    @Test void aStoreSelectionPreservesOtherStoreDisplayChoices() {
        settings("[\"1001\",\"2001\"]").save(actor,json.readTree(body("[\"1002\"]")),"sim-token");
        assertEquals(Set.of("1001","2001","store:11:","store:11:1002"),new HashSet<>(json.readTree(saved.getFirst()).valueStream().map(v->v.asText()).toList()));
    }
    @Test void otherStoreSelectionDoesNotTurnAnUnconfiguredStoreDefaultIntoAnEmptyView() {
        var result=json.valueToTree(settings("[\"2001\"]").read(actor));
        assertTrue(result.path("style_ids").isEmpty());
        assertEquals("current_store",result.path("style_selection_scope").asText());
    }

    @Test void hiddenMembersCanBeEchoedButNewOtherStoreMembersAreRejected() {
        var settings=settings("[\"1001\",\"2001\"]");
        settings.save(actor,json.readTree(body("[\"1002\",\"2001\"]")),"sim-token");
        assertEquals(Set.of("1001","2001","store:11:","store:11:1002"),new HashSet<>(json.readTree(saved.getFirst()).valueStream().map(v->v.asText()).toList()));
        var denied=assertThrows(ProductionError.class,()->settings.save(actor,json.readTree(body("[\"2002\"]")),"sim-token"));
        assertEquals("display_style_scope_forbidden",denied.code);
        assertEquals(1,saved.size());
    }
    @Test void missingServerRangeAndStaleRevisionDoNotWrite() {
        var settings=settings("[\"1001\",\"2001\"]");
        var missing=json.readTree(body("[\"1002\"]"));
        ((tools.jackson.databind.node.ObjectNode)missing).remove("_display_style_ids");
        assertEquals("display_scope_required",assertThrows(ProductionError.class,()->settings.save(actor,missing,"sim-token")).code);
        var stale=json.readTree(body("[\"1002\"]").replace("expected_revision\":\"3","expected_revision\":\"2"));
        assertEquals("display_revision_conflict",assertThrows(ProductionError.class,()->settings.save(actor,stale,"sim-token")).code);
        assertTrue(saved.isEmpty());
    }
    @Test void alertsOnlyRetainAllDisplayMembersWithoutASelectionRange() {
        settings("[\"1001\",\"2001\"]").save(actor,json.readTree("{\"expected_revision\":\"3\",\"sku_alert_settings\":{}}"),"sim-token");
        assertEquals(Set.of("1001","2001"),new HashSet<>(json.readTree(saved.getFirst()).valueStream().map(v->v.asText()).toList()));
    }
    @Test void unconfiguredSingleStoreRetainsSiteSelectionContract() {
        var settings=settings("[\"1001\",\"2001\"]");
        when(access.current(actor)).thenReturn(null);
        var result=json.valueToTree(settings.save(actor,json.readTree(body("[\"1002\"]")),"sim-token"));
        assertEquals("[\"1002\"]",saved.getFirst());
        assertEquals("site",result.path("style_selection_scope").asText());
    }

    @Test void regeneratedServerRangeDoesNotInvalidateTheOriginalOperationKey() {
        var service=new InventoryService(db,json,"demo_fixed");
        var first=json.readTree(body("[\"1002\"]"));
        var later=first.deepCopy();
        ((tools.jackson.databind.node.ObjectNode)later).set("_display_style_ids",json.readTree("[\"1002\"]"));
        assertEquals(service.commandFingerprint("display-settings",first),service.commandFingerprint("display-settings",later));
        ((tools.jackson.databind.node.ObjectNode)later).set("style_ids",json.readTree("[\"1001\"]"));
        assertNotEquals(service.commandFingerprint("display-settings",first),service.commandFingerprint("display-settings",later));
    }
    @Test void alertsCannotTargetTheOtherStoreFbaScope() {
        var settings=settings("[\"1001\",\"2001\"]");
        when(db.queryForObject(contains("SELECT COUNT(*) FROM fba_scope"),eq(Long.class),eq(1L),eq("22"))).thenReturn(1L);
        doThrow(new ProductionError(403,"report_scope_forbidden","SIM other store")).when(access).requireFbaScope(actor,22L);
        var input=json.readTree("{\"expected_revision\":\"3\",\"sku_alert_settings\":{\"22\":{}}}");
        assertEquals("report_scope_forbidden",assertThrows(ProductionError.class,()->settings.save(actor,input,"sim-token")).code);
        assertTrue(saved.isEmpty());
    }
}
