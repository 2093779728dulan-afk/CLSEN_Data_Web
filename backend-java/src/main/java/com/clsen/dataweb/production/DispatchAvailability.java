package com.clsen.dataweb.production;

import java.util.*;
import tools.jackson.databind.JsonNode;

/** Bounded, read-only input. A batch belongs to exactly one warehouse and owner. */
final class DispatchAvailability {
    static final int MAX_SKUS = 50, MAX_ORDER_LINES = 200;
    record Selection(long warehouse, long owner, Map<Long, Set<Long>> lines) {}

    static Selection parse(JsonNode body) {
        fields(body, Set.of("warehouse_id", "owner_id", "items"));
        long warehouse = id(body.path("warehouse_id")), owner = id(body.path("owner_id"));
        var items = body.path("items");
        if (!items.isArray() || items.isEmpty() || items.size() > MAX_SKUS) throw invalid();
        var result = new LinkedHashMap<Long, Set<Long>>();
        int count = 0;
        for (var item : items) {
            fields(item, Set.of("sku_id", "order_line_ids"));
            var lines = result.computeIfAbsent(id(item.path("sku_id")), ignored -> new TreeSet<>());
            var input = item.path("order_line_ids");
            if (input.isMissingNode()) continue;
            if (!input.isArray()) throw invalid();
            count += input.size();
            if (count > MAX_ORDER_LINES) throw invalid();
            for (var line : input) lines.add(id(line));
        }
        return new Selection(warehouse, owner, result);
    }
    private static long id(JsonNode value) {
        if (!value.isTextual() || !value.asText().matches("[1-9][0-9]{0,18}")) throw invalid();
        try { return Long.parseLong(value.asText()); } catch (NumberFormatException error) { throw invalid(); }
    }
    private static void fields(JsonNode value, Set<String> allowed) {
        if (!value.isObject() || value.properties().stream().anyMatch(field -> !allowed.contains(field.getKey()))) throw invalid();
    }
    private static ProductionError invalid() {
        return new ProductionError(422, "invalid_availability_batch", "每批请选择1至50个商品，订单明细引用最多200项；仓库、货主及商品须使用有效编号。");
    }
}
