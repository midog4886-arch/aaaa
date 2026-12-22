"""Read-only MongoDB explain checks for the invoice and WhatsApp list paths.

Run in an environment with MONGO_URL, for example:
  python backend/scripts/diagnose_read_performance.py --database champions_default --branch-id BRANCH_ID

The script prints plan metrics only; it does not print customer documents.
"""

import argparse
import json
import os

from pymongo import MongoClient


def summarize(plan):
    stats = plan.get('executionStats') or {}
    stages = set()

    def visit(value):
        if isinstance(value, dict):
            if isinstance(value.get('stage'), str):
                stages.add(value['stage'])
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)

    visit(plan.get('queryPlanner', {}).get('winningPlan', {}))
    return {
        'execution_ms': stats.get('executionTimeMillis'),
        'returned': stats.get('nReturned'),
        'documents_examined': stats.get('totalDocsExamined'),
        'index_keys_examined': stats.get('totalKeysExamined'),
        'plan_stages': sorted(stages),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--database', required=True)
    parser.add_argument('--branch-id', required=True)
    args = parser.parse_args()
    uri = os.getenv('MONGO_URL')
    if not uri:
        parser.error('MONGO_URL is required')
    mongo_tls = os.getenv('MONGO_TLS', 'true').lower() in {'1', 'true', 'yes'}
    client = MongoClient(uri, tls=mongo_tls,
                         tlsAllowInvalidCertificates=mongo_tls,
                         serverSelectionTimeoutMS=10000)
    database = client[args.database]
    branch = {'branch_id': args.branch_id}
    checks = {
        'invoices_page': ('invoices', branch, [('created_at', -1), ('_id', -1)], 30),
        'whatsapp_conversations': ('whatsapp_cloud_conversations', branch,
                                   [('last_message_at', -1)], 200),
        'whatsapp_unread': ('whatsapp_cloud_conversations',
                            {**branch, 'unread_count': {'$gt': 0}},
                            [('last_message_at', -1)], 200),
    }
    for name, (collection, predicate, sort, limit) in checks.items():
        try:
            plan = database.command('explain', {
                'find': collection, 'filter': predicate, 'sort': dict(sort),
                'limit': limit, 'maxTimeMS': 10000,
            }, verbosity='executionStats', maxTimeMS=12000)
            print(json.dumps({'check': name, **summarize(plan)}, ensure_ascii=False))
        except Exception as exc:
            print(json.dumps({'check': name, 'error': type(exc).__name__}))


if __name__ == '__main__':
    main()
