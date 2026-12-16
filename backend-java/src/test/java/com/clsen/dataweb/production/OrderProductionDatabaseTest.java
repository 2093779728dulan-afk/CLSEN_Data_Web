package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Reuses the production/stock fixture and its original critical integration contracts. */
class OrderProductionDatabaseTest extends InventoryContractsTest {
    @Autowired OrderProductionService batch;
    JsonNode produced(String amount){var order=order();return orderAction(order,"production-progress",Map.of("effective_date","2026-12-12","lines",List.of(Map.of("order_line_id",order.path("lines").get(0).path("id").asText(),"produced_units",amount))));}
    Map<String,Object> target(JsonNode order,String amount){return Map.of("order_id",order.path("id").asText(),"expected_revision",order.path("revision").asText(),"lines",List.of(Map.of("order_line_id",order.path("lines").get(0).path("id").asText(),"sku_id","1001","produced_units",amount)));}
    ObjectNode request(List<Map<String,Object>> targets){return (ObjectNode)body(Map.of("effective_date","2026-12-12","reason","SIM verified factory correction","orders",targets));}
    ObjectNode analyzed(ObjectNode input){var review=json.valueToTree(batch.preview(context,input));for(int i=0;i<input.path("orders").size();i++)((ObjectNode)input.path("orders").get(i)).put("preview_hash",review.path("groups").get(i).path("preview_hash").asText());return input;}
    JsonNode confirm(ObjectNode input){return json.valueToTree(batch.confirm(context,input.path("operation_token").asText(),input));}
    JsonNode pending(Map<String,String> query){return json.valueToTree(batch.pending(context,query));}
    @Test void batchCorrectionIsMetadataOnlyAndSameKeyIsIdempotent(){
        opening("0");var one=produced("120");var two=produced("40");long events=db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,context.site());
        var input=analyzed(request(List.of(target(one,"80"),target(two,"0"))));var result=confirm(input);
        assertEquals("COMPLETED",result.path("status").asText());assertEquals(2,result.path("counts").path("applied").asInt());assertEquals(result,confirm(input));
        assertEquals("80",orderDetail(one).path("lines").get(0).path("produced_units").asText());assertEquals("0",orderDetail(two).path("lines").get(0).path("produced_units").asText());
        assertEquals(events,db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,context.site()));assertEquals("0",availability().path("on_hand_units").asText());
        assertEquals("80",pending(Map.of()).path("summary").path("pending_units").asText());
        ((ObjectNode)input.path("orders").get(0).path("lines").get(0)).put("produced_units","79");assertEquals("idempotency_content_conflict",assertThrows(ProductionError.class,()->confirm(input)).code);
    }
    @Test void shortProductionCompletionRetainsReceiptAndCanReopen(){
        opening("0");var order=produced("8");var completed=orderAction(order,"complete-production",Map.of());
        assertEquals("COMPLETED",completed.path("production_completion_state").asText());assertEquals("8",pending(Map.of()).path("summary").path("pending_units").asText());
        assertEquals("COMPLETED",pending(Map.of()).path("items").get(0).path("production_completion_state").asText());
        var todo=json.valueToTree(production.list(context,"orders","","","","","","",1,20,"WAIT_PRODUCTION",false,"","","","all"));assertEquals(0,todo.path("total").asInt());
        assertEquals("production_completed",assertThrows(ProductionError.class,()->orderAction(completed,"production-progress",Map.of("effective_date","2026-12-12","lines",List.of(Map.of("order_line_id",order.path("lines").get(0).path("id").asText(),"produced_delta","1"))))).code);
        var corrected=orderAction(completed,"production-progress",Map.of("progress_intent","CORRECTION","effective_date","2026-12-12","lines",List.of(Map.of("order_line_id",order.path("lines").get(0).path("id").asText(),"produced_units","7"))));assertEquals("COMPLETED",corrected.path("production_completion_state").asText());
        movement("IN",receiptLine("3",List.of(receiptAllocation(order,"3"))));assertEquals("4",pending(Map.of()).path("summary").path("pending_units").asText());
        var reopened=orderAction(orderDetail(order),"reopen-production",Map.of());assertEquals("OPEN",reopened.path("production_completion_state").asText());
    }
    @Test void staleReceiptFingerprintRejectsOnlyItsOrderAndPreservesOtherOrders(){
        opening("0");var one=produced("12");var two=produced("10");var input=analyzed(request(List.of(target(one,"9"),target(two,"5"))));
        movement("IN",receiptLine("3",List.of(receiptAllocation(one,"3"))));
        var result=confirm(input);assertEquals("PARTIAL",result.path("status").asText());assertEquals("REJECTED",result.path("groups").get(0).path("status").asText());assertEquals("APPLIED",result.path("groups").get(1).path("status").asText());
        assertEquals("12",orderDetail(one).path("lines").get(0).path("produced_units").asText());assertEquals("5",orderDetail(two).path("lines").get(0).path("produced_units").asText());assertEquals("3",availability().path("on_hand_units").asText());
        assertEquals(result,confirm(input));
    }
    @Test void allSelectedLinesOfAConflictingOrderRemainUnchanged(){
        opening("0");var b=body(Map.of("save_mode","confirm","business_date","2026-12-12","manual_source_note","SIM two lines","lines",List.of(Map.of("sku_id","1001","expected_units","20"),Map.of("sku_id","1002","expected_units","20"))));
        var order=json.valueToTree(production.command(context,"orders",null,"create",b.path("operation_token").asText(),b));
        var update=orderAction(order,"production-progress",Map.of("effective_date","2026-12-12","lines",List.of(Map.of("order_line_id",order.path("lines").get(0).path("id").asText(),"produced_units","20"),Map.of("order_line_id",order.path("lines").get(1).path("id").asText(),"produced_units","20"))));
        movement("IN",receiptLine("5",List.of(receiptAllocation(order,"5"))));
        var input=request(List.of(Map.of("order_id",update.path("id").asText(),"expected_revision",update.path("revision").asText(),"lines",List.of(Map.of("order_line_id",order.path("lines").get(1).path("id").asText(),"sku_id","1002","produced_units","10"),Map.of("order_line_id",order.path("lines").get(0).path("id").asText(),"sku_id","1001","produced_units","2")))));
        var result=confirm(analyzed(input));assertEquals("REJECTED",result.path("groups").get(0).path("status").asText());for(var line:orderDetail(order).path("lines"))assertEquals("20",line.path("produced_units").asText());
    }
    @Test void scopeRoleAndSkuAreCheckedOnTheServer(){
        var order=produced("12");var input=request(List.of(target(order,"8")));var viewer=new ProductionContext(context.site(),2,Set.of("viewer"));assertEquals("role_forbidden",assertThrows(ProductionError.class,()->batch.preview(viewer,input)).code);
        assertEquals(0,json.valueToTree(batch.pending(new ProductionContext(context.site()+1,1,Set.of("admin")),Map.of())).path("total").asInt());
        ((ObjectNode)input.path("orders").get(0).path("lines").get(0)).put("sku_id","1002");assertEquals("sku_scope_invalid",json.valueToTree(batch.preview(context,input)).path("groups").get(0).path("issue").path("code").asText());
    }
    @Test void sameAndDifferentKeyConcurrencyCannotApplyTwoCorrections() throws Exception {
        var order=produced("12");var input=analyzed(request(List.of(target(order,"8"))));var pool=Executors.newFixedThreadPool(2);try{
            var futures=pool.invokeAll(List.of(()->confirm(input),()->confirm(input)));assertEquals(futures.get(0).get(),futures.get(1).get());
        }finally{pool.shutdownNow();}
        var different=(ObjectNode)input.deepCopy();different.put("operation_token",UUID.randomUUID().toString());assertEquals("REJECTED",confirm(different).path("groups").get(0).path("status").asText());assertEquals("8",orderDetail(order).path("lines").get(0).path("produced_units").asText());
    }
    @Test void summaryCoversAllRowsAndPagesPreserveSameSkuOrderIdentity(){
        for(int i=0;i<53;i++)produced("1");
        var first=pending(Map.of("page_size","5"));var second=pending(Map.of("page_size","50","page","2"));assertEquals("53",first.path("summary").path("pending_units").asText());assertEquals(5,first.path("items").size());assertEquals(3,second.path("items").size());assertEquals("53",second.path("summary").path("order_count").asText());
    }
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    @Test void committedGroupsAreRecoveredAfterTheNextGroupLosesItsResponse(){
        var one=produced("12");var two=produced("15");var input=analyzed(request(List.of(target(one,"8"),target(two,"10"))));
        var calls=new java.util.concurrent.atomic.AtomicInteger();var delegate=production;
        var failing=new ProductionService(db,json,"demo_fixed"){
            @Override public Object command(ProductionContext c,String kind,Long id,String action,String key,JsonNode body){
                if(calls.incrementAndGet()==2)throw new ProductionError(503,"simulated_response_lost","SIM interrupted before second commit");
                return delegate.command(c,kind,id,action,key,body);
            }
        };
        var interrupted=new OrderProductionService(db,json,failing,transactions);
        assertThrows(ProductionError.class,()->interrupted.confirm(context,input.path("operation_token").asText(),input));
        var pending=json.valueToTree(production.commandResult(context,input.path("operation_token").asText()));assertEquals("RUNNING",pending.path("status").asText());assertEquals("APPLIED",pending.path("groups").get(0).path("status").asText());assertEquals("NOT_PROCESSED",pending.path("groups").get(1).path("status").asText());
        String firstRevision=orderDetail(one).path("revision").asText();var restored=confirm(input);assertEquals("COMPLETED",restored.path("status").asText());assertEquals(firstRevision,orderDetail(one).path("revision").asText());assertEquals("10",orderDetail(two).path("lines").get(0).path("produced_units").asText());
    }
    @Test void differentConcurrentBatchKeysCompeteOnTheSameRevision() throws Exception {
        var order=produced("12");var first=analyzed(request(List.of(target(order,"8"))));var second=(ObjectNode)first.deepCopy();second.put("operation_token",UUID.randomUUID().toString());var pool=Executors.newFixedThreadPool(2);
        try{List<Callable<JsonNode>> tasks=List.of(()->confirm(first),()->confirm(second));var futures=pool.invokeAll(tasks);var states=futures.stream().map(f->{try{return f.get().path("groups").get(0).path("status").asText();}catch(Exception e){throw new RuntimeException(e);}}).sorted().toList();assertEquals(List.of("APPLIED","REJECTED"),states);}finally{pool.shutdownNow();}
        assertEquals("8",orderDetail(order).path("lines").get(0).path("produced_units").asText());
    }

    @Test void perProductNotesAndConfirmedTargetsAreDurableWithoutCatalogMetadata(){
        var order=produced("12");var input=request(List.of(target(order,"8")));((ObjectNode)input.path("orders").get(0).path("lines").get(0)).put("reason","SIM line evidence");
        var result=confirm(analyzed(input));assertEquals("COMPLETED",result.path("status").asText());assertEquals("8",result.path("request").path("orders").get(0).path("lines").get(0).path("produced_units").asText());assertFalse(result.path("request").has("_catalog"));assertTrue(orderDetail(order).path("history").get(0).path("reason").asText().contains("SIM line evidence"));
    }

    Map<String,Object> withdrawalTarget(JsonNode order,String units){return Map.of("order_id",order.path("id").asText(),"expected_revision",order.path("revision").asText(),"lines",List.of(Map.of("order_line_id",order.path("lines").get(0).path("id").asText(),"sku_id","1001","withdraw_units",units)));}
    ObjectNode withdrawal(List<Map<String,Object>> targets){var value=request(targets);value.put("intent","WITHDRAW_MISREPORT");return value;}
    @Test void withdrawalAllAndPartialKeepInventoryAndManualCompletion(){
        opening("0");var one=orderAction(produced("120"),"complete-production",Map.of());var two=produced("120");
        movement("IN",receiptLine("30",List.of(receiptAllocation(two,"30"))));
        var shipment=body(Map.of("save_mode","confirm","dispatch_purpose","OUTWARD_ORDER","warehouse_id","1","business_date","2026-12-12","manual_source_note","FICTIONAL withdrawal direct source","sources",List.of(Map.of("sku_id","1001","fulfillment_mode","PRODUCTION_DIRECT","actual_units","10","allocations",List.of(receiptAllocation(two,"10"))))));
        production.command(context,"shipments",null,"create",shipment.path("operation_token").asText(),shipment);
        two=orderDetail(two);long events=db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,context.site());
        var input=analyzed(withdrawal(List.of(withdrawalTarget(one,"120"),withdrawalTarget(two,"20"))));var result=confirm(input);
        assertEquals("COMPLETED",result.path("status").asText());assertEquals(result,confirm(input));
        assertEquals("0",orderDetail(one).path("lines").get(0).path("produced_units").asText());assertEquals("COMPLETED",orderDetail(one).path("production_completion_state").asText());
        assertEquals("100",orderDetail(two).path("lines").get(0).path("produced_units").asText());assertEquals("60",pending(Map.of()).path("summary").path("pending_units").asText());
        assertEquals("30",availability().path("on_hand_units").asText());assertEquals(events,db.queryForObject("SELECT COUNT(*) FROM inventory_event WHERE site_id=?",Long.class,context.site()));
        assertTrue(orderDetail(one).path("history").get(0).path("reason").asText().contains("撤回生产误报"));assertEquals("WITHDRAW_MISREPORT",result.path("request").path("intent").asText());
        assertEquals("COMPLETED",confirm(analyzed(withdrawal(List.of(withdrawalTarget(orderDetail(two),"60"))))).path("status").asText());
        assertEquals("40",orderDetail(two).path("lines").get(0).path("produced_units").asText());assertEquals(0,pending(Map.of()).path("total").asInt());
    }
    @Test void withdrawalRejectsInvalidUnknownClosedAndBelowConsumedWithoutHidingOtherOrders(){
        opening("0");var one=produced("12");var two=produced("10");movement("IN",receiptLine("5",List.of(receiptAllocation(one,"5"))));
        var input=analyzed(withdrawal(List.of(withdrawalTarget(one,"8"),withdrawalTarget(two,"2"))));var result=confirm(input);
        assertEquals("PARTIAL",result.path("status").asText());assertEquals("withdrawal_exceeds_pending",result.path("groups").get(0).path("issue").path("code").asText());assertEquals("8",orderDetail(two).path("lines").get(0).path("produced_units").asText());
        for(String invalid:List.of("0","-1","9223372036854775808")){var bad=withdrawal(List.of(withdrawalTarget(one,invalid)));assertEquals("REJECTED",json.valueToTree(batch.preview(context,bad)).path("groups").get(0).path("status").asText());}
        var mixed=withdrawal(List.of(withdrawalTarget(one,"1")));((ObjectNode)mixed.path("orders").get(0).path("lines").get(0)).put("produced_units","11");assertEquals("progress_mode_conflict",json.valueToTree(batch.preview(context,mixed)).path("groups").get(0).path("issue").path("code").asText());
        var unknown=order();db.update("UPDATE production_order_line SET produced_units=NULL WHERE site_id=? AND order_id=?",context.site(),unknown.path("id").asLong());assertEquals("production_unknown",json.valueToTree(batch.preview(context,withdrawal(List.of(withdrawalTarget(unknown,"1"))))).path("groups").get(0).path("issue").path("code").asText());
        db.update("UPDATE production_order_line SET produced_units=2 WHERE site_id=? AND order_id=?",context.site(),one.path("id").asLong());assertEquals("production_quantity_review",json.valueToTree(batch.preview(context,withdrawal(List.of(withdrawalTarget(one,"1"))))).path("groups").get(0).path("issue").path("code").asText());
        db.update("UPDATE production_order_line SET tracking_state='CLOSED' WHERE site_id=? AND order_id=?",context.site(),one.path("id").asLong());assertEquals("tracking_closed",json.valueToTree(batch.preview(context,withdrawal(List.of(withdrawalTarget(one,"1"))))).path("groups").get(0).path("issue").path("code").asText());
    }
    @Test void withdrawalPreviewCannotRecalculateAllAfterConcurrentReceipt(){
        opening("0");var one=produced("12");var input=analyzed(withdrawal(List.of(withdrawalTarget(one,"12"))));movement("IN",receiptLine("3",List.of(receiptAllocation(one,"3"))));
        assertEquals("REJECTED",confirm(input).path("groups").get(0).path("status").asText());assertEquals("12",orderDetail(one).path("lines").get(0).path("produced_units").asText());assertEquals("3",availability().path("on_hand_units").asText());
        var fresh=analyzed(withdrawal(List.of(withdrawalTarget(one,"2"))));movement("IN",receiptLine("1",List.of(receiptAllocation(one,"1"))));assertEquals("analysis_stale",confirm(fresh).path("groups").get(0).path("issue").path("code").asText());
    }
    @Test void withdrawalConcurrentKeysCannotSubtractTwice() throws Exception {
        var one=produced("12");var input=analyzed(withdrawal(List.of(withdrawalTarget(one,"2"))));var second=(ObjectNode)input.deepCopy();second.put("operation_token",UUID.randomUUID().toString());var pool=Executors.newFixedThreadPool(2);
        try{List<Callable<JsonNode>> tasks=List.of(()->confirm(input),()->confirm(second));var results=pool.invokeAll(tasks);var states=results.stream().map(f->{try{return f.get().path("groups").get(0).path("status").asText();}catch(Exception e){throw new RuntimeException(e);}}).sorted().toList();assertEquals(List.of("APPLIED","REJECTED"),states);}finally{pool.shutdownNow();}
        assertEquals("10",orderDetail(one).path("lines").get(0).path("produced_units").asText());
    }
}
