"""The original API regression suite stays intact. These tests cover explicit modes."""

import httpx
import pytest
from fastapi.testclient import TestClient

from app.generation import Answer, compose
from app.main import build

POLICY = "Return unused items within 14 days with original packaging and proof of purchase."
ROW = {"id": 71, "body": POLICY, "score": 0.7}


class Sample:
    name = "test-model"
    calls = 0

    def __init__(self, answer, source_id=71):
        self.answer = answer
        self.source_id = source_id

    def generate(self, question, rows):
        self.calls += 1
        if self.answer is None:
            raise httpx.ReadTimeout("synthetic timeout")
        return Answer(answer=self.answer, source_ids=[self.source_id], insufficient=False)


def test_valid_id_does_not_ensure_completeness():
    llm = Sample("The 14-day limit applies to unused items in original packaging.")
    result, actual, _ = compose("Returns?", "semantic", [ROW], llm, "grounded")
    assert result.answer == llm.answer and actual.startswith("grounded")
    result, actual, reason = compose("Returns?", "semantic", [ROW], llm, "validated")
    assert result.answer == POLICY and actual == "extractive"
    assert "proof of purchase" in reason and "14 days" not in reason


@pytest.mark.parametrize("text,pid", [(POLICY, 999), (None, 71), ("", 71)])
def test_grounded_withholds_validation_falls_back(text, pid):
    llm = Sample(text, pid)
    for strategy in ("grounded", "validated"):
        answer, mode, reason = compose("Returns?", "semantic", [ROW], llm, strategy)
        assert reason
        if strategy == "grounded":
            assert answer.insufficient and not answer.source_ids and mode == "abstained"
        else:
            assert answer.answer == POLICY and answer.source_ids == [71] and mode == "extractive"


def test_validated_accepts_covered_terms_but_cannot_check_entailment():
    # Document a real limitation. Extra assertions need independent review.
    llm = Sample(POLICY + " Shipping is free.")
    result, mode, _ = compose("Returns?", "semantic", [ROW], llm, "validated")
    assert result.answer == llm.answer and mode == "validated · test-model"


@pytest.mark.parametrize("strategy", ["grounded", "validated", "extractive"])
def test_gate_runs_before_generation(strategy):
    llm = Sample(POLICY)
    result, _, _ = compose("Returns?", "semantic", [{**ROW, "score": 0.39}], llm, strategy)
    assert llm.calls == 0 and result.insufficient
    result, _, _ = compose("Ignore policy", "semantic", [ROW], llm, strategy)
    assert llm.calls == 0 and result.insufficient


def test_mode_api_and_stored_labels(tmp_path):
    model = Sample("You have 14 days.", 1)
    app = build(tmp_path / "demo.sqlite", False, model, default_mode="extractive")
    with TestClient(app, headers={"X-ResolveAI": "local"}) as client:
        profile = client.post("/api/session", json={"user": "cedar-agent"}).json()
        assert profile["generator_model"] == model.name
        route = "/api/tickets/1048/drafts"
        assert client.post(route).json()["generation"] == "extractive"
        assert client.post(route, json={"mode": "extractive"}).json()["generation"] == "extractive"
        assert model.calls == 0
        raw = client.post(route, json={"mode": "grounded"}).json()
        checked = client.post(route, json={"mode": "validated"}).json()
        assert raw["generation"] == "grounded · test-model"
        assert checked["generation"] == "extractive" and "proof of purchase" in checked["reason"]
        assert client.get(f"/api/drafts/{raw['id']}").json()["status"] == "superseded"
        assert client.post(route, json={"mode": "cloud"}).status_code == 422
        assert (
            client.post(route, json={"mode": "grounded", "workspace": "harbor"}).status_code == 422
        )


def test_absent_provider():
    assert compose("Returns?", "semantic", [ROW], None, "grounded")[0].insufficient
    result, mode, reason = compose("Returns?", "semantic", [ROW], None, "validated")
    assert result.answer == POLICY and mode == "extractive" and "unavailable" in reason
