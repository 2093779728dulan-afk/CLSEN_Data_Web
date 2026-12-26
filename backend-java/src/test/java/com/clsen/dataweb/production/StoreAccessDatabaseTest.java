package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.sql.Connection;
import java.util.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import tools.jackson.databind.ObjectMapper;

/** Actual access SQL and V29 on the existing owned TLS/least-privilege fixture.
 * Identity rows are synthetic contract fixtures, not a paired Python acceptance.
 */
class StoreAccessDatabaseTest {
    Connection connection;JdbcTemplate db;StoreAccess access;long site,actor;
    ProductionContext guangzhou,wuhan;
    @BeforeEach void setup() throws Exception {
        String url=System.getenv("FBA_TEST_JDBC_URL");
        if(url==null||!url.startsWith("jdbc:mysql://127.0.0.1:")||!url.contains("/clsen_fba_contract?sslMode=VERIFY_IDENTITY"))throw new IllegalStateException("Owned TLS fixture required");
        var migration=new DriverManagerDataSource(url,System.getenv("FBA_TEST_MIGRATION_USER"),System.getenv("FBA_TEST_MIGRATION_PASSWORD"));
        Flyway.configure().dataSource(migration).load().migrate();
        var ddl=new JdbcTemplate(migration);
        for(String statement:List.of(
            "CREATE TABLE IF NOT EXISTS users(id BIGINT PRIMARY KEY,status VARCHAR(32) NOT NULL)",
            "CREATE TABLE IF NOT EXISTS roles(id BIGINT PRIMARY KEY,code VARCHAR(32) NOT NULL)",
            "CREATE TABLE IF NOT EXISTS user_roles(user_id BIGINT,role_id BIGINT,PRIMARY KEY(user_id,role_id))",
            "CREATE TABLE IF NOT EXISTS store_activation(site_id BIGINT PRIMARY KEY,enabled BOOLEAN,revision BIGINT DEFAULT 1)",
            "CREATE TABLE IF NOT EXISTS business_stores(site_id BIGINT,id BIGINT,status VARCHAR(32),PRIMARY KEY(site_id,id))",
            "CREATE TABLE IF NOT EXISTS store_user_access(site_id BIGINT,store_id BIGINT,user_id BIGINT,enabled BOOLEAN,PRIMARY KEY(site_id,store_id,user_id))",
            "CREATE TABLE IF NOT EXISTS store_report_scopes(site_id BIGINT,store_id BIGINT,report_source_scope_id BIGINT,PRIMARY KEY(site_id,store_id))",
            "CREATE TABLE IF NOT EXISTS product_sku_ownership(site_id BIGINT,sku_id BIGINT,store_id BIGINT,attribution VARCHAR(32),revision BIGINT DEFAULT 1,PRIMARY KEY(site_id,sku_id))",
            "CREATE TABLE IF NOT EXISTS product_skus(site_id BIGINT,id BIGINT,style_id BIGINT,PRIMARY KEY(site_id,id))",
            "CREATE TABLE IF NOT EXISTS store_legacy_defaults(site_id BIGINT PRIMARY KEY,store_id BIGINT)"
        ))ddl.execute(statement);
        connection=new DriverManagerDataSource(url,System.getenv("FBA_TEST_RUNTIME_USER"),System.getenv("FBA_TEST_RUNTIME_PASSWORD")).getConnection();
        connection.setAutoCommit(false);db=new JdbcTemplate(new SingleConnectionDataSource(connection,true));
        site=5_000_000L+Math.abs(UUID.randomUUID().getMostSignificantBits()%1_000_000_000L);actor=site;
        db.update("INSERT INTO store_activation(site_id,enabled) VALUES(?,TRUE)",site);
        db.update("INSERT INTO users VALUES(?,'active')",actor);
        db.update("INSERT INTO roles VALUES(?,'data_manager')",actor);
        db.update("INSERT INTO user_roles VALUES(?,?)",actor,actor);
        for(long store:List.of(11L,12L)){
            db.update("INSERT INTO business_stores VALUES(?,?,'active')",site,store);
            db.update("INSERT INTO store_user_access VALUES(?,?,?,TRUE)",site,store,actor);
            db.update("INSERT INTO store_report_scopes VALUES(?,?,?)",site,store,store+10);
        }
        var catalog=mock(CatalogAuthority.class);when(catalog.enabled()).thenReturn(true);when(catalog.schema()).thenReturn("clsen_fba_contract");
        access=new StoreAccess(db,catalog);
        guangzhou=new ProductionContext(site,actor,Set.of("data_manager"),"SIM Guangzhou",11L);
        wuhan=new ProductionContext(site,actor,Set.of("data_manager"),"SIM Wuhan",12L);
    }
    @AfterEach void rollback() throws Exception {if(connection!=null){connection.rollback();connection.close();}}
    long warehouse(String type,Long scope){db.update("INSERT INTO production_warehouse(site_id,name,type,country,fba_report_source_scope_id) VALUES(?,?,?,'US',?)",site,"SIM "+UUID.randomUUID(),type,scope);return db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);}
    @Test void commandReceiptsKeepTheirOriginalStoreAndLegacyNullNeedsExplicitDefault() {
        access.requireCommandStore(guangzhou,11L);
        assertEquals("command_store_forbidden",assertThrows(ProductionError.class,()->access.requireCommandStore(wuhan,11L)).code);
        assertEquals("command_store_forbidden",assertThrows(ProductionError.class,()->access.requireCommandStore(guangzhou,null)).code);
        db.update("INSERT INTO store_legacy_defaults(site_id,store_id) VALUES(?,11)",site);
        access.requireCommandStore(guangzhou,null);
        assertEquals("command_store_forbidden",assertThrows(ProductionError.class,()->access.requireCommandStore(wuhan,null)).code);
        String token=UUID.randomUUID().toString();
        db.update("INSERT INTO production_command(site_id,actor_id,operation_token,fingerprint,store_id) VALUES(?,?,?,?,11)",site,actor,token,"1".repeat(64));
        assertEquals(11L,db.queryForObject("SELECT store_id FROM production_command WHERE site_id=? AND actor_id=? AND operation_token=?",Long.class,site,actor,token));
    }
    @Test void sharedBalanceIsOneFactAndEmptySelectedMembershipMeansNobody() {
        long warehouse=warehouse("OWN",null);
        access.requireWarehouse(guangzhou,warehouse);access.requireWarehouse(wuhan,warehouse);
        db.update("INSERT INTO inventory_scope(site_id,warehouse_id,owner_id,warehouse_name,owner_name,cutoff_on,source_reference,opening_token) VALUES(?,?,1,'SIM warehouse','SIM owner','2026-12-01',?,?)",site,warehouse,"SIM "+UUID.randomUUID(),UUID.randomUUID().toString());
        db.update("INSERT INTO inventory_balance(site_id,warehouse_id,owner_id,sku_id,sku_label,catalog_version,qualified_units) VALUES(?,?,1,1001,'SIM','SIM',7)",site,warehouse);
        assertEquals(1L,db.queryForObject("SELECT COUNT(*) FROM inventory_balance WHERE site_id=? AND warehouse_id=?",Long.class,site,warehouse));
        db.update("UPDATE production_warehouse SET store_use_mode='SELECTED' WHERE site_id=? AND id=?",site,warehouse);
        assertEquals("warehouse_store_forbidden",assertThrows(ProductionError.class,()->access.requireWarehouse(wuhan,warehouse)).code);
        db.update("INSERT INTO warehouse_store_members VALUES(?,?,11)",site,warehouse);
        access.requireWarehouse(guangzhou,warehouse);
        assertEquals("warehouse_store_forbidden",assertThrows(ProductionError.class,()->access.requireWarehouse(wuhan,warehouse)).code);
        assertEquals(7L,db.queryForObject("SELECT qualified_units FROM inventory_balance WHERE site_id=? AND warehouse_id=?",Long.class,site,warehouse));
        assertEquals("warehouse_store_forbidden",assertThrows(ProductionError.class,()->access.requireWarehouse(wuhan,Long.MAX_VALUE)).code);
    }
    @SuppressWarnings("unchecked")
    @Test void commonInventorySummaryCountsSharedWarehousesOnceAndKeepsUnknown() {
        long common=warehouse("OWN",null), unopened=warehouse("OWN",null);
        warehouse("FBA",21L);
        db.update("INSERT INTO inventory_scope(site_id,warehouse_id,owner_id,warehouse_name,owner_name,cutoff_on,source_reference,opening_token) VALUES(?,?,1,'SIM common','SIM owner','2026-12-01',?,?)",site,common,"SIM "+UUID.randomUUID(),UUID.randomUUID().toString());
        db.update("INSERT INTO inventory_balance(site_id,warehouse_id,owner_id,sku_id,sku_label,catalog_version,qualified_units,pending_units,defective_units,unassessed_units) VALUES(?,?,1,1001,'SIM','SIM',7,2,1,3)",site,common);
        var summary=new CommonInventorySummary(db,access);
        var single=(Map<String,Object>)summary.read(guangzhou,"11");
        var both=(Map<String,Object>)summary.read(guangzhou,"11,12");
        assertEquals("13",single.get("observed_on_hand_units"));
        assertEquals(single.get("observed_on_hand_units"),both.get("observed_on_hand_units"));
        assertEquals(true,both.get("is_partial"));
        var items=(List<Map<String,Object>>)both.get("items");
        assertEquals(2,items.size());
        var ready=items.stream().filter(i->i.get("warehouse_id").equals(Long.toString(common))).findFirst().orElseThrow();
        assertEquals(List.of("11","12"),ready.get("store_ids"));
        var unknown=items.stream().filter(i->i.get("warehouse_id").equals(Long.toString(unopened))).findFirst().orElseThrow();
        assertNull(unknown.get("on_hand_units"));
        db.update("UPDATE production_warehouse SET store_use_mode='SELECTED' WHERE site_id=? AND id=?",site,common);
        db.update("INSERT INTO warehouse_store_members VALUES(?,?,11)",site,common);
        assertNull(((Map<String,Object>)summary.read(wuhan,"12")).get("observed_on_hand_units"));
        assertEquals("13",((Map<String,Object>)summary.read(wuhan,"11,12")).get("observed_on_hand_units"));
    }
    @Test void commonInventorySummaryRejectsTheWholeUnauthorizedOrDuplicateSelection() {
        var summary=new CommonInventorySummary(db,access);
        for(String invalid:List.of("","11,11","11,","-1","11,0"))
            assertEquals("store_selection_invalid",assertThrows(ProductionError.class,()->summary.read(guangzhou,invalid)).code);
        db.update("UPDATE store_user_access SET enabled=FALSE WHERE site_id=? AND store_id=12",site);
        assertEquals("store_forbidden",assertThrows(ProductionError.class,()->summary.read(guangzhou,"11,12")).code);
    }
    @Test void firstStoreMetadataDoesNotActivateLegacyBusiness() {
        db.update("UPDATE store_activation SET enabled=FALSE WHERE site_id=?",site);
        var legacy=new ProductionContext(site,actor,Set.of("data_manager"),"SIM",null);
        assertNull(access.current(legacy));
        assertEquals("store_setup_pending",assertThrows(ProductionError.class,()->access.current(guangzhou)).code);
        db.update("UPDATE store_activation SET enabled=TRUE WHERE site_id=?",site);
        assertEquals(11L,access.current(guangzhou).id());
    }
    @Test void sameStyleHasIndependentSkuOwners() {
        for(long[] item:List.of(new long[]{1001,11},new long[]{1002,12})){
            db.update("INSERT INTO product_sku_ownership(site_id,sku_id,store_id,attribution) VALUES(?,?,?,'BOUND')",site,item[0],item[1]);
            db.update("INSERT INTO product_skus(site_id,id,style_id) VALUES(?,?,2202)",site,item[0]);
        }
        access.requireProduct(guangzhou,1001,11L,false);
        access.requireProduct(wuhan,1002,12L,false);
        assertEquals("product_store_forbidden",assertThrows(ProductionError.class,()->access.requireProduct(wuhan,1001,12L,false)).code);
        assertEquals(Set.of("2202"),access.styleIds(guangzhou,11));
        assertEquals(Set.of("2202"),access.styleIds(wuhan,12));
    }
    @Test void sharedStyleDisplayPreferencesDoNotModifyTheOtherStore() {
        for(long[] item:List.of(new long[]{1001,11},new long[]{1002,12})){
            db.update("INSERT INTO product_sku_ownership(site_id,sku_id,store_id,attribution) VALUES(?,?,?,'BOUND')",site,item[0],item[1]);
            db.update("INSERT INTO product_skus(site_id,id,style_id) VALUES(?,?,2202)",site,item[0]);
        }
        db.update("INSERT INTO inventory_display_settings(site_id,style_ids,sku_alert_settings,revision,actor_id,actor_name) VALUES(?,'[\"2202\"]','{}',1,?,'SIM')",site,actor);
        var inventory=mock(InventoryService.class);when(inventory.storeAccess()).thenReturn(access);
        var json=new ObjectMapper();var display=new InventoryDisplaySettings(db,json,inventory);
        display.save(guangzhou,json.readTree("{\"expected_revision\":\"1\",\"style_ids\":[],\"_display_style_ids\":[\"2202\"],\"_catalog\":{\"1001\":{\"sku_id\":\"1001\",\"style_id\":\"2202\",\"status\":\"active\"}}}"),"SIM-display");
        assertTrue(json.valueToTree(display.read(guangzhou)).path("style_ids").isEmpty());
        assertEquals("[\"2202\"]",json.valueToTree(display.read(wuhan)).path("style_ids").toString());
    }
    @Test void mixedOrderKeepsIndependentSkuLinesAndStableStoreDemands() {
        long warehouse=warehouse("OWN",null);
        for(long[] item:List.of(new long[]{1001,11},new long[]{1002,12})) {
            db.update("INSERT INTO product_sku_ownership(site_id,sku_id,store_id,attribution) VALUES(?,?,?,'BOUND')",site,item[0],item[1]);
            db.update("INSERT INTO product_skus(site_id,id,style_id) VALUES(?,?,2202)",site,item[0]);
        }
        db.update("INSERT INTO production_order(site_id,system_number,status,store_attribution,receipt_warehouse_id) VALUES(?,?,'DRAFT','MIXED',?)",site,"SIM "+UUID.randomUUID(),warehouse);
        long order=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO production_order_line(site_id,order_id,sku_id,sku_label,catalog_version,expected_units) VALUES(?,?,1001,'SIM GZ','SIM',60)",site,order);
        long gzLine=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO production_order_line(site_id,order_id,sku_id,sku_label,catalog_version,expected_units) VALUES(?,?,1002,'SIM WH','SIM',40)",site,order);
        long whLine=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        var json=new ObjectMapper();var orders=new OrderStores(db,access,json);
        var body=json.readTree("{\"store_attribution\":\"MIXED\",\"receipt_warehouse_id\":\""+warehouse+"\",\"lines\":[{\"sku_id\":\"1001\",\"expected_units\":\"60\",\"store_demands\":[{\"store_id\":\"11\",\"expected_units\":\"60\"}]},{\"sku_id\":\"1002\",\"expected_units\":\"40\",\"store_demands\":[{\"store_id\":\"12\",\"expected_units\":\"40\"}]}]}");
        orders.save(guangzhou,order,body,true);
        var gz=orders.demands(guangzhou,gzLine);var wh=orders.demands(wuhan,whLine);
        assertEquals(1,gz.size());assertEquals(1,wh.size());
        assertEquals("60",gz.getFirst().get("expected_units"));assertEquals("40",wh.getFirst().get("expected_units"));
        orders.save(guangzhou,order,body,true);
        assertEquals(gz.getFirst().get("id"),orders.demands(guangzhou,gzLine).getFirst().get("id"));
        assertEquals(wh.getFirst().get("id"),orders.demands(wuhan,whLine).getFirst().get("id"));
        assertEquals(2L,db.queryForObject("SELECT COUNT(*) FROM production_order_line WHERE site_id=? AND order_id=?",Long.class,site,order));
        assertEquals(100L,db.queryForObject("SELECT SUM(d.expected_units) FROM production_order_store_demand d JOIN production_order_line l ON l.site_id=d.site_id AND l.id=d.order_line_id WHERE l.site_id=? AND l.order_id=?",Long.class,site,order));
        long own=Long.parseLong(gz.getFirst().get("id").toString());
        assertEquals("store_demand_forbidden",assertThrows(ProductionError.class,()->orders.allocation(wuhan,gzLine,json.readTree("{\"store_demand_id\":\""+own+"\"}"))).code);
        assertEquals("store_demand_required",assertThrows(ProductionError.class,()->orders.allocation(wuhan,whLine,json.createObjectNode())).code);
        ((tools.jackson.databind.node.ObjectNode)body.path("lines").get(1).path("store_demands").get(0)).put("expected_units","39");
        assertEquals("order_store_quantity_mismatch",assertThrows(ProductionError.class,()->orders.save(guangzhou,order,body,true)).code);
    }
    @SuppressWarnings("unchecked")
    @Test void mixedOrderStoreViewHidesSharedPhysicalFactsAndOtherSeller() {
        long warehouse=warehouse("OWN",null);
        db.update("INSERT INTO production_order(site_id,system_number,status,store_attribution,receipt_warehouse_id,notes) VALUES(?,?,'CONFIRMED','MIXED',?,'SIM private whole order')",site,"SIM "+UUID.randomUUID(),warehouse);
        long order=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO production_order_line(site_id,order_id,sku_id,sku_label,catalog_version,expected_units,produced_units) VALUES(?,?,1001,'SIM','SIM',100,100)",site,order);
        long line=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        for(long store:List.of(11L,12L))db.update("INSERT INTO production_order_store_demand(site_id,order_line_id,store_id,expected_units) VALUES(?,?,?,?)",site,line,store,store==11?60:40);
        var orders=new OrderStores(db,access,new ObjectMapper());
        db.update("UPDATE store_user_access SET enabled=FALSE WHERE site_id=? AND store_id=11",site);
        access.requireOrderRead(wuhan,order);
        assertEquals("store_forbidden",assertThrows(ProductionError.class,()->orders.requireFull(wuhan,order)).code);
        var document=new LinkedHashMap<String,Object>(db.queryForMap("SELECT * FROM production_order WHERE site_id=? AND id=?",site,order));
        document.put("lines",ProductionService.orderLinesFor(db,site,List.of(order)));
        document.put("history",List.of(Map.of("secret","SIM other seller")));
        orders.project(wuhan,document,false);
        assertEquals("40",document.get("expected_units"));
        assertFalse(document.containsKey("history"));assertFalse(document.containsKey("notes"));assertNull(document.get("received_units"));
        var own=((List<Map<String,Object>>)document.get("lines")).getFirst();
        assertNull(own.get("produced_units"));
        assertNull(own.get("production_direct_units"));
        assertNull(own.get("production_status"));
        assertEquals(1,((List<?>)own.get("store_demands")).size());
    }
    @Test void mixedDemandChangeRechecksInheritedReceiptWarehouseForEveryStore() {
        long warehouse=warehouse("OWN",null);
        db.update("UPDATE production_warehouse SET store_use_mode='SELECTED' WHERE site_id=? AND id=?",site,warehouse);
        db.update("INSERT INTO warehouse_store_members(site_id,warehouse_id,store_id) VALUES(?,?,11)",site,warehouse);
        db.update("INSERT INTO production_order(site_id,system_number,status,store_attribution,receipt_warehouse_id) VALUES(?,?,'DRAFT','MIXED',?)",site,"SIM "+UUID.randomUUID(),warehouse);
        long order=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO production_order_line(site_id,order_id,sku_id,sku_label,catalog_version,expected_units) VALUES(?,?,1001,'SIM','SIM',100)",site,order);
        var json=new ObjectMapper();var orders=new OrderStores(db,access,json);
        var body=json.readTree("{\"lines\":[{\"sku_id\":\"1001\",\"expected_units\":\"100\",\"store_demands\":[{\"store_id\":\"11\",\"expected_units\":\"60\"},{\"store_id\":\"12\",\"expected_units\":\"40\"}]}]}");
        assertEquals("warehouse_store_forbidden",assertThrows(ProductionError.class,()->orders.save(guangzhou,order,body,true)).code);
        assertEquals(0L,db.queryForObject("SELECT COUNT(*) FROM production_order_store_demand WHERE site_id=?",Long.class,site));
    }
    @Test void newFbaWarehouseIsBoundBeforeOpeningAndPredicatesDoNotSelfCompareAliases() {
        long warehouse=warehouse("FBA",21L);
        access.requireWarehouse(guangzhou,warehouse);
        assertEquals("warehouse_store_forbidden",assertThrows(ProductionError.class,()->access.requireWarehouse(wuhan,warehouse)).code);
        assertEquals("fba_store_forbidden",assertThrows(ProductionError.class,()->access.requireReportScope(wuhan,21)).code);
        var visible=db.queryForList("SELECT warehouse_row.id FROM production_warehouse warehouse_row WHERE warehouse_row.site_id=? AND "+access.warehousePredicate(wuhan,"warehouse_row.id"),site);
        assertTrue(visible.isEmpty());
        var selected=db.queryForList("SELECT warehouse_row.id FROM production_warehouse warehouse_row WHERE warehouse_row.site_id=? AND "+access.warehousePredicate(guangzhou,"warehouse_row.id"),site);
        assertEquals(1,selected.size());
    }
    @Test void staleWriterRolesAreRejectedAfterADemotionEvenWithAnEnabledMembership() {
        access.current(guangzhou);
        db.update("UPDATE roles SET code='viewer' WHERE id=?",actor);
        assertEquals("store_actor_forbidden",assertThrows(ProductionError.class,()->access.current(guangzhou)).code);
        assertEquals(11L,access.current(new ProductionContext(site,actor,Set.of("viewer"),"SIM viewer",11L)).id());
    }
    @Test void anAdminCanRemoveCurrentStoreEligibilityWithoutRollingBackTheSetting() {
        db.update("UPDATE roles SET code='admin' WHERE id=?",actor);
        var admin=new ProductionContext(site,actor,Set.of("admin"),"SIM admin",11L);
        long warehouse=warehouse("OWN",null);
        var json=new ObjectMapper();var directory=new ProductionDirectory(db,json,access);
        var current=directory.detail(admin,"warehouses",warehouse,false);
        var body=json.valueToTree(Map.of("name",current.get("name"),"type","OWN","country","US","status","ACTIVE","expected_revision","1","reason","SIM restrict warehouse to Wuhan","store_use_mode","SELECTED","store_ids",List.of("12")));
        var result=json.valueToTree(directory.save(admin,"warehouses",warehouse,body));
        assertTrue(result.path("access_changed").asBoolean());
        assertFalse(result.has("scopes"));
        assertEquals("warehouse_store_forbidden",assertThrows(ProductionError.class,()->access.requireWarehouse(admin,warehouse)).code);
        access.requireWarehouse(new ProductionContext(site,actor,Set.of("admin"),"SIM admin",12L),warehouse);
        assertEquals(1L,db.queryForObject("SELECT COUNT(*) FROM production_directory_revision WHERE site_id=? AND entity_id=?",Long.class,site,warehouse));
    }
    @Test void administratorCanRestoreAnEmptyWarehouseSettingWithoutReadingItsBusinessRecords() {
        db.update("UPDATE roles SET code='admin' WHERE id=?",actor);
        var admin=new ProductionContext(site,actor,Set.of("admin"),"SIM admin",11L);
        long warehouse=warehouse("OWN",null);
        var json=new ObjectMapper();var directory=new ProductionDirectory(db,json,access);
        var empty=json.valueToTree(Map.of("expected_revision","1","reason","SIM nobody eligible","store_use_mode","SELECTED","store_ids",List.of()));
        var removed=json.valueToTree(directory.saveWarehouseAccess(admin,warehouse,empty));
        assertEquals("SELECTED",removed.path("store_use_mode").asText());
        assertEquals(0,removed.path("store_ids").size());
        assertEquals("warehouse_store_forbidden",assertThrows(ProductionError.class,()->directory.detail(admin,"warehouses",warehouse,true)).code);
        var settings=json.valueToTree(directory.warehouseAccess(admin));
        assertEquals(1,settings.path("items").size());
        assertFalse(settings.path("items").get(0).has("scopes"));
        assertFalse(settings.path("items").get(0).has("receipt_orders"));
        assertEquals("role_forbidden",assertThrows(ProductionError.class,()->directory.warehouseAccess(wuhan)).code);
        var restore=json.valueToTree(Map.of("expected_revision","2","reason","SIM restore common access","store_use_mode","ALL","store_ids",List.of()));
        directory.saveWarehouseAccess(admin,warehouse,restore);
        access.requireWarehouse(admin,warehouse);access.requireWarehouse(new ProductionContext(site,actor,Set.of("admin"),"SIM admin",12L),warehouse);
        assertEquals(2L,db.queryForObject("SELECT COUNT(*) FROM production_directory_revision WHERE site_id=? AND entity_id=?",Long.class,site,warehouse));
    }
    @Test void sharedDirectoryCountsAndReceiptLinksExcludeOtherStoresOrders() {
        long warehouse=warehouse("OWN",null);
        db.update("INSERT INTO production_factory(site_id,name) VALUES(?,'SIM common factory')",site);
        long factory=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        for(long store:List.of(11L,12L)){
            db.update("INSERT INTO production_order(site_id,system_number,status,factory_id,receipt_warehouse_id,receipt_owner_id,store_id,store_attribution) VALUES(?,?,'CONFIRMED',?,?,1,?,'BOUND')",site,"SIM private order "+store,factory,warehouse,store);
            long order=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
            db.update("INSERT INTO production_order_line(site_id,order_id,sku_id,sku_label,catalog_version,expected_units) VALUES(?,?,1001,'SIM','SIM',3)",site,order);
        }
        var json=new ObjectMapper();var directory=new ProductionDirectory(db,json,access);
        db.update("INSERT INTO production_directory_revision(site_id,entity_kind,entity_id,revision,actor_id,actor_name,reason,before_value,after_value) VALUES(?,'factories',?,1,?,'SIM','SIM old shared history',JSON_OBJECT('order_count','100'),JSON_OBJECT('open_order_count','99'))",site,factory,actor);
        for(var context:List.of(guangzhou,wuhan)){
            var detail=directory.detail(context,"factories",factory,true);
            assertEquals("1",detail.get("order_count"));assertEquals("1",detail.get("open_order_count"));
            var history=json.valueToTree(detail).path("history");
            assertFalse(history.get(0).path("before_value").has("order_count"));
            assertFalse(history.get(0).path("after_value").has("open_order_count"));
            var receipt=json.valueToTree(directory.detail(context,"warehouses",warehouse,true));
            assertEquals(1,receipt.path("receipt_orders").size());
            assertEquals("SIM private order "+context.storeId(),receipt.path("receipt_orders").get(0).path("system_number").asText());
        }
    }
    @Test void linkedStockResourcesAndHistoryFollowTheirSourceWhileSharedBalanceRemainsShared() {
        long warehouse=warehouse("OWN",null);
        db.update("INSERT INTO inventory_document(site_id,warehouse_id,owner_id,kind,business_date,reason,line_items,actor_id,actor_name,store_id,store_attribution) VALUES(?,?,1,'OUT','2026-12-18','SIM private loan',JSON_ARRAY(),?,'SIM',11,'BOUND')",site,warehouse,actor);
        long doc=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO inventory_loan(site_id,document_id,line_index,warehouse_id,owner_id,sku_id,borrower,purpose,borrowed_units) VALUES(?,?,0,?,1,1001,'SIM borrower','SIM',2)",site,doc,warehouse);
        long loan=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO inventory_plan(site_id,warehouse_id,owner_id,sku_id,direction,units,source_reference,loan_id) VALUES(?,?,1,1001,'IN',2,'SIM loan',?)",site,warehouse,loan);
        long plan=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        for(String table:List.of("inventory_document","inventory_loan","inventory_plan")) {
            assertEquals(1L,db.queryForObject("SELECT COUNT(*) FROM "+table+" WHERE site_id=? AND "+access.stockPredicate(guangzhou,table),Long.class,site));
            assertEquals(0L,db.queryForObject("SELECT COUNT(*) FROM "+table+" WHERE site_id=? AND "+access.stockPredicate(wuhan,table),Long.class,site));
        }
        for(String table:List.of("inventory_hold","inventory_reservation"))
            assertEquals(0L,db.queryForObject("SELECT COUNT(*) FROM "+table+" WHERE site_id=? AND "+access.stockPredicate(wuhan,table),Long.class,site));
        // Parse every history arm against the actual schema; no guessed settlement columns.
        assertEquals(0L,db.queryForObject("SELECT COUNT(*) FROM production_revision WHERE site_id=? AND "+access.stockHistoryPredicate(wuhan,"production_revision"),Long.class,site));
        db.update("UPDATE inventory_document SET store_id=NULL,store_attribution='UNASSIGNED' WHERE site_id=? AND id=?",site,doc);
        assertEquals(1L,db.queryForObject("SELECT COUNT(*) FROM inventory_loan WHERE site_id=? AND "+access.stockPredicate(wuhan,"inventory_loan"),Long.class,site));
        assertEquals(1L,db.queryForObject("SELECT COUNT(*) FROM inventory_plan WHERE site_id=? AND id=? AND "+access.stockPredicate(wuhan,"inventory_plan"),Long.class,site,plan));
        db.update("UPDATE production_warehouse SET store_use_mode='SELECTED' WHERE site_id=? AND id=?",site,warehouse);
        assertEquals(0L,db.queryForObject("SELECT COUNT(*) FROM inventory_loan WHERE site_id=? AND "+access.stockPredicate(wuhan,"inventory_loan"),Long.class,site));
    }

    @Test void nakedShipmentIdsAndTransportReadsCannotBypassStoreSelection() {
        db.update("INSERT INTO production_shipment(site_id,system_number,status,store_id,store_attribution) VALUES(?,'SIM private shipment','DRAFT',11,'BOUND')",site);
        long shipment=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        access.requireShipment(guangzhou,shipment);
        assertEquals("document_store_forbidden",assertThrows(ProductionError.class,()->access.requireShipment(wuhan,shipment)).code);
        assertEquals("shipment_not_found",assertThrows(ProductionError.class,()->access.requireShipment(wuhan,Long.MAX_VALUE)).code);
        var inventory=mock(InventoryService.class);when(inventory.storeAccess()).thenReturn(access);
        assertEquals("document_store_forbidden",assertThrows(ProductionError.class,()->new ShipmentTransportStore(db,new ObjectMapper(),inventory).state(wuhan,shipment)).code);
        assertEquals("document_store_forbidden",assertThrows(ProductionError.class,()->new DestinationReceiptStore(db,new ObjectMapper(),inventory).state(wuhan,shipment)).code);
    }

    @Test void newFbaDirectoryProfileCannotNameAnotherOrUnresolvedSeller() {
        var json=new ObjectMapper();var directory=new ProductionDirectory(db,json,access);
        var body=json.valueToTree(Map.of("name","SIM FBA seller", "type","FBA","country","US", "status","ACTIVE", "seller_account","unresolved text","marketplace","US"));
        assertEquals("fba_store_profile_mismatch",assertThrows(ProductionError.class,()->directory.save(guangzhou,"warehouses",null,body)).code);
        assertEquals(0L,db.queryForObject("SELECT COUNT(*) FROM production_warehouse WHERE site_id=?",Long.class,site));
    }


    @Test void displaySelectionsMergeInOneSiteRecordWithActualStoreOwnershipSql() {
        for(long[] item:List.of(new long[]{1001,11},new long[]{1002,11},new long[]{2001,12})) {
            db.update("INSERT INTO product_sku_ownership(site_id,sku_id,store_id,attribution) VALUES(?,?,?,'BOUND')",site,item[0],item[1]);
            db.update("INSERT INTO product_skus(site_id,id,style_id) VALUES(?,?,?)",site,item[0],item[0]);
        }
        db.update("INSERT INTO inventory_display_settings(site_id,style_ids,sku_alert_settings,revision,actor_id,actor_name) VALUES(?,'[\"1001\",\"2001\"]','{}',3,?,'SIM')",site,actor);
        var inventory=mock(InventoryService.class);
        when(inventory.storeAccess()).thenReturn(access);
        var json=new ObjectMapper();var display=new InventoryDisplaySettings(db,json,inventory);
        var body=json.readTree("{\"expected_revision\":\"3\",\"style_ids\":[\"1002\"],\"_display_style_ids\":[\"1001\",\"1002\"],\"_catalog\":{\"1001\":{\"sku_id\":\"1001\",\"style_id\":\"1001\",\"status\":\"active\"},\"1002\":{\"sku_id\":\"1002\",\"style_id\":\"1002\",\"status\":\"active\"}}}");
        display.save(guangzhou,body,"sim-token");
        assertEquals(Set.of("1001","2001","store:11:","store:11:1002"),new HashSet<>(json.readTree(db.queryForObject("SELECT style_ids FROM inventory_display_settings WHERE site_id=?",String.class,site)).valueStream().map(v->v.asText()).toList()));
        assertEquals("[\"2001\"]",json.valueToTree(display.read(wuhan)).path("style_ids").toString());
        assertEquals("display_revision_conflict",assertThrows(ProductionError.class,()->display.save(wuhan,body,"sim-token")).code);
        assertEquals(4L,db.queryForObject("SELECT revision FROM inventory_display_settings WHERE site_id=?",Long.class,site));
        db.update("UPDATE inventory_display_settings SET style_ids='[\"2001\"]' WHERE site_id=?",site);
        assertTrue(json.valueToTree(display.read(guangzhou)).path("style_ids").isEmpty());
    }

    @Test void referencedStoreDemandCannotClearDestinationInMysql() {
        long domestic=warehouse("OWN",null),destination=warehouse("FBA",21L);
        db.update("INSERT INTO product_sku_ownership(site_id,sku_id,store_id,attribution) VALUES(?,1001,11,'BOUND')",site);
        db.update("INSERT INTO product_skus(site_id,id,style_id) VALUES(?,1001,1001)",site);
        db.update("INSERT INTO production_order(site_id,system_number,status,store_attribution,receipt_warehouse_id) VALUES(?,?,'CONFIRMED','MIXED',?)",site,"SIM destination "+UUID.randomUUID(),domestic);
        long order=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO production_order_line(site_id,order_id,sku_id,sku_label,catalog_version,expected_units) VALUES(?,?,1001,'SIM','SIM',3)",site,order);
        long line=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO production_order_store_demand(site_id,order_line_id,store_id,expected_units,destination_id) VALUES(?,?,11,3,?)",site,line,destination);
        long demand=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO production_shipment(site_id,system_number,status,store_attribution,store_id,destination_id) VALUES(?,?,'CONFIRMED','BOUND',11,?)",site,"SIM shipment "+UUID.randomUUID(),destination);
        long shipment=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO production_shipment_source_line(site_id,shipment_id,sku_id,sku_label,catalog_version,actual_units) VALUES(?,?,1001,'SIM','SIM',1)",site,shipment);
        long source=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        db.update("INSERT INTO production_shipment_allocation(site_id,source_line_id,order_line_id,store_demand_id,units) VALUES(?,?,?,?,1)",site,source,line,demand);
        var json=new ObjectMapper();var body=json.createObjectNode();body.put("receipt_warehouse_id",Long.toString(domestic));
        var inputLine=body.putArray("lines").addObject().put("sku_id","1001").put("expected_units","3");
        var request=inputLine.putArray("store_demands").addObject().put("store_id","11").put("expected_units","3").putNull("destination_id");
        var orders=new OrderStores(db,access,json);
        assertEquals("store_demand_destination_in_use",assertThrows(ProductionError.class,()->orders.save(guangzhou,order,body,true)).code);
        assertEquals(destination,db.queryForObject("SELECT destination_id FROM production_order_store_demand WHERE site_id=? AND id=?",Long.class,site,demand));
        assertEquals(1L,db.queryForObject("SELECT units FROM production_shipment_allocation WHERE site_id=? AND store_demand_id=?",Long.class,site,demand));
        request.put("destination_id",Long.toString(destination));orders.save(guangzhou,order,body,true);
        db.update("UPDATE production_shipment_allocation SET is_active=FALSE WHERE site_id=? AND store_demand_id=?",site,demand);
        request.putNull("destination_id");orders.save(guangzhou,order,body,true);
        assertNull(db.queryForObject("SELECT destination_id FROM production_order_store_demand WHERE site_id=? AND id=?",Long.class,site,demand));
        orders.save(guangzhou,order,body,true);
    }
}
