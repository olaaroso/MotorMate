import os
from collections import defaultdict
from uuid import uuid4

import pytest_asyncio
from motor.motor_asyncio import AsyncIOMotorClient

from app.core.database import db_instance
from app.tests.fake_mongo import FakeCollection


@pytest_asyncio.fixture
async def disposable_db(monkeypatch):
    """Use an isolated fake by default or a generated database on an explicit test server."""
    uri = os.getenv("MOTORMATE_TEST_MONGO_URL")
    if not uri:
        class MemoryDatabase(defaultdict):
            async def command(self, command):
                assert command == "ping"
                return {"ok": 1}

        monkeypatch.setattr(db_instance, "db", MemoryDatabase(FakeCollection))
        yield
        return

    client = AsyncIOMotorClient(uri, serverSelectionTimeoutMS=5000)
    name = "motormate_test_" + uuid4().hex
    monkeypatch.setattr(db_instance, "db", client[name])
    try:
        await client.admin.command("ping")
        yield
    finally:
        try:
            await client.drop_database(name)
        finally:
            client.close()
