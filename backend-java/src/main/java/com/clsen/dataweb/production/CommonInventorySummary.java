package com.clsen.dataweb.production;

import java.math.BigInteger;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

/** The union of authorized domestic warehouses, never a sum of store views. */
final class CommonInventorySummary {
    private final JdbcTemplate db;
    private final StoreAccess access;

    CommonInventorySummary(JdbcTemplate db, StoreAccess access) {
        this.db = db;
        this.access = access;
    }

    Object read(ProductionContext actor, String selection) {
        var stores = new LinkedHashMap<Long, ProductionContext>();
        String[] ids = selection.split(",", -1);
        if (ids.length > 20) throw invalidSelection();
        for (String id : ids) {
            long store;
            try {
                if (!id.matches("[1-9][0-9]*")) throw invalidSelection();
                store = Long.parseLong(id);
            } catch (NumberFormatException error) { throw invalidSelection(); }
            var context = new ProductionContext(actor.site(), actor.actor(), actor.roles(), actor.actorName(), store);
            if (stores.put(store, context) != null) throw invalidSelection();
            access.current(context);
        }
        var predicates = new ArrayList<String>();
        var columns = new ArrayList<String>();
        for (var entry : stores.entrySet()) {
            String allowed = access.warehousePredicate(entry.getValue(), "w.id");
            predicates.add(allowed);
            columns.add("CASE WHEN " + allowed + " THEN 1 ELSE 0 END AS access_" + entry.getKey());
        }
        var items = db.queryForList("""
            SELECT w.id AS warehouse_id,w.name AS warehouse_name,w.type AS warehouse_type,
                   w.status AS warehouse_status,s.owner_id,s.owner_name,s.cutoff_on,
                   CASE WHEN s.warehouse_id IS NULL THEN NULL ELSE COALESCE((
                       SELECT CAST(SUM(CAST(b.qualified_units AS DECIMAL(65,0))
                           +b.pending_units+b.defective_units+b.unassessed_units) AS CHAR)
                       FROM inventory_balance b
                       WHERE b.site_id=s.site_id AND b.warehouse_id=s.warehouse_id
                         AND b.owner_id=s.owner_id
                   ),'0') END AS on_hand_units,
            """ + String.join(",", columns) + """
             FROM production_warehouse w
             LEFT JOIN inventory_scope s ON s.site_id=w.site_id AND s.warehouse_id=w.id
             WHERE w.site_id=? AND w.type<>'FBA' AND (
            """ + String.join(" OR ", predicates) + ") ORDER BY w.id,s.owner_id", actor.site());
        BigInteger sum = BigInteger.ZERO;
        int known = 0;
        for (var item : items) {
            var eligible = new ArrayList<String>();
            for (long store : stores.keySet()) {
                if (((Number)item.remove("access_" + store)).intValue() == 1) eligible.add(Long.toString(store));
            }
            item.put("store_ids", eligible);
            item.put("state", item.get("owner_id") == null ? "not_ready" : "initialized");
            if (item.get("on_hand_units") != null) {
                sum = sum.add(new BigInteger(item.get("on_hand_units").toString()));
                known++;
            }
            for (String field : List.of("warehouse_id", "owner_id", "cutoff_on")) {
                if (item.get(field) != null) item.put(field, item.get(field).toString());
            }
        }
        var result = new LinkedHashMap<String,Object>();
        result.put("store_ids", stores.keySet().stream().map(Object::toString).toList());
        result.put("items", items);
        result.put("observed_on_hand_units", known == 0 ? null : sum.toString());
        result.put("is_partial", known != items.size() || items.isEmpty());
        result.put("queried_at", Instant.now().toString());
        result.put("counting_basis", "site_warehouse_owner_once");
        return result;
    }

    private ProductionError invalidSelection() {
        return new ProductionError(422, "store_selection_invalid", "请明确选择1至20家不重复的有效店铺。");
    }
}
