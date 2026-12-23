from threading import Barrier, BoundedSemaphore, Event
from unittest import TestCase
from unittest.mock import patch
from http.client import IncompleteRead

import catalog
import resolver


class Inventory(TestCase):
    def test_independent_sources_overlap_and_preserve_order(self):
        barrier = Barrier(3, timeout=3)

        def sync(value):
            def read(*args):
                barrier.wait()
                return value
            return read

        with patch.object(resolver, "installed", sync(({"python-testing"}, "ok"))), \
                patch.object(resolver, "console_matches", sync([("local", "qa", "file_pattern")])), \
                patch.object(catalog, "_ecc_names", sync(["python-testing"])):
            result = catalog.skill_resolve("pytest", useConsole=True)
            self.assertEqual(result.coverage, "complete")
            self.assertEqual([x.source for x in result.matches], ["local", "hub", "ecc"])

    def test_timeout_and_saturation_do_not_block_other_providers(self):
        release = Event()
        started = [Event(), Event()]
        finished = [Event(), Event()]

        def slow(i):
            started[i].set()
            release.wait(5)
            finished[i].set()
            return {"private"}, "ok"

        with patch.object(resolver, "INVENTORY_WAIT", 0.25), \
                patch.dict(resolver._SLOTS, hub=BoundedSemaphore(2)), \
                patch.object(catalog, "_ecc_names", return_value=["python-testing"]), \
                patch.object(resolver, "installed") as fetch:
            fetch.side_effect = lambda: slow(fetch.call_count - 1)
            try:
                for i in range(2):
                    result = catalog.skill_resolve("pytest")
                    self.assertTrue(started[i].is_set())
                    self.assertEqual(result.sources["hub"], "timeout")
                    self.assertEqual(result.coverage, "partial")
                    self.assertEqual([x.source for x in result.matches], ["ecc"])
                result = catalog.skill_resolve("pytest")
                self.assertEqual(result.sources["hub"], "busy")
                self.assertEqual(fetch.call_count, 2)
                self.assertEqual(result.sources["ecc"], "ok")
            finally:
                release.set()
                for begin, end in zip(started, finished):
                    if begin.is_set():
                        self.assertTrue(end.wait(3))
            self.assertNotIn("private", result.model_dump_json())

    def test_truncated_read_is_isolated(self):
        with patch.object(resolver, "installed", side_effect=IncompleteRead(b"private")), \
                patch.object(catalog, "_ecc_names", return_value=["python-testing"]):
            result = catalog.skill_resolve("pytest")
            self.assertEqual(result.sources["hub"], "unavailable")
            self.assertNotIn("private", result.model_dump_json())
