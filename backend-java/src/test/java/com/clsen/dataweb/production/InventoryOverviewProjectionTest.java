package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class InventoryOverviewProjectionTest {
    final ObjectMapper json = new ObjectMapper();
    final ProductionContext context = new ProductionContext(7, 1, Set.of("viewer"));

    // Fixed query results exercise projection/quantity logic without connecting to a database.
    InventoryService service(String metadata, String qualified, String unassessed, String held) {
        return new InventoryService(new JdbcTemplate() {
            @Override @SuppressWarnings("unchecked")
            public <T> List<T> query(String sql, RowMapper<T> mapper, Object... args) {
                assertEquals(7L, args[0]);
                if (args.length > 1) assertEquals(List.of(7L, 2L, 3L), Arrays.asList(args));
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("warehouse_id", "2"); row.put("owner_id", "3");
                if (sql.contains("FROM inventory_scope")) {
                    row.put("opening_metadata", metadata); row.put("cutoff_on", "2026-12-01");
                    row.put("source_reference", "FICTIONAL-REVIEW");
                } else if (sql.contains("FROM inventory_balance")) {
                    row.put("sku_id", "1001"); row.put("qualified_units", qualified);
                    row.put("pending_units", "2"); row.put("defective_units", "1"); row.put("unassessed_units", unassessed);
                } else if (sql.contains("FROM inventory_hold")) {
                    row.put("sku_id", "1001"); row.put("units", held);
                } else if (sql.contains("FROM inventory_reservation")) {
                    row.put("sku_id", "1001"); row.put("units", "1");
                } else if (sql.contains("FROM inventory_loan")) {
                    row.put("sku_id", "1001"); row.put("units", "4");
                } else throw new AssertionError("Unexpected query: " + sql);
                return (List<T>) (List<?>) List.of(row);
            }
        }, json, "disabled");
    }

    JsonNode read(InventoryService service, String projection) {
        return json.valueToTree(service.read(context, "availability", Map.of("projection", projection, "warehouse_id", "2", "owner_id", "3")));
    }

    @Test void overviewKeepsOnlySourceIndexAndMatchesBalanceQuantities() {
        var metadata = json.createObjectNode().put("review_id", "FICTIONAL").put("review_revision", "3")
            .put("owner_state", "ASSIGNED").put("quantity_basis", "WAREHOUSE_PHYSICAL");
        metadata.put("rows", "large evidence ".repeat(2000));
        var service = service(metadata.toString(), "10", "0", "2");
        var overview = read(service, "overview"); var balances = read(service, "balances");
        var item = overview.path("items").get(0); var compact = item.path("opening_metadata");
        assertEquals(4, compact.size());
        for (String key : List.of("review_id", "review_revision", "owner_state", "quantity_basis")) assertEquals(metadata.path(key), compact.path(key));
        var withoutSource = (tools.jackson.databind.node.ObjectNode) item.deepCopy(); withoutSource.remove("opening_metadata");
        assertEquals(balances.path("items").get(0), withoutSource);
        assertEquals("7", item.path("free_available_units").asText());
        assertEquals("13", item.path("on_hand_units").asText());
        assertEquals("4", item.path("loan_outstanding_units").asText());
        assertFalse(overview.path("scopes").get(0).has("opening_metadata"));
        assertFalse(balances.path("items").get(0).has("opening_metadata"));
        assertEquals("overview", overview.path("projection").asText());
        assertTrue(overview.toString().length() < 2000);
    }

    @Test void overviewPreservesShortageUnknownAndTrueZero() {
        for (var input : List.of(List.of("0", "0", "0"), List.of("2", "0", "3"), List.of("10", "1", "0"))) {
            var service = service("{}", input.get(0), input.get(1), input.get(2));
            assertEquals(read(service, "balances").path("items"), read(service, "overview").path("items"));
        }
        var zero = service("{}", "1", "0", "0");
        assertEquals("0", read(zero, "overview").path("items").get(0).path("free_available_units").asText());
        var unknown = service("{\"owner_state\":\"UNASSIGNED\"}", "10", "0", "0");
        assertTrue(read(unknown, "overview").path("items").get(0).path("free_available_units").isNull());
        assertThrows(ProductionError.class, () -> zero.read(context, "availability", Map.of("projection", "overview", "sku_id", "1001")));
    }
}
