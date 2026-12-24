-- Warehouse eligibility changes access, never the inventory balance identity.
ALTER TABLE production_command
 ADD COLUMN store_id BIGINT NULL,
 ADD CONSTRAINT ck_command_store_positive CHECK(store_id IS NULL OR store_id>0);

ALTER TABLE production_warehouse
 ADD COLUMN store_use_mode VARCHAR(16) NOT NULL DEFAULT 'ALL',
 ADD COLUMN fba_report_source_scope_id BIGINT NULL,
 ADD CONSTRAINT ck_warehouse_store_mode CHECK(store_use_mode IN ('ALL','SELECTED'));

CREATE TABLE warehouse_store_members (
 site_id BIGINT NOT NULL,
 warehouse_id BIGINT NOT NULL,
 store_id BIGINT NOT NULL,
 PRIMARY KEY(site_id,warehouse_id,store_id),
 CONSTRAINT fk_warehouse_store_warehouse FOREIGN KEY(site_id,warehouse_id)
   REFERENCES production_warehouse(site_id,id),
 CONSTRAINT ck_warehouse_store_positive CHECK(store_id > 0)
) ENGINE=InnoDB;

-- Preserve existing logical warehouses without inventing a seller for an
-- unconnected warehouse or resolving contradictory historical sources.
UPDATE production_warehouse w JOIN (
 SELECT site_id,warehouse_id,MIN(report_source_scope_id) AS report_source_scope_id
 FROM fba_scope GROUP BY site_id,warehouse_id
 HAVING COUNT(DISTINCT report_source_scope_id)=1
) s ON s.site_id=w.site_id AND s.warehouse_id=w.id
SET w.fba_report_source_scope_id=s.report_source_scope_id;

-- Labels describe document provenance, never a second stock balance.
ALTER TABLE production_order
 ADD COLUMN store_id BIGINT NULL,
 ADD COLUMN store_attribution VARCHAR(24) NOT NULL DEFAULT 'LEGACY_UNKNOWN',
 ADD CONSTRAINT ck_order_store_attribution CHECK(
   (store_attribution='BOUND' AND store_id IS NOT NULL AND store_id>0)
   OR (store_attribution='LEGACY_UNKNOWN' AND store_id IS NULL));

ALTER TABLE production_shipment
 ADD COLUMN store_id BIGINT NULL,
 ADD COLUMN store_attribution VARCHAR(24) NOT NULL DEFAULT 'LEGACY_UNKNOWN',
 ADD CONSTRAINT ck_shipment_store_attribution CHECK(
   (store_attribution='BOUND' AND store_id IS NOT NULL AND store_id>0)
   OR (store_attribution='LEGACY_UNKNOWN' AND store_id IS NULL));

ALTER TABLE inventory_document
 ADD COLUMN store_id BIGINT NULL,
 ADD COLUMN store_attribution VARCHAR(24) NOT NULL DEFAULT 'LEGACY_UNKNOWN',
 ADD CONSTRAINT ck_stock_store_attribution CHECK(
   (store_attribution='BOUND' AND store_id IS NOT NULL AND store_id>0)
   OR (store_attribution IN ('UNASSIGNED','LEGACY_UNKNOWN') AND store_id IS NULL));

ALTER TABLE production_preview
 ADD COLUMN store_id BIGINT NULL,
 ADD COLUMN store_attribution VARCHAR(24) NOT NULL DEFAULT 'LEGACY_UNKNOWN',
 ADD CONSTRAINT ck_preview_store_attribution CHECK(
   (store_attribution='BOUND' AND store_id IS NOT NULL AND store_id>0)
   OR (store_attribution='LEGACY_UNKNOWN' AND store_id IS NULL));

ALTER TABLE production_source
 ADD COLUMN store_id BIGINT NULL,
 ADD COLUMN store_partition BIGINT GENERATED ALWAYS AS (COALESCE(store_id,0)) STORED,
 DROP PRIMARY KEY,
 ADD PRIMARY KEY(site_id,store_partition,document_kind,digest);
