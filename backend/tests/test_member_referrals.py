"""The referral reward follows a first paid subscription and is idempotent."""

import asyncio
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from services.member_referrals import award_paid_referral, valid_referrer
from routes import loyalty
from fastapi import HTTPException
import pytest


class Collection:
    def __init__(self, rows=()):
        self.rows = list(rows)

    @staticmethod
    def matches(row, query):
        for key, value in query.items():
            current = row.get(key)
            if key == 'items' and isinstance(value, dict):
                if not any(not item.get('is_product') for item in current or []):
                    return False
            elif isinstance(value, dict) and '$ne' in value:
                if current == value['$ne'] or value['$ne'] in (current or []):
                    return False
            elif current != value:
                return False
        return True

    async def find_one(self, query, projection=None):
        return next((dict(row) for row in self.rows if self.matches(row, query)), None)

    async def count_documents(self, query):
        return sum(self.matches(row, query) for row in self.rows)

    async def update_one(self, query, update, upsert=False):
        row = next((r for r in self.rows if self.matches(r, query)), None)
        if row is None and upsert:
            row = {k: v for k, v in query.items() if not isinstance(v, dict)}
            self.rows.append(row)
        if row is None:
            return type('Result', (), {'modified_count': 0})()
        row.update(update.get('$set', {}))
        row.update(update.get('$setOnInsert', {}))
        for key, amount in update.get('$inc', {}).items():
            row[key] = row.get(key, 0) + amount
        for key, value in update.get('$addToSet', {}).items():
            if value not in row.setdefault(key, []):
                row[key].append(value)
        return type('Result', (), {'modified_count': 1})()

    async def insert_one(self, row):
        self.rows.append(row)


class DB:
    def __init__(self, *, invoice_items=None, prior_paid=False):
        self.members = Collection([
            {'id': 'referrer', 'phone': '0501111111'},
            {'id': 'new', 'phone': '0502222222'},
        ])
        self.member_points = Collection([
            {'member_id': 'referrer', 'referral_code': 'FRABC', 'total_points': 0,
             'available_points': 0, 'referral_count': 0},
        ])
        self.registration_requests = Collection([
            {'id': 'request', 'customer_phone': '0502222222', 'member_referral_code': 'FRABC'},
        ])
        self.invoices = Collection([{
            'id': 'first', 'member_id': 'new', 'status': 'paid',
            'items': invoice_items if invoice_items is not None else [{'is_product': False}],
        }])
        if prior_paid:
            self.invoices.rows.append({'id': 'older', 'member_id': 'new', 'status': 'paid',
                                       'items': [{'is_product': False}]})
        self.loyalty_settings = Collection([{'type': 'points', 'referral_points': 75}])
        self.points_history = Collection()
        self.member_notifications = Collection()


def invoice(items=None):
    return {'id': 'first', 'member_id': 'new', 'registration_request_id': 'request',
            'status': 'paid', 'items': items if items is not None else [{'is_product': False}]}


def test_reward_only_once_after_first_paid_subscription():
    db = DB()
    assert asyncio.run(award_paid_referral(db, invoice())) is True
    assert asyncio.run(award_paid_referral(db, invoice())) is False
    referrer = db.member_points.rows[0]
    assert (referrer['available_points'], referrer['total_points'], referrer['referral_count']) == (75, 75, 1)
    assert len(db.points_history.rows) == len(db.member_notifications.rows) == 1


def test_no_reward_for_products_or_later_subscription():
    product = [{'is_product': True}]
    db = DB(invoice_items=product)
    assert asyncio.run(award_paid_referral(db, invoice(product))) is False
    db = DB(prior_paid=True)
    assert asyncio.run(award_paid_referral(db, invoice())) is False


def test_reject_same_phone_and_unmatched_request_phone():
    db = DB()
    assert asyncio.run(valid_referrer(db, 'FRABC', new_phone='0501111111')) is None
    db.registration_requests.rows[0]['customer_phone'] = '0509999999'
    assert asyncio.run(award_paid_referral(db, invoice())) is False


def test_applying_code_only_records_pending_referral(monkeypatch):
    db = DB()
    db.invoices.rows[0]['status'] = 'pending'
    db.member_points.rows.append({'member_id': 'new', 'referred_by': None})
    monkeypatch.setattr(loyalty, 'db', db)
    current = {'id': 'new', 'phone': '0502222222'}
    result = asyncio.run(loyalty.apply_referral_code(loyalty.ReferralApply(referral_code='FRABC'), current))
    assert 'دفع' in result['message']
    assert db.member_points.rows[0]['available_points'] == 0
    assert db.member_points.rows[1]['referred_by'] == 'referrer'
    with pytest.raises(HTTPException) as error:
        asyncio.run(loyalty.apply_referral_code(loyalty.ReferralApply(referral_code='FRABC'), current))
    assert error.value.status_code == 409
