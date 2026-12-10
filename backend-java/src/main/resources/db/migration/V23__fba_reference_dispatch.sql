-- Explicit outbound quantities per FBA reference. Existing stock and receipts are untouched.
CREATE TABLE fba_reference_dispatch (
 site_id BIGINT NOT NULL, reference_id BIGINT NOT NULL, revision BIGINT NOT NULL,
 actor_id BIGINT NOT NULL, actor_name VARCHAR(255) NOT NULL, reason VARCHAR(2000) NOT NULL,
 updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY(site_id,reference_id),
 FOREIGN KEY(site_id,reference_id) REFERENCES fba_reference(site_id,id)
) ENGINE=InnoDB;
CREATE TABLE fba_reference_dispatch_line (
 site_id BIGINT NOT NULL, reference_id BIGINT NOT NULL, binding_id BIGINT NOT NULL,
 units BIGINT NOT NULL,
 PRIMARY KEY(site_id,reference_id,binding_id),
 KEY fba_dispatch_binding(site_id,binding_id),
 FOREIGN KEY(site_id,reference_id) REFERENCES fba_reference_dispatch(site_id,reference_id),
 FOREIGN KEY(site_id,binding_id) REFERENCES destination_shipment_binding(site_id,id),
 CHECK(units>0)
) ENGINE=InnoDB;
