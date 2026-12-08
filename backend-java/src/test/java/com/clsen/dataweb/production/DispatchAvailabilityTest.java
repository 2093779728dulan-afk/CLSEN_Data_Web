package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class DispatchAvailabilityTest {
    final ObjectMapper json=new ObjectMapper();
    Object input(Object items){return Map.of("warehouse_id","1","owner_id","1","items",items);}
    @Test void omittedAndEmptyLinesMeanNoOwnReservationAndDuplicatesAreUnioned(){
        var parsed=DispatchAvailability.parse(json.valueToTree(input(List.of(Map.of("sku_id","354"),Map.of("sku_id","201","order_line_ids",List.of()),Map.of("sku_id","354","order_line_ids",List.of("4","4","3"))))));
        assertEquals(Set.of(3L,4L),parsed.lines().get(354L));assertTrue(parsed.lines().get(201L).isEmpty());
    }
    @Test void boundsAndScopeAreStrict(){
        var invalid=List.of(input(List.of()),input(Collections.nCopies(51,Map.of("sku_id","1"))),input(List.of(Map.of("sku_id","1","order_line_ids",Collections.nCopies(201,"4")))),input(List.of(Map.of("sku_id","1","order_line_ids",""))),input(List.of(Map.of("sku_id","9223372036854775808"))),input(List.of(Map.of("sku_id","1","warehouse_id","2"))),Map.of("warehouse_id","1","owner_id","0","items",List.of(Map.of("sku_id","1"))));
        for(var body:invalid)assertEquals("invalid_availability_batch",assertThrows(ProductionError.class,()->DispatchAvailability.parse(json.valueToTree(body))).code);
        assertEquals(50,DispatchAvailability.parse(json.valueToTree(input(java.util.stream.IntStream.rangeClosed(1,50).mapToObj(i->Map.of("sku_id",Integer.toString(i))).toList()))).lines().size());
    }
    @Test void readOnlyServiceAllowsBatchWithoutOpeningAnyWriteGate() throws Exception {
        var filter=new InternalIdentityFilter("x".repeat(32),false,false,false,false);
        for(String path:List.of("availability-batch","documents","openings/confirm")){
            var request=new org.springframework.mock.web.MockHttpServletRequest("POST","/internal/production/inventory/"+path);
            request.addHeader("Authorization","Bearer "+"x".repeat(32));request.addHeader("X-Production-Site","1");request.addHeader("X-Production-Actor","2");request.addHeader("X-Production-Roles","viewer");
            var response=new org.springframework.mock.web.MockHttpServletResponse();var called=new java.util.concurrent.atomic.AtomicBoolean();
            filter.doFilter(request,response,(r,s)->called.set(true));assertEquals(path.equals("availability-batch"),called.get());
            assertEquals(path.equals("availability-batch")?200:403,response.getStatus());
        }
    }
}
