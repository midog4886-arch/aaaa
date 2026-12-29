from routes.operations_followup import attach_waiting_invoice_matches


def test_invoice_match_requires_same_branch_phone_and_later_date():
    rows = [
        {'id': 'matched', 'branch_id': 'a', 'phone': '0551234567', 'created_at': '2026-12-01T10:00:00+00:00'},
        {'id': 'older-only', 'branch_id': 'a', 'phone': '0551111111', 'created_at': '2026-12-01T10:00:00+00:00'},
        {'id': 'other-branch', 'branch_id': 'b', 'phone': '0551234567', 'created_at': '2026-12-01T10:00:00+00:00'},
    ]
    invoices = [
        {'id': 'new', 'invoice_number': '42', 'branch_id': 'a', 'customer_phone': '+966551234567', 'created_at': '2026-12-02T10:00:00+00:00'},
        {'id': 'old', 'branch_id': 'a', 'customer_phone': '0551111111', 'created_at': '2026-11-30T10:00:00+00:00'},
    ]

    result = attach_waiting_invoice_matches(rows, invoices, True)

    assert result[0]['invoice_match']['id'] == 'new'
    assert result[0]['invoice_match']['invoice_number'] == '42'
    assert result[1]['invoice_match'] is None
    assert result[2]['invoice_match'] is None


def test_invoice_details_are_hidden_without_invoice_permission():
    row = {'branch_id': 'a', 'phone': '0551234567', 'created_at': '2026-12-01T10:00:00+00:00'}
    invoice = {'id': 'private-id', 'invoice_number': '42', 'branch_id': 'a', 'customer_phone': '0551234567', 'created_at': '2026-12-02T10:00:00+00:00'}

    assert attach_waiting_invoice_matches([row], [invoice], False)[0]['invoice_match'] == {'found': True}
