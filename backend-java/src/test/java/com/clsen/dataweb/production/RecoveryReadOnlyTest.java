package com.clsen.dataweb.production;

import static org.junit.jupiter.api.Assertions.*;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class RecoveryReadOnlyTest {
    private boolean check(String method,String path,boolean allowed) throws Exception {return check(method,path,allowed,true);}
    private boolean check(String method,String path,boolean allowed,boolean recovery) throws Exception {
        String token="recovery-contract-internal-token-0123456789";
        var filter=new InternalIdentityFilter(token,true,true,true,true,true);
        var field=InternalIdentityFilter.class.getDeclaredField("recoveryReadOnly");field.setAccessible(true);field.setBoolean(filter,recovery);
        var request=new MockHttpServletRequest(method,path);
        request.addHeader("Authorization","Bearer "+token);request.addHeader("X-Production-Site","1");request.addHeader("X-Production-Actor","1");request.addHeader("X-Production-Roles","admin");
        var called=new AtomicBoolean();var response=new MockHttpServletResponse();
        filter.doFilter(request,response,(r,s)->called.set(true));
        assertEquals(allowed,called.get(),method+" "+path);
        if(!allowed){assertEquals(503,response.getStatus());assertTrue(response.getContentAsString().contains("recovery_read_only"));}
        return called.get();
    }
    @Test void recoveryOverridesAllExistingWriteExceptions() throws Exception {
        for(String method:List.of("POST","PUT","PATCH","DELETE"))
            for(String path:List.of("/internal/production/inventory/fba-sales-negative-enable","/internal/production/inventory/fba-report-sync","/internal/production/inventory/fba-receiving-group","/internal/production/inventory/fba-batch-confirm","/internal/production/inventory/fba-stocktake","/internal/production/inventory/documents","/internal/production/orders","/internal/production/files/orders/preview","/internal/production/inventory/identity-rebindings"))check(method,path,false);
    }
    @Test void normalRuntimeRetainsExistingWriterAccess() throws Exception {check("POST","/internal/production/inventory/fba-sales-negative-enable",true,false);}
    @Test void readsRetainAuthenticationAndAvailabilityBatch() throws Exception {
        check("GET","/internal/production/health",true);
        check("GET","/internal/production/inventory/availability",true);
        check("POST","/internal/production/inventory/availability-batch",true);
    }
}
