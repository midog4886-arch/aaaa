import asyncio
from types import SimpleNamespace

from routes import invoices


class Cursor:
    def __init__(self, rows):
        self.rows = rows
        self.offset = 0
        self.size = len(rows)

    def sort(self, *args):
        return self

    def skip(self, value):
        self.offset = value
        return self

    def limit(self, value):
        self.size = value
        return self

    async def to_list(self, length):
        return self.rows[self.offset:self.offset + min(self.size, length)]


class InvoicesCollection:
    def __init__(self):
        self.rows = [{"id": str(i), "created_at": f"2026-01-{i % 28 + 1:02d}"} for i in range(1205)]
        self.query = None
        self.cursor = None

    async def count_documents(self, query):
        self.query = query
        return len(self.rows)

    def find(self, query, projection):
        self.cursor = Cursor(self.rows)
        return self.cursor

    def aggregate(self, pipeline):
        return Cursor([{"due_total": 0, "partial_count": 0, "overdue_count": 0}])


def test_invoice_page_reaches_beyond_old_thousand_limit_and_filters_on_server(monkeypatch):
    collection = InvoicesCollection()
    monkeypatch.setattr(invoices, "db", SimpleNamespace(invoices=collection))

    async def no_enrichment(rows):
        pass

    monkeypatch.setattr(invoices, "_enrich_invoice_list", no_enrichment)
    result = asyncio.run(invoices.get_invoices_page(
        page=41, page_size=30, q="A.B", status="paid", renewal_only=False,
        activity_id="swim", start_date="2026-01-01", end_date="2026-01-31",
        branch_filter=None, current_user={"is_admin": True}))

    assert result["total"] == 1205
    assert [row["id"] for row in result["items"]] == [str(i) for i in range(1200, 1205)]
    assert collection.cursor.offset == 1200
    assert collection.query["status"] == "paid"
    assert collection.query["items.activity_id"] == "swim"
    assert collection.query["$or"][0]["member_name"]["$regex"] == "A\\.B"
    assert collection.query["created_at"]["$lte"] == "2026-01-31T23:59:59.999Z"
