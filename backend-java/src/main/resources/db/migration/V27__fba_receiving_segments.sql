-- Additive v2 processing. Existing events and whole-row resolutions retain their meaning.
ALTER TABLE fba_receipt_batch ADD COLUMN receipt_analysis JSON NULL;
ALTER TABLE fba_receipt_event
 DROP INDEX fba_source_once,
 ADD KEY fba_source_segments(site_id,batch_id,source_row),
 ADD COLUMN receipt_reference VARCHAR(255) NOT NULL DEFAULT '',
 ADD COLUMN fact_key CHAR(64) NULL,
 ADD COLUMN linkage_revision BIGINT NOT NULL DEFAULT 1,
 ADD UNIQUE KEY fba_receipt_fact(site_id,scope_id,fact_key);
CREATE TABLE fba_receipt_segment (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 site_id BIGINT NOT NULL, batch_id BIGINT NOT NULL, source_row INT NOT NULL,
 segment_key VARCHAR(64) NOT NULL, mode VARCHAR(16) NOT NULL,
 units BIGINT NOT NULL, event_id BIGINT NULL, coverage_id BIGINT NULL,
 coverage_revision BIGINT NULL, evidence VARCHAR(2000) NOT NULL,
 actor_id BIGINT NOT NULL, operation_token CHAR(36) NOT NULL,
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 UNIQUE KEY fba_segment_site(site_id,id),
 UNIQUE KEY fba_segment_once(site_id,batch_id,source_row,segment_key),
 KEY fba_segment_event(site_id,event_id),
 FOREIGN KEY(site_id,batch_id) REFERENCES fba_receipt_batch(site_id,id),
 FOREIGN KEY(site_id,event_id) REFERENCES fba_receipt_event(site_id,id),
 CHECK(units<>0), CHECK(mode IN ('NEW','SAME','COVERED','CORRECTION'))
) ENGINE=InnoDB;
