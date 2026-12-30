package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/** Uses the existing owned TLS fixture and real permission/quantity SQL. */
class UnassignedFactoryOrderDatabaseTest extends StoreAccessDatabaseTest {
    final ObjectMapper json = new ObjectMapper();
    ProductionService production;
    InventoryService stock;
    long sharedWarehouse;

    ObjectNode body(Map<String,Object> fields) {
        var input=new LinkedHashMap<>(fields);input.put("operation_token",UUID.randomUUID().toString());
        input.put("_catalog",Map.of("1001",Map.of("sku_id","1001","style_id","901","label","SIM pending-code product","code","SIM-1001","status","active","catalog_version","DEMO_LOCAL_ONLY-v1")));
        return (ObjectNode)json.valueToTree(input);
    }
    JsonNode orderCommand(Long id,String action,ObjectNode input) {return json.valueToTree(production.command(guangzhou,"orders",id,action,input.path("operation_token").asText(),input));}
    JsonNode stockCommand(String path,Map<String,Object> fields) {var input=body(fields);return json.valueToTree(stock.command(guangzhou,path,input,input.path("operation_token").asText()));}

    void factoryFixture() {
        sharedWarehouse=warehouse("OWN",null);
        db.update("INSERT INTO production_factory(site_id,name) VALUES(?,'SIM independent factory')",site);
        db.update("INSERT INTO product_skus(site_id,id,style_id) VALUES(?,1001,901)",site);
        db.update("INSERT INTO product_sku_ownership(site_id,sku_id,attribution) VALUES(?,1001,'UNASSIGNED')",site);
        db.update("INSERT INTO inventory_scope(site_id,warehouse_id,owner_id,warehouse_name,owner_name,cutoff_on,source_reference,opening_token) VALUES(?,?,1,'SIM common warehouse','SIM owner','2026-12-01','SIM fictional baseline',?)",site,sharedWarehouse,UUID.randomUUID().toString());
        db.update("INSERT INTO inventory_balance(site_id,warehouse_id,owner_id,sku_id,sku_label,catalog_version,qualified_units) VALUES(?,?,1,1001,'SIM','DEMO_LOCAL_ONLY-v1',0)",site,sharedWarehouse);
        stock=new InventoryService(db,json,"demo_fixed");ReflectionTestUtils.setField(stock,"storeAccess",access);ReflectionTestUtils.setField(stock,"inventoryWritesEnabled",true);ReflectionTestUtils.setField(stock,"openingEnabled",true);
        production=new ProductionService(db,json,"demo_fixed","clsen_fba_contract","");ReflectionTestUtils.setField(production,"inventory",stock);
    }
    ObjectNode createBody() {
        var input=body(Map.of("save_mode","confirm","store_attribution","UNASSIGNED","business_date","2026-12-07","receipt_warehouse_id",Long.toString(sharedWarehouse),"receipt_owner_id","1","manual_source_note","SIM current takeover quantity, not original order total","lines",List.of(Map.of("sku_id","1001","expected_units","10"))));
        input.put("factory_id",db.queryForObject("SELECT id FROM production_factory WHERE site_id=?",Long.class,site).toString());return input;
    }

    @Test void unassignedFactoryLifecyclePreservesReceiptAndIdentityWhenAssigned() {
        factoryFixture();var create=createBody();var order=orderCommand(null,"create",create);long id=order.path("id").asLong();String line=order.path("lines").get(0).path("id").asText();
        assertEquals("UNASSIGNED",order.path("store_attribution").asText());assertTrue(order.path("store_id").isNull());assertEquals(order,orderCommand(null,"create",create));
        access.requireOrderRead(wuhan,id);
        assertEquals("unassigned_order_dispatch_forbidden",assertThrows(ProductionError.class,()->new OrderStores(db,access,json).allocation(guangzhou,Long.parseLong(line),json.createObjectNode())).code);
        order=orderCommand(id,"production-progress",body(Map.of("expected_revision","1","effective_date","2026-12-29","reason","SIM actual progress","lines",List.of(Map.of("order_line_id",line,"produced_units","6","production_status","SIM sewing")))));
        assertEquals(0L,db.queryForObject("SELECT qualified_units FROM inventory_balance WHERE site_id=? AND warehouse_id=?",Long.class,site,sharedWarehouse));
        var receipt=stockCommand("documents",Map.of("kind","IN","store_attribution","UNASSIGNED","warehouse_id",Long.toString(sharedWarehouse),"owner_id","1","business_date","2026-12-29","reason","SIM actual receipt","lines",List.of(Map.of("sku_id","1001","units","3","quality","QUALIFIED","purpose","PRODUCTION_RECEIPT","production_allocations",List.of(Map.of("order_line_id",line,"units","3"))))));
        String receiptPath="documents/"+receipt.path("id").asText();var preview=stockCommand(receiptPath+"/preview",Map.of("expected_revision","1"));
        var posted=stockCommand(receiptPath+"/confirm",Map.of("expected_revision","1","preview_hash",preview.path("preview_hash").asText()));assertEquals("POSTED",posted.path("status").asText());
        assertEquals("product_store_forbidden",assertThrows(ProductionError.class,()->production.orderStoreAssignmentPreview(guangzhou,id)).code);
        // Simulate the separately approved identity authority decision, not a business write by Java.
        db.update("UPDATE product_sku_ownership SET attribution='BOUND',store_id=11,revision=2 WHERE site_id=? AND sku_id=1001",site);
        var assignment=production.orderStoreAssignmentPreview(guangzhou,id);
        db.update("UPDATE product_sku_ownership SET revision=3 WHERE site_id=? AND sku_id=1001",site);
        assertEquals("order_assignment_stale",assertThrows(ProductionError.class,()->orderCommand(id,"assign-store",body(Map.of("expected_revision",assignment.get("expected_revision"),"preview_hash",assignment.get("preview_hash"),"reason","SIM first assignment")))).code);
        var latest=production.orderStoreAssignmentPreview(guangzhou,id);var assign=body(Map.of("expected_revision",latest.get("expected_revision"),"preview_hash",latest.get("preview_hash"),"reason","SIM first assignment"));
        var assigned=orderCommand(id,"assign-store",assign);assertEquals(assigned,orderCommand(id,"assign-store",assign));assertEquals("BOUND",assigned.path("store_attribution").asText());assertEquals("11",assigned.path("store_id").asText());
        assertEquals(line,assigned.path("lines").get(0).path("id").asText());assertEquals("10",assigned.path("lines").get(0).path("expected_units").asText());assertEquals("6",assigned.path("lines").get(0).path("produced_units").asText());assertEquals("3",assigned.path("lines").get(0).path("received_units").asText());
        assertEquals(3L,db.queryForObject("SELECT qualified_units FROM inventory_balance WHERE site_id=? AND warehouse_id=?",Long.class,site,sharedWarehouse));assertEquals("UNASSIGNED",db.queryForObject("SELECT store_attribution FROM inventory_document WHERE site_id=? AND id=?",String.class,site,receipt.path("id").asLong()));
        assertEquals(1L,db.queryForObject("SELECT COUNT(*) FROM production_order_store_demand WHERE site_id=? AND store_id=11 AND expected_units=10",Long.class,site));
        assertEquals("order_store_forbidden",assertThrows(ProductionError.class,()->access.requireOrderRead(wuhan,id)).code);
        assertEquals("order_assignment_state",assertThrows(ProductionError.class,()->production.orderStoreAssignmentPreview(guangzhou,id)).code);
    }

    @Test void unassignedOrdersRejectStoreProductsPrivateWarehousesAndViewerWrites() {
        factoryFixture();var input=createBody();var viewer=new ProductionContext(site,actor,Set.of("viewer"),"SIM viewer",11L);
        assertEquals("role_forbidden",assertThrows(ProductionError.class,()->production.command(viewer,"orders",null,"create",input.path("operation_token").asText(),input)).code);
        db.update("UPDATE production_warehouse SET store_use_mode='SELECTED' WHERE site_id=? AND id=?",site,sharedWarehouse);db.update("INSERT INTO warehouse_store_members(site_id,warehouse_id,store_id) VALUES(?,?,11)",site,sharedWarehouse);
        assertEquals("unassigned_order_warehouse_required",assertThrows(ProductionError.class,()->orderCommand(null,"create",createBody())).code);
        db.update("UPDATE production_warehouse SET store_use_mode='ALL' WHERE site_id=? AND id=?",site,sharedWarehouse);db.update("UPDATE product_sku_ownership SET attribution='BOUND',store_id=11 WHERE site_id=? AND sku_id=1001",site);
        assertEquals("product_store_forbidden",assertThrows(ProductionError.class,()->orderCommand(null,"create",createBody())).code);
    }

    @Test void sharedFactorySourceCannotCreateAnotherOrderFromAnotherStore() {
        factoryFixture();var first=createBody();first.put("source_system","SIM factory");first.put("source_event_kind","PROCESSING_TAKEOVER");first.put("external_event_id","SIM takeover 1");
        var original=orderCommand(null,"create",first);var second=(ObjectNode)first.deepCopy();second.put("operation_token",UUID.randomUUID().toString());
        var other=json.valueToTree(production.command(wuhan,"orders",null,"create",second.path("operation_token").asText(),second));
        assertEquals(original.path("id"),other.path("id"));assertEquals(1L,db.queryForObject("SELECT COUNT(*) FROM production_order WHERE site_id=?",Long.class,site));
        db.update("UPDATE product_sku_ownership SET attribution='BOUND',store_id=11,revision=2 WHERE site_id=? AND sku_id=1001",site);
        var preview=production.orderStoreAssignmentPreview(guangzhou,original.path("id").asLong());
        orderCommand(original.path("id").asLong(),"assign-store",body(Map.of("expected_revision",preview.get("expected_revision"),"preview_hash",preview.get("preview_hash"),"reason","SIM ownership confirmed")));
        var same=(ObjectNode)first.deepCopy();same.put("operation_token",UUID.randomUUID().toString());same.put("store_attribution","BOUND");
        assertEquals(original.path("id"),orderCommand(null,"create",same).path("id"));assertEquals(1L,db.queryForObject("SELECT COUNT(*) FROM production_order WHERE site_id=?",Long.class,site));
    }
}
