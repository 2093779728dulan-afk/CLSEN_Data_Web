package com.clsen.dataweb.production;
import static org.junit.jupiter.api.Assertions.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
class OrderProductionFilterTest {
    @Test void correctionPostsFollowTheOrderWriteGateRatherThanInventoryWrites() throws Exception {
        String token="fictional-correction-service-token-0123456789";
        for(boolean order:new boolean[]{false,true})for(boolean inventory:new boolean[]{false,true})for(String action:new String[]{"preview","confirm"}){
            var filter=new InternalIdentityFilter(token,false,false,inventory,order);
            var request=new MockHttpServletRequest("POST","/internal/production/order-production/corrections/"+action);
            request.addHeader("Authorization","Bearer "+token);request.addHeader("X-Production-Site","1");request.addHeader("X-Production-Actor","1");request.addHeader("X-Production-Roles","data_manager");
            var called=new AtomicBoolean();var response=new MockHttpServletResponse();filter.doFilter(request,response,(r,s)->called.set(true));assertEquals(order,called.get(),action+" inventory="+inventory);if(!order)assertEquals(403,response.getStatus());
        }
    }
}
