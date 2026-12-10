package com.clsen.dataweb.production;
import static org.junit.jupiter.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
class ProductionOperationsTest {
 private final JsonMapper json=JsonMapper.builder().build();
 @Test void productionIncrementsPermitOverproductionWithoutReason(){assertEquals(120,ProductionService.progressQuantity(Map.of("produced_units","75"),json.valueToTree(Map.of("produced_delta","45")),""));}
 @Test void unknownBaselineAndMixedModesAreRejected(){assertThrows(ProductionError.class,()->ProductionService.progressQuantity(new HashMap<>(),json.valueToTree(Map.of("produced_delta","5")),""));assertThrows(ProductionError.class,()->ProductionService.progressQuantity(Map.of("produced_units","40"),json.valueToTree(Map.of("produced_units","45","produced_delta","5")),""));}
 @Test void cumulativeDecreaseRequiresReasonAndOverflowIsRejected(){assertThrows(ProductionError.class,()->ProductionService.progressQuantity(Map.of("produced_units","120"),json.valueToTree(Map.of("produced_units","115")),""));assertEquals(115,ProductionService.progressQuantity(Map.of("produced_units","120"),json.valueToTree(Map.of("produced_units","115")),"核对"));assertThrows(ProductionError.class,()->ProductionService.progressQuantity(Map.of("produced_units",Long.toString(Long.MAX_VALUE)),json.valueToTree(Map.of("produced_delta","1")),""));}
 @Test void receiptSuggestionsPreserveUnknownAndNegativeAndDirect(){var value=new HashMap<String,Object>();value.put("produced_units","120");value.put("received_units","70");value.put("production_direct_units","10");assertEquals("40",ProductionService.receiptMetrics(value).get("production_unreceived_units"));value.put("received_units","125");assertEquals("-15",ProductionService.receiptMetrics(value).get("production_unreceived_units"));value.put("produced_units",null);assertNull(ProductionService.receiptMetrics(value).get("production_unreceived_units"));}
}
