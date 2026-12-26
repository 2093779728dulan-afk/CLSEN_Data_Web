package com.clsen.dataweb.production;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Store-local selections share the existing record without sharing style keys. */
final class InventoryDisplaySettings {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final InventoryService inventory;

    InventoryDisplaySettings(JdbcTemplate db, ObjectMapper json, InventoryService inventory) {
        this.db = db;
        this.json = json;
        this.inventory = inventory;
    }

    private Map<String,Object> stored(ProductionContext context) {
        var rows = db.queryForList("SELECT style_ids,sku_alert_settings,revision FROM inventory_display_settings WHERE site_id=?", context.site());
        return new LinkedHashMap<>(Map.of("style_ids", rows.isEmpty() ? json.createArrayNode() : json.readTree(rows.getFirst().get("style_ids").toString()),
                "sku_alert_settings", rows.isEmpty() || rows.getFirst().get("sku_alert_settings") == null ? json.createObjectNode() : json.readTree(rows.getFirst().get("sku_alert_settings").toString()),
                "revision", rows.isEmpty() ? "0" : rows.getFirst().get("revision").toString(),
                "can_manage", context.roles().contains("admin") || context.roles().contains("data_manager")));
    }

    private Set<String> storeSelection(JsonNode raw,long store) {
        String prefix="store:"+store+":";
        var scoped=new TreeSet<String>();boolean explicit=false;
        for(var value:raw){String id=value.asText();if(id.startsWith(prefix)){explicit=true;String selected=id.substring(prefix.length());if(!selected.isEmpty())scoped.add(selected);}}
        if(!explicit)for(var value:raw){String id=value.asText();if(!id.startsWith("store:"))scoped.add(id);}
        return scoped;
    }

    Object read(ProductionContext context) {
        var result=stored(context);
        var store=inventory.storeAccess().current(context);
        if(store!=null){
            var own=inventory.storeAccess().styleIds(context,store.id());
            // No explicit selection for this store retains its default-all view.
            var ids=storeSelection((JsonNode)result.get("style_ids"),store.id()).stream().filter(own::contains).toList();
            result.put("style_ids",json.valueToTree(ids));
        }
        result.put("style_selection_scope",store==null?"site":"current_store");
        return result;
    }

    Object save(ProductionContext context, JsonNode input, String token) {
        context.requireWrite();
        JsonNode before = json.valueToTree(stored(context));
        long revision = InventoryService.number(input, "expected_revision");
        if (revision != before.path("revision").asLong())
            throw new ProductionError(409, "display_revision_conflict", "展示款号已被其他管理人员更新，请重新读取后再保存。");
        if(!input.has("style_ids")&&!input.has("sku_alert_settings"))
            throw new ProductionError(422,"invalid_display_styles","请提供展示款号或提醒设置。");
        var selection = input.has("style_ids")?input.path("style_ids"):before.path("style_ids");
        if (!selection.isArray() || input.has("style_ids")&&selection.size() > 1000)
            throw new ProductionError(422, "invalid_display_styles", "请选择有效的展示款号，每次最多1000款。");
        var identities = new HashMap<String,Long>();
        for (var sku : input.path("_catalog")) {
            if (!sku.path("status").asText().equals("active")) continue;
            String id = sku.path("style_id").asText();
            identities.put(id.isBlank() ? "sku-" + sku.path("sku_id").asText() : id, sku.path("sku_id").asLong());
        }
        var store=inventory.storeAccess().current(context);
        Set<String> editable=null;
        Set<String> own=store==null?Set.of():inventory.storeAccess().styleIds(context,store.id());
        var rawPrevious=new TreeSet<String>();before.path("style_ids").forEach(value->rawPrevious.add(value.asText()));
        var previous=new TreeSet<String>();
        if(store==null)before.path("style_ids").forEach(value->previous.add(value.asText()));
        else {previous.addAll(storeSelection(before.path("style_ids"),store.id()));previous.retainAll(own);}
        if(store!=null&&input.has("style_ids")){
            if(!input.path("_display_style_ids").isArray())
                throw new ProductionError(409,"display_scope_required","请重新读取当前店铺的展示范围。");
            editable=new HashSet<>();
            for(var value:input.path("_display_style_ids")){
                String id=value.asText();
                if(!own.contains(id)||!identities.containsKey(id))
                    throw new ProductionError(409,"display_style_unavailable","商品归属或展示范围已变化，请重新读取。");
                editable.add(id);
            }
        }
        var ids = new TreeSet<String>();
        if(!input.has("style_ids"))ids.addAll(previous);
        var received=new HashSet<String>();
        for (var value : input.has("style_ids")?selection:json.createArrayNode()) {
            String id = value.asText();
            if(!received.add(id))throw new ProductionError(422,"duplicate_display_style","展示款号重复，请重新核对选择。");
            if(editable!=null&&!editable.contains(id)){
                if(rawPrevious.contains(id))continue; // Compatible echo; it cannot change hidden members.
                throw new ProductionError(403,"display_style_scope_forbidden","只能修改当前店铺已核定展示范围内的款号。");
            }
            Long sku = identities.get(id);
            if (sku != null) {
                inventory.displayIdentity(context.site(), input, sku);
                if(store!=null)inventory.storeAccess().requireProduct(context,sku,store.id(),false);
            }
            else if (!id.matches("history:[1-9][0-9]{0,18}") || db.queryForObject(
                    "SELECT COUNT(*) FROM inventory_balance WHERE site_id=? AND sku_id=?", Long.class,
                    context.site(), id.substring("history:".length())) == 0)
                throw new ProductionError(409, "display_style_unavailable", "所选款号已停用、不属于当前站点或身份尚未就绪，请重新核对选择。");
            if (!ids.add(id)) throw new ProductionError(422, "duplicate_display_style", "展示款号重复，请重新核对选择。");
        }
        if(editable!=null)for(String id:previous)if(!editable.contains(id))ids.add(id);
        JsonNode alerts = before.path("sku_alert_settings");
        if (input.has("sku_alert_settings")) {
            var changes = input.path("sku_alert_settings");
            if (!changes.isObject()) throw new ProductionError(422, "invalid_sku_alerts", "请提供按FBA范围及SKU保存的提醒设置。");
            var merged = (tools.jackson.databind.node.ObjectNode) alerts.deepCopy();
            for (var scopeEntry : changes.properties()) {
                String scopeId = scopeEntry.getKey();
                if (!scopeId.matches("[1-9][0-9]{0,18}") || db.queryForObject("SELECT COUNT(*) FROM fba_scope s JOIN production_warehouse w ON w.site_id=s.site_id AND w.id=s.warehouse_id WHERE s.site_id=? AND s.id=? AND w.status='ACTIVE'", Long.class, context.site(), scopeId) != 1)
                    throw new ProductionError(409, "alert_scope_unavailable", "提醒范围已停用或不属于当前站点，请重新读取。");
                inventory.storeAccess().requireFbaScope(context,Long.parseLong(scopeId));
                if (!scopeEntry.getValue().isObject()) throw new ProductionError(422, "invalid_sku_alerts", "SKU提醒设置格式无效。");
                var scopeAlerts = merged.path(scopeId).isObject() ? (tools.jackson.databind.node.ObjectNode) merged.path(scopeId).deepCopy() : json.createObjectNode();
                for (var entry : scopeEntry.getValue().properties()) {
                    String skuId = entry.getKey();
                    if (!skuId.matches("[1-9][0-9]{0,18}") || !input.path("_catalog").has(skuId))
                        throw new ProductionError(409, "alert_sku_unavailable", "所选SKU不属于当前目录，请重新读取。");
                    inventory.identity(context.site(), input, Long.parseLong(skuId));
                    if (db.queryForObject("SELECT COUNT(*) FROM fba_identity WHERE site_id=? AND scope_id=? AND sku_id=?", Long.class, context.site(), scopeId, skuId) != 1)
                        throw new ProductionError(409, "alert_sku_unavailable", "所选SKU尚未关联该FBA范围。");
                    long threshold = InventoryService.number(entry.getValue(), "threshold");
                    if (!entry.getValue().path("replenish").isBoolean()) throw new ProductionError(422, "invalid_sku_alerts", "请选择是否继续补货。");
                    scopeAlerts.set(skuId, json.valueToTree(Map.of("threshold", Long.toString(threshold), "replenish", entry.getValue().path("replenish").asBoolean())));
                }
                merged.set(scopeId, scopeAlerts);
            }
            alerts = merged;
        }
        var persisted=new TreeSet<String>(ids);
        if(store!=null){
            persisted.clear();String prefix="store:"+store.id()+":";
            for(var value:before.path("style_ids"))if(!value.asText().startsWith(prefix))persisted.add(value.asText());
            if(input.has("style_ids")){
                // An empty explicit selection is retained separately from the
                // inherited legacy selection; the public DTO remains unchanged.
                persisted.add(prefix);
                for(String id:ids)persisted.add(prefix+id);
            }else for(var value:before.path("style_ids"))persisted.add(value.asText());
        }
        db.update("INSERT INTO inventory_display_settings(site_id,style_ids,sku_alert_settings,revision,actor_id,actor_name) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE style_ids=VALUES(style_ids),sku_alert_settings=VALUES(sku_alert_settings),revision=VALUES(revision),actor_id=VALUES(actor_id),actor_name=VALUES(actor_name)",
                context.site(), json.writeValueAsString(persisted), json.writeValueAsString(alerts), revision + 1, context.actor(), context.actorName());
        Object result = read(context);
        inventory.audit(context, "stock_display", 0, revision + 1, token, "SET_DISPLAY_STYLES", "设置库存总览展示款号", before, stored(context));
        return result;
    }
}
