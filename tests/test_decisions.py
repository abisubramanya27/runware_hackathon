import json
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

from jefit.engine import execute_run, ROOT
from jefit.storage import post_decisions, LocalStore, SupabaseStore


class Decisions(unittest.TestCase):
    def test_reviewed_ads(self):
        from jefit.dashboard import read_snapshot
        review = json.loads((ROOT / "fixtures/review-26dce20.json").read_text())
        feed = read_snapshot(ROOT / "index.html")
        if feed["run_id"] != review["source_feed_run_id"]:
            self.skipTest("Snapshot has changed")
        package = execute_run({"feed": feed}, review=review)
        rows = package["coverage"]["posts"]
        ids = [p["platform"] + ":" + p["post_id"] for t in feed["feeds"] for p in t["posts"]]
        self.assertCountEqual(ids, [row["post_id"] for row in rows])
        self.assertEqual(set(review["no_action_reasons"]), {r["post_id"] for r in rows if r["outcome"] == "no_action"})
        self.assertEqual({r["sentiment"] for r in rows if len(r["selected"]) > 1}, {"positive", "neutral", "negative"})
        for row in rows:
            for decision in row["selected"]:
                action = next(a for a in package["selected_actions"] if a["id"] == decision["action_id"])
                self.assertIn(row["post_id"], action["context"]["opportunity"]["post_ids"])
                if action["action_type"] == "REPLY":
                    self.assertEqual(row["post_id"], action["context"]["reply_context"]["target"]["source_id"])
        ads = [a["context"] for a in package["selected_actions"] if a["action_type"] == "GENERATE_AD"]
        self.assertEqual(len({a["ad_context"]["campaign_angle"] for a in ads}), 4)
        tickets = [a["context"]["jira_context"] for a in package["selected_actions"] if a["action_type"] == "CREATE_JIRA"]
        self.assertTrue(any(t.get("current_support") == "unverified" and t["issue_type"] == "Feature request" for t in tickets))
        for ad in ads:
            self.assertTrue(ad["approved_claims"])
            self.assertTrue(ad["source_posts"])
            self.assertIn(ad["ad_context"]["landing_page_url"], [d["url"] for d in ad["evidence"]])

    @patch("jefit.engine.Runware.agent")
    def test_partial_fit_is_only_for_category_education(self, agent):
        opp = execute_run({"mode": "demo"})["opportunities"][0]
        opp.update(requirements_status="unresolved", gap="Automatic coaching is unverified.")
        agent.side_effect = [{"opportunities": [opp]}, {"candidates": [
            {"opportunity_id": opp["id"], "action_type": "REPLY", "target_post_id": opp["post_ids"][0]},
            {"opportunity_id": opp["id"], "action_type": "GENERATE_AD"}]}]
        run = execute_run(self.feed)
        self.assertEqual([a["action_type"] for a in run["deferred_actions"]], ["REPLY"])
        ad = run["selected_actions"][0]["context"]
        self.assertEqual(ad["scope"], "category_education")
        self.assertIn(opp["gap"], ad["prohibited_claims"])

    def setUp(self):
        guard = patch("jefit.providers.urlopen", side_effect=AssertionError("external request"))
        guard.start()
        self.addCleanup(guard.stop)
        self.feed = json.loads((ROOT / "fixtures/dashboard_feed.json").read_text())
        self.feed.pop("synthetic")
        for topic in self.feed["feeds"]:
            for post in topic["posts"]:
                post["url"] = "https://example.invalid/" + post["post_id"]

    def test_offline_pickup(self):
        run = execute_run({"mode": "demo"})
        with tempfile.TemporaryDirectory() as directory:
            store = LocalStore(directory)
            store.save(run)
            updated = execute_run({"mode": "demo"})
            store.save(updated)
            self.assertIsNone(store.get(run["id"]))
            self.assertEqual(list(Path(directory).rglob("*.json")), [store.path])
            payload = store.get(updated["id"])
            self.assertTrue(payload["synthetic"])
            self.assertEqual(len(payload["posts"]), 10)
            self.assertNotIn("action_contexts", payload)
            self.assertNotIn("source_feed", payload)
            self.assertEqual(sum(len(row["deferred"]) for row in payload["posts"]), 1)
        self.assertEqual(run["execution_stats"]["llm_calls"], 0)

    def test_no_documents(self):
        run = execute_run({"mode": "demo", "brand_context": {"documents": []}})
        for action in run["selected_actions"]:
            self.assertIn(action["action_type"], ("REPLY", "CREATE_JIRA"))
            if action["action_type"] == "REPLY":
                self.assertEqual(action["context"]["reply_context"]["intent"], "acknowledgement")

    def test_duplicate_before_inference(self):
        self.feed["feeds"][1]["posts"].append(self.feed["feeds"][0]["posts"][0])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            execute_run(self.feed)

    @patch("jefit.engine.Runware.agent")
    def test_dashboard_to_storage(self, agent):
        opp = execute_run({"mode": "demo"})["opportunities"][0]
        agent.side_effect = [{"opportunities": [opp]}, {"candidates": [
            {"opportunity_id": opp["id"], "action_type": "REPLY", "target_post_id": opp["post_ids"][0]},
            {"opportunity_id": opp["id"], "action_type": "GENERATE_AD"}]}]
        self.feed["feeds"][0]["pr_campaign_assessment"]["status"] = "suspected"
        run = execute_run(self.feed)
        self.assertEqual(agent.call_count, 2)
        self.assertEqual(run["deferred_actions"][0]["action_type"], "GENERATE_AD")
        target = run["selected_actions"][0]["context"]["reply_context"]["target"]
        self.assertEqual(target["url"], self.feed["feeds"][0]["posts"][0]["url"])
        store = SupabaseStore()
        store.url, store.key = "https://example.invalid", "sb_secret_dummy"
        with patch("jefit.storage.request_json", return_value=[{"status": "ready"}]) as save:
            store.save(post_decisions(run))
            self.assertEqual(save.call_args.args[2]["payload"], post_decisions(run))

    @patch("jefit.engine.Runware.agent")
    def test_unknown_reference(self, agent):
        opp = execute_run({"mode": "demo"})["opportunities"][0]
        opp["post_ids"] = ["x:missing"]
        agent.return_value = {"opportunities": [opp]}
        with self.assertRaisesRegex(ValueError, "unknown posts"):
            execute_run(self.feed)
        agent.assert_called_once()
