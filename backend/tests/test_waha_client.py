import asyncio
import hashlib
import hmac
import json
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from services.waha import WAHAClient
from routes import whatsapp as whatsapp_mod


def run(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


def test_waha_client_sends_api_key_and_text_payload(monkeypatch):
    captured = {}

    class Response:
        status_code = 200
        def json(self):
            return {"id": "waha-1"}

    class Client:
        async def __aenter__(self): return self
        async def __aexit__(self, *_): pass
        async def request(self, method, url, headers, **kwargs):
            captured.update(method=method, url=url, headers=headers, **kwargs)
            return Response()

    monkeypatch.setattr("services.waha.httpx.AsyncClient", lambda **_: Client())
    ok, body, error = run(WAHAClient("https://waha.example", "secret").send_text(
        "academy-a", "966501234567@c.us", "hello"
    ))
    assert (ok, body, error) == (True, {"id": "waha-1"}, None)
    assert captured["headers"]["X-Api-Key"] == "secret"
    assert captured["json"] == {"session": "academy-a", "chatId": "966501234567@c.us", "text": "hello"}


def test_waha_client_fetches_qr_with_get(monkeypatch):
    captured = {}

    class Response:
        status_code = 200
        content = b"png-image"

        def json(self):
            raise ValueError("image response")

    class Client:
        async def __aenter__(self): return self
        async def __aexit__(self, *_): pass
        async def request(self, method, url, headers, **kwargs):
            captured.update(method=method, url=url, headers=headers, **kwargs)
            return Response()

    monkeypatch.setattr("services.waha.httpx.AsyncClient", lambda **_: Client())
    result = run(WAHAClient("https://waha.example", "secret").qr("academy-a"))
    assert result == (True, b"png-image", None)
    assert captured["method"] == "GET"
    assert captured["url"] == "https://waha.example/api/academy-a/auth/qr"
    assert captured["headers"] == {"X-Api-Key": "secret", "Accept": "image/png"}


def test_waha_client_logs_out_only_the_named_session(monkeypatch):
    captured = {}

    class Response:
        status_code = 200
        def json(self):
            return {"status": "STOPPED"}

    class Client:
        async def __aenter__(self): return self
        async def __aexit__(self, *_): pass
        async def request(self, method, url, headers, **kwargs):
            captured.update(method=method, url=url, headers=headers, **kwargs)
            return Response()

    monkeypatch.setattr("services.waha.httpx.AsyncClient", lambda **_: Client())
    ok, _, error = run(WAHAClient("https://waha.example", "secret").logout("branch one"))
    assert ok and error is None
    assert captured["method"] == "POST"
    assert captured["url"] == "https://waha.example/api/sessions/branch%20one/logout"
    assert "json" not in captured


def test_waha_client_reads_chat_list_and_updates_read_state(monkeypatch):
    calls = []

    class Response:
        status_code = 200

        def json(self):
            return []

    class Client:
        async def __aenter__(self): return self
        async def __aexit__(self, *_): pass
        async def request(self, method, url, headers, **kwargs):
            calls.append((method, url, kwargs))
            return Response()

    monkeypatch.setattr("services.waha.httpx.AsyncClient", lambda **_: Client())
    client = WAHAClient("https://waha.example", "secret")
    run(client.chats("branch one", limit=100, offset=20))
    run(client.chats_overview("branch one", limit=100, offset=20))
    run(client.chat_messages("branch one", "966501234567@c.us", limit=30))
    run(client.mark_chat_read("branch one", "966501234567@c.us"))
    run(client.mark_chat_unread("branch one", "966501234567@c.us"))

    assert calls[0] == ("GET", "https://waha.example/api/branch%20one/chats", {
        "params": {"limit": 100, "offset": 20,
                   "sortBy": "conversationTimestamp", "sortOrder": "desc"}})
    assert calls[1] == ("GET", "https://waha.example/api/branch%20one/chats/overview", {
        "params": {"limit": 100, "offset": 20}})
    assert calls[2] == ("GET", "https://waha.example/api/branch%20one/chats/966501234567%40c.us/messages", {
        "params": {"limit": 30, "downloadMedia": "false"}})
    assert calls[3] == ("POST", "https://waha.example/api/branch%20one/chats/966501234567%40c.us/messages/read", {"json": {}})
    assert calls[4] == ("POST", "https://waha.example/api/branch%20one/chats/966501234567%40c.us/unread", {})


def test_waha_missing_text_recovery_uses_exact_message_and_clears_false_media(monkeypatch):
    message = {'id': 'local-1', 'branch_id': 'a', 'provider': 'waha',
               'phone': '966501234567', 'waha_message_id': 'false_966501234567@c.us_ABC',
               'type': 'text', 'body': '', 'media_id': 'bogus'}
    collection = AsyncMock()
    collection.find_one.return_value = message
    collection.update_one.return_value.matched_count = 1
    monkeypatch.setattr(whatsapp_mod, '_db', {'whatsapp_cloud_messages': collection})
    monkeypatch.setattr(whatsapp_mod, '_require_bulk_whatsapp_access', lambda _: None)
    monkeypatch.setattr(whatsapp_mod, '_assert_branch_access', lambda *_: None)
    monkeypatch.setattr(whatsapp_mod, '_require_waha_branch', AsyncMock(return_value={
        'waha_physical_session_id': 'session-a'}))
    client = AsyncMock()
    client.chat_message.return_value = (True, {'body': 'Recovered text'}, None)
    monkeypatch.setattr(whatsapp_mod, 'WAHAClient', lambda: client)

    result = run(whatsapp_mod.recover_cloud_inbox_message_text('local-1', {'is_admin': True}))
    assert result['body'] == 'Recovered text'
    client.chat_message.assert_awaited_once_with('session-a', '966501234567@c.us', message['waha_message_id'])
    assert collection.update_one.call_args.args[1]['$set'] == {
        'body': 'Recovered text', 'media_id': None, 'media_url': None}


def test_waha_client_uses_dedicated_voice_contract(monkeypatch):
    captured = {}

    class Response:
        status_code = 200

        def json(self):
            return {"id": "voice-1"}

    class Client:
        async def __aenter__(self): return self
        async def __aexit__(self, *_): pass
        async def request(self, method, url, headers, **kwargs):
            captured.update(method=method, url=url, headers=headers, **kwargs)
            return Response()

    monkeypatch.setattr("services.waha.httpx.AsyncClient", lambda **_: Client())
    result = run(WAHAClient("https://waha.example", "secret").send_voice(
        "academy-a", "966501234567@c.us", b"OggSvoice",
        "audio/ogg; codecs=opus", "voice.ogg",
    ))
    assert result == (True, {"id": "voice-1"}, None)
    assert captured["url"] == "https://waha.example/api/sendVoice"
    assert captured["json"] == {
        "session": "academy-a", "chatId": "966501234567@c.us",
        "file": {
            "data": "T2dnU3ZvaWNl", "mimetype": "audio/ogg; codecs=opus",
            "filename": "voice.ogg",
        },
        "convert": False,
    }


def test_provider_resolution_keeps_existing_branch_defaults():
    assert whatsapp_mod._branch_provider(None) == "legacy"
    assert whatsapp_mod._branch_provider({"enabled": True}) == "meta_cloud"
    assert whatsapp_mod._branch_provider({"enabled": False}) == "legacy"
    assert whatsapp_mod._branch_provider({"provider": "waha", "enabled": True}) == "waha"


class _Collection:
    def __init__(self, rows=None):
        self.rows = [dict(row) for row in (rows or [])]

    async def find_one(self, query, projection=None):
        for row in self.rows:
            if self._matches(row, query):
                return dict(row)
        return None

    @staticmethod
    def _matches(row, query):
        for key, expected in query.items():
            if key == "$or":
                if not any(_Collection._matches(row, part) for part in expected):
                    return False
                continue
            if isinstance(expected, dict):
                if "$exists" in expected and (key in row) != expected["$exists"]:
                    return False
                if "$lt" in expected and not (
                    key in row and row[key] < expected["$lt"]
                ):
                    return False
                if "$lte" in expected and not (
                    key in row and row[key] <= expected["$lte"]
                ):
                    return False
                if "$gte" in expected and not (
                    key in row and row[key] >= expected["$gte"]
                ):
                    return False
                if "$in" in expected and row.get(key) not in expected["$in"]:
                    return False
                continue
            if row.get(key) != expected:
                return False
        return True

    async def insert_one(self, row):
        if row.get("waha_message_id") and any(
            existing.get("branch_id") == row.get("branch_id")
            and existing.get("provider") == row.get("provider")
            and existing.get("waha_message_id") == row.get("waha_message_id")
            for existing in self.rows
        ):
            raise whatsapp_mod.DuplicateKeyError("duplicate")
        self.rows.append(dict(row))

    async def create_index(self, *_args, **_kwargs):
        return "test_index"

    async def update_one(self, query, update, upsert=False):
        stored = None
        for row in self.rows:
            if self._matches(row, query):
                stored = row
                break
        if stored is None:
            stored = dict(query)
            self.rows.append(stored)
        stored.update(update.get("$setOnInsert", {}))
        stored.update(update.get("$set", {}))
        for key, value in update.get("$inc", {}).items():
            stored[key] = stored.get(key, 0) + value

    async def find_one_and_update(self, query, update, upsert=False, return_document=None):
        row = next((r for r in self.rows if r.get("_id") == query.get("_id")), None)
        maximum = (query.get("used") or {}).get("$lte")
        if row is not None and maximum is not None and row.get("used", 0) > maximum:
            return None
        if row is None:
            row = {"_id": query["_id"]}
            self.rows.append(row)
            row.update(update.get("$setOnInsert", {}))
        for key, value in update.get("$inc", {}).items():
            row[key] = row.get(key, 0) + value
        return dict(row)


class _DB:
    def __init__(self, configs):
        self.collections = {
            "branches": _Collection([{"id": "branch-a"}, {"id": "branch-b"}]),
            "whatsapp_branch_configs": _Collection(configs),
            "whatsapp_cloud_messages": _Collection(),
            "whatsapp_cloud_conversations": _Collection(),
        }

    def __getitem__(self, name):
        return self.collections.setdefault(name, _Collection())


def test_start_provisions_official_webhook_payload_once(monkeypatch):
    monkeypatch.setenv("WAHA_WEBHOOK_SECRET", "webhook-secret")
    db = _DB([{
        "branch_id": "branch-a",
        "provider": "waha",
        "enabled": True,
        "waha_session_name": "academy-a",
    }])
    monkeypatch.setattr(whatsapp_mod, "_db", db)
    monkeypatch.setattr(whatsapp_mod, "get_current_tenant_slug", lambda: "tenant-a")
    calls = []

    class Client:
        configured = True

        async def session(self, name):
            calls.append(("session", name))
            return False, None, "http_404"

        async def create_session(self, payload):
            calls.append(("create", payload))
            return True, {}, None

        async def lifecycle(self, name, action):
            calls.append(("lifecycle", name, action))
            return True, {}, None

    monkeypatch.setattr(whatsapp_mod, "WAHAClient", Client)
    result = run(whatsapp_mod.branch_provider_lifecycle(
        "branch-a",
        "start",
        SimpleNamespace(base_url="https://academy.example/"),
        current_user={"is_admin": True},
    ))

    assert result["success"] is True
    create_payload = calls[1][1]
    webhook = create_payload["config"]["webhooks"][0]
    assert create_payload["config"]["metadata"] == {"branch_id": "branch-a"}
    assert webhook["url"] == "https://academy.example/api/whatsapp/waha-webhook/tenant-a"
    assert webhook["hmac"] == {"key": "webhook-secret"}
    assert webhook["events"] == ["message", "message.any", "message.ack", "session.status"]
    assert webhook["retries"]["attempts"] == 15
    assert [call[0] for call in calls] == ["session", "create", "lifecycle"]


def test_waha_webhook_accepts_string_text_and_deduplicates(monkeypatch):
    secret = "webhook-secret"
    monkeypatch.setenv("WAHA_WEBHOOK_SECRET", secret)
    physical = whatsapp_mod._waha_physical_session_id("branch-a", "academy-a", "tenant-a")
    db = _DB([{
        "branch_id": "branch-a",
        "provider": "waha",
        "enabled": True,
        "waha_session_name": "academy-a",
        "waha_physical_session_id": physical,
    }])
    monkeypatch.setattr(whatsapp_mod, "_db", db)
    from routes import campaign_inquiries
    capture_reply = AsyncMock(return_value=True)
    monkeypatch.setattr(campaign_inquiries, "capture_quoted_campaign_reply", capture_reply)

    async def fake_tenant(slug):
        assert slug == "tenant-a"
        return "tenant-token"

    monkeypatch.setattr(whatsapp_mod, "_with_webhook_tenant", fake_tenant)
    monkeypatch.setattr(whatsapp_mod, "reset_current_tenant", lambda token: None)
    envelope = {
        "event": "message",
        "session": physical,
        "payload": {
            "id": "message-1",
            "from": "966501234567@c.us",
            "text": "السلام عليكم",
            "type": "text",
            "replyTo": {"id": "campaign-message-1"},
        },
    }
    raw = json.dumps(envelope, ensure_ascii=False).encode("utf-8")
    signature = hmac.new(secret.encode(), raw, hashlib.sha512).hexdigest()

    class Request:
        headers = {"x-webhook-hmac": signature, "x-webhook-hmac-algorithm": "sha512"}

        async def body(self):
            return raw

    assert run(whatsapp_mod.receive_waha_webhook("tenant-a", Request())) == {"received": True}
    assert run(whatsapp_mod.receive_waha_webhook("tenant-a", Request())) == {"received": True}
    messages = db["whatsapp_cloud_messages"].rows
    assert len(messages) == 1
    assert messages[0]["body"] == "السلام عليكم"
    assert messages[0]["phone"] == "966501234567"
    conversations = db["whatsapp_cloud_conversations"].rows
    assert len(conversations) == 1
    assert conversations[0]["unread_count"] == 1
    capture_reply.assert_awaited_once_with("branch-a", "966501234567", "campaign-message-1")


def test_waha_webhook_rejects_unknown_hmac_algorithm(monkeypatch):
    monkeypatch.setenv("WAHA_WEBHOOK_SECRET", "webhook-secret")

    class Request:
        headers = {
            "x-webhook-hmac": "0" * 128,
            "x-webhook-hmac-algorithm": "sha999",
        }

        async def body(self):
            return b"{}"

    with pytest.raises(whatsapp_mod.HTTPException) as exc:
        run(whatsapp_mod.receive_waha_webhook("tenant-a", Request()))
    assert exc.value.status_code == 403


def test_waha_webhook_resolves_lid_before_storing_inbound(monkeypatch):
    secret = "webhook-secret"
    monkeypatch.setenv("WAHA_WEBHOOK_SECRET", secret)
    physical = whatsapp_mod._waha_physical_session_id(
        "branch-a", "academy-a", "tenant-a"
    )
    db = _DB([{
        "branch_id": "branch-a", "provider": "waha", "enabled": True,
        "waha_physical_session_id": physical,
    }])
    monkeypatch.setattr(whatsapp_mod, "_db", db)

    async def fake_tenant(slug):
        return "tenant-token"

    monkeypatch.setattr(whatsapp_mod, "_with_webhook_tenant", fake_tenant)
    monkeypatch.setattr(whatsapp_mod, "reset_current_tenant", lambda token: None)
    resolver = AsyncMock(return_value=(True, {"pn": "966501234567@c.us"}, None))
    monkeypatch.setattr(whatsapp_mod.WAHAClient, "phone_by_lid", resolver)
    envelope = {
        "event": "message", "session": physical,
        "payload": {"id": "lid-message-1", "from": "123456789@lid", "body": "مرحبا"},
    }
    raw = json.dumps(envelope, ensure_ascii=False).encode("utf-8")
    signature = hmac.new(secret.encode(), raw, hashlib.sha512).hexdigest()

    class Request:
        headers = {"x-webhook-hmac": signature, "x-webhook-hmac-algorithm": "sha512"}

        async def body(self):
            return raw

    assert run(whatsapp_mod.receive_waha_webhook("tenant-a", Request())) == {"received": True}
    resolver.assert_awaited_once_with(physical, "123456789@lid")
    assert db["whatsapp_cloud_messages"].rows[0]["phone"] == "966501234567"


def test_waha_automation_echo_race_is_bounded_and_never_resolves_as_human(monkeypatch):
    secret = "webhook-secret"
    monkeypatch.setenv("WAHA_WEBHOOK_SECRET", secret)
    physical = whatsapp_mod._waha_physical_session_id(
        "branch-a", "academy-a", "tenant-a"
    )
    db = _DB([{
        "branch_id": "branch-a", "provider": "waha", "enabled": True,
        "waha_session_name": "academy-a", "waha_physical_session_id": physical,
    }])
    db["whatsapp_automated_outbound"].rows.append({
        "branch_id": "branch-a", "provider": "waha",
        "phone": "966501234567", "status": "in_flight",
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    monkeypatch.setattr(whatsapp_mod, "_db", db)
    monkeypatch.setattr(
        whatsapp_mod, "_with_webhook_tenant", AsyncMock(return_value="tenant")
    )
    monkeypatch.setattr(whatsapp_mod, "reset_current_tenant", lambda _: None)
    monkeypatch.setattr(
        whatsapp_mod.registration_followups, "note_outbound", AsyncMock()
    )
    monkeypatch.setattr(
        whatsapp_mod.campaign_inquiry_automation, "note_outbound", AsyncMock()
    )
    envelope = {
        "event": "message", "session": physical,
        "payload": {
            "id": "automation-echo", "fromMe": True,
            "from": "966501234567@c.us", "text": "reminder",
        },
    }
    raw = json.dumps(envelope).encode()

    class Request:
        headers = {
            "x-webhook-hmac": hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
        }

        async def body(self):
            return raw

    assert run(whatsapp_mod.receive_waha_webhook("tenant-a", Request())) == {
        "received": True
    }
    assert not db["whatsapp_cloud_conversations"].rows

    # An unknown response from a much older send is not permanent ambiguity;
    # a later linked-phone human reply is retained and can resolve a thread.
    db["whatsapp_automated_outbound"].rows[0].update({
        "status": "unknown", "created_at": "2020-01-01T00:00:00+00:00",
    })
    envelope["payload"]["id"] = "human-echo"
    raw = json.dumps(envelope).encode()
    Request.headers = {
        "x-webhook-hmac": hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    }
    assert run(whatsapp_mod.receive_waha_webhook("tenant-a", Request())) == {
        "received": True
    }
    assert db["whatsapp_cloud_conversations"].rows[0]["needs_reply"] is False
    assert db["whatsapp_cloud_messages"].rows[0]["human_reply"] is True
    assert db["whatsapp_cloud_messages"].rows[0]["body"] == "reminder"
    assert db["whatsapp_cloud_conversations"].rows[0]["last_message"] == "reminder"


def test_physical_session_is_tenant_and_branch_isolated():
    first = whatsapp_mod._waha_physical_session_id("branch-a", "shared", "tenant-a")
    second = whatsapp_mod._waha_physical_session_id("branch-b", "shared", "tenant-a")
    other_tenant = whatsapp_mod._waha_physical_session_id("branch-a", "shared", "tenant-b")
    assert len({first, second, other_tenant}) == 3
    assert all(value.startswith("shared-") for value in (first, second, other_tenant))


def test_structured_message_id_and_numeric_ack_normalization():
    assert whatsapp_mod._canonical_waha_message_id(
        {"key": {"id": "short", "_serialized": "canonical@id"}, "id": "fallback"}
    ) == "canonical@id"
    assert whatsapp_mod._normalize_waha_ack({"ack": 2}) == "delivered"
    assert whatsapp_mod._normalize_waha_ack({"ack": 3}) == "read"
    assert whatsapp_mod._normalize_waha_ack({"ackName": "READ"}) == "read"
    assert whatsapp_mod._normalize_waha_ack({"ack": 2, "ackName": "DEVICE"}) == "delivered"
    assert whatsapp_mod._normalize_waha_ack({"ack": 4, "ackName": "PLAYED"}) == "read"


def test_providerless_meta_config_reenable_stores_meta(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", "test-secret")
    db = _DB([{"branch_id": "branch-a", "enabled": False, "phone_number_id": "111",
               "access_token_encrypted": whatsapp_mod._encrypt_access_token("token")}])
    monkeypatch.setattr(whatsapp_mod, "_db", db)
    run(whatsapp_mod.update_branch_cloud_config(
        "branch-a",
        whatsapp_mod.BranchCloudConfigUpdate(enabled=True, phone_number_id="111"),
        current_user={"is_admin": True, "id": "admin"},
    ))
    assert db["whatsapp_branch_configs"].rows[0]["provider"] == "meta_cloud"


def test_providerless_meta_disable_then_reenable_stays_meta(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", "test-secret")
    db = _DB([{"branch_id": "branch-a", "enabled": True, "phone_number_id": "111",
               "access_token_encrypted": whatsapp_mod._encrypt_access_token("token")}])
    monkeypatch.setattr(whatsapp_mod, "_db", db)
    admin = {"is_admin": True, "id": "admin"}

    run(whatsapp_mod.update_branch_cloud_config(
        "branch-a",
        whatsapp_mod.BranchCloudConfigUpdate(enabled=False, phone_number_id="111"),
        current_user=admin,
    ))
    assert db["whatsapp_branch_configs"].rows[0]["provider"] == "meta_cloud"
    run(whatsapp_mod.update_branch_cloud_config(
        "branch-a",
        whatsapp_mod.BranchCloudConfigUpdate(enabled=True, phone_number_id="111"),
        current_user=admin,
    ))
    assert db["whatsapp_branch_configs"].rows[0]["provider"] == "meta_cloud"


def test_campaign_quota_reservation_is_shared(monkeypatch):
    db = _DB([])
    monkeypatch.setattr(whatsapp_mod, "_db", db)
    first = run(whatsapp_mod._reserve_waha_campaign_quota("branch-a", 3, 2))
    assert first["used"] == 2
    try:
        run(whatsapp_mod._reserve_waha_campaign_quota("branch-a", 3, 2))
        assert False, "expected quota rejection"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 429
    run(whatsapp_mod._release_waha_campaign_quota(first["_id"], 1))
    assert run(whatsapp_mod._get_waha_campaign_quota("branch-a", 3)) == {"used": 1, "remaining": 2}


def test_first_campaign_larger_than_limit_is_rejected(monkeypatch):
    db = _DB([])
    monkeypatch.setattr(whatsapp_mod, "_db", db)
    try:
        run(whatsapp_mod._reserve_waha_campaign_quota("branch-a", 3, 4))
        assert False, "expected quota rejection"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 429
    assert db["whatsapp_waha_campaign_quota"].rows == []


def test_quota_release_uses_original_reservation_day(monkeypatch):
    db = _DB([])
    monkeypatch.setattr(whatsapp_mod, "_db", db)
    first = run(whatsapp_mod._reserve_waha_campaign_quota("branch-a", 3, 2))
    original_id = first["_id"]
    monkeypatch.setattr(
        whatsapp_mod,
        "_campaign_quota_id",
        lambda branch_id: f"{branch_id}:2099-01-02",
    )
    run(whatsapp_mod._release_waha_campaign_quota(original_id, 1))
    original = run(db["whatsapp_waha_campaign_quota"].find_one({"_id": original_id}))
    assert original["used"] == 1
    assert run(db["whatsapp_waha_campaign_quota"].find_one(
        {"_id": "branch-a:2099-01-02"}
    )) is None


def test_concurrent_campaign_reservations_cannot_exceed_limit(monkeypatch):
    db = _DB([])
    monkeypatch.setattr(whatsapp_mod, "_db", db)

    async def reserve_both():
        return await asyncio.gather(
            whatsapp_mod._reserve_waha_campaign_quota("branch-a", 3, 2),
            whatsapp_mod._reserve_waha_campaign_quota("branch-a", 3, 2),
            return_exceptions=True,
        )

    outcomes = run(reserve_both())
    assert sum(isinstance(item, dict) for item in outcomes) == 1
    assert sum(getattr(item, "status_code", None) == 429 for item in outcomes) == 1
    assert run(whatsapp_mod._get_waha_campaign_quota("branch-a", 3)) == {"used": 2, "remaining": 1}


def test_numeric_ack_updates_canonical_branch_message(monkeypatch):
    secret = "webhook-secret"
    monkeypatch.setenv("WAHA_WEBHOOK_SECRET", secret)
    physical = whatsapp_mod._waha_physical_session_id("branch-a", "academy", "tenant-a")
    db = _DB([{"branch_id": "branch-a", "provider": "waha", "enabled": True,
               "waha_session_name": "academy", "waha_physical_session_id": physical}])
    db["whatsapp_cloud_messages"].rows.append({
        "branch_id": "branch-a", "provider": "waha",
        "waha_message_id": "chat@c.us_msg", "status": "sent",
    })
    monkeypatch.setattr(whatsapp_mod, "_db", db)
    monkeypatch.setattr(whatsapp_mod, "_with_webhook_tenant", lambda _slug: _async_value("token"))
    monkeypatch.setattr(whatsapp_mod, "reset_current_tenant", lambda _token: None)
    envelope = {"event": "message.ack", "session": physical,
                "payload": {"id": {"_serialized": "chat@c.us_msg"}, "ack": 3}}
    raw = json.dumps(envelope).encode()

    class Request:
        headers = {"x-webhook-hmac": hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()}
        async def body(self): return raw

    run(whatsapp_mod.receive_waha_webhook("tenant-a", Request()))
    assert db["whatsapp_cloud_messages"].rows[0]["status"] == "read"


async def _async_value(value):
    return value
