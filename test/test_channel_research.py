"""Offline regression tests. No video or network access."""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace

sys.path.insert(
    0, str(Path(__file__).resolve().parents[1] / "resources/skills/channel-research")
)
import collect
import measure
import report


class ChannelTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.rows = [
            dict(
                id=f"{i:011}",
                title=f"example {i}",
                views=500 - i,
                seconds=10,
                url="https://www.youtube.com/shorts/" + f"{i:011}",
                published="2026-01-01",
            )
            for i in range(100)
        ]
        collect.rank(self.rows)
        collect.save(
            self.root / "videos.json",
            dict(channel="Test", collected="2026-01-15", url="test", videos=self.rows),
        )

    def choose(self, *indices):
        collect.save(
            self.root / "selection.json",
            {
                "selected": [
                    {"id": self.rows[i]["id"], "reason": "Reusable"} for i in indices
                ]
            },
        )

    def test_scope(self):
        with self.assertRaises(FileNotFoundError):
            measure.selected_rows(self.root)
        for ids in [[], [0, 1, 2, 3], [0, 0], [20], [99]]:
            self.choose(*ids)
            with self.assertRaises(ValueError):
                measure.selected_rows(self.root)
        self.choose(5, 12)
        with self.assertRaises(ValueError):
            measure.selected_rows(self.root, [self.rows[1]["id"]])
        self.assertEqual([r["rank"] for r in measure.selected_rows(self.root)], [6, 13])
        report.report(self.root)
        self.assertEqual(len(list(self.root.glob("references/*/장면표.md"))), 2)
        text = (self.root / collect.REPORT).read_text(encoding="utf-8")
        self.assertIn("레퍼런스 2편", text)
        self.assertIn("상위 20편", text)
        self.assertNotIn("10초당 컷", text)
        self.assertIn("분석 대기", text)

    def test_collection_is_metadata_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            playlist = {"channel": "Test", "entries": self.rows + [self.rows[0]]}
            with (
                patch.object(
                    collect.subprocess,
                    "check_output",
                    return_value=json.dumps(playlist),
                ) as cli,
                patch.object(
                    collect,
                    "metadata",
                    return_value={"views": 123, "observed": "2026-01-02"},
                ) as metadata,
                patch.object(collect.time, "sleep"),
                patch("builtins.print"),
            ):
                collect.collect("https://youtube.com/@test/videos", root)
            cli.assert_called_once()
            self.assertIn("--flat-playlist", cli.call_args.args[0])
            self.assertEqual(metadata.call_count, 100)
            self.assertFalse((root / "references").exists())
            self.assertEqual(len(collect.read(root / "videos.json")["videos"]), 100)

    def test_missing_views(self):
        row = self.rows[-1]
        del row["views"]
        collect.rank(self.rows)
        self.assertIsNone(row["rank"])
        self.assertEqual(row["group"], "미확인")

    def test_reuse_selected_original(self):
        self.choose(5)
        row, = measure.selected_rows(self.root)
        args = SimpleNamespace(run=self.root, media=None, skill=None,
                               deep=True, words=True, keep_source=True)

        def download(cmd, **kwargs):
            path = Path(cmd[cmd.index("-o") + 1]).with_name("source.mp4")
            path.write_bytes(b"selected")

        with patch.object(measure.subprocess, "run", side_effect=download) as cli, \
             patch.object(measure, "measure") as inspect:
            self.assertTrue(measure.process(args, row))
            self.assertTrue(measure.process(args, row))
            cli.assert_called_once()
            self.assertEqual(inspect.call_count, 2)
            self.assertEqual(inspect.call_args.args[0].read_bytes(), b"selected")
