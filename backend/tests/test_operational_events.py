import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

from services.operational_events import record_provider_failure


def test_provider_failure_alert_is_deduplicated_within_window():
    db = {
        'ops_alerts': SimpleNamespace(update_one=AsyncMock(side_effect=[
            SimpleNamespace(upserted_id='new-alert'),
            SimpleNamespace(upserted_id=None),
        ])),
        'users': SimpleNamespace(find=MagicMock(return_value=SimpleNamespace(
            to_list=AsyncMock(return_value=[{'id': 'admin-1'}]),
        ))),
        'notifications': SimpleNamespace(insert_one=AsyncMock()),
    }

    async def exercise():
        assert await record_provider_failure(db, kind='waha_snapshot', branch_id='branch-1', detail='http_502')
        assert not await record_provider_failure(db, kind='waha_snapshot', branch_id='branch-1', detail='http_502')

    asyncio.run(exercise())
    assert db['ops_alerts'].update_one.await_count == 2
    first_filter = db['ops_alerts'].update_one.await_args_list[0].args[0]
    second_filter = db['ops_alerts'].update_one.await_args_list[1].args[0]
    assert first_filter == second_filter
    assert db['notifications'].insert_one.await_count == 1
