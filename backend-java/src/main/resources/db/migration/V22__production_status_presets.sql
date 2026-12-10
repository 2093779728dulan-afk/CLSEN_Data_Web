CREATE TABLE production_status_presets (
 site_id BIGINT NOT NULL PRIMARY KEY,
 revision BIGINT NOT NULL,
 items JSON NOT NULL
);
