/**
 * Generated from FastAPI OpenAPI. Do not edit by hand.
 * Run: pwsh ./scripts/generate-api-client.ps1
 */
// OpenAPI SHA-256: 8501325f94f43fee9457d41c8c910ce098050b352819c835309f7be257ef5124

export interface components {
  schemas: {
    "AccessActivity": { "items": Array<components["schemas"]["ActivityEntry"]>; "state": "not_configured" | "no_calls" | "available" | "unavailable"; };
    "AccessResponse": { "activity"?: components["schemas"]["AccessActivity"]; "available_stores"?: Array<components["schemas"]["AccessStore"]>; "can_manage_members": boolean; "grants": Array<components["schemas"]["GrantResponse"]>; "public_url": string | null; "read_only"?: true; "service_name"?: "clsen-sales-analytics"; "site_code": string; "site_id": number; };
    "AccessStore": { "display_name": string; "report_source_scope_id": number | null; "store_id": number; };
    "ActivateRequest": { "assignments"?: Array<components["schemas"]["SetupAssignment"]>; "expected_digest": string; };
    "ActiveDraftMoveTargetRequest": { "action": "merge" | "cancel" | "force_rebuild"; "dataset_id": number; "draft": components["schemas"]["DraftPointerRequest"]; "publication": components["schemas"]["PublicationPointerRequest"]; "rebuild_strategy"?: "merge" | "replace" | null; "target_kind": "active_draft"; };
    "ActiveDraftReassignmentTargetRequest": { "action": "merge" | "cancel"; "expected_active_draft": components["schemas"]["VersionExpectationRequest"]; "expected_dataset_id": number; "expected_publication_version_id"?: number | null; "target_kind": "active_draft"; };
    "ActivityEntry": { "elapsed_ms": number; "error_code": string | null; "grant_id": string; "id": number; "queried_at": string; "selection": Record<string, unknown>; "site_id": number; "snapshot": string | null; "tool": string; "user_id": number; };
    "AddRowRequest": { "data_revision": number; "dataset_id": number; "pointed_at": string; "reason": string; "review_revision": number; "source_batch_id": number; "status": "draft" | "ready_for_publish"; "values": Record<string, components["schemas"]["TypedFieldValueRequest"]>; };
    "AdminCommandLookupRequest": { "operation_token": string; "reason": string; };
    "AnalysisDimension": "total" | "color" | "size" | "sku";
    "AnalysisGroup": { "additional_metrics": Record<string, components["schemas"]["MetricValue"]>; "key": string; "label": string; "metrics": components["schemas"]["QuantityMetrics"]; "return_reasons": Array<components["schemas"]["ReturnReason"]>; "sku_ids": Array<string>; "unresolved_return_rows": number; };
    "AnalysisPeriod": { "additional_metrics": Record<string, components["schemas"]["MetricValue"]>; "from_date": string; "groups"?: Array<components["schemas"]["AnalysisGroup"]>; "metrics": components["schemas"]["QuantityMetrics"]; "return_reasons"?: Array<components["schemas"]["ReturnReason"]>; "to_date": string; };
    "AnalysisVariant": { "internal_display_sku": string | null; "metrics": components["schemas"]["QuantityMetrics"]; "seller_sku_aliases": Array<components["schemas"]["app__analytics__style_models__SafeSourceRef"]>; "sku_id": string; "standard_color": string; "standard_size": string; "status": string; };
    "AnalyticsPermissions": { "can_approve_high_risk": boolean; "can_approve_normal": boolean; "can_download_original": boolean; "can_manage_catalog": boolean; "can_submit": boolean; "can_view_catalog_history": boolean; "can_view_evidence_history": boolean; };
    "AnalyticsProvenance": { "catalog_version": number; "catalog_version_id": string; "consistent_as_of": string; "effective_return_basis": components["schemas"]["ReturnBasis"]; "fact_basis": components["schemas"]["FactBasis"]; "fact_cutoff_at": string; "from": string; "identity_source": "p0_catalog"; "identity_version_id": string; "publication_refs": components["schemas"]["PublicationRefs"]; "reporting_timezone": string; "return_basis": components["schemas"]["ReturnBasis"]; "return_dedup_snapshot_id": string; "site_config_version_id": string; "to": string; "trend_effective_return_basis": components["schemas"]["ReturnBasis"] | null; };
    "AnalyticsReadiness": { "catalog_approved": boolean; "coverage_from": string | null; "coverage_to": string | null; "prerequisites_present": boolean; "published_business_reports"?: number; "published_reports": number; "published_return_reports"?: number; "return_snapshot_present": boolean; "source_scope_confirmed": boolean; };
    "ApiErrorDetail": { "code": string; "message": string; "request_id": string; };
    "ApiErrorResponse": { "error": components["schemas"]["ApiErrorDetail"]; };
    "ApplyDecisionsRequest": { "expected_workflow_revision": number; "mutations": Array<components["schemas"]["DecisionMutationRequest"]>; "operation_token": string; };
    "ApproveImportRequest": { "expected_catalog_publication_revision": number; "expected_workflow_revision": number; "operation_token": string; "projection_digest": string; "projection_id": number; "reason": string; };
    "AuditEventPageResponse": { "items": Array<components["schemas"]["AuditEventResponse"]>; "limit": number; "next_offset": number | null; "offset": number; "total": number; };
    "AuditEventResponse": { "actor_user_id": number | null; "actor_username": string | null; "event_type": string; "id": number; "object_id": string | null; "object_type": string; "occurred_at": string; "redacted_payload": Record<string, unknown>; "request_id": string | null; "site_id": number | null; };
    "AvailabilityDay": { "business_report": components["schemas"]["AvailabilityPublication"] | null; "date": string; "return_report": components["schemas"]["AvailabilityPublication"] | null; };
    "AvailabilityPublication": { "dataset_id": string; "publication_revision": number; "version_id": string; };
    "AvailabilityReadiness": { "catalog_approved": boolean; "coverage_from": string | null; "coverage_to": string | null; "prerequisites_present": boolean; "published_business_reports"?: number; "published_reports": number; "published_return_reports"?: number; "return_snapshot_present": boolean; "scope": "site_prerequisites"; "source_scope_confirmed": boolean; };
    "AvailableSeries": { "active": boolean; "dimension": components["schemas"]["SeriesDimension"]; "key": string; "label": string; "sort_order": number; "total": components["schemas"]["MetricValue"]; };
    "BackupSnapshotStatus": { "audit_event_count": number; "backup_uuid": string; "completed_at": string | null; "database_name": string; "failure_code": string | null; "id": number; "key_id": string; "publication_count": number; "raw_file_count": number; "restore_verified_at": string | null; "schema_revision": string; "sealed_at": string | null; "started_at": string; "status": "running" | "sealed" | "succeeded" | "failed"; "version_count": number; };
    "BatchReference": { "id": string; "revision": number; };
    "BatchReviewItemResponse": { "attempt_count": number; "batch_id": number; "dataset_id": number | null; "encoding": string | null; "filename": string; "id": number; "manual_review_url": string | null; "operation_token": string | null; "outcome_unknown": boolean; "reason_code": string | null; "reason_message": string | null; "recognition_status": string; "recovery_available": boolean; "report_date": string | null; "report_type": string | null; "retry_allowed": boolean; "selected": boolean; "status": string; "validation_run_id": number | null; "version_id": number | null; };
    "BatchReviewRunResponse": { "allowed_actions": Array<string>; "id": number; "items": Array<components["schemas"]["BatchReviewItemResponse"]>; "revision": number; "status": string; "summary": components["schemas"]["BatchReviewSummaryResponse"]; };
    "BatchReviewSummaryResponse": { "active": number; "eligible": number; "failed": number; "manual_review": number; "ready_for_publish": number; "skipped": number; "total": number; };
    "BindScopeRequest": { "legacy_default"?: boolean; "report_source_scope_id": number; };
    "BriefPeriod": { "coverage": Record<string, components["schemas"]["PeriodCoverage"]>; "quality": components["schemas"]["ReportQuality"]; "values": components["schemas"]["ReportValues"]; "window": components["schemas"]["ReportWindow"]; };
    "CalendarCycle": "week" | "month" | "quarter" | "year";
    "CalendarDayReason": "blocking_issues" | "failed_import" | "file_integrity_error" | "draft" | "warnings" | "processing_import";
    "CalendarDayResponse": { "draft_report_types": Array<components["schemas"]["ReportType"]>; "published_report_types": Array<components["schemas"]["ReportType"]>; "reasons": Array<components["schemas"]["CalendarDayReason"]>; "report_date": string; "status": components["schemas"]["CalendarDayStatus"]; };
    "CalendarDayStatus": "red" | "yellow" | "blue" | "green" | "gray";
    "CalendarEntryResponse": { "dataset_id": number; "report_date": string; "report_type": "business_report" | "return_report"; "status": components["schemas"]["CalendarStatus"]; "version_id": number; "version_no": number; };
    "CalendarStatus": "published" | "ready_for_publish" | "draft";
    "CatalogScopePermissionsResponse": { "can_confirm": boolean; };
    "CatalogScopeStatusResponse": { "marketplace_scope_code": "amazon_us"; "permissions": components["schemas"]["CatalogScopePermissionsResponse"]; "report_source_scope_id": number | null; "seller_account_display_name": string | null; "site_config_revision": number; "site_config_version_id": number; "status": "unconfirmed" | "confirmed"; };
    "CategoryCreateRequest": { "aliases"?: Array<string>; "code": string; "display_name": string; "operation_token": string; "parent_category_id"?: number | null; };
    "CategoryUpdateRequest": { "aliases"?: Array<string>; "code"?: string | null; "display_name": string; "operation_token": string; "parent_category_id"?: number | null; "status": string; };
    "CellComparisonResponse": { "base": components["schemas"]["TypedFieldValueResponse"] | null; "changed_from_base": boolean; "changed_from_source": boolean; "current": components["schemas"]["TypedFieldValueResponse"]; "field_name": string; "history": Array<components["schemas"]["FieldChangeResponse"]>; "notes": Array<components["schemas"]["LatestNoteResponse"]>; "parent_restore_options": Array<components["schemas"]["ParentRestoreOptionResponse"]>; "source": components["schemas"]["TypedFieldValueResponse"] | null; "source_restore_option": components["schemas"]["SourceRestoreOptionResponse"] | null; };
    "CellValue": string | number | null;
    "ChangeDateRequest": { "report_date": string; };
    "ChangeGrantRequest": { "expected_version": number; };
    "ChangeRowStateRequest": { "data_revision": number; "dataset_id": number; "operation": "exclude" | "restore" | "delete"; "pointed_at": string; "reason": string; "review_revision": number; "status": "draft" | "ready_for_publish"; };
    "Command": { "expected_revision": number; "operation_token": string; "options"?: components["schemas"]["Options"]; "preview_hash"?: string; "reason"?: string; "target"?: "inventory_review" | "order" | "shipment" | null; };
    "CommentCounts": { "return_units": number; "valid_records": number; "with_comment_records": number; "with_comment_units": number; "without_comment_records": number; };
    "CommentGroup": { "reason_code": string | null; "return_units": number; "sku_id": string; "valid_records": number; "with_comment_records": number; "with_comment_units": number; "without_comment_records": number; };
    "CommentItem": { "next_text_offset": number | null; "quantity": number; "reason_code": string | null; "reason_label": string; "report_date": string; "sku_id": string; "source_key_id": string; "standard_color": string; "standard_size": string; "style_code": string; "style_id": string; "text": string; "text_offset": number; "text_truncated": boolean; "total_chars": number; "version_id": string; };
    "ComparisonRequest": { "references": Record<string, components["schemas"]["BatchReference"]>; };
    "ConfirmCatalogScopeRequest": { "expected_site_config_revision": number; "marketplace_scope_code": "amazon_us"; "operation_token": string; "reason": string; "seller_account_display_name": string; "seller_account_scope_key": string; };
    "ConfirmParseRequest": { "encoding": "utf-8-sig" | "utf-8" | "windows-1252"; "report_date": string; "report_type": "business_report" | "return_report"; "site_config_version_id"?: number | null; };
    "ConfirmRequest": { "confirmation_accepted": true; "confirmation_statement_version": string; "expected_revision": number; "selected_item_ids": Array<number>; };
    "ConfirmWorkbenchImportRequest": { "encoding": components["schemas"]["SupportedEncoding"]; "report_date": string; "report_type": components["schemas"]["ReportType"]; };
    "ConfirmationTotalRequest": { "field_name": string; "value": string; };
    "CoverageBlock": { "confirmed_distinct_rows": number | null; "coverage_from": string; "coverage_to": string; "dedup_decision_rate": string | null; "dedup_status": components["schemas"]["CoverageStatus"]; "duplicate_of_rows": number | null; "eligible_rows": number; "excluded_rows": number; "expected_days": number; "identity_decision_rate": string | null; "identity_status": components["schemas"]["CoverageStatus"]; "mapped_rows": number; "mapping_rate": string | null; "missing_days": number; "published_days": number; "report_coverage_rate": string | null; "report_type": components["schemas"]["ReportType"]; "unique_rows": number | null; "unmatched_rows": number; "unresolved_rows": number | null; };
    "CoverageStatus": "not_applicable" | "partial" | "complete";
    "CreateCatalogExportRequest": { "expected_catalog_publication_revision": number; "operation_token": string; };
    "CreateGrantRequest": { "days"?: number; "store_id"?: number | null; "store_ids"?: Array<number> | null; "user_id"?: number | null; };
    "CreateImportBatchNoteRequest": { "body": string; "visibility"?: "internal"; };
    "CreateNoteRequest": { "body": string; "expected_review_revision": number; "field_name"?: string | null; "row_id"?: number | null; "target_type"?: "version" | "row" | "field"; "visibility"?: "internal" | "viewer_visible"; };
    "CreateProductionSource": { "expected_catalog_publication_revision": number; "operation_token": string; "source": components["schemas"]["ProductionSource"]; };
    "CreatePublishedMoveRequest": { "expected_source_publication": components["schemas"]["PublicationPointerRequest"]; "merge_decisions"?: Array<components["schemas"]["MergeDecisionRequest"]>; "reason": string; "source_dataset_id": number; "target": components["schemas"]["MoveTargetRequest"]; "target_report_date": string; };
    "CreateRevisionRequest": { "expected_publication": components["schemas"]["PublicationPointerRequest"]; "reason": string; };
    "CreateSiteConfigVersionRequest": { "change_reason": string; "currency_code": string; "effective_at": string; "reporting_timezone": string; "site_id": number; "source_timezone": string; };
    "CreateUserRequest": { "display_name": string; "email"?: string | null; "password": string; "roles": Array<string>; "status"?: "active" | "disabled" | "locked"; "username": string; };
    "CreateWorkbenchRevisionRequest": { "published_version_id": number; "reason": string; };
    "CsrfTokenResponse": { "csrf_token": string; };
    "CurrentUserResponse": { "display_name": string; "id": number; "roles": Array<string>; "username": string; };
    "CutoffChange": { "type": "set_cutoff_note"; "value": string; };
    "DailyLedgerResponse": { "publications": Array<components["schemas"]["PublicationReference"]>; "range": components["schemas"]["DateRange"]; "rows": Array<components["schemas"]["DailyLedgerRow"]>; "site_config_versions": Array<components["schemas"]["SiteConfigurationReference"]>; };
    "DailyLedgerRow": { "business_status": components["schemas"]["ReportLedgerStatus"]; "conversion_rate": string | null; "counts_as_incomplete": boolean; "overall_status": components["schemas"]["OverallLedgerStatus"]; "pending_summary": string | null; "reasons": Array<components["schemas"]["LedgerReason"]>; "report_date": string; "return_quantity": number | null; "return_status": components["schemas"]["ReportLedgerStatus"]; "sales": string | null; "sessions": number | null; "units_ordered": number | null; };
    "DashboardMetric": { "business_version_id": number | null; "conversion_rate": string | null; "report_date": string; "return_quantity": number; "return_version_id": number | null; "sales": string; "sessions": number; "units_ordered": number; };
    "DashboardSummary": { "metrics": Array<components["schemas"]["DashboardMetric"]>; "publications": Array<components["schemas"]["PublicationReference"]>; "range": components["schemas"]["DateRange"]; "site_config_versions": Array<components["schemas"]["SiteConfigurationReference"]>; };
    "DateChange": { "type": "set_stocktake_date"; "value": string | null; };
    "DateRange": { "from_date": string; "to_date": string; };
    "DateWorkbenchResponse": { "actions": Array<components["schemas"]["WorkbenchAction"]>; "columns": Array<components["schemas"]["WorkbenchColumnResponse"]>; "head": components["schemas"]["WorkbenchHeadResponse"] | null; "pagination": components["schemas"]["WorkbenchPaginationResponse"]; "pending_upload_count": number; "permissions": components["schemas"]["WorkbenchPermissionsResponse"]; "report_date": string; "report_type": components["schemas"]["ReportType"]; "rows": Array<components["schemas"]["WorkbenchRowResponse"]>; "source": components["schemas"]["WorkbenchSource"]; "tabs": Array<components["schemas"]["WorkbenchTabResponse"]>; "validation": components["schemas"]["WorkbenchValidationSummaryResponse"] | null; };
    "DecisionMutationRequest": { "decision_group_key"?: string | null; "mutation_id": string; "payload": Record<string, components["schemas"]["JsonValue"]>; "row_key"?: string | null; "type": string; };
    "DedupDecisionRequest": { "canonical_member_id"?: number | null; "decision": "confirmed_distinct" | "duplicate_of"; "expected_dedup_publication_revision": number; "expected_group_revision": number; "operation_token": string; "reason": string; };
    "DedupDecisionResponse": { "canonical_member_id": number | null; "decision": "confirmed_distinct" | "duplicate_of"; "dedup_publication_revision": number; "group_id": string; "group_revision": number; "payload": string; "snapshot_id": number; };
    "DedupGroupsResponse": { "dedup_publication_revision": number; "groups": Array<components["schemas"]["ReturnDedupGroupResponse"]>; "page": number; "page_size": number; "payload": string; "snapshot_id": number; "total_items": number; };
    "DiscardDraftRequest": { "dataset_id": number; "expected_active_draft": components["schemas"]["VersionExpectationRequest"]; "reason": string; };
    "DispatchAvailabilityInput": { "items": Array<components["schemas"]["DispatchSelection"]>; "owner_id": string; "warehouse_id": string; };
    "DispatchReviewInput": { "layout"?: "standard" | "packing_totals"; "owner_id": string; "rows": Array<components["schemas"]["DispatchReviewRow"]>; "source_id": string; "sources"?: Array<components["schemas"]["DispatchSourceInput"]> | null; "warehouse_id": string; };
    "DispatchReviewRow": { "actual_units": string; "line_id"?: string | null; "sku_id": string; "source_row"?: number | null; };
    "DispatchSelection": { "order_line_ids"?: Array<string>; "sku_id": string; };
    "DispatchSourceInput": { "layout"?: "standard" | "packing_totals"; "source_id": string; };
    "DispatchSourcesInput": { "owner_id": string; "sources": Array<components["schemas"]["DispatchSourceInput"]>; "warehouse_id": string; };
    "DraftCommandResponse": { "completed_at": string; "data_revision": number; "dataset_id": number; "operation_token": string; "result_kind": "revision_created" | "published_move_revision_created" | "published_move_revision_cancelled"; "review_revision": number; "source_dataset_id": number | null; "source_version_id": number | null; "status": "draft" | "cancelled"; "version_id": number; "version_no": number; };
    "DraftHeadResponse": { "data_revision": number; "dataset_id": number; "pointed_at": string; "review_revision": number; "status": "draft" | "ready_for_publish"; "version_id": number; "version_no": number; };
    "DraftMutationResponse": { "data_revision": number; "dataset_id": number; "operation_token": string; "review_revision": number; "source_dataset_id": number | null; "source_version_id": number | null; "status": "draft" | "discarded" | "cancelled"; "superseded_version_ids": Array<number>; "version_id": number; "version_no": number; };
    "DraftPointerRequest": { "data_revision": number; "pointed_at": string; "review_revision": number; "status": "draft" | "ready_for_publish"; "version_id": number; };
    "DraftWorkspaceHeadResponse": { "data_revision": number; "dataset_id": number; "pointed_at": string; "review_revision": number; "status": "draft" | "ready_for_publish"; "version_id": number; "version_no": number; };
    "EmptyMoveTargetRequest": { "dataset_id"?: null; "target_kind": "empty"; };
    "EmptyReassignmentTargetRequest": { "expected_dataset_id"?: null; "target_kind": "empty"; };
    "ExpiryRequest": { "days": number; "expected_version": number; };
    "ExportRequest": { "mode"?: "standard" | "wide" | "issues" | "template"; "query"?: string; "revision": number; };
    "FactBasis": "current" | "catalog_snapshot";
    "FieldChangeResponse": { "actor_user_id": number; "actor_username": string; "after": components["schemas"]["TypedFieldValueResponse"]; "before": components["schemas"]["TypedFieldValueResponse"]; "data_revision": number; "id": number; "occurred_at": string; "operation": "set" | "restore_source" | "restore_parent" | "restore_previous"; "reason": string; "restored_field_change_id": number | null; "restored_parent_version_id": number | null; "restored_source_row_id": number | null; };
    "FieldContractResponse": { "ascii_only": boolean; "editable": boolean; "included_in_totals": boolean; "kind": "text" | "integer" | "decimal" | "utc_datetime"; "max_length": number | null; "name": string; "nullable": boolean; "precision": number | null; "required_on_add": boolean; "scale": number | null; };
    "FinalizePublishedMoveRequest": { "confirmation": components["schemas"]["PublicationConfirmationRequest"]; "expected_source_publication": components["schemas"]["PublicationPointerRequest"]; "expected_target_draft": components["schemas"]["DraftPointerRequest"]; "expected_target_publication": components["schemas"]["PublicationPointerRequest"]; "reason": string; "source_dataset_id": number; "target_dataset_id": number; "validation": components["schemas"]["ValidationExpectationRequest"]; };
    "ForceRebuildDraftRequest": { "batch_id": number; "expected_active_draft": components["schemas"]["VersionExpectationRequest"]; "expected_publication_version_id"?: number | null; "parse_baseline_id": number; "reason": string; "report_date": string; };
    "FromExportImportRequest": { "expected_catalog_publication_revision": number; "export_id": number; "operation_token": string; };
    "FullValidationResponse": { "completed_at": string; "data_digest": string; "data_revision": number; "id": number; "is_current": boolean; "issues": Array<components["schemas"]["ValidationIssueResponse"]>; "result": "passed" | "failed" | "error"; "ruleset_version": string; "started_at": string; "status": "succeeded" | "failed"; "summary": Record<string, unknown>; };
    "Grain": "day" | "week" | "month" | "quarter" | "year";
    "GrantResponse": { "activated_at": string | null; "allowed_store_ids"?: Array<number>; "created_at": string; "created_by": number; "display_name": string; "expires_at": string; "grant_id": string; "replaces_grant_id": string | null; "report_source_scope_id"?: number | null; "revoked_at": string | null; "site_id": number; "state": "pending" | "active" | "revoked" | "expired" | "account_disabled" | "account_changed"; "store_id"?: number | null; "user_id": number; "username": string; "version": number; };
    "HandoffCommand": { "expected_revision": number; "handoff_preview_hash"?: string; "operation_token": string; "options"?: components["schemas"]["Options"]; "preview_hash"?: string; "reason"?: string; "target"?: "inventory_review" | "order" | "shipment" | null; };
    "HeartbeatThresholdsResponse": { "heartbeat_seconds": 10; "offline_seconds": 60; "refresh_seconds": 15; "stale_seconds": 30; };
    "ImportBatchNoteResponse": { "author_user_id": number; "author_username": string; "body": string; "created_at": string; "import_batch_id": number; "note_id": number; "note_key": string; "revision_number": number; "target_type"?: "import_batch"; "visibility": "internal" | "viewer_visible"; };
    "ImportReasonRequest": { "expected_workflow_revision": number; "operation_token": string; "reason": string; };
    "ImportRevisionRequest": { "expected_workflow_revision": number; "operation_token": string; };
    "InspectionResponse": { "encoding": string | null; "issue_codes": Array<string>; "report_date": string | null; "report_type": "business_report" | "return_report" | null; "ruleset_version": string; "status": string; };
    "IssueReviewStateResponse": { "actor_user_id": number | null; "actor_username": string | null; "comment": string | null; "event_id": number | null; "event_type": "acknowledge" | "resolve" | "reopen" | null; "occurred_at": string | null; "state": "open" | "acknowledged" | "resolved"; };
    "JsonValue": unknown;
    "LatestNoteResponse": { "author_user_id": number; "author_username": string; "body": string; "created_at": string; "field_name": string | null; "note_id": number; "note_key": string; "review_revision": number; "revision_number": number; "row_id": number | null; "target_type": "version" | "row" | "field"; "visibility": "internal" | "viewer_visible"; };
    "LedgerReason": "blocking_issues" | "failed_import" | "file_integrity_error" | "draft" | "warnings" | "processing_import";
    "LineageType": "base" | "draft_predecessor" | "merge_target" | "merge_source" | "moved_source";
    "LinkConfirmation": { "evidence": string; "expected_catalog_version_id": string; "expected_revision": number; "independently_verified": true; "knowledge_base_id": string; "knowledge_color": string; "knowledge_revision": string; "knowledge_size": string; "observed_at": string; "parent_sku": string; "seller_sku": string; "sku_id": string; "state"?: "confirmed" | "revoked"; };
    "LinkEvidence": { "actor_user_id": string; "catalog_version_id": string; "evidence": string; "id": string; "knowledge_base_id": string; "knowledge_color": string; "knowledge_revision": string; "knowledge_size": string; "observed_at": string; "parent_sku": string; "recorded_at": string; "revision": number; "seller_sku": string; "sku_revision_id": string; "state": "confirmed" | "revoked"; };
    "LinkItem": { "confirmation": components["schemas"]["LinkEvidence"] | null; "internal_display_sku": string | null; "knowledge_current_revision_verified": false; "revision": number; "sku_id": string; "standard_color": string; "standard_size": string; "state": "unconfirmed" | "confirmed" | "revoked" | "sales_identity_changed" | "knowledge_base_mismatch" | "knowledge_revision_changed"; "style_id": string; };
    "LinkResponse": { "can_confirm": boolean; "catalog_version_id": string; "has_more": boolean; "items": Array<components["schemas"]["LinkItem"]>; "next_page": number | null; "notes": Array<string>; "page": number; "page_size": number; "report_source_scope_id": string; "schema_version": "clsen-sales-identity-links-v1"; "site_id": string; "snapshot": string; "total_items": number; };
    "ListingPreviewRequest": { "bindings": Record<string, number>; "expected_catalog_publication_revision": number; "expected_workflow_revision": number; "operation_token": string; "selections": Array<components["schemas"]["ListingSelection"]>; };
    "ListingSelection": { "color"?: string; "confirm_raw_parent"?: boolean; "include"?: boolean; "note"?: string; "record_type"?: "unknown" | "parent" | "variant"; "row_id": string; "selected_sku_id"?: number | null; "size"?: string; "style_code"?: string; "use_official"?: boolean; };
    "LocationChange": { "source_key": string; "type": "set_location"; "value": "WAREHOUSE_1" | "OUTSIDE_SCOPE" | "UNCONFIRMED"; };
    "LoginRequest": { "password": string; "username": string; };
    "LoginResponse": { "csrf_token": string; "expires_at": string; "user": components["schemas"]["CurrentUserResponse"]; };
    "MaintenanceStatusResponse": { "backups": Array<components["schemas"]["BackupSnapshotStatus"]>; "maintenance_active": boolean; "observed_at": string; "outbox": components["schemas"]["OutboxStatus"]; "queues": Array<components["schemas"]["QueueStatusResponse"]>; "restores": Array<components["schemas"]["RestoreVerificationStatus"]>; "worker": components["schemas"]["WorkerFleetStatusResponse"]; "write_lock": components["schemas"]["MaintenanceWriteLockStatus"]; };
    "MaintenanceWriteLockStatus": { "held": boolean; "observed_seconds": number; "owner_connection_id": number | null; "warning": boolean; };
    "MarkReadyRequest": { "confirmed_report_date": string; "confirmed_report_type": "business_report" | "return_report"; "confirmed_row_count": number; "confirmed_totals": Record<string, string>; "data_revision": number; "dataset_id": number; "pointed_at": string; "reason": string; "review_revision": number; "ruleset_version": string; "status": "draft" | "ready_for_publish"; "validation_data_digest": string; "validation_run_id": number; };
    "MaterializeBaselineRequest": { "batch_id": number; "expected_active_draft"?: components["schemas"]["VersionExpectationRequest"] | null; "expected_publication_version_id"?: number | null; "merge_decisions"?: Array<components["schemas"]["MergeDecisionRequest"]>; "parse_baseline_id": number; "reason": string; "report_date": string; "strategy": "merge" | "replace"; };
    "MergeConflictPreviewResponse": { "source_row_id": number; "source_row_ordinal": number; "source_values": Record<string, string | null>; "target_row_id": number; "target_row_ordinal": number; "target_values": Record<string, string | null>; };
    "MergeDecisionRequest": { "action": "keep_target" | "keep_source" | "keep_both"; "reason"?: string | null; "source_row_id": number; "target_row_id": number; };
    "MergePreviewResponse": { "conflicts": Array<components["schemas"]["MergeConflictPreviewResponse"]>; "report_type": "business_report" | "return_report"; "source_id": number; "source_kind": "parse_baseline" | "dataset_version"; "target_version_id": number; };
    "MetricComparison": { "change_ratio": string | null; "comparable": boolean; "limitations": Array<string>; "observed_difference": number | null; };
    "MetricEvaluability": { "conversion": components["schemas"]["MetricStatus"]; "returns": components["schemas"]["MetricStatus"]; "sales": components["schemas"]["MetricStatus"]; "sessions": components["schemas"]["MetricStatus"]; "units": components["schemas"]["MetricStatus"]; };
    "MetricName": "units" | "sales" | "returns" | "sessions" | "conversion";
    "MetricStatus": "evaluable" | "not_evaluable";
    "MetricTotals": { "conversion_denominator": number | null; "conversion_numerator": number | null; "returns": number | null; "sales": string | null; "sessions": number | null; "units": number | null; };
    "MetricValue": { "denominator": number | null; "expected_days": number; "is_partial": boolean; "null_reason": components["schemas"]["NullReason"] | null; "numerator": number | null; "observed_days": number; "source_completeness": components["schemas"]["SourceCompleteness"]; "value": number | string | null; "value_state": components["schemas"]["ValueState"]; };
    "MetricValues": { "conversion": components["schemas"]["MetricValue"]; "returns": components["schemas"]["MetricValue"]; "sales": components["schemas"]["MetricValue"]; "sessions": components["schemas"]["MetricValue"]; "units": components["schemas"]["MetricValue"]; };
    "MoveTargetRequest": components["schemas"]["EmptyMoveTargetRequest"] | components["schemas"]["PublishedMoveTargetRequest"] | components["schemas"]["ActiveDraftMoveTargetRequest"];
    "NullReason": "missing_report" | "undefined_denominator" | "no_observed_reports";
    "Options": { "aggregate_duplicates"?: boolean; "aggregation_reason"?: string; "columns"?: Record<string, number>; "context"?: Record<string, string>; "decisions"?: Record<string, Record<string, unknown>>; "end_row"?: number | null; "header_row"?: number | null; "profile_id"?: string | null; "profile_version"?: number | null; "sheet"?: string; "start_row"?: number | null; "zero_policy"?: "unknown" | "blank_slash_zero"; };
    "OutboxStatus": { "completed": number; "failed": number; "oldest_pending_at": string | null; "pending": number; "processing": number; };
    "OverallLedgerStatus": "complete" | "partial" | "review" | "blocked" | "empty" | "future";
    "OwnershipConfirm": { "catalog_publication_revision": number; "expected_revision": number; "operation_token": string; "reason": string; "sku_ids"?: Array<number> | null; "store_id"?: number | null; };
    "OwnershipTarget": { "sku_ids"?: Array<number> | null; "store_id"?: number | null; };
    "PackingDraftLine": { "actual_units": string; "order_reference_note"?: string; "review_note"?: string; "source_row": number; };
    "ParentRestoreOptionResponse": { "parent_version_id": number; "value": components["schemas"]["TypedFieldValueResponse"]; };
    "ParseProductionSource": { "content": string; "format": "csv" | "tsv" | "xlsx"; "product_attribution"?: "store" | "unassigned"; "source_name": string; };
    "PeriodComparison": { "alignment": "full_calendar_periods" | "same_elapsed_days" | "custom_equal_days"; "baseline_period_id": string; "current_period_id": string; "equal_days": boolean; "returns": components["schemas"]["MetricComparison"]; "units": components["schemas"]["MetricComparison"]; };
    "PeriodCoverage": { "expected_days": number; "missing_dates": Array<string>; "published_days": number; };
    "PreflightRequest": { "batch_ids": Array<number>; };
    "PreviewCommand": { "changes": Array<components["schemas"]["LocationChange"] | components["schemas"]["DateChange"] | components["schemas"]["CutoffChange"] | components["schemas"]["SizeChange"] | components["schemas"]["TotalChange"] | components["schemas"]["ProductChange"] | components["schemas"]["RestoreChange"]>; "expected_revision": number; "reason": string; "source_identity": string; };
    "ProductCardResponse": { "latest_published_date": string | null; "name_status": components["schemas"]["ProductNameStatus"]; "product_name": string | null; "publications": Array<components["schemas"]["PublicationReference"]>; "range": components["schemas"]["DateRange"]; "site_config_versions": Array<components["schemas"]["SiteConfigurationReference"]>; "style_code": string; "summary": components["schemas"]["ProductCardSummary"]; "trend": Array<components["schemas"]["ProductTrendPoint"]>; "variants": Array<components["schemas"]["ProductVariant"]>; };
    "ProductCardSummary": { "conversion_rate": string | null; "published_days": number; "return_quantity": number; "sales": string; "sessions": number; "units_ordered": number; };
    "ProductChange": { "size": "XS" | "S" | "M" | "L" | "XL" | "XXL" | "3XL"; "source_key": string; "type": "set_product"; "value": components["schemas"]["ProductReference"] | null; };
    "ProductDashboard": { "publications": Array<components["schemas"]["PublicationReference"]>; "range": components["schemas"]["DateRange"]; "rows": Array<components["schemas"]["ProductMetric"]>; "site_config_versions": Array<components["schemas"]["SiteConfigurationReference"]>; };
    "ProductLedgerResponse": { "direction": components["schemas"]["SortDirection"]; "page": number; "page_size": number; "publications": Array<components["schemas"]["PublicationReference"]>; "range": components["schemas"]["DateRange"]; "rows": Array<components["schemas"]["ProductLedgerRow"]>; "site_config_versions": Array<components["schemas"]["SiteConfigurationReference"]>; "sort": components["schemas"]["ProductLedgerSort"]; "total_rows": number; };
    "ProductLedgerRow": { "color_count": number; "conversion_rate": string | null; "latest_published_date": string | null; "name_status": components["schemas"]["ProductNameStatus"]; "product_name": string | null; "published_days": number; "return_quantity": number; "row_kind": components["schemas"]["ProductRowKind"]; "sales": string; "sessions": number; "size_count": number; "style_code": string | null; "unclassified_sku": string | null; "units_ordered": number; "variant_count": number; };
    "ProductLedgerSort": "sales" | "units_ordered" | "sessions" | "conversion_rate" | "return_quantity" | "published_days" | "latest_published_date" | "style_code" | "product_name";
    "ProductMetric": { "asin": string | null; "conversion_rate": string | null; "sales": string; "sessions": number; "sku": string | null; "units_ordered": number; };
    "ProductNameStatus": "available" | "multiple" | "missing";
    "ProductReference": { "catalog_publication_revision": string; "catalog_version_id": string; "sku_id": string; };
    "ProductRowKind": "product" | "unclassified";
    "ProductTrendPoint": { "conversion_rate": string | null; "report_date": string; "return_quantity": number; "sales": string; "sessions": number; "units_ordered": number; };
    "ProductVariant": { "asins": Array<string>; "color": string; "fnskus": Array<string>; "product_name": string | null; "seller_sku": string; "size": string; };
    "ProductionCorrectionInput": { "effective_date": string; "intent"?: "CORRECTION" | "WITHDRAW_MISREPORT"; "operation_token"?: string | null; "orders": Array<components["schemas"]["ProductionCorrectionOrder"]>; "reason": string; };
    "ProductionCorrectionLine": { "order_line_id": string; "produced_units"?: string | null; "reason"?: string | null; "sku_id": string; "withdraw_units"?: string | null; };
    "ProductionCorrectionOrder": { "expected_revision": string; "lines": Array<components["schemas"]["ProductionCorrectionLine"]>; "order_id": string; "preview_hash"?: string | null; };
    "ProductionSource": { "channel_evidence"?: string | null; "product_attribution"?: "store" | "unassigned"; "report_source_scope_id"?: number | null; "rows": Array<components["schemas"]["ProductionSourceRow"]>; "source_name": string; };
    "ProductionSourceRow": { "color": string; "formal_sku"?: string | null; "selected_sku_id"?: number | null; "size": string; "source_location"?: string | null; "style_code": string; };
    "ProfileRequest": { "batch_id": string; "expected_version"?: number | null; "name": string; "shared"?: boolean; };
    "PublicationCommandResponse": { "command_id": number; "command_type": "publish" | "rollback" | "move" | "reverse_move"; "completed_at": string; "operation_token": string; "transitions": Array<components["schemas"]["PublicationTransitionResponse"]>; };
    "PublicationConfirmationRequest": { "confirmed_report_date": string; "report_type": "business_report" | "return_report"; "row_count": number; "totals"?: Array<components["schemas"]["ConfirmationTotalRequest"]>; };
    "PublicationDay": { "dataset_id": string | null; "pointer_revision": number | null; "published_version_id": string | null; "report_date": string; "report_status": components["schemas"]["ReportStatus"]; "report_type": components["schemas"]["ReportType"]; "snapshot_member_id": string | null; };
    "PublicationPointerRequest": { "published_at"?: string | null; "version_id"?: number | null; };
    "PublicationPointerResponse": { "published_at": string | null; "version_id": number | null; };
    "PublicationPointerSnapshotResponse": { "published_at": string | null; "version_id": number | null; };
    "PublicationReference": { "dataset_id": number; "published_at": string; "report_date": string; "report_type": "business_report" | "return_report"; "site_id": number; "version_id": number; };
    "PublicationRefs": { "members": Array<components["schemas"]["PublicationDay"]>; "members_digest": string; "members_digest_version": "publication_refs_jcs_v1"; "mode": components["schemas"]["FactBasis"]; "snapshot_id": string | null; };
    "PublicationTransitionResponse": { "dataset_id": number; "event_id": number; "event_type": "published" | "replaced" | "rolled_back" | "moved_out" | "moved_in" | "move_reversed"; "next_version_id": number | null; "peer_dataset_id": number | null; "previous_version_id": number | null; "sequence_number": number; };
    "PublishRequest": { "confirmation": components["schemas"]["PublicationConfirmationRequest"]; "expected_draft": components["schemas"]["DraftPointerRequest"]; "expected_publication": components["schemas"]["PublicationPointerRequest"]; "reason": string; "validation": components["schemas"]["ValidationExpectationRequest"]; };
    "PublishedDateSummary": { "matching_row_count": number; "metric_scope"?: "full_day"; "publication": components["schemas"]["PublicationReference"]; "published_at": string; "report_date": string; "return_quantity": number | null; "sales": string | null; "sessions": number | null; "total_row_count": number; "units_ordered": number | null; "version_id": number; "version_no": number; };
    "PublishedDetailCell": { "column_id": string; "value": string | number | null; };
    "PublishedDetailColumn": { "column_id": string; "display_order": number; "is_key": boolean; "participates_in_statistics": boolean; "source_header": string; "standard_field_name": string | null; "value_kind": "text" | "integer" | "decimal" | "utc_datetime"; };
    "PublishedDetailPagination": { "page": number; "page_size": number; "total_items": number; "total_pages": number; };
    "PublishedDetailPermissions": { "can_export": boolean; };
    "PublishedDetailRange": { "from_date": string; "to_date": string; };
    "PublishedDetailRow": { "cells": Array<components["schemas"]["PublishedDetailCell"]>; "published_at": string; "report_date": string; "row_ordinal": number; "version_id": number; "version_no": number; };
    "PublishedMoveContextResponse": { "revision_operation_token": string; "source_dataset_id": number; "source_publication": components["schemas"]["PublicationPointerResponse"]; "source_report_date": string; "target_publication": components["schemas"]["PublicationPointerResponse"]; };
    "PublishedMoveTargetRequest": { "dataset_id": number; "publication": components["schemas"]["PublicationPointerRequest"]; "strategy": "merge" | "replace"; "target_kind": "published"; };
    "PublishedRangeResponse": { "from_date": string | null; "to_date": string | null; };
    "PublishedReassignmentTargetRequest": { "expected_dataset_id": number; "expected_publication_version_id": number; "strategy": "merge" | "replace"; "target_kind": "published"; };
    "PublishedRowsResponse": { "columns": Array<components["schemas"]["PublishedDetailColumn"]>; "pagination": components["schemas"]["PublishedDetailPagination"]; "permissions": components["schemas"]["PublishedDetailPermissions"]; "publications": Array<components["schemas"]["PublicationReference"]>; "range": components["schemas"]["PublishedDetailRange"]; "rows": Array<components["schemas"]["PublishedDetailRow"]>; "scope_token": string; };
    "PublishedSummaryResponse": { "pagination": components["schemas"]["PublishedDetailPagination"]; "permissions": components["schemas"]["PublishedDetailPermissions"]; "publications": Array<components["schemas"]["PublicationReference"]>; "range": components["schemas"]["PublishedDetailRange"]; "scope_token": string; "summaries": Array<components["schemas"]["PublishedDateSummary"]>; };
    "QuantityMetrics": { "conversion": components["schemas"]["MetricValue"]; "returns": components["schemas"]["MetricValue"]; "sessions": components["schemas"]["MetricValue"]; "units": components["schemas"]["MetricValue"]; };
    "QuantityRanking": { "cutoff_tie_count": number; "direction": "asc" | "desc"; "entries": Array<components["schemas"]["RankingEntry"]>; "excluded_count": number; "has_more": boolean; "includes_zero"?: true; "metric": "units" | "returns"; "population"?: "catalog_members_with_approved_mapping"; "total_eligible": number; };
    "QueueCapabilitiesResponse": { "actionable": boolean; "in_flight": boolean; "retry_wait": boolean; "stale": boolean; "stuck": boolean; };
    "QueueStatusResponse": { "actionable": number | null; "capabilities": components["schemas"]["QueueCapabilitiesResponse"]; "consecutive_failures": number | null; "consumer_health": "healthy" | "failing" | "unknown" | "not_observed"; "failed": number | null; "failure_code": string | null; "in_flight": number | null; "last_failed_at": string | null; "last_succeeded_at": string | null; "native_status_counts": Record<string, number> | null; "next_retry_at": string | null; "oldest_work_at": string | null; "query_health": "healthy" | "unknown"; "queue_name": "return_dedup" | "publication_outbox" | "catalog_export" | "catalog_import"; "retry_wait": number | null; "stale": number | null; "stuck": number | null; "unresolved_building": number | null; };
    "RankingEntry": { "entity_id": string; "rank": number; };
    "RawFilePreviewResponse": { "encoding": "utf-8-sig" | "utf-8" | "windows-1252"; "headers": Array<string>; "row_count": number; "rows": Array<Array<string>>; "truncated": boolean; };
    "ReassignDraftDateRequest": { "merge_decisions"?: Array<components["schemas"]["MergeDecisionRequest"]>; "reason": string; "source_dataset_id": number; "source_draft": components["schemas"]["VersionExpectationRequest"]; "target": components["schemas"]["ReassignmentTargetRequest"]; "target_report_date": string; };
    "ReassignmentTargetRequest": components["schemas"]["EmptyReassignmentTargetRequest"] | components["schemas"]["PublishedReassignmentTargetRequest"] | components["schemas"]["ActiveDraftReassignmentTargetRequest"];
    "RebaseImportRequest": { "expected_catalog_publication_revision": number; "expected_workflow_revision": number; "operation_token": string; "replacement_export_id": number; };
    "RebaseProductionSource": { "expected_catalog_publication_revision": number; "expected_workflow_revision": number; "operation_token": string; "target_store_id"?: number | null; };
    "RenameCatalogScopeRequest": { "display_name": string; "expected_revision": number; "operation_token": string; "reason": string; "scope_id": number; };
    "ReportCalendarDay": { "business_published": boolean; "date": string; "quality": components["schemas"]["ReportQuality"]; "return_published": boolean; "values": components["schemas"]["ReportValues"]; };
    "ReportCycle": components["schemas"]["CalendarCycle"] | "custom";
    "ReportEntity": { "comparison": components["schemas"]["PeriodComparison"] | null; "comparisons"?: Array<components["schemas"]["PeriodComparison"]>; "entity_id": string; "label": string; "mapped_sku_count": number; "periods": Record<string, components["schemas"]["ReportFacts"]>; "return_sales_ratio"?: components["schemas"]["ReportReturnSalesRatio"] | null; "selected_sku_count": number; "sku_id": string | null; "standard_color": string | null; "standard_size": string | null; "status": string; "style_code": string; "style_id": string; };
    "ReportFacts": { "quality": components["schemas"]["ReportQuality"]; "return_reasons": Array<components["schemas"]["ReturnReason"]>; "values": components["schemas"]["ReportValues"]; };
    "ReportLedgerStatus": "published" | "draft" | "processing" | "failed" | "blocked" | "missing" | "future";
    "ReportMetricQuality": { "expected_days": number; "is_partial": boolean; "null_reason": components["schemas"]["NullReason"] | "identity_unmapped" | null; "observed_days": number; "source_completeness": components["schemas"]["SourceCompleteness"]; "value_state": components["schemas"]["ValueState"] | "identity_unmapped"; };
    "ReportObservation": { "report_date": string; "report_type": "business_report" | "return_report"; "sku_id": string; "source_key_id": string; "values": Record<string, string | number | null>; "version_id": string; };
    "ReportPeriod": { "coverage": Record<string, components["schemas"]["PeriodCoverage"]>; "facts": components["schemas"]["ReportFacts"]; "window": components["schemas"]["ReportWindow"]; };
    "ReportProvenance": { "catalog_version": number; "catalog_version_id": string; "consistent_as_of": string; "fact_basis"?: "current"; "latest_business_report_date": string | null; "latest_return_report_date": string | null; "publication_member_count": number; "publication_members_digest": string; "published_member_count": number; "return_dedup_snapshot_id": string; "site_config_version_id": string; };
    "ReportQuality": { "returns": components["schemas"]["ReportMetricQuality"]; "units": components["schemas"]["ReportMetricQuality"]; };
    "ReportQualityItem": { "entity_id"?: string | null; "key": string; "kind": "missing" | "unmapped" | "excluded"; "label": string; "reasons": Array<string>; "report_date"?: string | null; "report_type"?: "business_report" | "return_report" | null; "sku_id"?: string | null; "standard_color"?: string | null; "standard_size"?: string | null; "style_id"?: string | null; };
    "ReportRankingItem": { "entity_id": string; "is_partial": boolean; "quantity": number; "return_reasons": Array<components["schemas"]["ReturnReason"]>; "return_sales_ratio"?: components["schemas"]["ReportReturnSalesRatio"] | null; "sku_id": string | null; "standard_color": string | null; "standard_size": string | null; "style_code": string; "style_id": string; "total_returns": number | null; };
    "ReportReasonRanking": { "code": string | null; "label": string; "ranking": components["schemas"]["QuantityRanking"]; };
    "ReportReturnSalesRatio": { "is_partial": boolean; "null_reason": "quantity_missing" | "zero_sales" | null; "returns": number | null; "units": number | null; "value": string | null; };
    "ReportSelection": { "action": "map" | "create" | "exclude"; "color"?: string; "expected_catalog_publication_revision": number; "expected_workflow_revision"?: number | null; "reason": string; "replace_import_id"?: number | null; "scope_id": number; "selected_sku_id"?: number | null; "size"?: string; "source_key": string; "style_code"?: string; "version_ids": Array<number>; };
    "ReportSource": { "scope_id": number; "source_key": string; "version_ids": Array<number>; };
    "ReportStatus": "published" | "missing";
    "ReportType": "business_report" | "return_report";
    "ReportValues": { "returns": number | null; "units": number | null; };
    "ReportWindow": { "calendar_to_date": string; "from_date": string; "is_full_calendar_period": boolean; "is_open": boolean; "label": string; "period_id": string; "to_date": string; };
    "RestoreCatalogVersionRequest": { "expected_catalog_publication_revision": number; "operation_token": string; "reason": string; };
    "RestoreChange": { "field": "location" | "stocktaken_on" | "cutoff_note" | "reviewed_total" | "XS" | "S" | "M" | "L" | "XL" | "XXL" | "3XL"; "source_key"?: string | null; "type": "restore_source_field"; };
    "RestoreFieldRequest": { "data_revision": number; "dataset_id": number; "field_change_id"?: number | null; "parent_version_id"?: number | null; "parsed_source_row_id"?: number | null; "pointed_at": string; "reason": string; "review_revision": number; "row_id": number; "source_batch_id"?: number | null; "source_kind": "previous" | "parent" | "source"; "status": "draft" | "ready_for_publish"; };
    "RestoreVerificationStatus": { "backup_uuid": string; "completed_at": string | null; "failure_code": string | null; "id": number; "started_at": string; "status": "running" | "succeeded" | "failed"; "target_database_name": string; "verification_uuid": string; };
    "ResumeCatalogExportRequest": { "expected_job_revision": number; "operation_token": string; };
    "ResumeImportRequest": { "expected_parse_attempt_revision": number; "expected_workflow_revision": number; "operation_token": string; };
    "ReturnBasis": "event_date" | "report_date";
    "ReturnBreakdown": { "asin": string | null; "bucket_date": string; "disposition": string | null; "quantity": number; "reason": string | null; "reporting_timezone": string; "site_config_version_id": number; "sku": string | null; };
    "ReturnCommentsQuery": { "dimension"?: "style" | "sku"; "expected_snapshot"?: string | null; "filter_reason"?: boolean; "from_date": string; "include_inactive"?: boolean; "offset"?: number; "page"?: number; "page_size"?: number; "read_reference"?: string | null; "reason_code"?: string | null; "return_basis"?: "event_date" | "report_date"; "sku_ids"?: Array<string>; "source_key_id"?: string | null; "style_ids"?: Array<string>; "text_offset"?: number; "to_date": string; "view"?: "summary" | "previews" | "detail"; };
    "ReturnCommentsResponse": { "budget_exhausted"?: boolean; "can_read_text": boolean; "groups"?: Array<components["schemas"]["CommentGroup"]>; "groups_truncated"?: boolean; "has_more"?: boolean; "is_sample"?: boolean; "items"?: Array<components["schemas"]["CommentItem"]>; "limitations": Array<string>; "missing_return_dates": Array<string>; "next_offset"?: number | null; "next_page"?: number | null; "platform_identity_state": string; "query": components["schemas"]["ReturnCommentsQuery"]; "read_reference"?: string | null; "report_source_scope_id": string; "schema_version"?: "clsen-return-comments-v1"; "site_code": string; "site_id": string; "snapshot": string; "source_versions": Record<string, string>; "summary"?: components["schemas"]["CommentCounts"] | null; "text_processing"?: "pattern_filtered_not_verified"; "unmapped_sku_count": number; };
    "ReturnDashboard": { "basis": "report_date" | "event_date"; "publications": Array<components["schemas"]["PublicationReference"]>; "range": components["schemas"]["DateRange"]; "rows": Array<components["schemas"]["ReturnBreakdown"]>; "site_config_versions": Array<components["schemas"]["SiteConfigurationReference"]>; };
    "ReturnDedupDecisionRequest": { "canonical_member_id"?: number | null; "decision": "confirmed_distinct" | "duplicate_of"; "expected_dedup_publication_revision": number; "expected_group_revision": number; "operation_token": string; "reason": string; };
    "ReturnDedupDecisionResponse": { "canonical_member_id": number | null; "decision": "confirmed_distinct" | "duplicate_of"; "dedup_publication_revision": number; "group_id": string; "group_revision": number; "snapshot_id": number; };
    "ReturnDedupGroupMemberResponse": { "dataset_id": number; "published_version_id": number; "report_date": string; "source_key_id": number; "source_ref": components["schemas"]["app__catalog__source_refs__SafeSourceRef"]; };
    "ReturnDedupGroupPageResponse": { "dedup_publication_revision": number; "groups": Array<components["schemas"]["ReturnDedupGroupResponse"]>; "page": number; "page_size": number; "snapshot_id": number; "total_items": number; };
    "ReturnDedupGroupResponse": { "canonical_member_id": number | null; "decision": "unresolved" | "confirmed_distinct" | "duplicate_of"; "group_id": string; "group_revision": number; "member_count": number; "members": Array<components["schemas"]["ReturnDedupGroupMemberResponse"]>; };
    "ReturnDedupRetryRequest": { "expected_job_revision": number; "operation_token": string; "proposed_set_digest": string; };
    "ReturnDedupStagingRequest": { "dataset_id": number; "expected_dedup_publication_revision": number; "expected_publication_revision": number; "operation_token": string; "proposed_version_id": number; };
    "ReturnDedupStagingResponse": { "command_url": string; "failure_reason": string | null; "job_id": number; "job_revision": number; "next_job_revision": number; "proposed_set_digest": string; "result_snapshot_id": number | null; "retry_allowed": boolean; "status": "building" | "ready" | "failed" | "superseded"; "status_url": string; };
    "ReturnInitializationPreview": { "coverage_from": string; "coverage_to": string; "dataset_id": number; "existing_job_id"?: number | null; "expected_dedup_publication_revision": number; "expected_publication_revision": number; "expected_set_digest": string; "initialization_revision": number; "proposed_version_id": number; "published_return_reports": number; };
    "ReturnInitializationRequest": { "dataset_id": number; "expected_dedup_publication_revision": number; "expected_publication_revision": number; "expected_set_digest": string; "initialization_revision": number; "operation_token": string; "proposed_version_id": number; };
    "ReturnReason": { "code": string | null; "label": string; "label_status": "mapped" | "unknown_code" | "missing"; "quantity": number; "share_of_observed_returns": string | null; };
    "ReturnToDraftRequest": { "data_revision": number; "dataset_id": number; "pointed_at": string; "reason": string; "review_revision": number; "status": "draft" | "ready_for_publish"; };
    "ReviewIssueRequest": { "action": "acknowledge" | "resolve" | "reopen"; "comment"?: string | null; "data_revision": number; "dataset_id": number; "issue_requires_note": boolean; "issue_severity": "warning" | "blocking"; "pointed_at": string; "review_revision": number; "status": "draft" | "ready_for_publish"; "validation_run_id": number; };
    "ReviewRowResponse": { "base_row_id": number | null; "cells": Array<components["schemas"]["CellComparisonResponse"]>; "history": Array<components["schemas"]["RowChangeResponse"]>; "logical_row_id": string; "notes": Array<components["schemas"]["LatestNoteResponse"]>; "original_parsed_source_row_id": number | null; "row_id": number; "row_ordinal": number; "row_state": "active" | "excluded" | "deleted"; };
    "ReviewWorkspaceResponse": { "fields": Array<components["schemas"]["FieldContractResponse"]>; "head": components["schemas"]["DraftWorkspaceHeadResponse"]; "latest_full_validation": components["schemas"]["FullValidationResponse"] | null; "pagination": components["schemas"]["WorkspacePaginationResponse"]; "publication_mode": "ordinary" | "published_move"; "published_move": components["schemas"]["PublishedMoveContextResponse"] | null; "report_date": string; "report_type": components["schemas"]["ReportType"]; "rows": Array<components["schemas"]["ReviewRowResponse"]>; "ruleset_version": string; "source_batches": Array<components["schemas"]["SourceBatchResponse"]>; "version_notes": Array<components["schemas"]["LatestNoteResponse"]>; };
    "ReviseImportBatchNoteRequest": { "body": string; "expected_note_id": number; "expected_revision_number": number; "visibility"?: "internal"; };
    "ReviseNoteRequest": { "body": string; "expected_note_id": number; "expected_review_revision": number; "expected_revision_number": number; "field_name"?: string | null; "row_id"?: number | null; "target_type"?: "version" | "row" | "field"; "visibility"?: "internal" | "viewer_visible"; };
    "RevisionRequest": { "expected_revision": number; };
    "RoleResponse": { "code": string; "description": string; };
    "RollbackRequest": { "expected_publication": components["schemas"]["PublicationPointerRequest"]; "reason": string; "target_version_id": number; };
    "RowChangeResponse": { "actor_user_id": number; "actor_username": string; "after": Record<string, unknown>; "before": Record<string, unknown>; "data_revision": number; "id": number; "occurred_at": string; "operation": "add" | "exclude" | "restore" | "delete"; "reason": string; "source_batch_id": number | null; };
    "RunValidationRequest": { "data_revision": number; "dataset_id": number; "ruleset_version": string; };
    "SalesAnalysisResponse": { "dimension"?: components["schemas"]["AnalysisDimension"]; "grain": components["schemas"]["Grain"]; "has_more": boolean; "identity_link_status"?: "requires_cross_system_confirmation"; "next_page": number | null; "observations": Array<components["schemas"]["ReportObservation"]>; "page": number; "page_size": number; "periods": Array<components["schemas"]["AnalysisPeriod"]>; "permissions": components["schemas"]["AnalyticsPermissions"]; "platform_identity_review": Record<string, unknown> | null; "provenance": components["schemas"]["AnalyticsProvenance"]; "reason_quantity_total": number; "report_source_scope_id": string; "return_reasons": Array<components["schemas"]["ReturnReason"]>; "schema_version"?: "clsen-sales-analysis-v1"; "selected_sku_id": string | null; "site_code": string; "site_id": string; "snapshot": string; "source_report_coverage": components["schemas"]["SourceReportCoverage"]; "style": components["schemas"]["StyleIdentity"]; "summary": components["schemas"]["AnalysisPeriod"]; "unresolved_return_rows": number; "variants": Array<components["schemas"]["AnalysisVariant"]>; "warnings": Array<string>; "week_starts_on"?: "Monday"; };
    "SalesAvailabilityResponse": { "days": Array<components["schemas"]["AvailabilityDay"]>; "from_date": string; "has_more": boolean; "next_page": number | null; "notes": Array<string>; "page": number; "page_size": number; "queried_at": string; "readiness": components["schemas"]["AvailabilityReadiness"]; "report_source_scope_id": string | null; "reporting_timezone": string; "schema_version": "clsen-sales-availability-v1"; "site_code": string; "site_id": string; "snapshot": string; "source_availability": Record<string, components["schemas"]["SourceAvailability"]>; "source_scope_state": "confirmed" | "missing" | "ambiguous"; "supported_cycles": Array<components["schemas"]["CalendarCycle"]>; "to_date": string; "total_days": number; };
    "SalesRecordsResponse": { "has_more": boolean; "next_page": number | null; "observations": Array<components["schemas"]["SalesSourceRecord"]>; "page": number; "page_size": number; "platform_identity_state": string; "provenance": components["schemas"]["AnalyticsProvenance"]; "report_source_scope_id": string; "report_type": "business_report" | "return_report"; "schema_version"?: "clsen-sales-records-v1"; "site_code": string; "site_id": string; "sku_ids": Array<string>; "snapshot": string; "source_report_coverage": components["schemas"]["SourceReportCoverage"]; "style_ids": Array<string>; "unmapped_sku_count": number; };
    "SalesReportBriefResponse": { "as_of": string; "breakdown_period_ids"?: Array<string>; "comparisons": Array<components["schemas"]["PeriodComparison"]>; "current_period_id": string; "entities": Array<components["schemas"]["ReportEntity"]>; "entity_scope": "none" | "selection" | "ranking_members"; "periods": Array<components["schemas"]["BriefPeriod"]>; "provenance": components["schemas"]["ReportProvenance"]; "query": components["schemas"]["SalesReportQuery"]; "rankings": Record<string, components["schemas"]["QuantityRanking"]>; "reason_rankings"?: Array<components["schemas"]["ReportReasonRanking"]> | null; "reasons": Record<string, Array<components["schemas"]["ReturnReason"]>>; "report_source_scope_id": string; "reporting_timezone": string; "return_sales_ratio"?: components["schemas"]["ReportReturnSalesRatio"] | null; "returned_entity_count": number; "schema_version"?: "clsen-sales-brief-v1"; "selected_entity_count": number; "site_code": string; "site_id": string; "site_quality": Record<string, number | string>; "snapshot": string; "source_reference": string; "trend_period_ids": Array<string>; "warnings": Array<string>; };
    "SalesReportCalendarResponse": { "as_of": string; "days": Array<components["schemas"]["ReportCalendarDay"]>; "provenance": components["schemas"]["ReportProvenance"]; "report_source_scope_id": string; "reporting_timezone": string; "schema_version"?: "clsen-sales-calendar-v1"; "site_id": string; "snapshot": string; "source_reference": string; "window": components["schemas"]["ReportWindow"]; };
    "SalesReportQualityResponse": { "counts": Record<string, number>; "has_more": boolean; "items": Array<components["schemas"]["ReportQualityItem"]>; "next_page": number | null; "notes": Array<string>; "page": number; "page_size": number; "provenance": components["schemas"]["ReportProvenance"]; "query": components["schemas"]["SalesReportQuery"]; "report_source_scope_id": string; "return_event_completeness": components["schemas"]["SourceCompleteness"]; "schema_version"?: "clsen-sales-report-quality-v1"; "selected_entity_count": number; "site_id": string; "site_quality": Record<string, number | string>; "snapshot": string; "source_reference": string; "total_items": number; "window": components["schemas"]["ReportWindow"]; };
    "SalesReportQuery": { "anchor_date": string; "as_of"?: string | null; "breakdown"?: "day" | "week" | "month" | "quarter" | null; "comparison"?: "previous" | "year_over_year" | "none"; "comparison_dates"?: Array<string> | null; "comparison_modes"?: Array<"previous" | "year_over_year"> | null; "cycle"?: components["schemas"]["ReportCycle"]; "dimension"?: "style" | "sku"; "entity_periods"?: "all" | "comparison"; "entity_trend"?: boolean; "expected_snapshot"?: string | null; "expected_source"?: string | null; "from_date"?: string | null; "include_inactive"?: boolean; "include_reason_rankings"?: boolean; "include_return_sales_ratio"?: boolean; "page"?: number; "page_size"?: number; "quality_filter"?: "all" | "missing" | "unmapped" | "excluded" | null; "ranking_by"?: "returns" | "reason" | "units"; "ranking_limit"?: number; "reason_code"?: string | null; "return_basis"?: "event_date" | "report_date"; "sections"?: Array<"summary" | "comparisons" | "trend" | "rankings" | "reasons" | "entities">; "sku_ids"?: Array<components["schemas"]["StableId"]> | null; "style_ids"?: Array<components["schemas"]["StableId"]> | null; "to_date"?: string | null; "trend_basis"?: "calendar" | "same_elapsed"; "trend_periods"?: number; "view"?: "report" | "entities" | "sources" | "calendar" | "brief" | "quality" | "ranking"; };
    "SalesReportRankingResponse": { "excluded_count": number; "has_more": boolean; "items": Array<components["schemas"]["ReportRankingItem"]>; "next_page": number | null; "page": number; "page_size": number; "ranking_by": "returns" | "reason" | "units"; "reason_code": string | null; "report_source_scope_id": string; "schema_version"?: "clsen-sales-report-ranking-v1"; "site_id": string; "snapshot": string; "source_reference": string; "total_items": number; "window": components["schemas"]["ReportWindow"]; };
    "SalesReportResponse": { "as_of": string; "baseline_period_id": string | null; "breakdown_period_ids"?: Array<string>; "comparison": components["schemas"]["PeriodComparison"] | null; "comparisons"?: Array<components["schemas"]["PeriodComparison"]>; "current_period_id": string; "entities": Array<components["schemas"]["ReportEntity"]>; "periods": Array<components["schemas"]["ReportPeriod"]>; "platform_identity_review": Record<string, unknown> | null; "provenance": components["schemas"]["ReportProvenance"]; "query": components["schemas"]["SalesReportQuery"]; "rankings": Record<string, components["schemas"]["QuantityRanking"]>; "reason_rankings"?: Array<components["schemas"]["ReportReasonRanking"]> | null; "report_source_scope_id": string; "reporting_timezone": string; "return_sales_ratio"?: components["schemas"]["ReportReturnSalesRatio"] | null; "schema_version"?: "clsen-sales-report-v1"; "selected_entity_count": number; "site_code": string; "site_id": string; "site_quality": Record<string, number | string>; "snapshot": string; "source_reference"?: string | null; "trend_period_ids": Array<string>; "warnings": Array<string>; };
    "SalesReportSourcesResponse": { "has_more": boolean; "items": Array<components["schemas"]["PublicationDay"]>; "next_page": number | null; "page": number; "page_size": number; "provenance": components["schemas"]["ReportProvenance"]; "report_source_scope_id": string; "schema_version"?: "clsen-sales-report-sources-v1"; "site_id": string; "snapshot": string; "source_reference": string; "total_items": number; };
    "SalesSourceRecord": { "reason_label"?: string | null; "report_date": string; "report_type": "business_report" | "return_report"; "sku_id": string; "source_key_id": string; "standard_color": string; "standard_size": string; "style_code": string; "style_id": string; "values": Record<string, string | number | null>; "version_id": string; };
    "SaveCommand": { "changes": Array<components["schemas"]["LocationChange"] | components["schemas"]["DateChange"] | components["schemas"]["CutoffChange"] | components["schemas"]["SizeChange"] | components["schemas"]["TotalChange"] | components["schemas"]["ProductChange"] | components["schemas"]["RestoreChange"]>; "expected_revision": number; "preview_hash": string; "reason": string; "source_identity": string; };
    "SavePackingDraft": { "business_date"?: string; "business_number"?: string; "lines": Array<components["schemas"]["PackingDraftLine"]>; "notes"?: string; "revision": number; "source_digest": string; };
    "SaveReportSelection": { "action": "map" | "create" | "exclude"; "color"?: string; "expected_catalog_publication_revision": number; "expected_workflow_revision"?: number | null; "operation_token": string; "preview_digest": string; "reason": string; "replace_import_id"?: number | null; "scope_id": number; "selected_sku_id"?: number | null; "size"?: string; "source_key": string; "style_code"?: string; "version_ids": Array<number>; };
    "SaveSourceDraft": { "business_date": string; "business_number"?: string; "lines": Array<components["schemas"]["SourceDraftLine"]>; "notes"?: string; "revision": number; "source_digest": string; };
    "SecretGrantResponse": { "access_token"?: string | null; "grant": components["schemas"]["GrantResponse"]; };
    "SeriesDimension": "total" | "color" | "size" | "sku";
    "SetFieldRequest": { "data_revision": number; "dataset_id": number; "field_name": string; "pointed_at": string; "reason": string; "review_revision": number; "row_id": number; "status": "draft" | "ready_for_publish"; "value": components["schemas"]["TypedFieldValueRequest"]; };
    "SetWorkbenchCellRequest": { "expected_cell_revision": number; "head": components["schemas"]["WorkbenchExpectedHeadRequest"]; "reason": string; "value": components["schemas"]["WorkbenchCellValueRequest"]; };
    "SetupAssignment": { "sku_id": number; "store_id"?: number | null; };
    "SetupRequest": { "assignments"?: Array<components["schemas"]["SetupAssignment"]>; };
    "SiteConfigVersionResponse": { "change_reason": string | null; "created_at": string; "created_by_user_id": number | null; "currency_code": string; "effective_at": string; "id": number; "is_current": boolean; "reporting_timezone": string; "site_code": string; "site_display_name": string; "site_id": number; "source_timezone": string; "version_number": number; };
    "SiteConfigurationReference": { "currency_code": string; "reporting_timezone": string; "site_code": string; "site_config_version_id": number; "site_id": number; "source_timezone": string; };
    "SiteContextResponse": { "currency_code": string; "display_name": string; "reporting_timezone": string; "site_code": string; "site_config_version_id": number; "site_id": number; "source_timezone": string; };
    "SiteCoverage": { "business": components["schemas"]["CoverageBlock"]; "returns": components["schemas"]["CoverageBlock"]; "scope": "site"; };
    "SiteReconciliation": { "duplicate_totals": components["schemas"]["MetricTotals"]; "excluded_totals": components["schemas"]["MetricTotals"]; "mapped_totals": components["schemas"]["MetricTotals"]; "metric_status": components["schemas"]["MetricEvaluability"]; "scope": "site"; "source_totals": components["schemas"]["MetricTotals"]; "unmatched_totals": components["schemas"]["MetricTotals"]; "unresolved_duplicate_totals": components["schemas"]["MetricTotals"]; };
    "SizeChange": { "size": "XS" | "S" | "M" | "L" | "XL" | "XXL" | "3XL"; "source_key": string; "type": "set_size_quantity"; "value": string | null; };
    "SortDirection": "asc" | "desc";
    "SourceAvailability": { "first_published_date": string | null; "latest_published_date": string | null; "published_days_in_selection": number; "published_report_count": number; };
    "SourceBatchResponse": { "batch_id": number; };
    "SourceCompleteness": "complete" | "partial" | "indeterminate";
    "SourceDraftLine": { "expected_units": string; "review_note"?: string; "source_row": number; };
    "SourceReportCoverage": { "contributing_report_date_from": string | null; "contributing_report_date_to": string | null; "coverage_from": string; "coverage_to": string; "days": Array<components["schemas"]["PublicationDay"]>; };
    "SourceRestoreOptionResponse": { "parsed_source_row_id": number; "source_batch_id": number; "value": components["schemas"]["TypedFieldValueResponse"]; };
    "StableId": string;
    "StartReview": { "source_digest": string; "source_manifest_digest": string; };
    "StoreAccessRequest": { "enabled": boolean; "expected_revision": number; };
    "StoreCommandResult": { "revision": number; "store_id": number; };
    "StoreRequest": { "code": string; "display_name": string; };
    "StyleCardResponse": { "available_series": Array<components["schemas"]["AvailableSeries"]>; "effective_return_basis": components["schemas"]["ReturnBasis"]; "permissions": components["schemas"]["AnalyticsPermissions"]; "platform_identity_review": Record<string, unknown> | null; "provenance": components["schemas"]["AnalyticsProvenance"]; "series": Array<components["schemas"]["TrendSeries"]>; "source_report_coverage": components["schemas"]["SourceReportCoverage"]; "style": components["schemas"]["StyleIdentity"]; "style_reconciliation": components["schemas"]["StyleReconciliation"]; "summary": components["schemas"]["StyleSummary"]; "trend_effective_return_basis": components["schemas"]["ReturnBasis"] | null; "variants": Array<components["schemas"]["StyleVariant"]>; };
    "StyleChangeApproveRequest": { "expected_catalog_publication_revision": number; "expected_draft_revision": number; "operation_token": string; "reason": string; };
    "StyleChangeDraftRequest": { "category_action": string; "category_id"?: number | null; "expected_catalog_publication_revision": number; "expected_style_revision": number; "operation_token": string; "standard_name": string; };
    "StyleIdentity": { "color_count": number; "size_count": number; "sku_count": number; "standard_name": string; "status": "enabled" | "disabled"; "style_code": string; "style_id": string; };
    "StyleLedgerResponse": { "coverage": components["schemas"]["SiteCoverage"]; "direction": "asc" | "desc"; "filtered_sales_total": string | null; "page": number; "page_size": number; "permissions": components["schemas"]["AnalyticsPermissions"]; "platform_identity_review": Record<string, unknown> | null; "provenance": components["schemas"]["AnalyticsProvenance"]; "reconciliation": components["schemas"]["SiteReconciliation"]; "rows": Array<components["schemas"]["StyleLedgerRow"]>; "sort": "style_code" | "standard_name" | "units" | "sales" | "returns" | "sessions" | "conversion"; "total_rows": number; };
    "StyleLedgerRow": { "color_count": number; "latest_report_date": string | null; "metrics": components["schemas"]["MetricValues"]; "size_count": number; "sku_count": number; "source_title_count": number; "standard_name": string; "status": "enabled" | "disabled"; "style_code": string; "style_id": string; };
    "StyleReconciliation": { "metric_status": components["schemas"]["MetricEvaluability"]; "scope": "style"; "selected_color_totals": components["schemas"]["MetricTotals"] | null; "series_scope": "style" | "selected_color"; "series_scope_totals": components["schemas"]["MetricTotals"]; "summary_totals": components["schemas"]["MetricTotals"]; "variant_totals": components["schemas"]["MetricTotals"]; };
    "StyleSummary": { "metrics": components["schemas"]["MetricValues"]; };
    "StyleVariant": { "internal_display_sku": string | null; "metrics": components["schemas"]["MetricValues"]; "seller_sku_aliases": Array<components["schemas"]["app__analytics__style_models__SafeSourceRef"]>; "sku_id": string; "standard_color": string; "standard_size": string; "status": "enabled" | "disabled"; };
    "SupportedEncoding": "utf-8-sig" | "utf-8" | "windows-1252";
    "TotalChange": { "source_key": string; "type": "set_reviewed_total"; "value": string | null; };
    "TrendPoint": { "date": string; "denominator": number | null; "null_reason": components["schemas"]["NullReason"] | null; "numerator": number | null; "source_completeness": components["schemas"]["SourceCompleteness"]; "value": number | string | null; "value_state": components["schemas"]["ValueState"]; };
    "TrendSeries": { "key": string; "points": Array<components["schemas"]["TrendPoint"]>; };
    "TypedFieldValueRequest": { "type": "text" | "integer" | "decimal" | "utc_datetime" | "null"; "value": string | number | null; };
    "TypedFieldValueResponse": { "type": "text" | "integer" | "decimal" | "utc_datetime" | "null"; "value": string | number | null; };
    "UndoPublishedMoveRequest": { "expected_source_publication": components["schemas"]["PublicationPointerRequest"]; "expected_target_publication": components["schemas"]["PublicationPointerRequest"]; "reason": string; "restore_source_version_id": number; "restore_target_version_id"?: number | null; "source_dataset_id": number; "target_dataset_id": number; };
    "UndoWorkbenchCellRequest": { "head": components["schemas"]["WorkbenchExpectedHeadRequest"]; "reason"?: string; };
    "UndoablePublishedMoveResponse": { "completed_at": string; "move_command_id": number; "moved_target_version_id": number; "report_type": "business_report" | "return_report"; "restore_source_version_id": number; "restore_target_version_id": number | null; "source_current_publication": components["schemas"]["PublicationPointerSnapshotResponse"]; "source_dataset_id": number; "source_report_date": string; "target_current_publication": components["schemas"]["PublicationPointerSnapshotResponse"]; "target_dataset_id": number; "target_report_date": string; };
    "UpdateStoreRequest": { "display_name": string; "expected_revision": number; "status": "active" | "disabled"; };
    "UpdateUserRequest": { "display_name"?: string | null; "email"?: string | null; "expected_updated_at": string; "new_password"?: string | null; "roles"?: Array<string> | null; "status"?: "active" | "disabled" | "locked" | null; };
    "UploadResponse": { "batch_id": number; "content_reused": boolean; "duplicate": boolean; "raw_file_id": number; "sha256_hex": string; };
    "UserResponse": { "created_at": string; "display_name": string; "email": string | null; "id": number; "last_login_at": string | null; "roles": Array<string>; "status": "active" | "disabled" | "locked"; "updated_at": string; "username": string; };
    "ValidationExpectationRequest": { "data_digest": string; "data_revision": number; "ruleset_version": string; "run_id": number; "version_id": number; };
    "ValidationIssueResponse": { "created_at": string; "details": unknown; "field_name": string | null; "id": number; "message": string; "processed_value": unknown; "requires_note": boolean; "review": components["schemas"]["IssueReviewStateResponse"]; "row_id": number | null; "rule_code": string; "severity": "warning" | "blocking"; "source_value": unknown; };
    "ValidationRunResponse": { "data_digest": string; "data_revision": number; "result": "passed" | "failed" | "error"; "status": "succeeded" | "failed"; "summary": Record<string, unknown>; "validation_run_id": number; "version_id": number; };
    "ValueState": "observed" | "zero" | "missing_report" | "undefined_denominator";
    "VersionDetailResponse": { "children": Array<components["schemas"]["VersionLineageResponse"]>; "created_at": string; "data_revision": number; "dataset_id": number; "dedup_publication_revision": number | null; "draft_pointed_at": string | null; "is_active_draft": boolean; "is_current_publication": boolean; "parents": Array<components["schemas"]["VersionLineageResponse"]>; "publication_revision": number | null; "published_at": string | null; "report_date": string; "report_type": components["schemas"]["ReportType"]; "review_revision": number; "sealed_at": string | null; "status": components["schemas"]["VersionStatus"]; "version_id": number; "version_no": number; "viewer_visible_notes": Array<components["schemas"]["ViewerVisibleNoteResponse"]>; };
    "VersionExpectationRequest": { "data_revision": number; "review_revision": number; "version_id": number; };
    "VersionLineageResponse": { "dataset_id": number; "lineage_ordinal": number; "lineage_type": components["schemas"]["LineageType"]; "report_date": string; "report_type": components["schemas"]["ReportType"]; "status": components["schemas"]["VersionStatus"]; "version_id": number; "version_no": number; };
    "VersionStatus": "draft" | "ready_for_publish" | "published" | "discarded";
    "VersionSummaryResponse": { "created_at": string; "data_revision": number; "dataset_id": number; "dedup_publication_revision": number | null; "draft_pointed_at": string | null; "is_active_draft": boolean; "is_current_publication": boolean; "publication_revision": number | null; "published_at": string | null; "report_date": string; "report_type": components["schemas"]["ReportType"]; "review_revision": number; "sealed_at": string | null; "status": components["schemas"]["VersionStatus"]; "version_id": number; "version_no": number; };
    "ViewerVisibleNoteResponse": { "body": string; "created_at": string; "note_key": string; "revision_number": number; };
    "WorkbenchAction": "upload" | "edit" | "undo" | "validate" | "publish" | "create_revision";
    "WorkbenchCellMutationResponse": { "cell": components["schemas"]["WorkbenchMutationCellResponse"]; "change_id": number; "head": components["schemas"]["WorkbenchMutationHeadResponse"]; "operation_token": string; };
    "WorkbenchCellResponse": { "base": components["schemas"]["CellValue"]; "cell_revision": number; "changed": boolean; "column_id": string; "current": components["schemas"]["CellValue"]; "editable": boolean; };
    "WorkbenchCellValueRequest": { "type": "text" | "integer" | "decimal" | "utc_datetime" | "null"; "value": string | number | null; };
    "WorkbenchChangePageResponse": { "changes": Array<components["schemas"]["WorkbenchChangeResponse"]>; "page": number; "page_size": number; "total_changes": number; "total_pages": number; };
    "WorkbenchChangeResponse": { "actor_user_id": number; "actor_username": string; "after": unknown; "before": unknown; "cell_revision": number; "change_id": number; "column_id": string; "data_revision": number; "ledger_kind": "standard" | "extension"; "occurred_at": string; "operation": string; "reason": string; "row_id": number; "undoes_change_id": number | null; };
    "WorkbenchColumnResponse": { "column_id": string; "display_order": number; "editable": boolean; "is_key": boolean; "participates_in_statistics": boolean; "source_header": string; "standard_field_name": string | null; "value_kind": "text" | "integer" | "decimal" | "utc_datetime"; };
    "WorkbenchExpectedHeadRequest": { "data_revision": number; "dataset_id": number; "pointed_at": string; "review_revision": number; "status": "draft" | "ready_for_publish"; };
    "WorkbenchHeadResponse": { "data_revision": number; "dataset_id": number; "pointed_at": string; "review_revision": number; "ruleset_version": string; "status": "draft" | "ready_for_publish" | "published" | "discarded"; "version_id": number; "version_no": number; };
    "WorkbenchImportResponse": { "batch_id": number; "dataset_id": number | null; "duplicate": boolean; "encoding": components["schemas"]["SupportedEncoding"] | null; "issue_codes": Array<string>; "message": string | null; "report_date": string | null; "report_type": components["schemas"]["ReportType"] | null; "stage": string; "status": "workspace_ready" | "confirmation_required" | "conflict_required" | "duplicate" | "failed" | "processing"; "version_id": number | null; "workspace_url": string | null; };
    "WorkbenchMutationCellResponse": { "base": string | null; "cell_revision": number; "changed": boolean; "column_id": string; "current": string | null; "row_id": number; };
    "WorkbenchMutationHeadResponse": { "data_revision": number; "dataset_id": number; "pointed_at": string; "review_revision": number; "status": "draft" | "ready_for_publish"; "version_id": number; };
    "WorkbenchPaginationResponse": { "page": number; "page_size": number; "total_pages": number; "total_rows": number; };
    "WorkbenchPermissionsResponse": { "can_create_revision": boolean; "can_edit": boolean; "can_publish": boolean; "can_undo": boolean; "can_upload": boolean; "can_validate": boolean; };
    "WorkbenchRevisionResponse": { "data_revision": number; "dataset_id": number; "pointed_at": string; "result_kind": "revision_created" | "existing_revision"; "review_revision": number; "status": "draft" | "ready_for_publish"; "version_id": number; "version_no": number; };
    "WorkbenchRowResponse": { "cells": Array<components["schemas"]["WorkbenchCellResponse"]>; "row_id": number; "row_ordinal": number; "row_state": "active" | "excluded" | "deleted"; };
    "WorkbenchSource": "draft" | "published" | "empty";
    "WorkbenchTabResponse": { "dataset_id"?: number | null; "report_type": components["schemas"]["ReportType"]; "source": components["schemas"]["WorkbenchSource"]; "status"?: "draft" | "ready_for_publish" | "published" | "discarded" | null; "version_id"?: number | null; };
    "WorkbenchValidationSummaryResponse": { "data_revision": number; "is_current": boolean; "result": "passed" | "failed" | "error"; "run_id": number; "status": "succeeded" | "failed"; "summary": Record<string, unknown>; };
    "WorkerConsumerStatusResponse": { "consecutive_failures": number; "consumer_health": "healthy" | "failing" | "unknown" | "not_observed"; "failure_code": string | null; "last_poll_completed_at": string | null; "last_poll_failed_at": string | null; "last_poll_started_at": string | null; "last_poll_succeeded_at": string | null; "queue_name": "return_dedup" | "publication_outbox" | "catalog_export" | "catalog_import"; };
    "WorkerFleetStatusResponse": { "failure_code": string | null; "instances": Array<components["schemas"]["WorkerInstanceStatusResponse"]>; "query_health": "healthy" | "unknown"; "thresholds": components["schemas"]["HeartbeatThresholdsResponse"]; };
    "WorkerInstanceStatusResponse": { "build_id": string; "consumers": Array<components["schemas"]["WorkerConsumerStatusResponse"]>; "heartbeat_age_seconds": number | null; "heartbeat_sequence": number; "heartbeat_status": "online" | "stale" | "offline" | "stopped" | "unknown"; "instance_id": string; "last_heartbeat_at": string | null; "last_result_code": string | null; "lifecycle_status": "running" | "stopped"; "role": string; "supported_queues": Array<"return_dedup" | "publication_outbox" | "catalog_export" | "catalog_import">; };
    "WorkspacePaginationResponse": { "page": number; "page_size": number; "total_pages": number; "total_rows": number; };
    "app__analytics__style_models__SafeSourceRef": { "is_truncated": boolean; "is_unsafe": boolean; "preview": string; "sha256": string; "source_ref_id": string; };
    "app__catalog__source_refs__SafeSourceRef": { "is_truncated": boolean; "is_unsafe": boolean; "preview": string; "sha256": string; "source_ref_id": string; };
  };
}

export type AccessActivity = components["schemas"]["AccessActivity"];
export type AccessResponse = components["schemas"]["AccessResponse"];
export type AccessStore = components["schemas"]["AccessStore"];
export type ActivateRequest = components["schemas"]["ActivateRequest"];
export type ActiveDraftMoveTargetRequest = components["schemas"]["ActiveDraftMoveTargetRequest"];
export type ActiveDraftReassignmentTargetRequest = components["schemas"]["ActiveDraftReassignmentTargetRequest"];
export type ActivityEntry = components["schemas"]["ActivityEntry"];
export type AddRowRequest = components["schemas"]["AddRowRequest"];
export type AdminCommandLookupRequest = components["schemas"]["AdminCommandLookupRequest"];
export type AnalysisDimension = components["schemas"]["AnalysisDimension"];
export type AnalysisGroup = components["schemas"]["AnalysisGroup"];
export type AnalysisPeriod = components["schemas"]["AnalysisPeriod"];
export type AnalysisVariant = components["schemas"]["AnalysisVariant"];
export type AnalyticsPermissions = components["schemas"]["AnalyticsPermissions"];
export type AnalyticsProvenance = components["schemas"]["AnalyticsProvenance"];
export type AnalyticsReadiness = components["schemas"]["AnalyticsReadiness"];
export type ApiErrorDetail = components["schemas"]["ApiErrorDetail"];
export type ApiErrorResponse = components["schemas"]["ApiErrorResponse"];
export type ApplyDecisionsRequest = components["schemas"]["ApplyDecisionsRequest"];
export type ApproveImportRequest = components["schemas"]["ApproveImportRequest"];
export type AuditEventPageResponse = components["schemas"]["AuditEventPageResponse"];
export type AuditEventResponse = components["schemas"]["AuditEventResponse"];
export type AvailabilityDay = components["schemas"]["AvailabilityDay"];
export type AvailabilityPublication = components["schemas"]["AvailabilityPublication"];
export type AvailabilityReadiness = components["schemas"]["AvailabilityReadiness"];
export type AvailableSeries = components["schemas"]["AvailableSeries"];
export type BackupSnapshotStatus = components["schemas"]["BackupSnapshotStatus"];
export type BatchReference = components["schemas"]["BatchReference"];
export type BatchReviewItemResponse = components["schemas"]["BatchReviewItemResponse"];
export type BatchReviewRunResponse = components["schemas"]["BatchReviewRunResponse"];
export type BatchReviewSummaryResponse = components["schemas"]["BatchReviewSummaryResponse"];
export type BindScopeRequest = components["schemas"]["BindScopeRequest"];
export type BriefPeriod = components["schemas"]["BriefPeriod"];
export type CalendarCycle = components["schemas"]["CalendarCycle"];
export type CalendarDayReason = components["schemas"]["CalendarDayReason"];
export type CalendarDayResponse = components["schemas"]["CalendarDayResponse"];
export type CalendarDayStatus = components["schemas"]["CalendarDayStatus"];
export type CalendarEntryResponse = components["schemas"]["CalendarEntryResponse"];
export type CalendarStatus = components["schemas"]["CalendarStatus"];
export type CatalogScopePermissionsResponse = components["schemas"]["CatalogScopePermissionsResponse"];
export type CatalogScopeStatusResponse = components["schemas"]["CatalogScopeStatusResponse"];
export type CategoryCreateRequest = components["schemas"]["CategoryCreateRequest"];
export type CategoryUpdateRequest = components["schemas"]["CategoryUpdateRequest"];
export type CellComparisonResponse = components["schemas"]["CellComparisonResponse"];
export type CellValue = components["schemas"]["CellValue"];
export type ChangeDateRequest = components["schemas"]["ChangeDateRequest"];
export type ChangeGrantRequest = components["schemas"]["ChangeGrantRequest"];
export type ChangeRowStateRequest = components["schemas"]["ChangeRowStateRequest"];
export type Command = components["schemas"]["Command"];
export type CommentCounts = components["schemas"]["CommentCounts"];
export type CommentGroup = components["schemas"]["CommentGroup"];
export type CommentItem = components["schemas"]["CommentItem"];
export type ComparisonRequest = components["schemas"]["ComparisonRequest"];
export type ConfirmCatalogScopeRequest = components["schemas"]["ConfirmCatalogScopeRequest"];
export type ConfirmParseRequest = components["schemas"]["ConfirmParseRequest"];
export type ConfirmRequest = components["schemas"]["ConfirmRequest"];
export type ConfirmWorkbenchImportRequest = components["schemas"]["ConfirmWorkbenchImportRequest"];
export type ConfirmationTotalRequest = components["schemas"]["ConfirmationTotalRequest"];
export type CoverageBlock = components["schemas"]["CoverageBlock"];
export type CoverageStatus = components["schemas"]["CoverageStatus"];
export type CreateCatalogExportRequest = components["schemas"]["CreateCatalogExportRequest"];
export type CreateGrantRequest = components["schemas"]["CreateGrantRequest"];
export type CreateImportBatchNoteRequest = components["schemas"]["CreateImportBatchNoteRequest"];
export type CreateNoteRequest = components["schemas"]["CreateNoteRequest"];
export type CreateProductionSource = components["schemas"]["CreateProductionSource"];
export type CreatePublishedMoveRequest = components["schemas"]["CreatePublishedMoveRequest"];
export type CreateRevisionRequest = components["schemas"]["CreateRevisionRequest"];
export type CreateSiteConfigVersionRequest = components["schemas"]["CreateSiteConfigVersionRequest"];
export type CreateUserRequest = components["schemas"]["CreateUserRequest"];
export type CreateWorkbenchRevisionRequest = components["schemas"]["CreateWorkbenchRevisionRequest"];
export type CsrfTokenResponse = components["schemas"]["CsrfTokenResponse"];
export type CurrentUserResponse = components["schemas"]["CurrentUserResponse"];
export type CutoffChange = components["schemas"]["CutoffChange"];
export type DailyLedgerResponse = components["schemas"]["DailyLedgerResponse"];
export type DailyLedgerRow = components["schemas"]["DailyLedgerRow"];
export type DashboardMetric = components["schemas"]["DashboardMetric"];
export type DashboardSummary = components["schemas"]["DashboardSummary"];
export type DateChange = components["schemas"]["DateChange"];
export type DateRange = components["schemas"]["DateRange"];
export type DateWorkbenchResponse = components["schemas"]["DateWorkbenchResponse"];
export type DecisionMutationRequest = components["schemas"]["DecisionMutationRequest"];
export type DedupDecisionRequest = components["schemas"]["DedupDecisionRequest"];
export type DedupDecisionResponse = components["schemas"]["DedupDecisionResponse"];
export type DedupGroupsResponse = components["schemas"]["DedupGroupsResponse"];
export type DiscardDraftRequest = components["schemas"]["DiscardDraftRequest"];
export type DispatchAvailabilityInput = components["schemas"]["DispatchAvailabilityInput"];
export type DispatchReviewInput = components["schemas"]["DispatchReviewInput"];
export type DispatchReviewRow = components["schemas"]["DispatchReviewRow"];
export type DispatchSelection = components["schemas"]["DispatchSelection"];
export type DispatchSourceInput = components["schemas"]["DispatchSourceInput"];
export type DispatchSourcesInput = components["schemas"]["DispatchSourcesInput"];
export type DraftCommandResponse = components["schemas"]["DraftCommandResponse"];
export type DraftHeadResponse = components["schemas"]["DraftHeadResponse"];
export type DraftMutationResponse = components["schemas"]["DraftMutationResponse"];
export type DraftPointerRequest = components["schemas"]["DraftPointerRequest"];
export type DraftWorkspaceHeadResponse = components["schemas"]["DraftWorkspaceHeadResponse"];
export type EmptyMoveTargetRequest = components["schemas"]["EmptyMoveTargetRequest"];
export type EmptyReassignmentTargetRequest = components["schemas"]["EmptyReassignmentTargetRequest"];
export type ExpiryRequest = components["schemas"]["ExpiryRequest"];
export type ExportRequest = components["schemas"]["ExportRequest"];
export type FactBasis = components["schemas"]["FactBasis"];
export type FieldChangeResponse = components["schemas"]["FieldChangeResponse"];
export type FieldContractResponse = components["schemas"]["FieldContractResponse"];
export type FinalizePublishedMoveRequest = components["schemas"]["FinalizePublishedMoveRequest"];
export type ForceRebuildDraftRequest = components["schemas"]["ForceRebuildDraftRequest"];
export type FromExportImportRequest = components["schemas"]["FromExportImportRequest"];
export type FullValidationResponse = components["schemas"]["FullValidationResponse"];
export type Grain = components["schemas"]["Grain"];
export type GrantResponse = components["schemas"]["GrantResponse"];
export type HandoffCommand = components["schemas"]["HandoffCommand"];
export type HeartbeatThresholdsResponse = components["schemas"]["HeartbeatThresholdsResponse"];
export type ImportBatchNoteResponse = components["schemas"]["ImportBatchNoteResponse"];
export type ImportReasonRequest = components["schemas"]["ImportReasonRequest"];
export type ImportRevisionRequest = components["schemas"]["ImportRevisionRequest"];
export type InspectionResponse = components["schemas"]["InspectionResponse"];
export type IssueReviewStateResponse = components["schemas"]["IssueReviewStateResponse"];
export type JsonValue = components["schemas"]["JsonValue"];
export type LatestNoteResponse = components["schemas"]["LatestNoteResponse"];
export type LedgerReason = components["schemas"]["LedgerReason"];
export type LineageType = components["schemas"]["LineageType"];
export type LinkConfirmation = components["schemas"]["LinkConfirmation"];
export type LinkEvidence = components["schemas"]["LinkEvidence"];
export type LinkItem = components["schemas"]["LinkItem"];
export type LinkResponse = components["schemas"]["LinkResponse"];
export type ListingPreviewRequest = components["schemas"]["ListingPreviewRequest"];
export type ListingSelection = components["schemas"]["ListingSelection"];
export type LocationChange = components["schemas"]["LocationChange"];
export type LoginRequest = components["schemas"]["LoginRequest"];
export type LoginResponse = components["schemas"]["LoginResponse"];
export type MaintenanceStatusResponse = components["schemas"]["MaintenanceStatusResponse"];
export type MaintenanceWriteLockStatus = components["schemas"]["MaintenanceWriteLockStatus"];
export type MarkReadyRequest = components["schemas"]["MarkReadyRequest"];
export type MaterializeBaselineRequest = components["schemas"]["MaterializeBaselineRequest"];
export type MergeConflictPreviewResponse = components["schemas"]["MergeConflictPreviewResponse"];
export type MergeDecisionRequest = components["schemas"]["MergeDecisionRequest"];
export type MergePreviewResponse = components["schemas"]["MergePreviewResponse"];
export type MetricComparison = components["schemas"]["MetricComparison"];
export type MetricEvaluability = components["schemas"]["MetricEvaluability"];
export type MetricName = components["schemas"]["MetricName"];
export type MetricStatus = components["schemas"]["MetricStatus"];
export type MetricTotals = components["schemas"]["MetricTotals"];
export type MetricValue = components["schemas"]["MetricValue"];
export type MetricValues = components["schemas"]["MetricValues"];
export type MoveTargetRequest = components["schemas"]["MoveTargetRequest"];
export type NullReason = components["schemas"]["NullReason"];
export type Options = components["schemas"]["Options"];
export type OutboxStatus = components["schemas"]["OutboxStatus"];
export type OverallLedgerStatus = components["schemas"]["OverallLedgerStatus"];
export type OwnershipConfirm = components["schemas"]["OwnershipConfirm"];
export type OwnershipTarget = components["schemas"]["OwnershipTarget"];
export type PackingDraftLine = components["schemas"]["PackingDraftLine"];
export type ParentRestoreOptionResponse = components["schemas"]["ParentRestoreOptionResponse"];
export type ParseProductionSource = components["schemas"]["ParseProductionSource"];
export type PeriodComparison = components["schemas"]["PeriodComparison"];
export type PeriodCoverage = components["schemas"]["PeriodCoverage"];
export type PreflightRequest = components["schemas"]["PreflightRequest"];
export type PreviewCommand = components["schemas"]["PreviewCommand"];
export type ProductCardResponse = components["schemas"]["ProductCardResponse"];
export type ProductCardSummary = components["schemas"]["ProductCardSummary"];
export type ProductChange = components["schemas"]["ProductChange"];
export type ProductDashboard = components["schemas"]["ProductDashboard"];
export type ProductLedgerResponse = components["schemas"]["ProductLedgerResponse"];
export type ProductLedgerRow = components["schemas"]["ProductLedgerRow"];
export type ProductLedgerSort = components["schemas"]["ProductLedgerSort"];
export type ProductMetric = components["schemas"]["ProductMetric"];
export type ProductNameStatus = components["schemas"]["ProductNameStatus"];
export type ProductReference = components["schemas"]["ProductReference"];
export type ProductRowKind = components["schemas"]["ProductRowKind"];
export type ProductTrendPoint = components["schemas"]["ProductTrendPoint"];
export type ProductVariant = components["schemas"]["ProductVariant"];
export type ProductionCorrectionInput = components["schemas"]["ProductionCorrectionInput"];
export type ProductionCorrectionLine = components["schemas"]["ProductionCorrectionLine"];
export type ProductionCorrectionOrder = components["schemas"]["ProductionCorrectionOrder"];
export type ProductionSource = components["schemas"]["ProductionSource"];
export type ProductionSourceRow = components["schemas"]["ProductionSourceRow"];
export type ProfileRequest = components["schemas"]["ProfileRequest"];
export type PublicationCommandResponse = components["schemas"]["PublicationCommandResponse"];
export type PublicationConfirmationRequest = components["schemas"]["PublicationConfirmationRequest"];
export type PublicationDay = components["schemas"]["PublicationDay"];
export type PublicationPointerRequest = components["schemas"]["PublicationPointerRequest"];
export type PublicationPointerResponse = components["schemas"]["PublicationPointerResponse"];
export type PublicationPointerSnapshotResponse = components["schemas"]["PublicationPointerSnapshotResponse"];
export type PublicationReference = components["schemas"]["PublicationReference"];
export type PublicationRefs = components["schemas"]["PublicationRefs"];
export type PublicationTransitionResponse = components["schemas"]["PublicationTransitionResponse"];
export type PublishRequest = components["schemas"]["PublishRequest"];
export type PublishedDateSummary = components["schemas"]["PublishedDateSummary"];
export type PublishedDetailCell = components["schemas"]["PublishedDetailCell"];
export type PublishedDetailColumn = components["schemas"]["PublishedDetailColumn"];
export type PublishedDetailPagination = components["schemas"]["PublishedDetailPagination"];
export type PublishedDetailPermissions = components["schemas"]["PublishedDetailPermissions"];
export type PublishedDetailRange = components["schemas"]["PublishedDetailRange"];
export type PublishedDetailRow = components["schemas"]["PublishedDetailRow"];
export type PublishedMoveContextResponse = components["schemas"]["PublishedMoveContextResponse"];
export type PublishedMoveTargetRequest = components["schemas"]["PublishedMoveTargetRequest"];
export type PublishedRangeResponse = components["schemas"]["PublishedRangeResponse"];
export type PublishedReassignmentTargetRequest = components["schemas"]["PublishedReassignmentTargetRequest"];
export type PublishedRowsResponse = components["schemas"]["PublishedRowsResponse"];
export type PublishedSummaryResponse = components["schemas"]["PublishedSummaryResponse"];
export type QuantityMetrics = components["schemas"]["QuantityMetrics"];
export type QuantityRanking = components["schemas"]["QuantityRanking"];
export type QueueCapabilitiesResponse = components["schemas"]["QueueCapabilitiesResponse"];
export type QueueStatusResponse = components["schemas"]["QueueStatusResponse"];
export type RankingEntry = components["schemas"]["RankingEntry"];
export type RawFilePreviewResponse = components["schemas"]["RawFilePreviewResponse"];
export type ReassignDraftDateRequest = components["schemas"]["ReassignDraftDateRequest"];
export type ReassignmentTargetRequest = components["schemas"]["ReassignmentTargetRequest"];
export type RebaseImportRequest = components["schemas"]["RebaseImportRequest"];
export type RebaseProductionSource = components["schemas"]["RebaseProductionSource"];
export type RenameCatalogScopeRequest = components["schemas"]["RenameCatalogScopeRequest"];
export type ReportCalendarDay = components["schemas"]["ReportCalendarDay"];
export type ReportCycle = components["schemas"]["ReportCycle"];
export type ReportEntity = components["schemas"]["ReportEntity"];
export type ReportFacts = components["schemas"]["ReportFacts"];
export type ReportLedgerStatus = components["schemas"]["ReportLedgerStatus"];
export type ReportMetricQuality = components["schemas"]["ReportMetricQuality"];
export type ReportObservation = components["schemas"]["ReportObservation"];
export type ReportPeriod = components["schemas"]["ReportPeriod"];
export type ReportProvenance = components["schemas"]["ReportProvenance"];
export type ReportQuality = components["schemas"]["ReportQuality"];
export type ReportQualityItem = components["schemas"]["ReportQualityItem"];
export type ReportRankingItem = components["schemas"]["ReportRankingItem"];
export type ReportReasonRanking = components["schemas"]["ReportReasonRanking"];
export type ReportReturnSalesRatio = components["schemas"]["ReportReturnSalesRatio"];
export type ReportSelection = components["schemas"]["ReportSelection"];
export type ReportSource = components["schemas"]["ReportSource"];
export type ReportStatus = components["schemas"]["ReportStatus"];
export type ReportType = components["schemas"]["ReportType"];
export type ReportValues = components["schemas"]["ReportValues"];
export type ReportWindow = components["schemas"]["ReportWindow"];
export type RestoreCatalogVersionRequest = components["schemas"]["RestoreCatalogVersionRequest"];
export type RestoreChange = components["schemas"]["RestoreChange"];
export type RestoreFieldRequest = components["schemas"]["RestoreFieldRequest"];
export type RestoreVerificationStatus = components["schemas"]["RestoreVerificationStatus"];
export type ResumeCatalogExportRequest = components["schemas"]["ResumeCatalogExportRequest"];
export type ResumeImportRequest = components["schemas"]["ResumeImportRequest"];
export type ReturnBasis = components["schemas"]["ReturnBasis"];
export type ReturnBreakdown = components["schemas"]["ReturnBreakdown"];
export type ReturnCommentsQuery = components["schemas"]["ReturnCommentsQuery"];
export type ReturnCommentsResponse = components["schemas"]["ReturnCommentsResponse"];
export type ReturnDashboard = components["schemas"]["ReturnDashboard"];
export type ReturnDedupDecisionRequest = components["schemas"]["ReturnDedupDecisionRequest"];
export type ReturnDedupDecisionResponse = components["schemas"]["ReturnDedupDecisionResponse"];
export type ReturnDedupGroupMemberResponse = components["schemas"]["ReturnDedupGroupMemberResponse"];
export type ReturnDedupGroupPageResponse = components["schemas"]["ReturnDedupGroupPageResponse"];
export type ReturnDedupGroupResponse = components["schemas"]["ReturnDedupGroupResponse"];
export type ReturnDedupRetryRequest = components["schemas"]["ReturnDedupRetryRequest"];
export type ReturnDedupStagingRequest = components["schemas"]["ReturnDedupStagingRequest"];
export type ReturnDedupStagingResponse = components["schemas"]["ReturnDedupStagingResponse"];
export type ReturnInitializationPreview = components["schemas"]["ReturnInitializationPreview"];
export type ReturnInitializationRequest = components["schemas"]["ReturnInitializationRequest"];
export type ReturnReason = components["schemas"]["ReturnReason"];
export type ReturnToDraftRequest = components["schemas"]["ReturnToDraftRequest"];
export type ReviewIssueRequest = components["schemas"]["ReviewIssueRequest"];
export type ReviewRowResponse = components["schemas"]["ReviewRowResponse"];
export type ReviewWorkspaceResponse = components["schemas"]["ReviewWorkspaceResponse"];
export type ReviseImportBatchNoteRequest = components["schemas"]["ReviseImportBatchNoteRequest"];
export type ReviseNoteRequest = components["schemas"]["ReviseNoteRequest"];
export type RevisionRequest = components["schemas"]["RevisionRequest"];
export type RoleResponse = components["schemas"]["RoleResponse"];
export type RollbackRequest = components["schemas"]["RollbackRequest"];
export type RowChangeResponse = components["schemas"]["RowChangeResponse"];
export type RunValidationRequest = components["schemas"]["RunValidationRequest"];
export type SalesAnalysisResponse = components["schemas"]["SalesAnalysisResponse"];
export type SalesAvailabilityResponse = components["schemas"]["SalesAvailabilityResponse"];
export type SalesRecordsResponse = components["schemas"]["SalesRecordsResponse"];
export type SalesReportBriefResponse = components["schemas"]["SalesReportBriefResponse"];
export type SalesReportCalendarResponse = components["schemas"]["SalesReportCalendarResponse"];
export type SalesReportQualityResponse = components["schemas"]["SalesReportQualityResponse"];
export type SalesReportQuery = components["schemas"]["SalesReportQuery"];
export type SalesReportRankingResponse = components["schemas"]["SalesReportRankingResponse"];
export type SalesReportResponse = components["schemas"]["SalesReportResponse"];
export type SalesReportSourcesResponse = components["schemas"]["SalesReportSourcesResponse"];
export type SalesSourceRecord = components["schemas"]["SalesSourceRecord"];
export type SaveCommand = components["schemas"]["SaveCommand"];
export type SavePackingDraft = components["schemas"]["SavePackingDraft"];
export type SaveReportSelection = components["schemas"]["SaveReportSelection"];
export type SaveSourceDraft = components["schemas"]["SaveSourceDraft"];
export type SecretGrantResponse = components["schemas"]["SecretGrantResponse"];
export type SeriesDimension = components["schemas"]["SeriesDimension"];
export type SetFieldRequest = components["schemas"]["SetFieldRequest"];
export type SetWorkbenchCellRequest = components["schemas"]["SetWorkbenchCellRequest"];
export type SetupAssignment = components["schemas"]["SetupAssignment"];
export type SetupRequest = components["schemas"]["SetupRequest"];
export type SiteConfigVersionResponse = components["schemas"]["SiteConfigVersionResponse"];
export type SiteConfigurationReference = components["schemas"]["SiteConfigurationReference"];
export type SiteContextResponse = components["schemas"]["SiteContextResponse"];
export type SiteCoverage = components["schemas"]["SiteCoverage"];
export type SiteReconciliation = components["schemas"]["SiteReconciliation"];
export type SizeChange = components["schemas"]["SizeChange"];
export type SortDirection = components["schemas"]["SortDirection"];
export type SourceAvailability = components["schemas"]["SourceAvailability"];
export type SourceBatchResponse = components["schemas"]["SourceBatchResponse"];
export type SourceCompleteness = components["schemas"]["SourceCompleteness"];
export type SourceDraftLine = components["schemas"]["SourceDraftLine"];
export type SourceReportCoverage = components["schemas"]["SourceReportCoverage"];
export type SourceRestoreOptionResponse = components["schemas"]["SourceRestoreOptionResponse"];
export type StableId = components["schemas"]["StableId"];
export type StartReview = components["schemas"]["StartReview"];
export type StoreAccessRequest = components["schemas"]["StoreAccessRequest"];
export type StoreCommandResult = components["schemas"]["StoreCommandResult"];
export type StoreRequest = components["schemas"]["StoreRequest"];
export type StyleCardResponse = components["schemas"]["StyleCardResponse"];
export type StyleChangeApproveRequest = components["schemas"]["StyleChangeApproveRequest"];
export type StyleChangeDraftRequest = components["schemas"]["StyleChangeDraftRequest"];
export type StyleIdentity = components["schemas"]["StyleIdentity"];
export type StyleLedgerResponse = components["schemas"]["StyleLedgerResponse"];
export type StyleLedgerRow = components["schemas"]["StyleLedgerRow"];
export type StyleReconciliation = components["schemas"]["StyleReconciliation"];
export type StyleSummary = components["schemas"]["StyleSummary"];
export type StyleVariant = components["schemas"]["StyleVariant"];
export type SupportedEncoding = components["schemas"]["SupportedEncoding"];
export type TotalChange = components["schemas"]["TotalChange"];
export type TrendPoint = components["schemas"]["TrendPoint"];
export type TrendSeries = components["schemas"]["TrendSeries"];
export type TypedFieldValueRequest = components["schemas"]["TypedFieldValueRequest"];
export type TypedFieldValueResponse = components["schemas"]["TypedFieldValueResponse"];
export type UndoPublishedMoveRequest = components["schemas"]["UndoPublishedMoveRequest"];
export type UndoWorkbenchCellRequest = components["schemas"]["UndoWorkbenchCellRequest"];
export type UndoablePublishedMoveResponse = components["schemas"]["UndoablePublishedMoveResponse"];
export type UpdateStoreRequest = components["schemas"]["UpdateStoreRequest"];
export type UpdateUserRequest = components["schemas"]["UpdateUserRequest"];
export type UploadResponse = components["schemas"]["UploadResponse"];
export type UserResponse = components["schemas"]["UserResponse"];
export type ValidationExpectationRequest = components["schemas"]["ValidationExpectationRequest"];
export type ValidationIssueResponse = components["schemas"]["ValidationIssueResponse"];
export type ValidationRunResponse = components["schemas"]["ValidationRunResponse"];
export type ValueState = components["schemas"]["ValueState"];
export type VersionDetailResponse = components["schemas"]["VersionDetailResponse"];
export type VersionExpectationRequest = components["schemas"]["VersionExpectationRequest"];
export type VersionLineageResponse = components["schemas"]["VersionLineageResponse"];
export type VersionStatus = components["schemas"]["VersionStatus"];
export type VersionSummaryResponse = components["schemas"]["VersionSummaryResponse"];
export type ViewerVisibleNoteResponse = components["schemas"]["ViewerVisibleNoteResponse"];
export type WorkbenchAction = components["schemas"]["WorkbenchAction"];
export type WorkbenchCellMutationResponse = components["schemas"]["WorkbenchCellMutationResponse"];
export type WorkbenchCellResponse = components["schemas"]["WorkbenchCellResponse"];
export type WorkbenchCellValueRequest = components["schemas"]["WorkbenchCellValueRequest"];
export type WorkbenchChangePageResponse = components["schemas"]["WorkbenchChangePageResponse"];
export type WorkbenchChangeResponse = components["schemas"]["WorkbenchChangeResponse"];
export type WorkbenchColumnResponse = components["schemas"]["WorkbenchColumnResponse"];
export type WorkbenchExpectedHeadRequest = components["schemas"]["WorkbenchExpectedHeadRequest"];
export type WorkbenchHeadResponse = components["schemas"]["WorkbenchHeadResponse"];
export type WorkbenchImportResponse = components["schemas"]["WorkbenchImportResponse"];
export type WorkbenchMutationCellResponse = components["schemas"]["WorkbenchMutationCellResponse"];
export type WorkbenchMutationHeadResponse = components["schemas"]["WorkbenchMutationHeadResponse"];
export type WorkbenchPaginationResponse = components["schemas"]["WorkbenchPaginationResponse"];
export type WorkbenchPermissionsResponse = components["schemas"]["WorkbenchPermissionsResponse"];
export type WorkbenchRevisionResponse = components["schemas"]["WorkbenchRevisionResponse"];
export type WorkbenchRowResponse = components["schemas"]["WorkbenchRowResponse"];
export type WorkbenchSource = components["schemas"]["WorkbenchSource"];
export type WorkbenchTabResponse = components["schemas"]["WorkbenchTabResponse"];
export type WorkbenchValidationSummaryResponse = components["schemas"]["WorkbenchValidationSummaryResponse"];
export type WorkerConsumerStatusResponse = components["schemas"]["WorkerConsumerStatusResponse"];
export type WorkerFleetStatusResponse = components["schemas"]["WorkerFleetStatusResponse"];
export type WorkerInstanceStatusResponse = components["schemas"]["WorkerInstanceStatusResponse"];
export type WorkspacePaginationResponse = components["schemas"]["WorkspacePaginationResponse"];
export type app__analytics__style_models__SafeSourceRef = components["schemas"]["app__analytics__style_models__SafeSourceRef"];
export type app__catalog__source_refs__SafeSourceRef = components["schemas"]["app__catalog__source_refs__SafeSourceRef"];

export const API_OPERATIONS = {
  "list_audit_events_api_admin_audit_events_get": { method: "GET", path: "/api/admin/audit-events" },
  "rollback_dataset_api_admin_datasets__dataset_id__rollback_post": { method: "POST", path: "/api/admin/datasets/{dataset_id}/rollback" },
  "force_rebuild_draft_api_admin_drafts__version_id__force_rebuild_post": { method: "POST", path: "/api/admin/drafts/{version_id}/force-rebuild" },
  "maintenance_status_api_admin_maintenance_get": { method: "GET", path: "/api/admin/maintenance" },
  "list_undoable_published_moves_api_admin_published_moves_undoable_get": { method: "GET", path: "/api/admin/published-moves/undoable" },
  "undo_published_move_api_admin_published_moves__move_command_id__undo_post": { method: "POST", path: "/api/admin/published-moves/{move_command_id}/undo" },
  "finalize_published_move_api_admin_published_moves__move_revision_operation_token__finalize_post": { method: "POST", path: "/api/admin/published-moves/{move_revision_operation_token}/finalize" },
  "list_roles_api_admin_roles_get": { method: "GET", path: "/api/admin/roles" },
  "list_site_config_versions_api_admin_site_config_versions_get": { method: "GET", path: "/api/admin/site-config-versions" },
  "create_site_config_version_api_admin_site_config_versions_post": { method: "POST", path: "/api/admin/site-config-versions" },
  "store_report_sources_api_admin_store_report_sources_get": { method: "GET", path: "/api/admin/store-report-sources" },
  "activate_setup_api_admin_store_setup_activate_post": { method: "POST", path: "/api/admin/store-setup/activate" },
  "preview_setup_api_admin_store_setup_preview_post": { method: "POST", path: "/api/admin/store-setup/preview" },
  "list_stores_api_admin_stores_get": { method: "GET", path: "/api/admin/stores" },
  "create_store_api_admin_stores_post": { method: "POST", path: "/api/admin/stores" },
  "update_store_api_admin_stores__store_id__put": { method: "PUT", path: "/api/admin/stores/{store_id}" },
  "bind_store_scope_api_admin_stores__store_id__report_scope_post": { method: "POST", path: "/api/admin/stores/{store_id}/report-scope" },
  "store_users_api_admin_stores__store_id__users_get": { method: "GET", path: "/api/admin/stores/{store_id}/users" },
  "set_store_access_api_admin_stores__store_id__users__user_id__put": { method: "PUT", path: "/api/admin/stores/{store_id}/users/{user_id}" },
  "list_users_api_admin_users_get": { method: "GET", path: "/api/admin/users" },
  "create_user_api_admin_users_post": { method: "POST", path: "/api/admin/users" },
  "update_user_api_admin_users__user_id__patch": { method: "PATCH", path: "/api/admin/users/{user_id}" },
  "create_published_move_revision_api_admin_versions__version_id__move_date_post": { method: "POST", path: "/api/admin/versions/{version_id}/move-date" },
  "access_status_api_analytics_access_get": { method: "GET", path: "/api/analytics-access" },
  "create_grant_api_analytics_access_grants_post": { method: "POST", path: "/api/analytics-access/grants" },
  "change_expiry_api_analytics_access_grants__grant_id__expiry_patch": { method: "PATCH", path: "/api/analytics-access/grants/{grant_id}/expiry" },
  "change_grant_api_analytics_access_grants__grant_id___action__post": { method: "POST", path: "/api/analytics-access/grants/{grant_id}/{action}" },
  "issue_login_csrf_token_api_auth_csrf_get": { method: "GET", path: "/api/auth/csrf" },
  "login_api_auth_login_post": { method: "POST", path: "/api/auth/login" },
  "logout_api_auth_logout_post": { method: "POST", path: "/api/auth/logout" },
  "current_user_api_auth_me_get": { method: "GET", path: "/api/auth/me" },
  "admin_lookup_catalog_command_api_catalog_admin_commands__operation_token__lookup_post": { method: "POST", path: "/api/catalog/admin/commands/{operation_token}/lookup" },
  "list_categories_api_catalog_categories_get": { method: "GET", path: "/api/catalog/categories" },
  "create_category_api_catalog_categories_post": { method: "POST", path: "/api/catalog/categories" },
  "update_category_api_catalog_categories__category_id__put": { method: "PUT", path: "/api/catalog/categories/{category_id}" },
  "get_catalog_command_api_catalog_commands__operation_token__get": { method: "GET", path: "/api/catalog/commands/{operation_token}" },
  "list_catalog_evidence_api_catalog_evidence_get": { method: "GET", path: "/api/catalog/evidence" },
  "create_catalog_export_api_catalog_exports_post": { method: "POST", path: "/api/catalog/exports" },
  "get_latest_catalog_export_api_catalog_exports_latest_get": { method: "GET", path: "/api/catalog/exports/latest" },
  "get_catalog_export_api_catalog_exports__export_id__get": { method: "GET", path: "/api/catalog/exports/{export_id}" },
  "download_catalog_export_api_catalog_exports__export_id__file_get": { method: "GET", path: "/api/catalog/exports/{export_id}/file" },
  "resume_catalog_export_api_catalog_exports__export_id__resume_post": { method: "POST", path: "/api/catalog/exports/{export_id}/resume" },
  "list_catalog_imports_api_catalog_imports_get": { method: "GET", path: "/api/catalog/imports" },
  "upload_catalog_import_api_catalog_imports_post": { method: "POST", path: "/api/catalog/imports" },
  "create_import_from_export_api_catalog_imports_from_export_post": { method: "POST", path: "/api/catalog/imports/from-export" },
  "get_catalog_import_api_catalog_imports__import_id__get": { method: "GET", path: "/api/catalog/imports/{import_id}" },
  "preview_catalog_import_api_catalog_imports__import_id__approval_preview_post": { method: "POST", path: "/api/catalog/imports/{import_id}/approval-preview" },
  "approve_catalog_import_api_catalog_imports__import_id__approve_post": { method: "POST", path: "/api/catalog/imports/{import_id}/approve" },
  "apply_catalog_decisions_api_catalog_imports__import_id__decisions_post": { method: "POST", path: "/api/catalog/imports/{import_id}/decisions" },
  "download_catalog_import_file_api_catalog_imports__import_id__file_get": { method: "GET", path: "/api/catalog/imports/{import_id}/file" },
  "get_catalog_identity_owners_api_catalog_imports__import_id__identity_owners__row_key__get": { method: "GET", path: "/api/catalog/imports/{import_id}/identity-owners/{row_key}" },
  "rebase_catalog_import_api_catalog_imports__import_id__rebase_post": { method: "POST", path: "/api/catalog/imports/{import_id}/rebase" },
  "reject_catalog_import_api_catalog_imports__import_id__reject_post": { method: "POST", path: "/api/catalog/imports/{import_id}/reject" },
  "resume_catalog_import_api_catalog_imports__import_id__resume_post": { method: "POST", path: "/api/catalog/imports/{import_id}/resume" },
  "get_catalog_import_rows_api_catalog_imports__import_id__rows__section__get": { method: "GET", path: "/api/catalog/imports/{import_id}/rows/{section}" },
  "reveal_draft_source_api_catalog_imports__import_id__source_identifiers__source_ref_id__get": { method: "GET", path: "/api/catalog/imports/{import_id}/source-identifiers/{source_ref_id}" },
  "submit_catalog_import_api_catalog_imports__import_id__submit_post": { method: "POST", path: "/api/catalog/imports/{import_id}/submit" },
  "validate_catalog_import_api_catalog_imports__import_id__validate_post": { method: "POST", path: "/api/catalog/imports/{import_id}/validate" },
  "withdraw_catalog_import_api_catalog_imports__import_id__withdraw_post": { method: "POST", path: "/api/catalog/imports/{import_id}/withdraw" },
  "current_platform_status_api_catalog_listing_sources_platform_status_get": { method: "GET", path: "/api/catalog/listing-sources/platform/status" },
  "style_platform_status_api_catalog_listing_sources_styles__style_id__status_get": { method: "GET", path: "/api/catalog/listing-sources/styles/{style_id}/status" },
  "upload_listing_api_catalog_listing_sources_uploads_post": { method: "POST", path: "/api/catalog/listing-sources/uploads" },
  "detail_api_catalog_listing_sources__import_id__get": { method: "GET", path: "/api/catalog/listing-sources/{import_id}" },
  "compare_api_catalog_listing_sources__import_id__compare_post": { method: "POST", path: "/api/catalog/listing-sources/{import_id}/compare" },
  "preview_api_catalog_listing_sources__import_id__preview_post": { method: "POST", path: "/api/catalog/listing-sources/{import_id}/preview" },
  "product_ownership_api_catalog_product_ownership_get": { method: "GET", path: "/api/catalog/product-ownership" },
  "recent_sources_api_catalog_production_sources_get": { method: "GET", path: "/api/catalog/production-sources" },
  "create_api_catalog_production_sources_post": { method: "POST", path: "/api/catalog/production-sources" },
  "capabilities_api_catalog_production_sources_capabilities_get": { method: "GET", path: "/api/catalog/production-sources/capabilities" },
  "parse_source_api_catalog_production_sources_parse_post": { method: "POST", path: "/api/catalog/production-sources/parse" },
  "preview_api_catalog_production_sources_preview_post": { method: "POST", path: "/api/catalog/production-sources/preview" },
  "source_template_api_catalog_production_sources_template_get": { method: "GET", path: "/api/catalog/production-sources/template" },
  "rebase_api_catalog_production_sources__import_id__rebase_post": { method: "POST", path: "/api/catalog/production-sources/{import_id}/rebase" },
  "report_product_matching_api_catalog_report_matching__version_id__get": { method: "GET", path: "/api/catalog/report-matching/{version_id}" },
  "list_return_dedup_groups_api_catalog_return_dedup_groups_get": { method: "GET", path: "/api/catalog/return-dedup/groups" },
  "decide_return_dedup_group_api_catalog_return_dedup_groups__group_id__decision_post": { method: "POST", path: "/api/catalog/return-dedup/groups/{group_id}/decision" },
  "reveal_approved_source_api_catalog_source_identifiers__source_ref_id__get": { method: "GET", path: "/api/catalog/source-identifiers/{source_ref_id}" },
  "get_catalog_scope_api_catalog_source_scope_get": { method: "GET", path: "/api/catalog/source-scope" },
  "confirm_catalog_scope_api_catalog_source_scope_confirm_post": { method: "POST", path: "/api/catalog/source-scope/confirm" },
  "get_display_name_api_catalog_source_scope_display_name_get": { method: "GET", path: "/api/catalog/source-scope/display-name" },
  "rename_display_name_api_catalog_source_scope_display_name_post": { method: "POST", path: "/api/catalog/source-scope/display-name" },
  "preview_style_change_api_catalog_style_change_drafts__draft_id__get": { method: "GET", path: "/api/catalog/style-change-drafts/{draft_id}" },
  "approve_style_change_api_catalog_style_change_drafts__draft_id__approve_post": { method: "POST", path: "/api/catalog/style-change-drafts/{draft_id}/approve" },
  "list_catalog_styles_api_catalog_styles_get": { method: "GET", path: "/api/catalog/styles" },
  "get_catalog_style_api_catalog_styles__style_id__get": { method: "GET", path: "/api/catalog/styles/{style_id}" },
  "create_style_change_api_catalog_styles__style_id__change_drafts_post": { method: "POST", path: "/api/catalog/styles/{style_id}/change-drafts" },
  "list_catalog_name_suggestions_api_catalog_styles__style_id__name_suggestions_get": { method: "GET", path: "/api/catalog/styles/{style_id}/name-suggestions" },
  "confirm_product_ownership_api_catalog_styles__style_id__ownership_post": { method: "POST", path: "/api/catalog/styles/{style_id}/ownership" },
  "preview_product_ownership_api_catalog_styles__style_id__ownership_preview_post": { method: "POST", path: "/api/catalog/styles/{style_id}/ownership-preview" },
  "list_catalog_style_pending_items_api_catalog_styles__style_id__pending_items_get": { method: "GET", path: "/api/catalog/styles/{style_id}/pending-items" },
  "list_catalog_tasks_api_catalog_tasks_get": { method: "GET", path: "/api/catalog/tasks" },
  "list_catalog_unmatched_api_catalog_unmatched_get": { method: "GET", path: "/api/catalog/unmatched" },
  "report_selection_save_api_catalog_unmatched_selection_candidates_post": { method: "POST", path: "/api/catalog/unmatched/selection-candidates" },
  "report_selection_recheck_source_api_catalog_unmatched_selection_candidates__import_id__source_get": { method: "GET", path: "/api/catalog/unmatched/selection-candidates/{import_id}/source" },
  "report_selection_context_api_catalog_unmatched_selection_context_post": { method: "POST", path: "/api/catalog/unmatched/selection-context" },
  "report_selection_preview_api_catalog_unmatched_selection_preview_post": { method: "POST", path: "/api/catalog/unmatched/selection-preview" },
  "list_catalog_variant_evidence_api_catalog_variants__sku_id__evidence_get": { method: "GET", path: "/api/catalog/variants/{sku_id}/evidence" },
  "list_catalog_variant_seller_skus_api_catalog_variants__sku_id__seller_skus_get": { method: "GET", path: "/api/catalog/variants/{sku_id}/seller-skus" },
  "list_catalog_versions_api_catalog_versions_get": { method: "GET", path: "/api/catalog/versions" },
  "get_catalog_version_diff_api_catalog_versions__version_id__diff_get": { method: "GET", path: "/api/catalog/versions/{version_id}/diff" },
  "restore_catalog_version_api_catalog_versions__version_id__restore_post": { method: "POST", path: "/api/catalog/versions/{version_id}/restore" },
  "analysis_fields_api_dashboard_analysis_fields_get": { method: "GET", path: "/api/dashboard/analysis-fields" },
  "daily_ledger_api_dashboard_daily_ledger_get": { method: "GET", path: "/api/dashboard/daily-ledger" },
  "product_card_api_dashboard_product_card__style_code__get": { method: "GET", path: "/api/dashboard/product-card/{style_code}" },
  "product_ledger_api_dashboard_product_ledger_get": { method: "GET", path: "/api/dashboard/product-ledger" },
  "products_api_dashboard_products_get": { method: "GET", path: "/api/dashboard/products" },
  "return_comments_api_dashboard_return_comments_get": { method: "GET", path: "/api/dashboard/return-comments" },
  "returns_api_dashboard_returns_get": { method: "GET", path: "/api/dashboard/returns" },
  "sales_availability_api_dashboard_sales_availability_get": { method: "GET", path: "/api/dashboard/sales-availability" },
  "identity_links_api_dashboard_sales_identity_links_get": { method: "GET", path: "/api/dashboard/sales-identity-links" },
  "confirm_identity_link_api_dashboard_sales_identity_links_post": { method: "POST", path: "/api/dashboard/sales-identity-links" },
  "sales_records_api_dashboard_sales_records_get": { method: "GET", path: "/api/dashboard/sales-records" },
  "sales_report_api_dashboard_sales_report_get": { method: "GET", path: "/api/dashboard/sales-report" },
  "store_inventory_summary_api_dashboard_store_inventory_summary_get": { method: "GET", path: "/api/dashboard/store-inventory-summary" },
  "store_sales_summary_api_dashboard_store_sales_summary_get": { method: "GET", path: "/api/dashboard/store-sales-summary" },
  "style_ledger_api_dashboard_style_ledger_get": { method: "GET", path: "/api/dashboard/style-ledger" },
  "style_readiness_api_dashboard_style_readiness_get": { method: "GET", path: "/api/dashboard/style-readiness" },
  "sales_analysis_api_dashboard_styles__style_id__analysis_get": { method: "GET", path: "/api/dashboard/styles/{style_id}/analysis" },
  "sales_analysis_preview_api_dashboard_styles__style_id__analysis_preview_get": { method: "GET", path: "/api/dashboard/styles/{style_id}/analysis-preview" },
  "style_card_api_dashboard_styles__style_id__card_get": { method: "GET", path: "/api/dashboard/styles/{style_id}/card" },
  "summary_api_dashboard_summary_get": { method: "GET", path: "/api/dashboard/summary" },
  "list_calendar_entries_api_data_calendar_get": { method: "GET", path: "/api/data-calendar" },
  "list_calendar_days_api_data_calendar_days_get": { method: "GET", path: "/api/data-calendar/days" },
  "get_site_context_api_data_calendar_site_context_get": { method: "GET", path: "/api/data-calendar/site-context" },
  "materialize_baseline_api_datasets_materialize_post": { method: "POST", path: "/api/datasets/materialize" },
  "preview_merge_conflicts_api_datasets_merge_preview_get": { method: "GET", path: "/api/datasets/merge-preview" },
  "publish_dataset_api_datasets__dataset_id__publish_post": { method: "POST", path: "/api/datasets/{dataset_id}/publish" },
  "create_revision_api_datasets__dataset_id__revisions_post": { method: "POST", path: "/api/datasets/{dataset_id}/revisions" },
  "get_draft_head_api_drafts__version_id__get": { method: "GET", path: "/api/drafts/{version_id}" },
  "discard_draft_api_drafts__version_id__discard_post": { method: "POST", path: "/api/drafts/{version_id}/discard" },
  "set_field_api_drafts__version_id__fields_post": { method: "POST", path: "/api/drafts/{version_id}/fields" },
  "restore_field_api_drafts__version_id__fields__field_name__restore_post": { method: "POST", path: "/api/drafts/{version_id}/fields/{field_name}/restore" },
  "review_issue_api_drafts__version_id__issues__issue_id__review_post": { method: "POST", path: "/api/drafts/{version_id}/issues/{issue_id}/review" },
  "mark_ready_api_drafts__version_id__mark_ready_post": { method: "POST", path: "/api/drafts/{version_id}/mark-ready" },
  "create_note_api_drafts__version_id__notes_post": { method: "POST", path: "/api/drafts/{version_id}/notes" },
  "revise_note_api_drafts__version_id__notes__note_key__revisions_post": { method: "POST", path: "/api/drafts/{version_id}/notes/{note_key}/revisions" },
  "reassign_draft_date_api_drafts__version_id__reassign_date_post": { method: "POST", path: "/api/drafts/{version_id}/reassign-date" },
  "return_to_draft_api_drafts__version_id__return_to_draft_post": { method: "POST", path: "/api/drafts/{version_id}/return-to-draft" },
  "get_review_workspace_api_drafts__version_id__review_workspace_get": { method: "GET", path: "/api/drafts/{version_id}/review-workspace" },
  "add_row_api_drafts__version_id__rows_post": { method: "POST", path: "/api/drafts/{version_id}/rows" },
  "change_row_state_api_drafts__version_id__rows__row_id__state_post": { method: "POST", path: "/api/drafts/{version_id}/rows/{row_id}/state" },
  "health_live_api_health_live_get": { method: "GET", path: "/api/health/live" },
  "health_ready_api_health_ready_get": { method: "GET", path: "/api/health/ready" },
  "upload_import_api_imports_post": { method: "POST", path: "/api/imports" },
  "list_batch_reviews_api_imports_batch_reviews_get": { method: "GET", path: "/api/imports/batch-reviews" },
  "create_preflight_api_imports_batch_reviews_preflight_post": { method: "POST", path: "/api/imports/batch-reviews/preflight" },
  "get_batch_review_api_imports_batch_reviews__run_id__get": { method: "GET", path: "/api/imports/batch-reviews/{run_id}" },
  "confirm_batch_review_api_imports_batch_reviews__run_id__confirm_post": { method: "POST", path: "/api/imports/batch-reviews/{run_id}/confirm" },
  "advance_batch_review_item_api_imports_batch_reviews__run_id__items__item_id__advance_post": { method: "POST", path: "/api/imports/batch-reviews/{run_id}/items/{item_id}/advance" },
  "retry_batch_review_item_api_imports_batch_reviews__run_id__items__item_id__retry_post": { method: "POST", path: "/api/imports/batch-reviews/{run_id}/items/{item_id}/retry" },
  "pause_batch_review_api_imports_batch_reviews__run_id__pause_post": { method: "POST", path: "/api/imports/batch-reviews/{run_id}/pause" },
  "resume_batch_review_api_imports_batch_reviews__run_id__resume_post": { method: "POST", path: "/api/imports/batch-reviews/{run_id}/resume" },
  "change_import_date_api_imports__batch_id__change_date_post": { method: "POST", path: "/api/imports/{batch_id}/change-date" },
  "confirm_parse_api_imports__batch_id__confirm_parse_post": { method: "POST", path: "/api/imports/{batch_id}/confirm-parse" },
  "inspect_import_api_imports__batch_id__inspect_post": { method: "POST", path: "/api/imports/{batch_id}/inspect" },
  "list_import_batch_notes_api_imports__batch_id__notes_get": { method: "GET", path: "/api/imports/{batch_id}/notes" },
  "create_import_batch_note_api_imports__batch_id__notes_post": { method: "POST", path: "/api/imports/{batch_id}/notes" },
  "revise_import_batch_note_api_imports__batch_id__notes__note_key__revisions_post": { method: "POST", path: "/api/imports/{batch_id}/notes/{note_key}/revisions" },
  "download_raw_file_api_imports__batch_id__raw_file_get": { method: "GET", path: "/api/imports/{batch_id}/raw-file" },
  "preview_raw_file_api_imports__batch_id__raw_file_preview_get": { method: "GET", path: "/api/imports/{batch_id}/raw-file/preview" },
  "listing_api_manual_tables_batches_get": { method: "GET", path: "/api/manual-tables/batches" },
  "upload_api_manual_tables_batches_post": { method: "POST", path: "/api/manual-tables/batches" },
  "detail_api_manual_tables_batches__batch_id__get": { method: "GET", path: "/api/manual-tables/batches/{batch_id}" },
  "export_api_manual_tables_batches__batch_id__export_post": { method: "POST", path: "/api/manual-tables/batches/{batch_id}/export" },
  "handoff_api_manual_tables_batches__batch_id__handoff_post": { method: "POST", path: "/api/manual-tables/batches/{batch_id}/handoff" },
  "handoff_preview_api_manual_tables_batches__batch_id__handoff_preview_post": { method: "POST", path: "/api/manual-tables/batches/{batch_id}/handoff-preview" },
  "history_api_manual_tables_batches__batch_id__history_get": { method: "GET", path: "/api/manual-tables/batches/{batch_id}/history" },
  "operation_api_manual_tables_batches__batch_id__operations__token__get": { method: "GET", path: "/api/manual-tables/batches/{batch_id}/operations/{token}" },
  "preview_api_manual_tables_batches__batch_id__preview_post": { method: "POST", path: "/api/manual-tables/batches/{batch_id}/preview" },
  "save_api_manual_tables_batches__batch_id__save_post": { method: "POST", path: "/api/manual-tables/batches/{batch_id}/save" },
  "source_api_manual_tables_batches__batch_id__source_get": { method: "GET", path: "/api/manual-tables/batches/{batch_id}/source" },
  "capabilities_api_manual_tables_capabilities_get": { method: "GET", path: "/api/manual-tables/capabilities" },
  "catalog_api_manual_tables_catalog_get": { method: "GET", path: "/api/manual-tables/catalog" },
  "compare_batches_api_manual_tables_compare_post": { method: "POST", path: "/api/manual-tables/compare" },
  "sample_api_manual_tables_examples__kind__get": { method: "GET", path: "/api/manual-tables/examples/{kind}" },
  "profile_list_api_manual_tables_profiles_get": { method: "GET", path: "/api/manual-tables/profiles" },
  "profile_save_api_manual_tables_profiles_post": { method: "POST", path: "/api/manual-tables/profiles" },
  "profile_save_api_manual_tables_profiles__profile_id__versions_post": { method: "POST", path: "/api/manual-tables/profiles/{profile_id}/versions" },
  "result_api_production_commands__token__get": { method: "GET", path: "/api/production/commands/{token}" },
  "factories_api_production_factories_get": { method: "GET", path: "/api/production/factories" },
  "create_factory_api_production_factories_post": { method: "POST", path: "/api/production/factories" },
  "directory_detail_api_production_factories__entity_id__get": { method: "GET", path: "/api/production/factories/{entity_id}" },
  "directory_save_api_production_factories__entity_id__put": { method: "PUT", path: "/api/production/factories/{entity_id}" },
  "fba_warehouse_bindings_api_production_fba_warehouse_bindings_get": { method: "GET", path: "/api/production/fba-warehouse-bindings" },
  "bind_fba_warehouse_api_production_fba_warehouse_bindings__entity_id__put": { method: "PUT", path: "/api/production/fba-warehouse-bindings/{entity_id}" },
  "batch_api_production_fba_batches__batch_id__get": { method: "GET", path: "/api/production/fba/batches/{batch_id}" },
  "analyze_receiving_api_production_fba_batches__batch_id__analyze_post": { method: "POST", path: "/api/production/fba/batches/{batch_id}/analyze" },
  "export_api_production_fba_batches__batch_id__export_get": { method: "GET", path: "/api/production/fba/batches/{batch_id}/export" },
  "original_api_production_fba_batches__batch_id__original_get": { method: "GET", path: "/api/production/fba/batches/{batch_id}/original" },
  "prepare_batch_api_production_fba_batches__batch_id__prepare_post": { method: "POST", path: "/api/production/fba/batches/{batch_id}/prepare" },
  "reimport_api_production_fba_batches__batch_id__reimport_post": { method: "POST", path: "/api/production/fba/batches/{batch_id}/reimport" },
  "receiving_rows_api_production_fba_batches__batch_id__rows_get": { method: "GET", path: "/api/production/fba/batches/{batch_id}/rows" },
  "receiving_summary_api_production_fba_batches__batch_id__summary_get": { method: "GET", path: "/api/production/fba/batches/{batch_id}/summary" },
  "approved_products_api_production_fba_catalog_products_get": { method: "GET", path: "/api/production/fba/catalog-products" },
  "classifications_api_production_fba_classifications_get": { method: "GET", path: "/api/production/fba/classifications" },
  "command_api_production_fba_commands__command__post": { method: "POST", path: "/api/production/fba/commands/{command}" },
  "enable_sales_accounting_api_production_fba_daily_negative_enable_post": { method: "POST", path: "/api/production/fba/daily/negative-enable" },
  "return_review_history_api_production_fba_daily_return_reviews_get": { method: "GET", path: "/api/production/fba/daily/return-reviews" },
  "review_return_api_production_fba_daily_return_reviews_post": { method: "POST", path: "/api/production/fba/daily/return-reviews" },
  "preview_sales_accounting_api_production_fba_daily_sales_preview_get": { method: "GET", path: "/api/production/fba/daily/sales-preview" },
  "published_daily_status_api_production_fba_daily_status_get": { method: "GET", path: "/api/production/fba/daily/status" },
  "update_daily_api_production_fba_daily_sync_post": { method: "POST", path: "/api/production/fba/daily/sync" },
  "upload_daily_api_production_fba_daily_uploads_post": { method: "POST", path: "/api/production/fba/daily/uploads" },
  "inventory_report_preview_api_production_fba_inventory_report_preview_post": { method: "POST", path: "/api/production/fba/inventory-report-preview" },
  "inventory_reports_api_production_fba_inventory_reports_get": { method: "GET", path: "/api/production/fba/inventory-reports" },
  "inventory_report_original_api_production_fba_inventory_reports__scope_id___report_id__original_get": { method: "GET", path: "/api/production/fba/inventory-reports/{scope_id}/{report_id}/original" },
  "mapping_preview_api_production_fba_mapping_preview_post": { method: "POST", path: "/api/production/fba/mapping-preview" },
  "identity_original_api_production_fba_mapping_source__source_id__get": { method: "GET", path: "/api/production/fba/mapping-source/{source_id}" },
  "opening_context_api_production_fba_opening_context_get": { method: "GET", path: "/api/production/fba/opening-context" },
  "receipt_tracking_api_production_fba_receipt_tracking_get": { method: "GET", path: "/api/production/fba/receipt-tracking" },
  "receiving_events_api_production_fba_receiving_events_get": { method: "GET", path: "/api/production/fba/receiving-events" },
  "receiving_template_api_production_fba_receiving_template_get": { method: "GET", path: "/api/production/fba/receiving-template" },
  "reconciliation_export_api_production_fba_reconciliation_export_get": { method: "GET", path: "/api/production/fba/reconciliation/export" },
  "snapshot_preview_api_production_fba_snapshot_preview_post": { method: "POST", path: "/api/production/fba/snapshot-preview" },
  "state_api_production_fba_state_get": { method: "GET", path: "/api/production/fba/state" },
  "transit_opening_api_production_fba_transit_opening_get": { method: "GET", path: "/api/production/fba/transit-opening" },
  "upload_api_production_fba_uploads_post": { method: "POST", path: "/api/production/fba/uploads" },
  "confirm_preview_api_production_files_previews__preview_id__confirm_post": { method: "POST", path: "/api/production/files/previews/{preview_id}/confirm" },
  "export_api_production_files__kind__export_get": { method: "GET", path: "/api/production/files/{kind}/export" },
  "preview_api_production_files__kind__preview_post": { method: "POST", path: "/api/production/files/{kind}/preview" },
  "template_api_production_files__kind__template_get": { method: "GET", path: "/api/production/files/{kind}/template" },
  "inventory_export_api_production_inventory_export_get": { method: "GET", path: "/api/production/inventory-export" },
  "inventory_start_api_production_inventory_reviews_post": { method: "POST", path: "/api/production/inventory-reviews" },
  "inventory_current_api_production_inventory_reviews_current_get": { method: "GET", path: "/api/production/inventory-reviews/current" },
  "inventory_detail_api_production_inventory_reviews__review_id__get": { method: "GET", path: "/api/production/inventory-reviews/{review_id}" },
  "inventory_save_api_production_inventory_reviews__review_id__commands_post": { method: "POST", path: "/api/production/inventory-reviews/{review_id}/commands" },
  "inventory_history_api_production_inventory_reviews__review_id__history_get": { method: "GET", path: "/api/production/inventory-reviews/{review_id}/history" },
  "inventory_operation_api_production_inventory_reviews__review_id__operations__operation_id__get": { method: "GET", path: "/api/production/inventory-reviews/{review_id}/operations/{operation_id}" },
  "inventory_preview_api_production_inventory_reviews__review_id__preview_post": { method: "POST", path: "/api/production/inventory-reviews/{review_id}/preview" },
  "inventory_product_match_api_production_inventory_reviews__review_id__product_match_get": { method: "GET", path: "/api/production/inventory-reviews/{review_id}/product-match" },
  "stocktake_snapshot_api_production_inventory_snapshot_get": { method: "GET", path: "/api/production/inventory-snapshot" },
  "dispatch_availability_api_production_inventory_availability_batch_post": { method: "POST", path: "/api/production/inventory/availability-batch" },
  "count_exchange_export_api_production_inventory_count_exchange_export_get": { method: "GET", path: "/api/production/inventory/count-exchange/export" },
  "count_exchange_preview_api_production_inventory_count_exchange_preview_post": { method: "POST", path: "/api/production/inventory/count-exchange/preview" },
  "inventory_count_preview_api_production_inventory_count_table_preview_post": { method: "POST", path: "/api/production/inventory/count-table/preview" },
  "inventory_count_template_api_production_inventory_count_table_template_get": { method: "GET", path: "/api/production/inventory/count-table/template" },
  "destination_preview_api_production_inventory_destination_files_preview_post": { method: "POST", path: "/api/production/inventory/destination-files/preview" },
  "destination_template_api_production_inventory_destination_files_template_get": { method: "GET", path: "/api/production/inventory/destination-files/template" },
  "destination_export_api_production_inventory_destination_files__receipt_id__export_get": { method: "GET", path: "/api/production/inventory/destination-files/{receipt_id}/export" },
  "destination_receipt_api_production_inventory_destination_receipts__receipt_id__get": { method: "GET", path: "/api/production/inventory/destination-receipts/{receipt_id}" },
  "destination_original_api_production_inventory_destination_uploads__upload_id__original_get": { method: "GET", path: "/api/production/inventory/destination-uploads/{upload_id}/original" },
  "stock_document_api_production_inventory_documents__document_id__get": { method: "GET", path: "/api/production/inventory/documents/{document_id}" },
  "opening_table_parse_api_production_inventory_opening_table_parse_post": { method: "POST", path: "/api/production/inventory/opening-table/parse" },
  "opening_table_source_api_production_inventory_opening_table_source__source_id__get": { method: "GET", path: "/api/production/inventory/opening-table/source/{source_id}" },
  "opening_table_template_api_production_inventory_opening_table_template_get": { method: "GET", path: "/api/production/inventory/opening-table/template" },
  "stock_opening_api_production_inventory_openings__action__post": { method: "POST", path: "/api/production/inventory/openings/{action}" },
  "overview_sheet_api_production_inventory_overview_sheet_get": { method: "GET", path: "/api/production/inventory/overview-sheet" },
  "overview_sheet_details_api_production_inventory_overview_sheet_details_get": { method: "GET", path: "/api/production/inventory/overview-sheet/details" },
  "overview_sheet_export_api_production_inventory_overview_sheet_export_get": { method: "GET", path: "/api/production/inventory/overview-sheet/export" },
  "overview_sheet_options_api_production_inventory_overview_sheet_options_get": { method: "GET", path: "/api/production/inventory/overview-sheet/options" },
  "stock_read_api_production_inventory__resource__get": { method: "GET", path: "/api/production/inventory/{resource}" },
  "stock_create_api_production_inventory__resource__post": { method: "POST", path: "/api/production/inventory/{resource}" },
  "stock_change_api_production_inventory__resource___document_id___action__post": { method: "POST", path: "/api/production/inventory/{resource}/{document_id}/{action}" },
  "production_correction_confirm_api_production_order_production_corrections_confirm_post": { method: "POST", path: "/api/production/order-production/corrections/confirm" },
  "production_correction_preview_api_production_order_production_corrections_preview_post": { method: "POST", path: "/api/production/order-production/corrections/preview" },
  "production_receipt_pending_api_production_order_production_receipt_pending_get": { method: "GET", path: "/api/production/order-production/receipt-pending" },
  "order_source_samples_api_production_order_source_drafts_get": { method: "GET", path: "/api/production/order-source-drafts" },
  "order_source_detail_api_production_order_source_drafts__sample_id__get": { method: "GET", path: "/api/production/order-source-drafts/{sample_id}" },
  "order_source_save_api_production_order_source_drafts__sample_id__post": { method: "POST", path: "/api/production/order-source-drafts/{sample_id}" },
  "order_store_assignment_preview_api_production_orders__document_id__store_assignment_get": { method: "GET", path: "/api/production/orders/{document_id}/store-assignment" },
  "workbench_table_preview_api_production_orders__document_id__tables__operation__preview_post": { method: "POST", path: "/api/production/orders/{document_id}/tables/{operation}/preview" },
  "workbench_template_api_production_orders__document_id__tables__operation__template_get": { method: "GET", path: "/api/production/orders/{document_id}/tables/{operation}/template" },
  "order_table_export_api_production_orders__order_id__table_get": { method: "GET", path: "/api/production/orders/{order_id}/table" },
  "production_status_presets_api_production_production_status_presets_get": { method: "GET", path: "/api/production/production-status-presets" },
  "save_production_status_presets_api_production_production_status_presets_post": { method: "POST", path: "/api/production/production-status-presets" },
  "receipt_batch_sources_api_production_receipt_batches_sources_get": { method: "GET", path: "/api/production/receipt-batches/sources" },
  "receipt_batch_preview_api_production_receipt_batches_table_preview_post": { method: "POST", path: "/api/production/receipt-batches/table/preview" },
  "receipt_batch_template_api_production_receipt_batches_table_template_get": { method: "GET", path: "/api/production/receipt-batches/table/template" },
  "shipment_source_detail_api_production_shipment_source_drafts__source_id__get": { method: "GET", path: "/api/production/shipment-source-drafts/{source_id}" },
  "shipment_source_save_api_production_shipment_source_drafts__source_id__post": { method: "POST", path: "/api/production/shipment-source-drafts/{source_id}" },
  "warehouse_dispatch_combine_api_production_shipments_table_combine_post": { method: "POST", path: "/api/production/shipments/table/combine" },
  "warehouse_dispatch_preview_api_production_shipments_table_preview_post": { method: "POST", path: "/api/production/shipments/table/preview" },
  "warehouse_dispatch_review_save_api_production_shipments_table_reviews_post": { method: "POST", path: "/api/production/shipments/table/reviews" },
  "warehouse_dispatch_review_read_api_production_shipments_table_reviews__review_id__get": { method: "GET", path: "/api/production/shipments/table/reviews/{review_id}" },
  "warehouse_dispatch_original_api_production_shipments_table_sources__source_id__get": { method: "GET", path: "/api/production/shipments/table/sources/{source_id}" },
  "warehouse_dispatch_template_api_production_shipments_table_template_get": { method: "GET", path: "/api/production/shipments/table/template" },
  "skus_api_production_skus_get": { method: "GET", path: "/api/production/skus" },
  "source_draft_list_api_production_source_drafts_get": { method: "GET", path: "/api/production/source-drafts" },
  "source_draft_upload_api_production_source_drafts__kind__upload_post": { method: "POST", path: "/api/production/source-drafts/{kind}/upload" },
  "source_check_api_production_sources__kind__check_post": { method: "POST", path: "/api/production/sources/{kind}/check" },
  "summary_api_production_summary_get": { method: "GET", path: "/api/production/summary" },
  "table_baseline_read_api_production_table_baselines__baseline_id__get": { method: "GET", path: "/api/production/table-baselines/{baseline_id}" },
  "table_baseline_original_api_production_table_baselines__baseline_id__original_get": { method: "GET", path: "/api/production/table-baselines/{baseline_id}/original" },
  "warehouse_access_api_production_warehouse_access_get": { method: "GET", path: "/api/production/warehouse-access" },
  "warehouse_access_save_api_production_warehouse_access__entity_id__put": { method: "PUT", path: "/api/production/warehouse-access/{entity_id}" },
  "warehouses_api_production_warehouses_get": { method: "GET", path: "/api/production/warehouses" },
  "directory_save_api_production_warehouses_post": { method: "POST", path: "/api/production/warehouses" },
  "directory_detail_api_production_warehouses__entity_id__get": { method: "GET", path: "/api/production/warehouses/{entity_id}" },
  "directory_save_api_production_warehouses__entity_id__put": { method: "PUT", path: "/api/production/warehouses/{entity_id}" },
  "workbench_api_production_workbench_get": { method: "GET", path: "/api/production/workbench" },
  "list_documents_api_production__kind__get": { method: "GET", path: "/api/production/{kind}" },
  "create_api_production__kind__post": { method: "POST", path: "/api/production/{kind}" },
  "delete_api_production__kind___document_id__delete": { method: "DELETE", path: "/api/production/{kind}/{document_id}" },
  "document_api_production__kind___document_id__get": { method: "GET", path: "/api/production/{kind}/{document_id}" },
  "update_api_production__kind___document_id__put": { method: "PUT", path: "/api/production/{kind}/{document_id}" },
  "change_api_production__kind___document_id___action__post": { method: "POST", path: "/api/production/{kind}/{document_id}/{action}" },
  "create_return_dedup_staging_api_publications_return_dedup_staging_post": { method: "POST", path: "/api/publications/return-dedup-staging" },
  "get_return_dedup_staging_api_publications_return_dedup_staging__job_id__get": { method: "GET", path: "/api/publications/return-dedup-staging/{job_id}" },
  "retry_return_dedup_staging_api_publications_return_dedup_staging__job_id__retry_post": { method: "POST", path: "/api/publications/return-dedup-staging/{job_id}/retry" },
  "preview_return_initialization_api_publications_return_initialization_get": { method: "GET", path: "/api/publications/return-initialization" },
  "initialize_returns_api_publications_return_initialization_post": { method: "POST", path: "/api/publications/return-initialization" },
  "export_published_details_api_published_details_export_csv_get": { method: "GET", path: "/api/published-details/export.csv" },
  "published_details_range_api_published_details_range_get": { method: "GET", path: "/api/published-details/range" },
  "published_detail_rows_api_published_details_rows_get": { method: "GET", path: "/api/published-details/rows" },
  "published_detail_summaries_api_published_details_summaries_get": { method: "GET", path: "/api/published-details/summaries" },
  "store_choices_api_stores_get": { method: "GET", path: "/api/stores" },
  "current_store_api_stores_current_get": { method: "GET", path: "/api/stores/current" },
  "run_validation_api_validation_runs__version_id__post": { method: "POST", path: "/api/validation-runs/{version_id}" },
  "list_versions_api_versions_get": { method: "GET", path: "/api/versions" },
  "get_version_api_versions__version_id__get": { method: "GET", path: "/api/versions/{version_id}" },
  "get_version_rows_api_versions__version_id__rows_get": { method: "GET", path: "/api/versions/{version_id}/rows" },
  "get_date_workbench_api_workbench_dates__report_date__get": { method: "GET", path: "/api/workbench/dates/{report_date}" },
  "create_workbench_revision_api_workbench_dates__report_date___report_type__revision_post": { method: "POST", path: "/api/workbench/dates/{report_date}/{report_type}/revision" },
  "upload_workbench_import_api_workbench_imports_post": { method: "POST", path: "/api/workbench/imports" },
  "list_pending_workbench_imports_api_workbench_imports_pending_get": { method: "GET", path: "/api/workbench/imports/pending" },
  "get_workbench_import_api_workbench_imports__batch_id__get": { method: "GET", path: "/api/workbench/imports/{batch_id}" },
  "confirm_workbench_import_api_workbench_imports__batch_id__confirm_post": { method: "POST", path: "/api/workbench/imports/{batch_id}/confirm" },
  "get_workbench_changes_api_workbench_versions__version_id__changes_get": { method: "GET", path: "/api/workbench/versions/{version_id}/changes" },
  "set_workbench_cell_api_workbench_versions__version_id__rows__row_id__cells__column_id__patch": { method: "PATCH", path: "/api/workbench/versions/{version_id}/rows/{row_id}/cells/{column_id}" },
  "undo_workbench_cell_api_workbench_versions__version_id__undo_post": { method: "POST", path: "/api/workbench/versions/{version_id}/undo" },
} as const;

export interface operations {
  "list_audit_events_api_admin_audit_events_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "limit"?: number; "offset"?: number; "event_type"?: string | null; "actor_user_id"?: number | null; "site_id"?: number | null; };
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: components["schemas"]["AuditEventPageResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "rollback_dataset_api_admin_datasets__dataset_id__rollback_post": {
    security: "SessionCookie";
    path: { "dataset_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; "X-Store-Id"?: number | null; };
    requestBody: components["schemas"]["RollbackRequest"];
    responses: {
      200: components["schemas"]["PublicationCommandResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "force_rebuild_draft_api_admin_drafts__version_id__force_rebuild_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ForceRebuildDraftRequest"];
    responses: {
      201: components["schemas"]["DraftMutationResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "maintenance_status_api_admin_maintenance_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: components["schemas"]["MaintenanceStatusResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_undoable_published_moves_api_admin_published_moves_undoable_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Array<components["schemas"]["UndoablePublishedMoveResponse"]>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "undo_published_move_api_admin_published_moves__move_command_id__undo_post": {
    security: "SessionCookie";
    path: { "move_command_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; "X-Store-Id"?: number | null; };
    requestBody: components["schemas"]["UndoPublishedMoveRequest"];
    responses: {
      200: components["schemas"]["PublicationCommandResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "finalize_published_move_api_admin_published_moves__move_revision_operation_token__finalize_post": {
    security: "SessionCookie";
    path: { "move_revision_operation_token": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; "X-Store-Id"?: number | null; };
    requestBody: components["schemas"]["FinalizePublishedMoveRequest"];
    responses: {
      200: components["schemas"]["PublicationCommandResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_roles_api_admin_roles_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: Array<components["schemas"]["RoleResponse"]>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_site_config_versions_api_admin_site_config_versions_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "site_id"?: number | null; };
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: Array<components["schemas"]["SiteConfigVersionResponse"]>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_site_config_version_api_admin_site_config_versions_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CreateSiteConfigVersionRequest"];
    responses: {
      201: components["schemas"]["SiteConfigVersionResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "store_report_sources_api_admin_store_report_sources_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "activate_setup_api_admin_store_setup_activate_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ActivateRequest"];
    responses: {
      200: components["schemas"]["StoreCommandResult"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_setup_api_admin_store_setup_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["SetupRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_stores_api_admin_stores_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_store_api_admin_stores_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["StoreRequest"];
    responses: {
      200: components["schemas"]["StoreCommandResult"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "update_store_api_admin_stores__store_id__put": {
    security: "SessionCookie";
    path: { "store_id": number; };
    query: Record<string, never>;
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["UpdateStoreRequest"];
    responses: {
      200: components["schemas"]["StoreCommandResult"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "bind_store_scope_api_admin_stores__store_id__report_scope_post": {
    security: "SessionCookie";
    path: { "store_id": number; };
    query: Record<string, never>;
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["BindScopeRequest"];
    responses: {
      200: components["schemas"]["StoreCommandResult"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "store_users_api_admin_stores__store_id__users_get": {
    security: "SessionCookie";
    path: { "store_id": number; };
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "set_store_access_api_admin_stores__store_id__users__user_id__put": {
    security: "SessionCookie";
    path: { "store_id": number; "user_id": number; };
    query: Record<string, never>;
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["StoreAccessRequest"];
    responses: {
      200: components["schemas"]["StoreCommandResult"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_users_api_admin_users_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: Array<components["schemas"]["UserResponse"]>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_user_api_admin_users_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CreateUserRequest"];
    responses: {
      201: components["schemas"]["UserResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "update_user_api_admin_users__user_id__patch": {
    security: "SessionCookie";
    path: { "user_id": number; };
    query: Record<string, never>;
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["UpdateUserRequest"];
    responses: {
      200: components["schemas"]["UserResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_published_move_revision_api_admin_versions__version_id__move_date_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CreatePublishedMoveRequest"];
    responses: {
      201: components["schemas"]["DraftCommandResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "access_status_api_analytics_access_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "all_members"?: boolean; };
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: components["schemas"]["AccessResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_grant_api_analytics_access_grants_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CreateGrantRequest"];
    responses: {
      201: components["schemas"]["GrantResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "change_expiry_api_analytics_access_grants__grant_id__expiry_patch": {
    security: "SessionCookie";
    path: { "grant_id": string; };
    query: Record<string, never>;
    headers: { "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ExpiryRequest"];
    responses: {
      200: components["schemas"]["GrantResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "change_grant_api_analytics_access_grants__grant_id___action__post": {
    security: "SessionCookie";
    path: { "grant_id": string; "action": "activate" | "rotate" | "revoke"; };
    query: Record<string, never>;
    headers: { "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ChangeGrantRequest"];
    responses: {
      200: components["schemas"]["SecretGrantResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "issue_login_csrf_token_api_auth_csrf_get": {
    security: "public";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: components["schemas"]["CsrfTokenResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "login_api_auth_login_post": {
    security: "public";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["LoginRequest"];
    responses: {
      200: components["schemas"]["LoginResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "logout_api_auth_logout_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      204: void;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "current_user_api_auth_me_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: components["schemas"]["CurrentUserResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "admin_lookup_catalog_command_api_catalog_admin_commands__operation_token__lookup_post": {
    security: "SessionCookie";
    path: { "operation_token": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["AdminCommandLookupRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_categories_api_catalog_categories_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_category_api_catalog_categories_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CategoryCreateRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "update_category_api_catalog_categories__category_id__put": {
    security: "SessionCookie";
    path: { "category_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CategoryUpdateRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_catalog_command_api_catalog_commands__operation_token__get": {
    security: "SessionCookie";
    path: { "operation_token": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_catalog_evidence_api_catalog_evidence_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "version_id"?: number | null; "import_id"?: number | null; "page"?: number; "page_size"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_catalog_export_api_catalog_exports_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CreateCatalogExportRequest"];
    responses: {
      202: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_latest_catalog_export_api_catalog_exports_latest_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_catalog_export_api_catalog_exports__export_id__get": {
    security: "SessionCookie";
    path: { "export_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "download_catalog_export_api_catalog_exports__export_id__file_get": {
    security: "SessionCookie";
    path: { "export_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "resume_catalog_export_api_catalog_exports__export_id__resume_post": {
    security: "SessionCookie";
    path: { "export_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ResumeCatalogExportRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_catalog_imports_api_catalog_imports_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "page"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "upload_catalog_import_api_catalog_imports_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Original-Filename": string; "Content-Length": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      202: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_import_from_export_api_catalog_imports_from_export_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["FromExportImportRequest"];
    responses: {
      201: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_catalog_import_api_catalog_imports__import_id__get": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_catalog_import_api_catalog_imports__import_id__approval_preview_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ImportRevisionRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "approve_catalog_import_api_catalog_imports__import_id__approve_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ApproveImportRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "apply_catalog_decisions_api_catalog_imports__import_id__decisions_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ApplyDecisionsRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "download_catalog_import_file_api_catalog_imports__import_id__file_get": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_catalog_identity_owners_api_catalog_imports__import_id__identity_owners__row_key__get": {
    security: "SessionCookie";
    path: { "import_id": number; "row_key": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "rebase_catalog_import_api_catalog_imports__import_id__rebase_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["RebaseImportRequest"];
    responses: {
      201: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "reject_catalog_import_api_catalog_imports__import_id__reject_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ImportReasonRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "resume_catalog_import_api_catalog_imports__import_id__resume_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ResumeImportRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_catalog_import_rows_api_catalog_imports__import_id__rows__section__get": {
    security: "SessionCookie";
    path: { "import_id": number; "section": "styles" | "skus" | "mappings" | "exceptions" | "evidence"; };
    query: { "page"?: number; "page_size"?: number; "workflow_revision"?: number | null; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "reveal_draft_source_api_catalog_imports__import_id__source_identifiers__source_ref_id__get": {
    security: "SessionCookie";
    path: { "import_id": number; "source_ref_id": string; };
    query: { "workflow_revision": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "submit_catalog_import_api_catalog_imports__import_id__submit_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ImportRevisionRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "validate_catalog_import_api_catalog_imports__import_id__validate_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ImportRevisionRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "withdraw_catalog_import_api_catalog_imports__import_id__withdraw_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ImportReasonRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "current_platform_status_api_catalog_listing_sources_platform_status_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "style_platform_status_api_catalog_listing_sources_styles__style_id__status_get": {
    security: "SessionCookie";
    path: { "style_id": number | null; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "upload_listing_api_catalog_listing_sources_uploads_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "sku_policy"?: "legacy" | "style-color-size-v1"; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Original-Filename": string; "Content-Length": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      201: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "detail_api_catalog_listing_sources__import_id__get": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "history_page"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "compare_api_catalog_listing_sources__import_id__compare_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, number>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_api_catalog_listing_sources__import_id__preview_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ListingPreviewRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "product_ownership_api_catalog_product_ownership_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "group"?: "pending" | "unassigned"; "page"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "recent_sources_api_catalog_production_sources_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_api_catalog_production_sources_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CreateProductionSource"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "capabilities_api_catalog_production_sources_capabilities_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "parse_source_api_catalog_production_sources_parse_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ParseProductionSource"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_api_catalog_production_sources_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ProductionSource"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "source_template_api_catalog_production_sources_template_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "rebase_api_catalog_production_sources__import_id__rebase_post": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["RebaseProductionSource"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "report_product_matching_api_catalog_report_matching__version_id__get": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_return_dedup_groups_api_catalog_return_dedup_groups_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "status"?: "unresolved" | "resolved" | "all"; "page"?: number; "page_size"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["ReturnDedupGroupPageResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "decide_return_dedup_group_api_catalog_return_dedup_groups__group_id__decision_post": {
    security: "SessionCookie";
    path: { "group_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; "X-Store-Id"?: number | null; };
    requestBody: components["schemas"]["ReturnDedupDecisionRequest"];
    responses: {
      200: components["schemas"]["ReturnDedupDecisionResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "reveal_approved_source_api_catalog_source_identifiers__source_ref_id__get": {
    security: "SessionCookie";
    path: { "source_ref_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_catalog_scope_api_catalog_source_scope_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["CatalogScopeStatusResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "confirm_catalog_scope_api_catalog_source_scope_confirm_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ConfirmCatalogScopeRequest"];
    responses: {
      200: components["schemas"]["CatalogScopeStatusResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_display_name_api_catalog_source_scope_display_name_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "rename_display_name_api_catalog_source_scope_display_name_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["RenameCatalogScopeRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_style_change_api_catalog_style_change_drafts__draft_id__get": {
    security: "SessionCookie";
    path: { "draft_id": number; };
    query: { "ownership"?: "store" | "unassigned"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "approve_style_change_api_catalog_style_change_drafts__draft_id__approve_post": {
    security: "SessionCookie";
    path: { "draft_id": number; };
    query: { "ownership"?: "store" | "unassigned"; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["StyleChangeApproveRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_catalog_styles_api_catalog_styles_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "contract_version"?: number; "report_source_scope_id"?: number | null; "ownership"?: "store" | "unassigned"; "picker"?: boolean; "search"?: string; "page"?: number; "page_size"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_catalog_style_api_catalog_styles__style_id__get": {
    security: "SessionCookie";
    path: { "style_id": number; };
    query: { "contract_version"?: number; "report_source_scope_id"?: number | null; "ownership"?: "store" | "unassigned"; "picker"?: boolean; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_style_change_api_catalog_styles__style_id__change_drafts_post": {
    security: "SessionCookie";
    path: { "style_id": number; };
    query: { "ownership"?: "store" | "unassigned"; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["StyleChangeDraftRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_catalog_name_suggestions_api_catalog_styles__style_id__name_suggestions_get": {
    security: "SessionCookie";
    path: { "style_id": number; };
    query: { "ownership"?: "store" | "unassigned"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "confirm_product_ownership_api_catalog_styles__style_id__ownership_post": {
    security: "SessionCookie";
    path: { "style_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["OwnershipConfirm"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_product_ownership_api_catalog_styles__style_id__ownership_preview_post": {
    security: "SessionCookie";
    path: { "style_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["OwnershipTarget"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_catalog_style_pending_items_api_catalog_styles__style_id__pending_items_get": {
    security: "SessionCookie";
    path: { "style_id": number; };
    query: { "ownership"?: "store" | "unassigned"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_catalog_tasks_api_catalog_tasks_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "kind"?: "all" | "review" | "attention"; "status"?: string | null; "scope_id"?: number | null; "q"?: string; "page"?: number; "page_size"?: number; "updated_from"?: string | null; "updated_to"?: string | null; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_catalog_unmatched_api_catalog_unmatched_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "page"?: number; "page_size"?: number; "from"?: string | null; "to"?: string | null; "return_basis"?: "report_date" | "event_date"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "report_selection_save_api_catalog_unmatched_selection_candidates_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["SaveReportSelection"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "report_selection_recheck_source_api_catalog_unmatched_selection_candidates__import_id__source_get": {
    security: "SessionCookie";
    path: { "import_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "report_selection_context_api_catalog_unmatched_selection_context_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ReportSource"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "report_selection_preview_api_catalog_unmatched_selection_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ReportSelection"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_catalog_variant_evidence_api_catalog_variants__sku_id__evidence_get": {
    security: "SessionCookie";
    path: { "sku_id": number; };
    query: { "page"?: number; "page_size"?: number; "ownership"?: "store" | "unassigned"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_catalog_variant_seller_skus_api_catalog_variants__sku_id__seller_skus_get": {
    security: "SessionCookie";
    path: { "sku_id": number; };
    query: { "page"?: number; "page_size"?: number; "ownership"?: "store" | "unassigned"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_catalog_versions_api_catalog_versions_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_catalog_version_diff_api_catalog_versions__version_id__diff_get": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "restore_catalog_version_api_catalog_versions__version_id__restore_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["RestoreCatalogVersionRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "analysis_fields_api_dashboard_analysis_fields_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "daily_ledger_api_dashboard_daily_ledger_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from": string; "to": string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["DailyLedgerResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "product_card_api_dashboard_product_card__style_code__get": {
    security: "SessionCookie";
    path: { "style_code": string; };
    query: { "from": string; "to": string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["ProductCardResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "product_ledger_api_dashboard_product_ledger_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from": string; "to": string; "search"?: string | null; "sort"?: "sales" | "units_ordered" | "sessions" | "conversion_rate" | "return_quantity" | "published_days" | "latest_published_date" | "style_code" | "product_name"; "direction"?: "asc" | "desc"; "page"?: number; "page_size"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["ProductLedgerResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "products_api_dashboard_products_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from": string; "to": string; "limit"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["ProductDashboard"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "return_comments_api_dashboard_return_comments_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from_date": string; "to_date": string; "style_ids"?: Array<string>; "sku_ids"?: Array<string>; "return_basis"?: "event_date" | "report_date"; "dimension"?: "style" | "sku"; "include_inactive"?: boolean; "filter_reason"?: boolean; "reason_code"?: string | null; "view"?: "summary" | "previews" | "detail"; "page_size"?: number; "page"?: number; "offset"?: number; "source_key_id"?: string | null; "text_offset"?: number; "expected_snapshot"?: string | null; "read_reference"?: string | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["ReturnCommentsResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "returns_api_dashboard_returns_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from": string; "to": string; "basis"?: "report_date" | "event_date"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["ReturnDashboard"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "sales_availability_api_dashboard_sales_availability_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from"?: string | null; "to"?: string | null; "page"?: number; "page_size"?: number; "expected_snapshot"?: string | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["SalesAvailabilityResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "identity_links_api_dashboard_sales_identity_links_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "style_id": string; "knowledge_base_id"?: string | null; "current_knowledge_revision"?: string | null; "page"?: number; "page_size"?: number; "expected_snapshot"?: string | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["LinkResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "confirm_identity_link_api_dashboard_sales_identity_links_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["LinkConfirmation"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "sales_records_api_dashboard_sales_records_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from": string; "to": string; "style_ids"?: Array<string> | null; "sku_ids"?: Array<string> | null; "fact_basis"?: "current" | "catalog_snapshot"; "return_basis"?: "event_date" | "report_date"; "catalog_version"?: string | null; "report_type"?: "business_report" | "return_report"; "page"?: number; "page_size"?: number; "expected_snapshot"?: string | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["SalesRecordsResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "sales_report_api_dashboard_sales_report_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "cycle"?: components["schemas"]["ReportCycle"]; "anchor_date": string; "as_of"?: string | null; "from_date"?: string | null; "to_date"?: string | null; "comparison"?: "previous" | "year_over_year" | "none"; "comparison_modes"?: Array<"previous" | "year_over_year"> | null; "comparison_dates"?: Array<string> | null; "trend_periods"?: number; "style_ids"?: Array<components["schemas"]["StableId"]> | null; "sku_ids"?: Array<components["schemas"]["StableId"]> | null; "dimension"?: "style" | "sku"; "return_basis"?: "event_date" | "report_date"; "ranking_limit"?: number; "include_inactive"?: boolean; "include_reason_rankings"?: boolean; "entity_trend"?: boolean; "include_return_sales_ratio"?: boolean; "entity_periods"?: "all" | "comparison"; "breakdown"?: "day" | "week" | "month" | "quarter" | null; "trend_basis"?: "calendar" | "same_elapsed"; "sections"?: Array<"summary" | "comparisons" | "trend" | "rankings" | "reasons" | "entities">; "expected_source"?: string | null; "view"?: "report" | "entities" | "sources" | "calendar" | "brief" | "quality" | "ranking"; "quality_filter"?: "all" | "missing" | "unmapped" | "excluded" | null; "page"?: number; "page_size"?: number; "expected_snapshot"?: string | null; "ranking_by"?: "returns" | "reason" | "units"; "reason_code"?: string | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["SalesReportResponse"] | components["schemas"]["SalesReportSourcesResponse"] | components["schemas"]["SalesReportCalendarResponse"] | components["schemas"]["SalesReportQualityResponse"] | components["schemas"]["SalesReportBriefResponse"] | components["schemas"]["SalesReportRankingResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "store_inventory_summary_api_dashboard_store_inventory_summary_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_ids": Array<number>; };
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "store_sales_summary_api_dashboard_store_sales_summary_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_ids": Array<number>; "from_date": string; "to_date": string; "return_basis"?: "event_date" | "report_date"; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "style_ledger_api_dashboard_style_ledger_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from"?: string | null; "to"?: string | null; "category_id"?: number | null; "search"?: string | null; "style_ids"?: Array<string> | null; "sku_ids"?: Array<string> | null; "sort"?: "style_code" | "standard_name" | "units" | "sales" | "returns" | "sessions" | "conversion"; "direction"?: "asc" | "desc"; "page"?: number; "page_size"?: number; "catalog_version"?: string | null; "fact_basis"?: components["schemas"]["FactBasis"]; "return_basis"?: components["schemas"]["ReturnBasis"]; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["StyleLedgerResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "style_readiness_api_dashboard_style_readiness_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["AnalyticsReadiness"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "sales_analysis_api_dashboard_styles__style_id__analysis_get": {
    security: "SessionCookie";
    path: { "style_id": string; };
    query: { "from": string; "to": string; "sku_id"?: string | null; "grain"?: "day" | "week" | "month" | "quarter" | "year"; "dimension"?: "total" | "color" | "size" | "sku"; "fact_basis"?: "current" | "catalog_snapshot"; "return_basis"?: "event_date" | "report_date"; "catalog_version"?: string | null; "include_source_fields"?: boolean; "report_type"?: "business_report" | "return_report"; "page"?: number; "page_size"?: number; "expected_snapshot"?: string | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["SalesAnalysisResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "sales_analysis_preview_api_dashboard_styles__style_id__analysis_preview_get": {
    security: "SessionCookie";
    path: { "style_id": string; };
    query: { "result_view"?: "summary" | "trend" | "breakdown"; "include_auxiliary"?: boolean; "include_source_fields"?: boolean; "from": string; "to": string; "sku_id"?: string | null; "grain"?: "day" | "week" | "month" | "quarter" | "year"; "dimension"?: "total" | "color" | "size" | "sku"; "fact_basis"?: "current" | "catalog_snapshot"; "return_basis"?: "event_date" | "report_date"; "catalog_version"?: string | null; "report_type"?: "business_report" | "return_report"; "page"?: number; "page_size"?: number; "expected_snapshot"?: string | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "style_card_api_dashboard_styles__style_id__card_get": {
    security: "SessionCookie";
    path: { "style_id": string; };
    query: { "contract_version"?: number; "from"?: string | null; "to"?: string | null; "metric"?: components["schemas"]["MetricName"]; "dimension"?: components["schemas"]["SeriesDimension"]; "color_key"?: string | null; "series"?: string | null; "catalog_version"?: string | null; "fact_basis"?: components["schemas"]["FactBasis"]; "return_basis"?: components["schemas"]["ReturnBasis"]; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["StyleCardResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "summary_api_dashboard_summary_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from": string; "to": string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["DashboardSummary"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_calendar_entries_api_data_calendar_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from": string; "to": string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Array<components["schemas"]["CalendarEntryResponse"]>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_calendar_days_api_data_calendar_days_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "from": string; "to": string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Array<components["schemas"]["CalendarDayResponse"]>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_site_context_api_data_calendar_site_context_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: components["schemas"]["SiteContextResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "materialize_baseline_api_datasets_materialize_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["MaterializeBaselineRequest"];
    responses: {
      201: components["schemas"]["DraftMutationResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_merge_conflicts_api_datasets_merge_preview_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "target_version_id": number; "source_kind": "parse_baseline" | "dataset_version"; "source_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["MergePreviewResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "publish_dataset_api_datasets__dataset_id__publish_post": {
    security: "SessionCookie";
    path: { "dataset_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; "X-Store-Id"?: number | null; };
    requestBody: components["schemas"]["PublishRequest"];
    responses: {
      200: components["schemas"]["PublicationCommandResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_revision_api_datasets__dataset_id__revisions_post": {
    security: "SessionCookie";
    path: { "dataset_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CreateRevisionRequest"];
    responses: {
      201: components["schemas"]["DraftCommandResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_draft_head_api_drafts__version_id__get": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["DraftHeadResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "discard_draft_api_drafts__version_id__discard_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["DiscardDraftRequest"];
    responses: {
      200: components["schemas"]["DraftMutationResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "set_field_api_drafts__version_id__fields_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["SetFieldRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "restore_field_api_drafts__version_id__fields__field_name__restore_post": {
    security: "SessionCookie";
    path: { "version_id": number; "field_name": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["RestoreFieldRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "review_issue_api_drafts__version_id__issues__issue_id__review_post": {
    security: "SessionCookie";
    path: { "version_id": number; "issue_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ReviewIssueRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "mark_ready_api_drafts__version_id__mark_ready_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["MarkReadyRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_note_api_drafts__version_id__notes_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CreateNoteRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "revise_note_api_drafts__version_id__notes__note_key__revisions_post": {
    security: "SessionCookie";
    path: { "version_id": number; "note_key": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ReviseNoteRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "reassign_draft_date_api_drafts__version_id__reassign_date_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ReassignDraftDateRequest"];
    responses: {
      200: components["schemas"]["DraftMutationResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "return_to_draft_api_drafts__version_id__return_to_draft_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ReturnToDraftRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_review_workspace_api_drafts__version_id__review_workspace_get": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "changed_only"?: boolean; "row_state"?: "active" | "excluded" | "deleted" | null; "page"?: number; "page_size"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["ReviewWorkspaceResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "add_row_api_drafts__version_id__rows_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["AddRowRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "change_row_state_api_drafts__version_id__rows__row_id__state_post": {
    security: "SessionCookie";
    path: { "version_id": number; "row_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ChangeRowStateRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "health_live_api_health_live_get": {
    security: "public";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: Record<string, string>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "health_ready_api_health_ready_get": {
    security: "public";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "upload_import_api_imports_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_date"?: string | null; "site_config_version_id"?: number | null; "store_id"?: number | null; };
    headers: { "X-Original-Filename"?: string | null; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Blob;
    responses: {
      201: components["schemas"]["UploadResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_batch_reviews_api_imports_batch_reviews_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "page"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_preflight_api_imports_batch_reviews_preflight_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["PreflightRequest"];
    responses: {
      201: components["schemas"]["BatchReviewRunResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_batch_review_api_imports_batch_reviews__run_id__get": {
    security: "SessionCookie";
    path: { "run_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["BatchReviewRunResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "confirm_batch_review_api_imports_batch_reviews__run_id__confirm_post": {
    security: "SessionCookie";
    path: { "run_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ConfirmRequest"];
    responses: {
      200: components["schemas"]["BatchReviewRunResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "advance_batch_review_item_api_imports_batch_reviews__run_id__items__item_id__advance_post": {
    security: "SessionCookie";
    path: { "run_id": number; "item_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["BatchReviewItemResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "retry_batch_review_item_api_imports_batch_reviews__run_id__items__item_id__retry_post": {
    security: "SessionCookie";
    path: { "run_id": number; "item_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["RevisionRequest"];
    responses: {
      200: components["schemas"]["BatchReviewRunResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "pause_batch_review_api_imports_batch_reviews__run_id__pause_post": {
    security: "SessionCookie";
    path: { "run_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["RevisionRequest"];
    responses: {
      200: components["schemas"]["BatchReviewRunResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "resume_batch_review_api_imports_batch_reviews__run_id__resume_post": {
    security: "SessionCookie";
    path: { "run_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["RevisionRequest"];
    responses: {
      200: components["schemas"]["BatchReviewRunResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "change_import_date_api_imports__batch_id__change_date_post": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ChangeDateRequest"];
    responses: {
      204: void;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "confirm_parse_api_imports__batch_id__confirm_parse_post": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ConfirmParseRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inspect_import_api_imports__batch_id__inspect_post": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["InspectionResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_import_batch_notes_api_imports__batch_id__notes_get": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Array<components["schemas"]["ImportBatchNoteResponse"]>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_import_batch_note_api_imports__batch_id__notes_post": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CreateImportBatchNoteRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "revise_import_batch_note_api_imports__batch_id__notes__note_key__revisions_post": {
    security: "SessionCookie";
    path: { "batch_id": number; "note_key": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ReviseImportBatchNoteRequest"];
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "download_raw_file_api_imports__batch_id__raw_file_get": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Blob;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_raw_file_api_imports__batch_id__raw_file_preview_get": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "encoding"?: "utf-8-sig" | "utf-8" | "windows-1252"; "row_limit"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["RawFilePreviewResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "listing_api_manual_tables_batches_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "page"?: number; "kind"?: "inventory" | "orders" | "packing" | null; "target_url"?: string | null; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "upload_api_manual_tables_batches_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "kind": "inventory" | "orders" | "packing"; "filename": string; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "detail_api_manual_tables_batches__batch_id__get": {
    security: "SessionCookie";
    path: { "batch_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "export_api_manual_tables_batches__batch_id__export_post": {
    security: "SessionCookie";
    path: { "batch_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ExportRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "handoff_api_manual_tables_batches__batch_id__handoff_post": {
    security: "SessionCookie";
    path: { "batch_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["HandoffCommand"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "handoff_preview_api_manual_tables_batches__batch_id__handoff_preview_post": {
    security: "SessionCookie";
    path: { "batch_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["HandoffCommand"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "history_api_manual_tables_batches__batch_id__history_get": {
    security: "SessionCookie";
    path: { "batch_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "operation_api_manual_tables_batches__batch_id__operations__token__get": {
    security: "SessionCookie";
    path: { "batch_id": string; "token": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_api_manual_tables_batches__batch_id__preview_post": {
    security: "SessionCookie";
    path: { "batch_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["Command"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "save_api_manual_tables_batches__batch_id__save_post": {
    security: "SessionCookie";
    path: { "batch_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["Command"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "source_api_manual_tables_batches__batch_id__source_get": {
    security: "SessionCookie";
    path: { "batch_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "capabilities_api_manual_tables_capabilities_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "catalog_api_manual_tables_catalog_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "compare_batches_api_manual_tables_compare_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ComparisonRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "sample_api_manual_tables_examples__kind__get": {
    security: "SessionCookie";
    path: { "kind": "inventory" | "orders" | "packing"; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "profile_list_api_manual_tables_profiles_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "profile_save_api_manual_tables_profiles_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "profile_id"?: string | null; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ProfileRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "profile_save_api_manual_tables_profiles__profile_id__versions_post": {
    security: "SessionCookie";
    path: { "profile_id": string | null; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ProfileRequest"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "result_api_production_commands__token__get": {
    security: "SessionCookie";
    path: { "token": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "factories_api_production_factories_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_factory_api_production_factories_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "directory_detail_api_production_factories__entity_id__get": {
    security: "SessionCookie";
    path: { "entity_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "directory_save_api_production_factories__entity_id__put": {
    security: "SessionCookie";
    path: { "entity_id": number | null; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "fba_warehouse_bindings_api_production_fba_warehouse_bindings_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "bind_fba_warehouse_api_production_fba_warehouse_bindings__entity_id__put": {
    security: "SessionCookie";
    path: { "entity_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "batch_api_production_fba_batches__batch_id__get": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "analyze_receiving_api_production_fba_batches__batch_id__analyze_post": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "export_api_production_fba_batches__batch_id__export_get": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "original_api_production_fba_batches__batch_id__original_get": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "prepare_batch_api_production_fba_batches__batch_id__prepare_post": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "reimport_api_production_fba_batches__batch_id__reimport_post": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "receiving_rows_api_production_fba_batches__batch_id__rows_get": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "analysis_id": string; "page"?: number; "q"?: string; "category"?: "all" | "MATCHED" | "INDEPENDENT" | "PROCESSED" | "REVIEW"; "kind"?: "rows" | "groups"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "receiving_summary_api_production_fba_batches__batch_id__summary_get": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "approved_products_api_production_fba_catalog_products_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_source_scope_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "classifications_api_production_fba_classifications_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "view"?: string; "reason_code"?: string; "sku_id"?: string; "page"?: number; "page_size"?: number; "from"?: string; "to"?: string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "command_api_production_fba_commands__command__post": {
    security: "SessionCookie";
    path: { "command": "receiving-save" | "receiving-decisions" | "receiving-analyze" | "receipt-confirm-groups" | "receipt-link" | "receipt-track-create" | "receipt-track-record" | "receipt-track-import" | "receipt-track-review" | "receipt-track-reverse" | "inventory-report" | "transit-settle" | "transit-reverse" | "scopes" | "extend-identities" | "tracking" | "references" | "dispatch-plan" | "unified-save" | "unified-confirm" | "batch-save" | "batch-confirm" | "batch-abandon" | "batch-history" | "actions" | "action-reverse" | "quality" | "classification-correct" | "stocktake"; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "enable_sales_accounting_api_production_fba_daily_negative_enable_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "return_review_history_api_production_fba_daily_return_reviews_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "version_id": number; "source_row": number; "page"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "review_return_api_production_fba_daily_return_reviews_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_sales_accounting_api_production_fba_daily_sales_preview_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "published_daily_status_api_production_fba_daily_status_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_date": string; "report_type": "business_report" | "return_report"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "update_daily_api_production_fba_daily_sync_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "upload_daily_api_production_fba_daily_uploads_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "report_date": string; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Original-Filename": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_report_preview_api_production_fba_inventory_report_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_reports_api_production_fba_inventory_reports_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_report_original_api_production_fba_inventory_reports__scope_id___report_id__original_get": {
    security: "SessionCookie";
    path: { "scope_id": number; "report_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "mapping_preview_api_production_fba_mapping_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_source_scope_id"?: number | null; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "identity_original_api_production_fba_mapping_source__source_id__get": {
    security: "SessionCookie";
    path: { "source_id": string; };
    query: { "report_source_scope_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "opening_context_api_production_fba_opening_context_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "warehouse_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "receipt_tracking_api_production_fba_receipt_tracking_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "tracking_id"?: number | null; "page"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "receiving_events_api_production_fba_receiving_events_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "page"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "receiving_template_api_production_fba_receiving_template_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "reconciliation_export_api_production_fba_reconciliation_export_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "warehouse_id": number; "scope_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "snapshot_preview_api_production_fba_snapshot_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_source_scope_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "state_api_production_fba_state_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "warehouse_id": number; "stock_projection"?: "full" | "balances"; "projection"?: "full" | "overview" | "movements"; "scope_id"?: number | null; "sku_id"?: number | null; "page"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "transit_opening_api_production_fba_transit_opening_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "upload_api_production_fba_uploads_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "scope_id": number; "prepare"?: boolean; "shipment_id"?: number | null; "analysis_mode"?: "legacy" | "auto"; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Original-Filename": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "confirm_preview_api_production_files_previews__preview_id__confirm_post": {
    security: "SessionCookie";
    path: { "preview_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "export_api_production_files__kind__export_get": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments" | "summary"; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_api_production_files__kind__preview_post": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments"; };
    query: { "mode": "create" | "correct"; "filename"?: string; "target_id"?: string; "reason"?: string; "manual_source_note"?: string; "overage_reason"?: string; "workbench_order"?: boolean; "store_attribution"?: "BOUND" | "UNASSIGNED"; "factory_id"?: string; "receipt_warehouse_id"?: string; "receipt_owner_id"?: string; "destination"?: string; "destination_id"?: string; "destination_type"?: string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "template_api_production_files__kind__template_get": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments"; };
    query: { "version"?: "v1" | "v2" | "v3" | "v4" | "v5"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_export_api_production_inventory_export_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "source_digest": string; "review_id"?: string | null; "revision"?: number | null; "source_only"?: boolean; "q"?: string; "focus"?: "" | "identity" | "quantity" | "extra"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_start_api_production_inventory_reviews_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["StartReview"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_current_api_production_inventory_reviews_current_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_detail_api_production_inventory_reviews__review_id__get": {
    security: "SessionCookie";
    path: { "review_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_save_api_production_inventory_reviews__review_id__commands_post": {
    security: "SessionCookie";
    path: { "review_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["SaveCommand"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_history_api_production_inventory_reviews__review_id__history_get": {
    security: "SessionCookie";
    path: { "review_id": string; };
    query: { "before_revision"?: number; "limit"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_operation_api_production_inventory_reviews__review_id__operations__operation_id__get": {
    security: "SessionCookie";
    path: { "review_id": string; "operation_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_preview_api_production_inventory_reviews__review_id__preview_post": {
    security: "SessionCookie";
    path: { "review_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["PreviewCommand"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_product_match_api_production_inventory_reviews__review_id__product_match_get": {
    security: "SessionCookie";
    path: { "review_id": string; };
    query: { "expected_revision": number; "source_key": string; "size": "XS" | "S" | "M" | "L" | "XL" | "XXL" | "3XL"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "stocktake_snapshot_api_production_inventory_snapshot_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "dispatch_availability_api_production_inventory_availability_batch_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: components["schemas"]["DispatchAvailabilityInput"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "count_exchange_export_api_production_inventory_count_exchange_export_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "warehouse_id": number; "owner_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "count_exchange_preview_api_production_inventory_count_exchange_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "warehouse_id": number; "owner_id": number; "filename"?: string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_count_preview_api_production_inventory_count_table_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "warehouse_id": number; "owner_id": number; "filename"?: string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "inventory_count_template_api_production_inventory_count_table_template_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "warehouse_id": number; "owner_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "destination_preview_api_production_inventory_destination_files_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "shipment_id": number; "filename": string; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "destination_template_api_production_inventory_destination_files_template_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "shipment_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "destination_export_api_production_inventory_destination_files__receipt_id__export_get": {
    security: "SessionCookie";
    path: { "receipt_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "destination_receipt_api_production_inventory_destination_receipts__receipt_id__get": {
    security: "SessionCookie";
    path: { "receipt_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "destination_original_api_production_inventory_destination_uploads__upload_id__original_get": {
    security: "SessionCookie";
    path: { "upload_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "stock_document_api_production_inventory_documents__document_id__get": {
    security: "SessionCookie";
    path: { "document_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "opening_table_parse_api_production_inventory_opening_table_parse_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "filename"?: string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "opening_table_source_api_production_inventory_opening_table_source__source_id__get": {
    security: "SessionCookie";
    path: { "source_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "opening_table_template_api_production_inventory_opening_table_template_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "stock_opening_api_production_inventory_openings__action__post": {
    security: "SessionCookie";
    path: { "action": "preview" | "confirm"; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "overview_sheet_api_production_inventory_overview_sheet_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "overview_sheet_details_api_production_inventory_overview_sheet_details_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "overview_sheet_export_api_production_inventory_overview_sheet_export_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "overview_sheet_options_api_production_inventory_overview_sheet_options_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "stock_read_api_production_inventory__resource__get": {
    security: "SessionCookie";
    path: { "resource": "availability" | "documents" | "loans" | "plans" | "forecast" | "history" | "reservations" | "holds" | "destination-state" | "transport-state" | "warehouse-transit" | "transit-batches" | "progress-chains" | "sku-locations" | "transport-summary" | "display-settings" | "destination-shipments" | "destination-receipts"; };
    query: { "shipment_id"?: number | null; "sku_id"?: number | null; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "stock_create_api_production_inventory__resource__post": {
    security: "SessionCookie";
    path: { "resource": "display-settings" | "documents" | "reservations" | "holds" | "plans" | "destination-bindings" | "transport-records" | "transport-events" | "destination-receipts" | "destination-settlements"; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "stock_change_api_production_inventory__resource___document_id___action__post": {
    security: "SessionCookie";
    path: { "resource": "documents" | "reservations" | "holds" | "loans" | "plans" | "destination-receipts" | "destination-settlements" | "transport-records" | "transport-events"; "document_id": number; "action": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "production_correction_confirm_api_production_order_production_corrections_confirm_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ProductionCorrectionInput"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "production_correction_preview_api_production_order_production_corrections_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ProductionCorrectionInput"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "production_receipt_pending_api_production_order_production_receipt_pending_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "order_source_samples_api_production_order_source_drafts_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "order_source_detail_api_production_order_source_drafts__sample_id__get": {
    security: "SessionCookie";
    path: { "sample_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "order_source_save_api_production_order_source_drafts__sample_id__post": {
    security: "SessionCookie";
    path: { "sample_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["SaveSourceDraft"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "order_store_assignment_preview_api_production_orders__document_id__store_assignment_get": {
    security: "SessionCookie";
    path: { "document_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "workbench_table_preview_api_production_orders__document_id__tables__operation__preview_post": {
    security: "SessionCookie";
    path: { "document_id": number; "operation": "receipt" | "packing"; };
    query: { "expected_revision": string; "filename"?: string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "workbench_template_api_production_orders__document_id__tables__operation__template_get": {
    security: "SessionCookie";
    path: { "document_id": number; "operation": "receipt" | "packing"; };
    query: { "expected_revision": string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "order_table_export_api_production_orders__order_id__table_get": {
    security: "SessionCookie";
    path: { "order_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "production_status_presets_api_production_production_status_presets_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "save_production_status_presets_api_production_production_status_presets_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "receipt_batch_sources_api_production_receipt_batches_sources_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "orders": string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "receipt_batch_preview_api_production_receipt_batches_table_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "orders": string; "filename"?: string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "receipt_batch_template_api_production_receipt_batches_table_template_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "orders": string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "shipment_source_detail_api_production_shipment_source_drafts__source_id__get": {
    security: "SessionCookie";
    path: { "source_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "shipment_source_save_api_production_shipment_source_drafts__source_id__post": {
    security: "SessionCookie";
    path: { "source_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["SavePackingDraft"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "warehouse_dispatch_combine_api_production_shipments_table_combine_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["DispatchSourcesInput"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "warehouse_dispatch_preview_api_production_shipments_table_preview_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "warehouse_id": number; "owner_id": number; "filename"?: string; "layout"?: "standard" | "packing_totals"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "warehouse_dispatch_review_save_api_production_shipments_table_reviews_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["DispatchReviewInput"];
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "warehouse_dispatch_review_read_api_production_shipments_table_reviews__review_id__get": {
    security: "SessionCookie";
    path: { "review_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "warehouse_dispatch_original_api_production_shipments_table_sources__source_id__get": {
    security: "SessionCookie";
    path: { "source_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "warehouse_dispatch_template_api_production_shipments_table_template_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "warehouse_id": number; "owner_id": number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "skus_api_production_skus_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "contract_version"?: number; "all_stores"?: boolean; "report_source_scope_id"?: number | null; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "source_draft_list_api_production_source_drafts_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "source_draft_upload_api_production_source_drafts__kind__upload_post": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments"; };
    query: { "filename"?: string; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "source_check_api_production_sources__kind__check_post": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments"; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "summary_api_production_summary_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "table_baseline_read_api_production_table_baselines__baseline_id__get": {
    security: "SessionCookie";
    path: { "baseline_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "table_baseline_original_api_production_table_baselines__baseline_id__original_get": {
    security: "SessionCookie";
    path: { "baseline_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "warehouse_access_api_production_warehouse_access_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "warehouse_access_save_api_production_warehouse_access__entity_id__put": {
    security: "SessionCookie";
    path: { "entity_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "warehouses_api_production_warehouses_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "directory_save_api_production_warehouses_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "entity_id"?: number | null; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "directory_detail_api_production_warehouses__entity_id__get": {
    security: "SessionCookie";
    path: { "entity_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "directory_save_api_production_warehouses__entity_id__put": {
    security: "SessionCookie";
    path: { "entity_id": number | null; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "workbench_api_production_workbench_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_documents_api_production__kind__get": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments"; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_api_production__kind__post": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments"; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "delete_api_production__kind___document_id__delete": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments"; "document_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "document_api_production__kind___document_id__get": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments"; "document_id": number; };
    query: { "order_view"?: "store" | "factory"; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "update_api_production__kind___document_id__put": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments"; "document_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "change_api_production__kind___document_id___action__post": {
    security: "SessionCookie";
    path: { "kind": "orders" | "shipments"; "document_id": number; "action": "confirm" | "correct" | "void" | "demand-changes" | "close-tracking" | "reopen-tracking" | "allocation-corrections" | "production-progress" | "complete-production" | "reopen-production" | "assign-store"; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Record<string, unknown>;
    responses: {
      200: unknown;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_return_dedup_staging_api_publications_return_dedup_staging_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; "X-Store-Id"?: number | null; };
    requestBody: components["schemas"]["ReturnDedupStagingRequest"];
    responses: {
      202: components["schemas"]["ReturnDedupStagingResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_return_dedup_staging_api_publications_return_dedup_staging__job_id__get": {
    security: "SessionCookie";
    path: { "job_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["ReturnDedupStagingResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "retry_return_dedup_staging_api_publications_return_dedup_staging__job_id__retry_post": {
    security: "SessionCookie";
    path: { "job_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; "X-Store-Id"?: number | null; };
    requestBody: components["schemas"]["ReturnDedupRetryRequest"];
    responses: {
      200: components["schemas"]["ReturnDedupStagingResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "preview_return_initialization_api_publications_return_initialization_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["ReturnInitializationPreview"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "initialize_returns_api_publications_return_initialization_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-CSRF-Token"?: string | null; "X-Store-Id"?: number | null; };
    requestBody: components["schemas"]["ReturnInitializationRequest"];
    responses: {
      202: components["schemas"]["ReturnDedupStagingResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "export_published_details_api_published_details_export_csv_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_type": components["schemas"]["ReportType"]; "from": string; "to": string; "scope_token": string; "column_id": Array<string>; "search"?: string | null; "sort_column_id"?: string | null; "direction"?: "asc" | "desc"; "report_date"?: string | null; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Blob;
      403: components["schemas"]["ApiErrorResponse"];
      409: components["schemas"]["ApiErrorResponse"];
      422: components["schemas"]["ApiErrorResponse"];
      500: components["schemas"]["ApiErrorResponse"];
    };
  };
  "published_details_range_api_published_details_range_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_type": components["schemas"]["ReportType"]; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["PublishedRangeResponse"];
      403: components["schemas"]["ApiErrorResponse"];
      409: components["schemas"]["ApiErrorResponse"];
      422: components["schemas"]["ApiErrorResponse"];
      500: components["schemas"]["ApiErrorResponse"];
    };
  };
  "published_detail_rows_api_published_details_rows_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_type": components["schemas"]["ReportType"]; "from": string; "to": string; "search"?: string | null; "sort_column_id"?: string | null; "direction"?: "asc" | "desc"; "page"?: number; "page_size"?: number; "scope_token"?: string | null; "report_date"?: string | null; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["PublishedRowsResponse"];
      403: components["schemas"]["ApiErrorResponse"];
      409: components["schemas"]["ApiErrorResponse"];
      422: components["schemas"]["ApiErrorResponse"];
      500: components["schemas"]["ApiErrorResponse"];
    };
  };
  "published_detail_summaries_api_published_details_summaries_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_type": components["schemas"]["ReportType"]; "from": string; "to": string; "search"?: string | null; "page"?: number; "page_size"?: number; "scope_token"?: string | null; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["PublishedSummaryResponse"];
      403: components["schemas"]["ApiErrorResponse"];
      409: components["schemas"]["ApiErrorResponse"];
      422: components["schemas"]["ApiErrorResponse"];
      500: components["schemas"]["ApiErrorResponse"];
    };
  };
  "store_choices_api_stores_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: Record<string, never>;
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "current_store_api_stores_current_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: Record<string, never>;
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "run_validation_api_validation_runs__version_id__post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["RunValidationRequest"];
    responses: {
      200: components["schemas"]["ValidationRunResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_versions_api_versions_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_date"?: string | null; "report_type"?: components["schemas"]["ReportType"] | null; "batch_review_run_id"?: number | null; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Array<components["schemas"]["VersionSummaryResponse"]>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_version_api_versions__version_id__get": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["VersionDetailResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_version_rows_api_versions__version_id__rows_get": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "page"?: number; "page_size"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Record<string, unknown>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_date_workbench_api_workbench_dates__report_date__get": {
    security: "SessionCookie";
    path: { "report_date": string; };
    query: { "report_type": components["schemas"]["ReportType"]; "page"?: number; "page_size"?: number; "search"?: string | null; "sort_column_id"?: string | null; "direction"?: "asc" | "desc"; "changed_only"?: boolean; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["DateWorkbenchResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "create_workbench_revision_api_workbench_dates__report_date___report_type__revision_post": {
    security: "SessionCookie";
    path: { "report_date": string; "report_type": "business_report" | "return_report"; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["CreateWorkbenchRevisionRequest"];
    responses: {
      201: components["schemas"]["WorkbenchRevisionResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "upload_workbench_import_api_workbench_imports_post": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "report_date"?: string | null; "expected_report_type"?: components["schemas"]["ReportType"] | null; "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Original-Filename"?: string | null; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: Blob;
    responses: {
      200: components["schemas"]["WorkbenchImportResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "list_pending_workbench_imports_api_workbench_imports_pending_get": {
    security: "SessionCookie";
    path: Record<string, never>;
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: Array<components["schemas"]["WorkbenchImportResponse"]>;
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_workbench_import_api_workbench_imports__batch_id__get": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["WorkbenchImportResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "confirm_workbench_import_api_workbench_imports__batch_id__confirm_post": {
    security: "SessionCookie";
    path: { "batch_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["ConfirmWorkbenchImportRequest"];
    responses: {
      200: components["schemas"]["WorkbenchImportResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "get_workbench_changes_api_workbench_versions__version_id__changes_get": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "page"?: number; "page_size"?: number; "store_id"?: number | null; };
    headers: { "X-Store-Id"?: number | null; };
    requestBody: never;
    responses: {
      200: components["schemas"]["WorkbenchChangePageResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "set_workbench_cell_api_workbench_versions__version_id__rows__row_id__cells__column_id__patch": {
    security: "SessionCookie";
    path: { "version_id": number; "row_id": number; "column_id": string; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["SetWorkbenchCellRequest"];
    responses: {
      200: components["schemas"]["WorkbenchCellMutationResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
  "undo_workbench_cell_api_workbench_versions__version_id__undo_post": {
    security: "SessionCookie";
    path: { "version_id": number; };
    query: { "store_id"?: number | null; };
    headers: { "Idempotency-Key": string; "X-Store-Id"?: number | null; "X-CSRF-Token"?: string | null; };
    requestBody: components["schemas"]["UndoWorkbenchCellRequest"];
    responses: {
      200: components["schemas"]["WorkbenchCellMutationResponse"];
      422: components["schemas"]["ApiErrorResponse"];
    };
  };
}

export type ApiOperationId = keyof operations;
export type ApiPath<Id extends ApiOperationId> = operations[Id]["path"];
export type ApiQuery<Id extends ApiOperationId> = operations[Id]["query"];
export type ApiHeaders<Id extends ApiOperationId> = operations[Id]["headers"];
export type ApiRequestBody<Id extends ApiOperationId> = operations[Id]["requestBody"];
export type ApiResponse<
  Id extends ApiOperationId,
  Status extends keyof operations[Id]["responses"],
> = operations[Id]["responses"][Status];
export type ApiSuccessResponse<Id extends ApiOperationId> = ApiResponse<
  Id,
  Extract<keyof operations[Id]["responses"], 200 | 201 | 202 | 203 | 204 | 205 | 206 | 207 | 208 | 226>
>;
