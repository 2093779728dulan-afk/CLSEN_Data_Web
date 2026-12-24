-- One physical order line; seller demand is not another stock ledger.
CREATE TABLE production_order_store_demand (
 id BIGINT NOT NULL AUTO_INCREMENT,
 site_id BIGINT NOT NULL,
 order_line_id BIGINT NOT NULL,
 store_id BIGINT NOT NULL,
 expected_units BIGINT NOT NULL,
 destination_id BIGINT NULL,
 tracking_state VARCHAR(16) NOT NULL DEFAULT 'OPEN',
 closed_units BIGINT NOT NULL DEFAULT 0,
 is_active BOOLEAN NOT NULL DEFAULT TRUE,
 PRIMARY KEY(id),
 UNIQUE KEY uq_order_store_demand(site_id,order_line_id,store_id),
 UNIQUE KEY uq_order_store_demand_site(site_id,id),
 CONSTRAINT fk_order_store_demand_line FOREIGN KEY(site_id,order_line_id)
   REFERENCES production_order_line(site_id,id),
 CONSTRAINT fk_order_store_demand_destination FOREIGN KEY(site_id,destination_id)
   REFERENCES production_warehouse(site_id,id),
 CONSTRAINT ck_order_store_demand_quantity CHECK(store_id>0 AND expected_units>=0 AND closed_units>=0),
 CONSTRAINT ck_order_store_demand_tracking CHECK(tracking_state IN ('OPEN','CLOSED'))
) ENGINE=InnoDB;

ALTER TABLE production_order
 DROP CHECK ck_order_store_attribution,
 ADD CONSTRAINT ck_order_store_attribution CHECK(
  (store_attribution='BOUND' AND store_id IS NOT NULL AND store_id>0)
  OR (store_attribution IN ('MIXED','LEGACY_UNKNOWN') AND store_id IS NULL));

ALTER TABLE production_shipment_allocation
 ADD COLUMN store_demand_id BIGINT NULL,
 ADD CONSTRAINT fk_shipment_store_demand FOREIGN KEY(site_id,store_demand_id)
   REFERENCES production_order_store_demand(site_id,id);

ALTER TABLE inventory_document
 ADD COLUMN source_store_ids JSON NULL,
 DROP CHECK ck_stock_store_attribution,
 ADD CONSTRAINT ck_stock_store_attribution CHECK(
  (store_attribution='BOUND' AND store_id IS NOT NULL AND store_id>0)
  OR (store_attribution IN ('UNASSIGNED','LEGACY_UNKNOWN') AND store_id IS NULL)
  OR (store_attribution='MIXED' AND store_id IS NULL AND source_store_ids IS NOT NULL
      AND JSON_TYPE(source_store_ids)='ARRAY' AND JSON_LENGTH(source_store_ids)>1));

ALTER TABLE production_preview
 ADD COLUMN source_store_ids JSON NULL,
 DROP CHECK ck_preview_store_attribution,
 ADD CONSTRAINT ck_preview_store_attribution CHECK(
  (store_attribution='BOUND' AND store_id IS NOT NULL AND store_id>0)
  OR (store_attribution IN ('MIXED','LEGACY_UNKNOWN') AND store_id IS NULL));

ALTER TABLE production_source ADD COLUMN source_store_ids JSON NULL;

-- Existing facts and source references are retained. No guessed historical attribution.
