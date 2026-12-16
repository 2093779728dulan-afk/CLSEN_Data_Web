"""Build/check the pinned shared contract. Sync always updates both explicit checkouts."""
from __future__ import annotations

import argparse
import ast
import hashlib
import inspect
import json
from pathlib import Path
import subprocess
import sys

RUNTIME = {'knowledge': 'clsen_rag/dossier/mcp', 'sales': 'backend/app/analytics_mcp'}
SCRIPT = 'scripts/mcp_contracts.py'


def encode(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + '\n').encode('utf-8')


def sha(content):
    return hashlib.sha256(content).hexdigest()


def source_bytes(path):
    # Git may check out these text artifacts as CRLF on Windows and LF on Linux.
    return path.read_bytes().replace(b'\r\n', b'\n')


def exported(root, profile):
    code = '''import json,sys
from pathlib import Path
root=Path(sys.argv[1]);profile=sys.argv[2]
sys.path.insert(0,str(root if profile=='knowledge' else root/'backend'))
if profile=='knowledge':
 from clsen_rag.dossier.mcp.parameters import PARAMETERS
 from clsen_rag.dossier.mcp import client as wire_client
 from clsen_rag.dossier.mcp.client import VERSION
 from clsen_rag.dossier.mcp.common_contract import CONTRACT_VERSION,BUNDLE_VERSION,ErrorResult
 from clsen_rag.dossier.mcp.descriptions import SERVER_INSTRUCTIONS,TOOL_HELP,RESOURCE_HELP
 from clsen_rag.dossier.mcp.comparison_contract import CompareSkusParameters,ComparisonMcpResponse
 extra={'error_schema':ErrorResult.model_json_schema(mode='serialization'),'comparison_input':CompareSkusParameters.model_json_schema(),'comparison_output':ComparisonMcpResponse.model_json_schema(mode='serialization'),'common_version':CONTRACT_VERSION,'bundle_version':BUNDLE_VERSION}
 guidance={'instructions':SERVER_INSTRUCTIONS,'tools':TOOL_HELP,'resources':RESOURCE_HELP}
else:
 from app.analytics_mcp.server import PARAMETERS
 from app.analytics_mcp import client as wire_client
 from app.analytics.knowledge_links import LinkResponse
 from app.analytics.analysis_service import field_directory
 from app.analytics_mcp.consumption import CONSUMPTION_VERSION as VERSION
 from app.analytics_mcp.consumption import CONSUMPTION_CONTRACT
 from app.analytics_mcp.server import INSTRUCTIONS,DESCRIPTIONS
 extra={}
 guidance={'instructions':INSTRUCTIONS,'tools':DESCRIPTIONS,'consumption':CONSUMPTION_CONTRACT,'field_directory':field_directory()}
from pydantic import BaseModel
outputs={name:model.model_json_schema(mode='serialization') for name,model in vars(wire_client).items() if isinstance(model,type) and issubclass(model,BaseModel) and model is not BaseModel}
if profile=='sales':outputs['LinkResponse']=LinkResponse.model_json_schema(mode='serialization')
print(json.dumps({'domain_version':VERSION,'inputs':{k:v.model_json_schema() for k,v in PARAMETERS.items()},'outputs':outputs,'guidance':guidance,**extra},sort_keys=True))
'''
    result = subprocess.run([sys.executable, '-X', 'utf8', '-c', code, str(root), profile],
                            cwd=root, capture_output=True, encoding='utf-8')
    if result.returncode:
        raise ValueError(f'{profile}: schema export failed; use the existing project runtime dependencies')
    value = json.loads(result.stdout)
    paths = ([f'clsen_rag/dossier/mcp/{name}.py' for name in
              ['client','rich_client','server','paging','quantity','field_names',
               'comparison_contract','sku_comparison','http','host']]
             if profile == 'knowledge' else [f'backend/app/{path}.py' for path in
              ['analytics_mcp/client','analytics_mcp/server','analytics_mcp/projection','analytics_mcp/read_budget','analytics_mcp/breakdown_page',
               'analytics/analysis_projection','analytics/report_projection']])
    if profile == 'knowledge':
        paths.extend(['clsen_rag/dossier/sku_comparison.py', 'clsen_rag/dossier/data_web_skus.py'])
    # These legacy tools include dictionary projections without an output model.
    # Freeze syntax semantics, not comments/formatting, until all have explicit output schemas.
    # Python 3.13+ omits empty fields by default; retain the 3.12 representation.
    dump_options = {'show_empty': True} if 'show_empty' in inspect.signature(ast.dump).parameters else {}
    value['wire_semantics'] = {path: sha(ast.dump(ast.parse((root/path).read_text(encoding='utf-8')),
        include_attributes=False, **dump_options).encode('utf-8')) for path in paths}
    return value


def bundle_for(knowledge, sales):
    k, s = exported(knowledge, 'knowledge'), exported(sales, 'sales')
    errors = k['error_schema'] | {'$id': 'clsen-contract://schemas/error-v1'}
    comparison = k['comparison_output'] | {'$id': 'clsen-contract://schemas/sku-comparison-v1'}
    payload = dict(contract_id='clsen-mcp-consumption', common_contract_version=k['common_version'],
        artifact_status='local_candidate', bundle_version=k['bundle_version'],
        source_document_sha256=sha(source_bytes(knowledge/'docs/contracts/clsen-mcp-contract.md')),
        input_schemas={'knowledge': k['inputs'], 'sales': s['inputs']},
        output_schemas={'knowledge':k['outputs'], 'sales':s['outputs']},
        wire_semantics={'knowledge':k['wire_semantics'], 'sales':s['wire_semantics']},
        domain_versions={'knowledge': k['domain_version'], 'sales': s['domain_version']},
        domain_guidance={'knowledge':k['guidance'], 'sales':s['guidance']},
        schemas={'error': errors, 'sku_comparison': comparison},
        prepared_tools={'compare_product_skus': {'registered': True, 'registration': 'opt_in_http_private_bindings',
                                                 'input_schema': k['comparison_input'],
                                                 'output_schema': comparison}},
        conformance_cases={
            'errors': [
                {'code': 'invalid_token', 'action': 'stop_source_queries'},
                {'code': 'dedicated_viewer_required', 'action': 'stop_source_queries'},
                {'code': 'cursor_stale', 'action': 'restart_read'},
                {'code': 'analytics_revision_conflict', 'action': 'restart_read'},
                {'code': 'comparison_changed', 'action': 'restart_read'},
                {'code': 'response_too_large', 'action': 'narrow_selection'},
                {'code': 'invalid_request', 'action': 'correct_arguments'},
                {'code': 'upstream_timeout', 'action': 'stop_current_read'},
                {'code': 'read_budget_exhausted', 'action': 'stop_current_read'},
                {'code': 'read_budget_expired', 'action': 'restart_read'},
            ],
            'sizes': [{'original': a, 'display': b} for a, b in [
                ('Large', 'L'), ('Medium', 'M'), ('XX-Large', 'XXL'), ('XXX-Large', '3XL'),
                ('M/Tall', 'M/Tall'), ('2X', '2X')]],
            'limits': ['read_complete_is_not_business_complete', 'null_is_not_zero',
                       'candidate_is_not_confirmed', 'cross_source_snapshots_are_not_atomic'],
        })
    payload['content_sha256'] = sha(encode(payload))
    return payload


def artifact_files(root, profile):
    return {'runtime': root / RUNTIME[profile] / 'common_contract.py',
            'bundle': root / RUNTIME[profile] / 'contract_bundle.json',
            'sync_script': root / SCRIPT}


def pin_for(root, profile, bundle):
    return dict(contract_id=bundle['contract_id'], common_contract_version=bundle['common_contract_version'],
                bundle_version=bundle['bundle_version'],
                source='CLSEN_Rag/docs/contracts/clsen-mcp-contract.md',
                bundle_content_sha256=bundle['content_sha256'],
                files={key: sha(source_bytes(path)) for key, path in artifact_files(root, profile).items()})


def check(root, profile):
    files = artifact_files(root, profile)
    pin = json.loads((root / RUNTIME[profile] / 'contract.lock.json').read_text(encoding='utf-8'))
    bundle = json.loads(files['bundle'].read_text(encoding='utf-8'))
    if pin != pin_for(root, profile, bundle):
        raise ValueError(f'{profile}: pinned contract files changed; sync the reviewed canonical artifact to both projects')
    content = {key: value for key, value in bundle.items() if key != 'content_sha256'}
    if sha(encode(content)) != bundle['content_sha256']:
        raise ValueError(f'{profile}: bundle content digest mismatch')
    current = exported(root, profile)
    if (current['inputs'] != bundle['input_schemas'][profile] or current['domain_version'] != bundle['domain_versions'][profile]
            or current['guidance'] != bundle['domain_guidance'][profile]
            or current['outputs'] != bundle['output_schemas'][profile]
            or current['wire_semantics'] != bundle['wire_semantics'][profile]):
        raise ValueError(f'{profile}: tool contract drift; review the common contract and both consumers before syncing')
    if profile == 'knowledge':
        if (current['common_version'] != bundle['common_contract_version']
                or current['bundle_version'] != bundle['bundle_version']
                or sha(source_bytes(root/'docs/contracts/clsen-mcp-contract.md')) != bundle['source_document_sha256']
                or current['comparison_input'] != bundle['prepared_tools']['compare_product_skus']['input_schema']
                or current['comparison_output'] != {k: v for k, v in bundle['schemas']['sku_comparison'].items() if k != '$id'}
                or current['error_schema'] != {k: v for k, v in bundle['schemas']['error'].items() if k != '$id'}):
            raise ValueError('knowledge: shared output schema drift; regenerate the reviewed contract for both projects')
    print(f'{profile}: contract {bundle["common_contract_version"]} and source schemas match')
    return files


def sync(knowledge, sales):
    canonical_script = knowledge / SCRIPT
    if source_bytes(canonical_script) != source_bytes(Path(__file__)):
        raise ValueError('Run the canonical CLSEN_Rag sync script, not an outdated consumer copy')
    bundle = bundle_for(knowledge, sales)
    old_path = knowledge / RUNTIME['knowledge'] / 'contract_bundle.json'
    if old_path.exists():
        old = json.loads(old_path.read_text(encoding='utf-8'))
        if (old.get('bundle_version', old['common_contract_version']) == bundle['bundle_version']
                and '-' not in bundle['bundle_version'] and old != bundle):
            raise ValueError('A stable contract version is immutable; increment the version before regenerating')
    canonical_runtime = (knowledge / RUNTIME['knowledge'] / 'common_contract.py').read_bytes()
    for profile, root in [('knowledge', knowledge), ('sales', sales)]:
        files = artifact_files(root, profile)
        for path in files.values():
            path.parent.mkdir(parents=True, exist_ok=True)
        files['runtime'].write_bytes(canonical_runtime)
        files['bundle'].write_bytes(encode(bundle))
        if profile == 'sales':
            files['sync_script'].write_bytes(canonical_script.read_bytes())
        (root / RUNTIME[profile] / 'contract.lock.json').write_bytes(encode(pin_for(root, profile, bundle)))
    print('Synced one canonical, unreleased contract artifact to both explicit checkouts')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sync', action='store_true')
    parser.add_argument('--knowledge-root', type=Path)
    parser.add_argument('--sales-root', type=Path)
    parser.add_argument('--profile', choices=['knowledge', 'sales'])
    args = parser.parse_args()
    if args.sync:
        if not args.knowledge_root or not args.sales_root:
            parser.error('--sync requires both --knowledge-root and --sales-root')
        sync(args.knowledge_root.resolve(), args.sales_root.resolve())
    if args.knowledge_root or args.sales_root:
        if not args.knowledge_root or not args.sales_root:
            parser.error('joint check requires both checkout paths')
        a = check(args.knowledge_root.resolve(), 'knowledge')
        b = check(args.sales_root.resolve(), 'sales')
        if any(source_bytes(a[key]) != source_bytes(b[key]) for key in a):
            raise ValueError('Cross-project contract drift: both projects must reference the same reviewed artifact')
        print('Cross-project artifact equality passed')
    else:
        root = Path(__file__).resolve().parents[1]
        profile = args.profile or ('knowledge' if (root / 'clsen_rag').is_dir() else 'sales')
        check(root, profile)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, KeyError) as error:
        print(f'MCP contract check failed: {error}', file=sys.stderr)
        sys.exit(1)
