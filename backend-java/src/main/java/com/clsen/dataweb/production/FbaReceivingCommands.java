package com.clsen.dataweb.production;

import java.util.*;
import java.nio.charset.StandardCharsets;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/** A durable parent command and one short transaction per dependency group. */
@Service
public class FbaReceivingCommands {
    private final InventoryService inventory;
    private final JdbcTemplate db;
    private final ObjectMapper json;
    private final TransactionTemplate tx;
    public FbaReceivingCommands(InventoryService inventory,JdbcTemplate db,ObjectMapper json,PlatformTransactionManager manager){this.inventory=inventory;this.db=db;this.json=json;tx=new TransactionTemplate(manager);}
    private ObjectNode result(ProductionContext c,String token){
        var row=db.queryForMap("SELECT store_id,result FROM production_command WHERE site_id=? AND actor_id=? AND operation_token=?",c.site(),c.actor(),token);
        inventory.storeAccess().requireCommandStore(c,row.get("store_id"));
        var value=(ObjectNode)json.readTree(row.get("result").toString());
        inventory.storeAccess().requireFbaBatch(c,value.path("batch_id").asLong());return value;
    }
    private void save(ProductionContext c,String token,JsonNode result){db.update("UPDATE production_command SET result=? WHERE site_id=? AND actor_id=? AND operation_token=?",json.writeValueAsString(result),c.site(),c.actor(),token);}
    private static ProductionError conflict(String message){return new ProductionError(409,"fba_receiving_conflict",message);}
    private ObjectNode lock(ProductionContext c,String token){c.requireWrite();inventory.requireReceiving();inventory.lockSite(c.site());return result(c,token);}
    public Object confirm(ProductionContext c,JsonNode body,String key){
        c.requireWrite();inventory.requireReceiving();
        String token=body.path("operation_token").asText();
        try{var uuid=UUID.fromString(token);if(!uuid.toString().equals(key)||uuid.version()!=4)throw new IllegalArgumentException();}catch(IllegalArgumentException failure){throw conflict("操作ID与请求头必须一致且为UUIDv4。");}
        String fingerprint=inventory.commandFingerprint("fba-receipt-confirm-groups",body);
        tx.executeWithoutResult(status->{
            inventory.lockSite(c.site());
            var prior=db.queryForList("SELECT fingerprint,store_id FROM production_command WHERE site_id=? AND actor_id=? AND operation_token=?",c.site(),c.actor(),token);
            if(!prior.isEmpty()){inventory.storeAccess().requireCommandStore(c,prior.getFirst().get("store_id"));if(!fingerprint.equals(prior.getFirst().get("fingerprint")))throw conflict("同一操作ID不能提交不同内容。");return;}
            long batch=InventoryService.positive(body,"batch_id");inventory.storeAccess().requireFbaBatch(c,batch);
            var source=db.queryForList("SELECT revision,receipt_analysis FROM fba_receipt_batch WHERE site_id=? AND id=?",c.site(),batch);
            if(source.size()!=1)throw conflict("批次不属于当前范围。");
            var current=source.getFirst();var analysis=current.get("receipt_analysis")==null?json.nullNode():json.readTree(current.get("receipt_analysis").toString());
            if(!current.get("revision").toString().equals(body.path("expected_revision").asText())||!analysis.path("analysis_id").asText().equals(body.path("analysis_id").asText())||!analysis.path("batch_revision").asText().equals(current.get("revision").toString())||!FbaReceivingStore.CONTRACT.equals(body.path("contract_version").asText()))throw conflict("预览已变化，请保留输入并重新分析。");
            var selected=new LinkedHashSet<String>();
            if(body.path("select_all_ready").asBoolean())for(var g:analysis.path("groups")){if(g.path("ready").asBoolean())selected.add(g.path("group_id").asText());}
            else for(var group:body.path("group_ids")){if(!selected.add(group.asText()))throw conflict("所选组重复。");}
            if(selected.isEmpty())throw conflict("请选择可确认的收货组。");
            var known=new HashSet<String>();for(var g:analysis.path("groups"))if(g.path("ready").asBoolean())known.add(g.path("group_id").asText());
            if(!known.containsAll(selected))throw conflict("所选组无效或仍需核对。");
            var result=json.createObjectNode();result.put("operation_id",token);result.put("status","PROCESSING");result.put("batch_id",Long.toString(batch));result.put("batch_revision",current.get("revision").toString());result.set("group_ids",json.valueToTree(selected));result.putArray("groups");
            db.update("INSERT INTO production_command(site_id,actor_id,operation_token,fingerprint,result,store_id) VALUES(?,?,?,?,?,?)",c.site(),c.actor(),token,fingerprint,json.writeValueAsString(result),inventory.storeAccess().selectedStoreId(c));
        });
        var initial=tx.execute(status->lock(c,token));
        for(var group:initial.path("group_ids")){
            String groupId=group.asText();
            try{
                tx.executeWithoutResult(status->{
                    var parent=lock(c,token);
                    for(var complete:parent.path("groups"))if(groupId.equals(complete.path("group_id").asText()))return;
                    var request=(ObjectNode)body.deepCopy();request.put("expected_revision",parent.path("batch_revision").asText());request.put("group_id",groupId);
                    var uuid=UUID.nameUUIDFromBytes((token+":"+groupId).getBytes(StandardCharsets.UTF_8));String child=new UUID((uuid.getMostSignificantBits()&~0xf000L)|0x4000L,uuid.getLeastSignificantBits()).toString();request.put("operation_token",child);
                    var output=json.valueToTree(inventory.command(c,"fba-receiving-group",request,child));
                    parent.withArray("groups").add(output);parent.put("batch_revision",output.path("batch_revision").asText());save(c,token,parent);
                });
            }catch(ProductionError failure){
                tx.executeWithoutResult(status->{var parent=lock(c,token);for(var complete:parent.path("groups"))if(groupId.equals(complete.path("group_id").asText()))return;parent.withArray("groups").add(json.valueToTree(Map.of("group_id",groupId,"state","FAILED","code",failure.code,"message",failure.getMessage(),"next_action","保留输入，重新分析")));save(c,token,parent);});
            }
            // Database/connection errors propagate. The persisted parent remains queryable and resumable.
        }
        return tx.execute(status->{var parent=lock(c,token);int success=0;long delta=0;for(var g:parent.path("groups"))if("SUCCESS".equals(g.path("state").asText())){success++;delta+=g.path("inventory_delta").asLong();}parent.put("status",success==parent.path("group_ids").size()?"COMPLETE":success>0?"PARTIAL":"FAILED");parent.put("inventory_delta",Long.toString(delta));save(c,token,parent);return parent;});
    }
}
