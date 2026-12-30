package com.clsen.dataweb.production;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.Set;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

class OrderStoresTest {
    @Test void unassignedFactoryOrderRequiresCommonWarehouseAndExplicitlyUnassignedProducts() {
        var db=mock(JdbcTemplate.class);var access=mock(StoreAccess.class);var json=new ObjectMapper();
        var context=new ProductionContext(1,7,Set.of("data_manager"),"SIM",11L);
        when(access.current(context)).thenReturn(new StoreAccess.Store(11L,21L));
        when(access.newDocument(eq(context),any(),eq(true))).thenReturn(new StoreAccess.Attribution("UNASSIGNED",null));
        when(db.queryForObject(contains("SELECT store_attribution"),eq(String.class),eq(1L),eq(9L))).thenReturn("UNASSIGNED");
        when(db.queryForObject(contains("COUNT(*) FROM production_order_store_demand"),eq(Long.class),eq(1L),eq(9L))).thenReturn(0L);
        var body=json.readTree("{\"store_attribution\":\"UNASSIGNED\",\"factory_id\":\"1\",\"receipt_warehouse_id\":\"1\",\"lines\":[{\"sku_id\":\"1001\",\"expected_units\":\"3\"}]}");
        var orders=new OrderStores(db,access,json);
        assertEquals("UNASSIGNED",orders.attribution(context,body).state());
        orders.save(context,9,body,true);
        verify(access,atLeastOnce()).requireUnassignedOrderWarehouse(context,1L);
        verify(access,atLeastOnce()).requireProduct(context,1001L,null,true);
        verify(db,never()).update(startsWith("INSERT INTO production_order_store_demand"),any(Object[].class));
    }

    @Test void unassignedOrderCannotHideStoreDemandOrDestination() {
        var access=mock(StoreAccess.class);var context=new ProductionContext(1,7,Set.of("data_manager"),"SIM",11L);
        when(access.current(context)).thenReturn(new StoreAccess.Store(11L,21L));
        var json=new ObjectMapper();var orders=new OrderStores(mock(JdbcTemplate.class),access,json);
        var body=(tools.jackson.databind.node.ObjectNode)json.readTree("{\"store_attribution\":\"UNASSIGNED\",\"factory_id\":\"1\",\"receipt_warehouse_id\":\"1\",\"lines\":[{\"sku_id\":\"1001\",\"expected_units\":\"3\",\"store_demands\":[{\"store_id\":\"11\",\"expected_units\":\"3\"}]}]}");
        assertEquals("unassigned_order_demands",assertThrows(ProductionError.class,()->orders.attribution(context,body)).code);
        body.put("destination_id","21");
        assertEquals("unassigned_order_destination",assertThrows(ProductionError.class,()->orders.attribution(context,body)).code);
    }

    @Test void unassignedOrderCannotBeAllocatedToAnOutboundShipment() {
        var access=mock(StoreAccess.class);var context=new ProductionContext(1,7,Set.of("data_manager"),"SIM",11L);
        when(access.current(context)).thenReturn(new StoreAccess.Store(11L,21L));
        var db=mock(JdbcTemplate.class);when(db.queryForMap(contains("SELECT o.id,o.store_attribution"),eq(1L),eq(100L))).thenReturn(Map.of("id",9L,"store_attribution","UNASSIGNED"));
        assertEquals("unassigned_order_dispatch_forbidden",assertThrows(ProductionError.class,()->new OrderStores(db,access,new ObjectMapper()).allocation(context,100,new ObjectMapper().createObjectNode())).code);
    }
    @Test void ordinaryOrderRetainsItsCurrentStoreWithoutExplicitDemandRows() {
        var db=mock(JdbcTemplate.class);
        var access=mock(StoreAccess.class);
        var json=new ObjectMapper();
        var context=new ProductionContext(1,7,Set.of("data_manager"),"SIM",11L);
        when(access.current(any(ProductionContext.class))).thenReturn(new StoreAccess.Store(11L,21L));
        when(db.queryForObject(contains("SELECT store_attribution"),eq(String.class),eq(1L),eq(9L))).thenReturn("BOUND");
        when(db.queryForObject(contains("SELECT id FROM production_order_line"),eq(Long.class),eq(1L),eq(9L),eq(1001L))).thenReturn(101L);
        var body=json.readTree("{\"receipt_warehouse_id\":\"1\",\"lines\":[{\"sku_id\":\"1001\",\"expected_units\":\"3\"}]}");
        new OrderStores(db,access,json).save(context,9,body,true);
        verify(db).update(startsWith("INSERT INTO production_order_store_demand"),eq(1L),eq(101L),eq(11L),eq(3L),isNull());
        verify(access).requireWarehouse(context,1L);
    }

    void saveDestination(Long previous,Long next,boolean shipped) {
        var db=mock(JdbcTemplate.class);var access=mock(StoreAccess.class);var json=new ObjectMapper();
        var context=new ProductionContext(1,7,Set.of("data_manager"),"SIM",11L);
        when(access.current(any(ProductionContext.class))).thenReturn(new StoreAccess.Store(11L,21L));
        when(db.queryForObject(contains("SELECT store_attribution"),eq(String.class),eq(1L),eq(9L))).thenReturn("MIXED");
        when(db.queryForObject(contains("SELECT id FROM production_order_line"),eq(Long.class),eq(1L),eq(9L),eq(1001L))).thenReturn(101L);
        when(db.queryForList(contains("SELECT id,expected_units,tracking_state"),eq(1L),eq(101L),eq(11L))).thenReturn(List.of(Map.of("id",201L,"expected_units",3L,"tracking_state","OPEN")));
        when(db.queryForObject(contains("SELECT COUNT(*) FROM production_shipment_allocation"),eq(Long.class),eq(1L),eq(201L))).thenReturn(shipped?1L:0L);
        when(db.queryForObject(contains("NOT(destination_id <=> ?)"),eq(Long.class),eq(1L),eq(201L),nullable(Long.class))).thenAnswer(call->Objects.equals(previous,call.getArgument(4))?0L:1L);
        var body=json.readTree("{\"receipt_warehouse_id\":\"1\",\"lines\":[{\"sku_id\":\"1001\",\"expected_units\":\"3\",\"store_demands\":[{\"store_id\":\"11\",\"expected_units\":\"3\"}]}]}");
        var demand=(tools.jackson.databind.node.ObjectNode)body.path("lines").get(0).path("store_demands").get(0);
        if(next==null)demand.putNull("destination_id");else demand.put("destination_id",next.toString());
        new OrderStores(db,access,json).save(context,9,body,true);
        verify(db).update(startsWith("UPDATE production_order_store_demand SET expected_units"),eq(3L),eq(next),eq(1L),eq(201L));
    }
    @Test void referencedDemandCannotClearItsExistingDestination() {
        var failure=assertThrows(ProductionError.class,()->saveDestination(21L,null,true));
        assertEquals("store_demand_destination_in_use",failure.code);
    }
    @Test void referencedDemandCannotReplaceItsDestination() {
        assertEquals("store_demand_destination_in_use",assertThrows(ProductionError.class,()->saveDestination(21L,22L,true)).code);
    }
    @Test void unchangedDestinationsAndUnshippedClearingRemainAllowed() {
        saveDestination(21L,21L,true);
        saveDestination(null,null,true);
        saveDestination(21L,null,false);
    }

    @Test void oneSkuCannotBeSplitBetweenTwoStores() {
        var db=mock(JdbcTemplate.class);var access=mock(StoreAccess.class);var json=new ObjectMapper();
        var context=new ProductionContext(1,7,Set.of("data_manager"),"SIM",11L);
        when(access.current(any(ProductionContext.class))).thenReturn(new StoreAccess.Store(11L,21L));
        when(db.queryForObject(contains("SELECT store_attribution"),eq(String.class),eq(1L),eq(9L))).thenReturn("MIXED");
        when(db.queryForObject(contains("SELECT id FROM production_order_line"),eq(Long.class),eq(1L),eq(9L),eq(1001L))).thenReturn(101L);
        var body=json.readTree("{\"receipt_warehouse_id\":\"1\",\"lines\":[{\"sku_id\":\"1001\",\"expected_units\":\"3\",\"store_demands\":[{\"store_id\":\"11\",\"expected_units\":\"2\"},{\"store_id\":\"12\",\"expected_units\":\"1\"}]}]}");
        assertEquals("exclusive_sku_store_required",assertThrows(ProductionError.class,()->new OrderStores(db,access,json).save(context,9,body,true)).code);
        verify(db,never()).update(startsWith("INSERT INTO production_order_store_demand"),any(Object[].class));
    }
}
