-- Historical receipt evidence only. These rows never create inventory movements.
CREATE TABLE fba_receipt_track (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 site_id BIGINT NOT NULL, scope_id BIGINT NOT NULL,
 reference_key VARBINARY(255) NOT NULL, revision BIGINT NOT NULL DEFAULT 1,
 evidence VARCHAR(2000) NOT NULL, sources JSON NOT NULL, actor_id BIGINT NOT NULL,
 created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 UNIQUE KEY track_site(site_id,id), UNIQUE KEY track_reference(site_id,scope_id,reference_key),
 FOREIGN KEY(site_id,scope_id) REFERENCES fba_scope(site_id,id)
) ENGINE=InnoDB;
CREATE TABLE fba_receipt_track_entry (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 site_id BIGINT NOT NULL, track_id BIGINT NOT NULL, sku_id BIGINT NOT NULL,
 business_date DATE NOT NULL, quality VARCHAR(16) NOT NULL,
 units BIGINT NOT NULL, processed_units BIGINT NOT NULL DEFAULT 0,
 confirmed_units BIGINT NOT NULL DEFAULT 0,
 ended BOOLEAN NOT NULL DEFAULT FALSE,
 source_kind VARCHAR(16) NOT NULL, batch_id BIGINT NULL, source_row INT NULL,
 fingerprint CHAR(64) NOT NULL, evidence VARCHAR(2000) NOT NULL,
 decisions JSON NOT NULL, correction_of BIGINT NULL, reversal_of BIGINT NULL,
 actor_id BIGINT NOT NULL, created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 UNIQUE KEY track_entry_site(site_id,id),
 UNIQUE KEY track_report_row(site_id,batch_id,source_row),
 UNIQUE KEY track_reversal(site_id,reversal_of),
 KEY track_entries(site_id,track_id,id), KEY track_candidates(site_id,track_id,sku_id,business_date),
 FOREIGN KEY(site_id,track_id) REFERENCES fba_receipt_track(site_id,id),
 FOREIGN KEY(site_id,batch_id) REFERENCES fba_receipt_batch(site_id,id),
 FOREIGN KEY(site_id,correction_of) REFERENCES fba_receipt_track_entry(site_id,id),
 FOREIGN KEY(site_id,reversal_of) REFERENCES fba_receipt_track_entry(site_id,id),
 CHECK(units<>0 AND processed_units>=0 AND processed_units<=ABS(units)),
 CHECK(ABS(confirmed_units)<=processed_units),
 CHECK(quality IN ('QUALIFIED','PENDING','DEFECTIVE')),
 CHECK(source_kind IN ('REPORT','MANUAL','REVERSAL'))
) ENGINE=InnoDB;
