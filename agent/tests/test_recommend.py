import unittest

import httpx

from app import ModelReasons, Preferences, create_graph


def mock_catalog(request):
    if request.url.path == "/api/catalog/filters":
        return httpx.Response(200, json={
            "districts": [{"id": 1, "name": "桥西直街"}], "categories": [{"id": 1, "name": "咖啡"}],
        })
    if request.url.path == "/api/shops":
        if request.url.params.get("budget") == "1":
            return httpx.Response(200, json={"items": []})
        return httpx.Response(200, json={"items": [{
            "id": 1, "name": "桥西日咖", "district": "桥西直街", "category": "咖啡", "averageCents": 3200,
            "meters": None, "open": True, "opensAt": "09:00", "closesAt": "19:00", "rating": 4.5, "reviewCount": 4,
        }]})
    if request.url.path == "/api/shops/1/vouchers":
        return httpx.Response(200, json=[
            {"availability": "UPCOMING", "campaign": {"title": "测试未开始券", "rules": "后天"}},
            {"availability": "AVAILABLE", "campaign": {"title": "手冲试饮", "rules": "仅桥西日咖"}},
        ])
    return httpx.Response(404)


class RecommendTest(unittest.TestCase):
    def invoke(self, model=None, **preferences):
        with httpx.Client(base_url="http://catalog.local", transport=httpx.MockTransport(mock_catalog)) as catalog:
            return create_graph(catalog, model).invoke({"request": Preferences(**preferences)})["result"]

    def test_clarify_and_empty(self):
        self.assertEqual(self.invoke().status, "CLARIFY")
        self.assertEqual(self.invoke(district=1, budget=1).status, "EMPTY")

    def test_catalog_citations(self):
        result = self.invoke(question="桥西直街 40 元的咖啡")
        self.assertEqual(result.status, "RESULTS")
        self.assertEqual(result.cards[0].shop_id, 1)
        self.assertEqual(result.cards[0].offers, ["手冲试饮，仅桥西日咖"])

    def test_model_cannot_add_candidates(self):
        class Model:
            def invoke(self, _messages):
                return ModelReasons(reasons=[{"shop_id": 999, "facts": ["rating"]},
                                             {"shop_id": 1, "facts": ["budget"]}])

        result = self.invoke(Model(), district=1)
        self.assertEqual([card.shop_id for card in result.cards], [1])
        self.assertEqual(result.cards[0].reason, "人均约 32 元。")

    def test_model_failure_falls_back(self):
        class Model:
            def invoke(self, _messages):
                raise TimeoutError()

        result = self.invoke(Model(), district=1)
        self.assertEqual(result.source, "rules")
        self.assertIn("桥西直街", result.cards[0].reason)
