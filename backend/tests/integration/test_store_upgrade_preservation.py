"""Upgrade populated 0039 once; never downgrade a protected current schema."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from app.db.settings import DatabaseSettings
from app.maintenance.schema_revision import CURRENT_SCHEMA_REVISION

from tests.integration.historical_schema_support import create_historical_schema_engine

pytestmark = pytest.mark.mysql


def test_0039_store_upgrade_preserves_published_facts_and_fixed_old_sources(
    alembic_config: Config, mysql_settings: DatabaseSettings
) -> None:
    command.upgrade(alembic_config, "0039")
    engine = create_historical_schema_engine(mysql_settings)
    now = datetime.now(UTC).replace(tzinfo=None)
    digest = uuid4().bytes + uuid4().bytes
    grant = uuid4().hex
    manual_id = str(uuid4())
    lease = uuid4().bytes
    try:
        with engine.begin() as db:
            actor = db.execute(
                sa.text("""
                INSERT INTO users(username_normalized,display_name,password_hash,status)
                VALUES(:name,'Synthetic migration user','unused','active')
            """),
                {"name": "store-upgrade-" + uuid4().hex},
            ).lastrowid
            site = db.execute(
                sa.text("""
                INSERT INTO sites(code,display_name,status)
                VALUES(:code,'Synthetic historical site','inactive')
            """),
                {"code": "historical-" + uuid4().hex},
            ).lastrowid
            config = db.execute(
                sa.text("""
                INSERT INTO site_config_versions(site_id,version_number,
                    source_timezone,reporting_timezone,currency_code,effective_at)
                VALUES(:site,1,'UTC','UTC','USD',:now)
            """),
                {"site": site, "now": now},
            ).lastrowid
            scope = db.execute(
                sa.text("""
                INSERT INTO report_source_scopes(site_id,seller_account_scope_key,
                    seller_account_display_name,marketplace_scope_code,
                    confirmed_by_user_id,confirmed_at)
                VALUES(:site,:key,'Synthetic original seller','amazon_us',:actor,:now)
            """),
                {"key": digest, "actor": actor, "now": now, "site": site},
            ).lastrowid
            raw = db.execute(
                sa.text("""
                INSERT INTO raw_files(sha256,storage_key,original_filename,size_bytes,
                    uploaded_by_user_id,uploaded_at)
                VALUES(:digest,:path,'synthetic-original.csv',7,:actor,:now)
            """),
                {
                    "digest": digest,
                    "path": "sha256/synthetic/" + digest.hex(),
                    "actor": actor,
                    "now": now,
                },
            ).lastrowid
            batch = db.execute(
                sa.text("""
                INSERT INTO import_batches(raw_file_id,site_id,site_config_version_id,
                    created_by_user_id)
                VALUES(:raw,:site,:config,:actor)
            """),
                {"raw": raw, "actor": actor, "site": site, "config": config},
            ).lastrowid
            dataset = db.execute(
                sa.text("""
                INSERT INTO daily_datasets(site_id,report_date,report_type)
                VALUES(:site,'2099-09-01','business_report')
            """),
                {"site": site},
            ).lastrowid
            db.execute(
                sa.text("""
                INSERT INTO report_dataset_scope_assignments(
                    dataset_id,site_id,report_source_scope_id,assigned_at)
                VALUES(:dataset,:site,:scope,:now)
            """),
                {"dataset": dataset, "scope": scope, "now": now, "site": site},
            )
            version = db.execute(
                sa.text("""
                INSERT INTO dataset_versions(dataset_id,report_type,version_no,
                    status,ruleset_version,created_by)
                VALUES(:dataset,'business_report',1,'draft','business_report_v1',:actor)
            """),
                {"dataset": dataset, "actor": actor},
            ).lastrowid
            row = db.execute(
                sa.text("""
                INSERT INTO version_rows(
                    version_id,report_type,logical_row_id,row_ordinal)
                VALUES(:version,'business_report',:logical,1)
            """),
                {"version": version, "logical": uuid4().bytes},
            ).lastrowid
            db.execute(
                sa.text("""
                INSERT INTO business_report_rows(version_row_id,version_id,sku,
                    units_ordered) VALUES(:row,:version,'SYNTHETIC-UPGRADE-M',7)
            """),
                {"row": row, "version": version},
            )
            db.execute(
                sa.text(
                    "UPDATE dataset_versions SET status='published',"
                    "sealed_at=UTC_TIMESTAMP(6) WHERE id=:id"
                ),
                {"id": version},
            )
            db.execute(
                sa.text("""
                INSERT INTO dataset_publications(
                    dataset_id,version_id,version_status,published_at)
                VALUES(:dataset,:version,'published',:now)
            """),
                {"dataset": dataset, "version": version, "now": now},
            )
            db.execute(
                sa.text("""
                INSERT INTO analytics_mcp_grants(grant_id,site_id,user_id,created_by,
                    subject_stamp,state,expires_at,version,created_at)
                VALUES(:grant,:site,:actor,:actor,:stamp,'pending',:expiry,1,:now)
            """),
                {
                    "grant": grant,
                    "site": site,
                    "actor": actor,
                    "stamp": digest,
                    "expiry": now + timedelta(days=1),
                    "now": now,
                },
            )
            db.execute(
                sa.text("""
                INSERT INTO file_ingest_leases(lease_token,temporary_path,
                    created_by_user_id,status,expires_at,completed_at,raw_file_id)
                VALUES(:lease,:path,:actor,'completed',:expiry,:now,:raw)
            """),
                {
                    "lease": lease,
                    "path": ".ingest/synthetic-" + lease.hex(),
                    "actor": actor,
                    "expiry": now + timedelta(hours=1),
                    "now": now,
                    "raw": raw,
                },
            )
            db.execute(
                sa.text("""
                INSERT INTO manual_table_batches(id,site_id,owner_id,kind,
                    filename,source_digest,storage_key,size_bytes,revision,
                    options_json,result_json,created_at,updated_at)
                VALUES(:id,:site,:actor,'inventory','synthetic-old.xlsx',:digest,
                    'synthetic/old-file',7,0,JSON_OBJECT(),JSON_OBJECT(),:now,:now)
            """),
                {
                    "id": manual_id,
                    "actor": actor,
                    "digest": digest.hex(),
                    "now": now,
                    "site": site,
                },
            )
        command.upgrade(alembic_config, "head")
        with engine.connect() as db:
            assert (
                db.scalar(sa.text("SELECT version_num FROM alembic_version"))
                == CURRENT_SCHEMA_REVISION
            )
            assert db.scalar(sa.text("SELECT COUNT(*) FROM business_stores")) == 0
            assert db.execute(
                sa.text(
                    "SELECT id,store_id,source_digest FROM manual_table_batches "
                    "WHERE id=:id"
                ),
                {"id": manual_id},
            ).one() == (manual_id, None, digest.hex())
            assert db.execute(
                sa.text("""
                SELECT d.id,d.report_source_scope_id,p.version_id,
                       v.status,b.units_ordered
                FROM daily_datasets d JOIN dataset_publications p ON p.dataset_id=d.id
                JOIN dataset_versions v ON v.id=p.version_id
                JOIN business_report_rows b ON b.version_id=v.id WHERE d.id=:id
            """),
                {"id": dataset},
            ).one() == (dataset, scope, version, "published", 7)
            assert db.execute(
                sa.text("""
                SELECT id,report_source_scope_id,source_original_filename
                FROM import_batches
                WHERE id=:id
            """),
                {"id": batch},
            ).one() == (batch, scope, "synthetic-original.csv")
            assert db.execute(
                sa.text("SELECT sha256,original_filename FROM raw_files WHERE id=:id"),
                {"id": raw},
            ).one() == (digest, "synthetic-original.csv")
            assert db.execute(
                sa.text("""
                SELECT store_id,report_source_scope_id FROM analytics_mcp_grants
                WHERE grant_id=:grant
            """),
                {"grant": grant},
            ).one() == (None, scope)
            assert (
                db.scalar(
                    sa.text(
                        "SELECT completed_batch_id FROM file_ingest_leases "
                        "WHERE lease_token=:lease"
                    ),
                    {"lease": lease},
                )
                == batch
            )
    finally:
        engine.dispose()
