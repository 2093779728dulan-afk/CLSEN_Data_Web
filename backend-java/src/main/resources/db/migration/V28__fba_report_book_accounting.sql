-- Existing scopes retain their strict mode until an explicit preview/confirmation.
ALTER TABLE fba_scope ADD sales_accounting_mode VARCHAR(24) NOT NULL DEFAULT 'STRICT',
 ADD CONSTRAINT fba_sales_accounting_mode CHECK(sales_accounting_mode IN ('STRICT','FBA_REPORT_BOOK'));
ALTER TABLE inventory_balance ADD quantity_policy VARCHAR(24) NOT NULL DEFAULT 'NON_NEGATIVE',
 DROP CHECK inventory_balance_chk_1,
 ADD CONSTRAINT inventory_balance_quantity_policy CHECK(quantity_policy IN ('NON_NEGATIVE','FBA_REPORT_BOOK')),
 ADD CONSTRAINT inventory_balance_quantity CHECK(
   (qualified_units>=0 OR quantity_policy='FBA_REPORT_BOOK') AND pending_units>=0 AND defective_units>=0);
