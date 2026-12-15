package com.clsen.dataweb.production;

import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Business candidates supplement source fingerprints; they are not platform event IDs. */
final class FbaReceiptReview {
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final Map<List<Object>,List<Map<String,Object>>> sources=new HashMap<>();
    FbaReceiptReview(JdbcTemplate db,ObjectMapper json){this.db=db;this.json=json;}
    List<Map<String,Object>> candidates(ProductionContext c,long scope,long sku,JsonNode row){
        String reference=row.path("raw").path("Reference ID").asText();
        var sourceKey=List.<Object>of(c.site(),scope,sku,reference,row.path("business_date").asText());
        var records=sources.computeIfAbsent(sourceKey,key->db.queryForList("""
            SELECT e.id,CAST(e.event_key AS CHAR CHARACTER SET utf8mb4) event_key,
             COALESCE(r.confirmed_units,e.units) units,COALESCE(r.batch_id,e.batch_id) batch_id,COALESCE(r.source_row,e.source_row) source_row,e.source_kind,
             source.original_row,source.source_fingerprint,source.business_date,
             e.fulfillment_center
            FROM fba_receipt_event e
            LEFT JOIN fba_reference ref ON ref.site_id=e.site_id AND ref.id=e.reference_id
            LEFT JOIN fba_receipt_resolution r ON r.site_id=e.site_id AND r.event_id=e.id
            JOIN fba_receipt_batch b ON b.site_id=e.site_id AND b.id=COALESCE(r.batch_id,e.batch_id)
            JOIN JSON_TABLE(b.source_rows,'$[*]' COLUMNS(
             source_row INT PATH '$.source_row', original_row JSON PATH '$.raw',
             source_fingerprint VARCHAR(64) PATH '$.fingerprint',
             business_date VARCHAR(10) PATH '$.business_date')) source ON source.source_row=COALESCE(r.source_row,e.source_row)
            WHERE e.site_id=? AND e.scope_id=? AND e.sku_id=?
             AND COALESCE(NULLIF(e.receipt_reference,''),CAST(ref.reference_key AS CHAR))=CAST(? AS CHAR) AND COALESCE(r.confirmed_units,e.units)>0
            ORDER BY (source.business_date=?) DESC,COALESCE(r.batch_id,e.batch_id) DESC,COALESCE(r.source_row,e.source_row)
            """,c.site(),scope,sku,reference.getBytes(java.nio.charset.StandardCharsets.UTF_8),row.path("business_date").asText()));
        var candidates=new ArrayList<Map<String,Object>>();
        for(var record:records){
            var original=json.readTree(record.get("original_row").toString());
            boolean exact=row.path("fingerprint").asText().equals(record.get("source_fingerprint"));
            boolean business=Objects.equals(row.path("business_date").asText(),record.get("business_date"))
                && sameTime(row.path("raw").path("Date and Time").asText(),original.path("Date and Time").asText())
                && same(row,original,"Fulfillment Center")&&same(row,original,"Event Type")
                && quality(row.path("raw").path("Disposition").asText()).equals(quality(original.path("Disposition").asText()));
            String kind=exact?"EXACT":business?"BUSINESS":"RELATED";
            var item=new LinkedHashMap<String,Object>(DestinationReceiptStore.normalized(record));
            item.remove("original_row");item.remove("source_fingerprint");
            item.put("match_kind",kind);
            item.put("same_allowed",(exact||business)&&row.path("quantity").asText().equals(item.get("units")));
            item.put("reason",!row.path("quantity").asText().equals(item.get("units"))?"数量变化":business||exact?"已有同日接收":"同货件商品已有接收");
            candidates.add(item);
        }
        candidates.sort(Comparator.comparingInt(item->switch(item.get("match_kind").toString()){case "EXACT"->0;case "BUSINESS"->1;default->2;}));
        var unique=new LinkedHashMap<String,Map<String,Object>>();
        for(var item:candidates)unique.putIfAbsent(item.get("id")+":"+item.get("units"),item);
        return new ArrayList<>(unique.values());
    }
    boolean sameAllowed(List<Map<String,Object>> candidates,long event,long units){
        return candidates.stream().anyMatch(item->item.get("id").toString().equals(Long.toString(event))&&Boolean.TRUE.equals(item.get("same_allowed"))&&item.get("units").toString().equals(Long.toString(units)));
    }
    private static boolean same(JsonNode row,JsonNode original,String field){return row.path("raw").path(field).asText().equals(original.path(field).asText());}
    private static String quality(String value){return value.isBlank()?"SELLABLE":value.trim().toUpperCase(Locale.ROOT);}
    private static boolean sameTime(String a,String b){
        try{return OffsetDateTime.parse(a).toInstant().equals(OffsetDateTime.parse(b).toInstant());}
        catch(java.time.DateTimeException failure){return false;}
    }
}
