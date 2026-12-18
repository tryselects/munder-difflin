"""Reference handoff and judge boundary tests. No paid model or network."""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(
    0, str(Path(__file__).resolve().parents[1] / "resources/skills/channel-research")
)
import detail
import review
import style
from collect import save


def verdict():
    return {
        "content": True,
        "summary": "checked",
        "scores": {k: {"score": 4, "evidence": "F12"} for k in review.ITEMS},
        "comparison": {
            k: {
                "reference": "S001 F1",
                "render": "F3",
                "finding": "matched",
                "causes": [],
            }
            for k in review.ASPECTS
        },
    }


class ReferenceProduction(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve()
        self.job = root / "job"
        self.job.mkdir()
        self.source = root / "long.mp4"
        self.source.write_bytes(b"raw")
        self.run = root / "analysis"
        self.key = "rqsRdfdN4uI"
        self.ref = self.run / "references" / self.key
        self.skill = root / "v0"
        self.out = root / "final"
        self.ref.mkdir(parents=True)
        for path in (
            "SKILL.md",
            "references/reference-analysis.md",
            "references/visual-detail.md",
            "references/judge-rubric.md",
        ):
            (self.skill / path).parent.mkdir(parents=True, exist_ok=True)
            (self.skill / path).write_text("evaluation")
        save(self.run / "videos.json", {"videos": [{"id": self.key, "views": 100}]})
        save(
            self.run / "selection.json",
            {"selected": [{"id": self.key, "reason": "reusable"}]},
        )
        for name in (
            *style.FILES,
            "reference.mp4",
            "ref_stems/dialogue.wav",
            "ref_stems/music.wav",
            "ref_stems/effects.wav",
            "evidence/shot.jpg",
            "evidence/title.png",
            "evidence/colors.json",
        ):
            p = self.ref / name
            p.parent.mkdir(parents=True, exist_ok=True)
            save(p, {"evidence": "shot"})
        save(self.ref / "measurements.json", {"frames": 8})
        self.index = dict(
            id=self.key,
            sourceSha256=style.digest(self.ref / "reference.mp4"),
            **{key: "S001 description" for key in style.DIMENSIONS},
            shots=[{"id": "S001", "first": 0, "end": 8, "frame": "evidence/shot.jpg"}],
            captions=[
                {
                    "shot": "S001",
                    "kind": "title",
                    "heightPx": 48,
                    "strip": "evidence/title.png",
                    "colors": "evidence/colors.json",
                }
            ],
        )
        save(self.ref / "evidence/setup_returns.json", {"shots": [{"start": 0}]})
        self.handoff()

    def handoff(self):
        save(self.ref / "style.json", self.index)
        save(self.job / "reference.json", style.packet(self.run, self.key))

    def version(self, n):
        d = self.job / f"v{n:02}"
        d.mkdir()
        for name in (
            "frame_check",
            "audio_profile",
            "splice_check",
            "caption_check",
            "stems",
            "change_check",
        ):
            save(d / (name + ".json"), {"차단": [], "해상도": [1080, 1920]})
        save(d / "music.json", {"kind": "source"})
        (d / "render.mp4").write_bytes(f"clip-{n}".encode())
        (d / "self-review.md").write_text("not for the judge")
        (d / "edl.tsv").write_text("not for the judge")
        return d

    def test_original_pixel_extraction_and_reuse(self):
        save(
            self.ref / "measurements.json",
            {"frames": 8, "source": {"width": 100, "height": 200}},
        )
        self.index["shots"][0]["sample"] = 3
        caption = self.index["captions"][0]
        caption.update(sample=4, box=[0, 10, 100, 50])
        save(self.ref / "style.json", self.index)
        (self.ref / "evidence/setup_returns.json").unlink()

        def ffmpeg(cmd, check):
            self.assertTrue(check)
            for i in [1, 2]:
                Path(cmd[-1].replace("%d", str(i))).write_bytes(b"sample")

        def measure(cmd):
            if cmd[1].endswith("setup_returns.py"):
                self.assertEqual(cmd[-1], "0")
                return b'{"shots":[{"start":0}]}'
            self.assertTrue(cmd[1].endswith("caption_colors.py"))
            return b'{"sample":[{"color":"#ffe600"}]}'

        with (
            patch.object(detail.subprocess, "run", side_effect=ffmpeg) as render,
            patch.object(
                detail.subprocess, "check_output", side_effect=measure
            ) as metrics,
        ):
            detail.extract(self.ref, self.skill)
            detail.extract(self.ref, self.skill)
            self.assertEqual(render.call_count, 2)
            self.assertEqual(metrics.call_count, 2)
            self.assertIn(
                "evidence/F4-0-10-100-50.png", style.packet(self.run, self.key)["files"]
            )
            caption["box"] = [0, 10, 101, 50]
            save(self.ref / "style.json", self.index)
            with self.assertRaises(ValueError):
                detail.extract(self.ref, self.skill)

    def test_legacy_and_invalid_evidence(self):
        (self.ref / "style.json").unlink()
        self.assertIn("보강", style.status(self.ref))
        with self.assertRaises(ValueError):
            style.packet(self.run, self.key)
        self.index["shots"][0]["first"] = 1
        with self.assertRaises(ValueError):
            self.handoff()
        self.index["shots"][0]["first"] = 0
        self.index["captions"][0]["strip"] = "evidence/../reference.mp4"
        with self.assertRaises(ValueError):
            self.handoff()
        self.index.update(captions=[], noTextReason="no text on screen")
        self.handoff()
        with self.assertRaises(ValueError):
            style.packet(self.run, "a" * 11)
        (self.ref / "reference.mp4").write_bytes(b"changed")
        with self.assertRaises(ValueError):
            style.packet(self.run, self.key)

    def test_rubric_and_mixed_causes(self):
        v = verdict()
        self.assertEqual(review.decide(v), ("pass", []))
        v["scores"]["10.2"]["score"] = 3
        self.assertEqual(review.decide(v), ("conditional", []))
        v["comparison"]["motion"]["causes"] = ["source"]
        self.assertEqual(review.decide(v), ("conditional", []))
        v["scores"]["10.2"]["score"] = 2
        self.assertEqual(review.decide(v), ("revise", ["editor"]))
        v["comparison"]["graphics"]["causes"] = ["researcher", "editor"]
        self.assertEqual(review.decide(v), ("revise", ["editor", "researcher"]))
        del v["comparison"]["cuts"]
        with self.assertRaises(ValueError):
            review.decide(v)

    def test_fresh_verdict_and_delivery(self):
        folders = []

        def agent(cmd, cwd, **opts):
            self.assertIn("--ephemeral", cmd)
            self.assertNotIn("resume", cmd)
            self.assertNotIn(cwd, folders)
            folders.append(cwd)
            self.assertTrue((cwd / "reference/evidence/title.png").exists())
            self.assertFalse(list(cwd.rglob("edl.tsv")))
            self.assertFalse(list(cwd.rglob("self-review.md")))
            self.assertEqual((cwd / "previous.json").exists(), len(folders) > 1)
            self.assertEqual((cwd / "change_check.json").exists(), len(folders) > 1)
            result = verdict()
            if len(folders) == 1:
                result["comparison"]["captions"]["causes"] = ["researcher"]
            return review.subprocess.CompletedProcess(cmd, 0, json.dumps(result))

        with patch.object(review.subprocess, "run", side_effect=agent):
            self.version(1)
            with self.assertRaises(ValueError):
                review.release(self.job, self.out)
            self.assertEqual(
                review.evaluate(self.job, self.source, "codex", self.skill),
                ("revise", ["researcher"]),
            )
            with self.assertRaises(ValueError):
                review.release(self.job, self.out)
            self.index["motion"] = "S001 F3 updated"
            self.handoff()
            current = self.version(2)
            self.assertEqual(
                review.evaluate(self.job, self.source, "codex", self.skill),
                ("pass", []),
            )
            self.assertEqual(len(folders), 2)
            self.assertTrue(all(not d.exists() for d in folders))
            file = review.release(self.job, self.out)
            self.assertEqual(file.read_bytes(), b"clip-2")
            with self.assertRaises(FileExistsError):
                review.release(self.job, self.out)
            (current / "render.mp4").write_bytes(b"new unreviewed render")
            with self.assertRaises(ValueError):
                review.release(self.job, self.job / "another")

    def test_stale_analysis_and_unusable_judge_response(self):
        self.version(1)
        with (
            patch.object(review, "invoke", return_value={"summary": "ok"}),
            self.assertRaises(KeyError),
        ):
            review.evaluate(self.job, self.source, "codex", self.skill)
        self.assertFalse(review.previous(self.job))
        with patch.object(review, "invoke", return_value=verdict()):
            review.evaluate(self.job, self.source, "codex", self.skill)
        (self.ref / "evidence/title.png").write_bytes(b"new analysis")
        with self.assertRaises(ValueError):
            review.release(self.job, self.out)

    def test_blockers_and_max_rounds(self):
        with patch.object(review, "invoke") as invoke:
            v = verdict()
            v["scores"]["5.1"]["score"] = 3
            invoke.return_value = v
            folder = self.version(1)
            save(folder / "audio_profile.json", {"차단": ["clipping"]})
            with self.assertRaises(ValueError):
                review.evaluate(self.job, self.source, "claude", self.skill)
            invoke.assert_not_called()
            save(folder / "audio_profile.json", {"차단": []})
            for number in range(1, 5):
                if number > 1:
                    self.version(number)
                self.assertEqual(
                    review.evaluate(self.job, self.source, "claude", self.skill),
                    ("revise", ["editor"]),
                )
            with self.assertRaises(ValueError):
                review.evaluate(self.job, self.source, "claude", self.skill)
            self.assertEqual(invoke.call_count, 4)
            with self.assertRaises(ValueError):
                review.release(self.job, self.out)
