-- Historical transit already included in stock. These rows never post inventory events.
CREATE TABLE fba_transit_coverage (
 id BIGINT NOT NULL AUTO_INCREMENT,
 site_id BIGINT NOT NULL, scope_id BIGINT NOT NULL, sku_id BIGINT NOT NULL,
 source_id VARCHAR(64) NOT NULL, source_row VARCHAR(32) NOT NULL,
 units BIGINT NOT NULL, business_date DATE NOT NULL,
 evidence VARCHAR(2000) NOT NULL, actor_id BIGINT NOT NULL, actor_name VARCHAR(255) NOT NULL,
 operation_token CHAR(36) NOT NULL, reversal_of BIGINT NULL,
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY(id), UNIQUE KEY transit_coverage_site(site_id,id),
 UNIQUE KEY transit_coverage_operation(site_id,operation_token,sku_id),
 UNIQUE KEY transit_coverage_reverse(site_id,reversal_of),
 KEY transit_coverage_scope(site_id,scope_id,source_id,sku_id),
 FOREIGN KEY(site_id,scope_id) REFERENCES fba_scope(site_id,id),
 FOREIGN KEY(site_id,reversal_of) REFERENCES fba_transit_coverage(site_id,id),
 CHECK((units>0 AND reversal_of IS NULL) OR (units<0 AND reversal_of IS NOT NULL))
) ENGINE=InnoDB;
