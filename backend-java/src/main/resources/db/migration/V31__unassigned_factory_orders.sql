ALTER TABLE production_order
 DROP CHECK ck_order_store_attribution,
 ADD CONSTRAINT ck_order_store_attribution CHECK(
  (store_attribution='BOUND' AND store_id IS NOT NULL AND store_id>0)
  OR (store_attribution IN ('UNASSIGNED','MIXED','LEGACY_UNKNOWN') AND store_id IS NULL));

ALTER TABLE production_preview
 DROP CHECK ck_preview_store_attribution,
 ADD CONSTRAINT ck_preview_store_attribution CHECK(
  (store_attribution='BOUND' AND store_id IS NOT NULL AND store_id>0)
  OR (store_attribution IN ('UNASSIGNED','MIXED','LEGACY_UNKNOWN') AND store_id IS NULL));
