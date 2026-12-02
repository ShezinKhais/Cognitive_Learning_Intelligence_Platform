from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.realtime.hub import Connection, SessionHub
from app.schemas.identity import Role


@pytest.mark.parametrize(
    ("reported", "age", "hidden", "expected"),
    [
        (True, 16, False, True),
        (True, 0, False, False),
        (False, None, False, False),
        (True, None, True, True),
    ],
)
async def test_panel_visibility(reported, age, hidden, expected):
    hub = SessionHub()
    session_id = uuid4()
    user_id = uuid4()
    connection = Connection(AsyncMock(), user_id, session_id, Role.STUDENT)
    connection.panel_reported = reported
    connection.panel_hidden = hidden

    if age is not None:
        connection.panel_seen_at = datetime.now(UTC) - timedelta(seconds=age)

    await hub.join(connection)

    assert hub.panel_is_away(session_id, user_id) == expected


async def test_visible_panel_overrides_expired_panel():
    hub = SessionHub()
    session_id = uuid4()
    user_id = uuid4()

    for seconds in (16, 0):
        connection = Connection(AsyncMock(), user_id, session_id, Role.STUDENT)
        connection.panel_reported = True
        connection.panel_seen_at = datetime.now(UTC) - timedelta(seconds=seconds)
        await hub.join(connection)

    assert user_id in hub.visible_panels(session_id)
    assert not hub.panel_is_away(session_id, user_id)
