-- Retained dated platform reports; no mutation of inventory balances or receipt facts.
CREATE TABLE fba_inventory_report (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 site_id BIGINT NOT NULL, scope_id BIGINT NOT NULL, source_id CHAR(64) NOT NULL,
 source_actor_id BIGINT NOT NULL, report_on DATE NOT NULL,
 catalog_version VARCHAR(64) NOT NULL, source_rows JSON NOT NULL,
 excluded_rows JSON NOT NULL, reason VARCHAR(2000) NOT NULL,
 operation_token CHAR(36) NOT NULL, created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 UNIQUE KEY fba_inventory_report_source(site_id,scope_id,source_id),
 KEY fba_inventory_report_latest(site_id,scope_id,report_on,id),
 FOREIGN KEY(site_id,scope_id) REFERENCES fba_scope(site_id,id)
) ENGINE=InnoDB;
