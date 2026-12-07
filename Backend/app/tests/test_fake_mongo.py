"""The in-memory fake must evaluate the operators routes rely on, never silently match."""
import re

import pytest

from app.tests.fake_mongo import FakeCollection, matches

DOC = {"title": "Brake squeal on a Civic", "services": ["Oil Change", "Brake Repair"], "count": 3}


def regex(pattern, options=""):
    return {"$regex": pattern, "$options": options} if options else {"$regex": pattern}


def test_regex_matches_and_excludes():
    assert matches(DOC, {"title": regex("squeal")})
    assert not matches(DOC, {"title": regex("grinding")})
    assert not matches(DOC, {"missing": regex("squeal")})
    assert not matches(DOC, {"count": regex("3")})


def test_regex_case_sensitivity_follows_options():
    assert not matches(DOC, {"title": regex("BRAKE")})
    assert matches(DOC, {"title": regex("BRAKE", "i")})


def test_regex_matches_any_array_element():
    assert matches(DOC, {"services": regex("^brake repair$", "i")})
    assert not matches(DOC, {"services": regex("^brake$", "i")})


def test_escaped_regex_is_literal():
    assert not matches(DOC, {"title": regex(re.escape("Brake.*Civic"))})
    assert matches({"title": "Is (C++) a part?"}, {"title": regex(re.escape("(C++)"))})


def test_regex_inside_or():
    query = {"$or": [{"title": regex("nothing")}, {"services": regex("oil", "i")}]}
    assert matches(DOC, query)
    assert not matches(DOC, {"$or": [{"title": regex("nothing")}, {"services": regex("tires")}]})


@pytest.mark.parametrize("query", [
    {"title": {"$text": "brake"}},
    {"title": {"$elemMatch": {"x": 1}}},
    {"$and": [{"title": "x"}]},
    {"title": regex("brake", "m")},
])
def test_unsupported_operators_fail_loudly(query):
    with pytest.raises(NotImplementedError):
        matches(DOC, query)


@pytest.mark.asyncio
async def test_collection_find_uses_regex():
    collection = FakeCollection([{"title": "Squeaky brakes"}, {"title": "Dead battery"}])
    found = await collection.find({"title": regex("BRAKE", "i")}).to_list()
    assert [doc["title"] for doc in found] == ["Squeaky brakes"]
