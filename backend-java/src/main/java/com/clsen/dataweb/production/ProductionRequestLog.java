package com.clsen.dataweb.production;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.util.UUID;
import org.slf4j.*;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(org.springframework.core.Ordered.HIGHEST_PRECEDENCE)
class ProductionRequestLog extends OncePerRequestFilter {
    private static final Logger LOG = LoggerFactory.getLogger(ProductionRequestLog.class);
    @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain) throws ServletException,IOException {
        String supplied=request.getHeader("X-Request-ID");
        String id=supplied!=null&&supplied.matches("[A-Za-z0-9._-]{1,128}")?supplied:UUID.randomUUID().toString();
        long start=System.nanoTime();
        String previous=MDC.get("request_id");MDC.put("request_id",id);
        response.setHeader("X-Request-ID",id);
        try { chain.doFilter(request,response); }
        catch (ServletException|IOException|RuntimeException error) { LOG.error("Unhandled production request id={} method={} path={}",id,request.getMethod(),request.getRequestURI(),error);throw error; }
        finally {
            LOG.info("Production request id={} method={} path={} status={} duration_ms={}",id,request.getMethod(),request.getRequestURI(),response.getStatus(),(System.nanoTime()-start)/1_000_000.0);
            if(previous==null)MDC.remove("request_id");else MDC.put("request_id",previous);
        }
    }
}
