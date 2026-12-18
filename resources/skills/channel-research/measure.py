"""Measure only selected clips. Keep verified observations separate from automatic cuts."""

import argparse
import filecmp
import json
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile

from collect import ID, read, save, selection


def media_info(path):
    details = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height,codec_name,avg_frame_rate,duration:packet=pts_time,duration_time",
                "-of",
                "json",
                str(path),
            ]
        )
    )
    stream = details["streams"][0]
    packets = sorted(
        (float(p["pts_time"]), float(p.get("duration_time", "0")))
        for p in details["packets"]
        if "pts_time" in p
    )
    pts = [round(t - packets[0][0], 6) for t, _ in packets]
    duration = float(stream.get("duration") or pts[-1] + packets[-1][1])
    return stream, pts, duration


def visual(path, ref):
    import cv2
    import numpy as np
    from scenedetect.detectors import AdaptiveDetector

    stream, pts, duration = media_info(path)
    detector = AdaptiveDetector(
        adaptive_threshold=2, min_content_val=3, min_scene_len=1
    )
    w, h = 216, 384
    picks = [
        min(range(len(pts)), key=lambda i: abs(pts[i] - t))
        for t in [
            min(duration / 10, 0.5),
            min(duration / 5, 2),
            *[duration * k / 12 for k in range(2, 12)],
        ]
    ]
    frames, cuts = {}, []
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        *(
            ["-hwaccel", "videotoolbox"]
            if sys.platform == "darwin"
            and stream["codec_name"] in ("h264", "av1", "hevc", "vp9")
            else []
        ),
        "-threads",
        "3",
        "-i",
        str(path),
        "-map",
        "0:v:0",
        "-vf",
        f"scale={w}:{h}:force_original_aspect_ratio=decrease:flags=fast_bilinear,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2",
        "-fps_mode",
        "passthrough",
        "-pix_fmt",
        "bgr24",
        "-f",
        "rawvideo",
        "-",
    ]
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as proc:
        n = 0
        try:
            while True:
                buf = proc.stdout.read(w * h * 3)
                if not buf:
                    break
                frame = np.frombuffer(buf, np.uint8).reshape(h, w, 3)
                if n in picks:
                    frames[n] = frame
                for cut in detector.process_frame(n, cv2.resize(frame, (90, 160))):
                    cuts.append(int(cut) if isinstance(cut, int) else cut.get_frames())
                n += 1
        finally:
            proc.stdout.close()
        if proc.wait() or n != len(pts):
            raise ValueError(f"Frame/PTS mismatch: {n} vs {len(pts)}")
    sheet = np.vstack(
        [np.hstack([frames[i] for i in picks[k : k + 4]]) for k in range(0, 12, 4)]
    )
    if not cv2.imwrite(str(ref / "frames.jpg"), sheet, [cv2.IMWRITE_JPEG_QUALITY, 92]):
        raise OSError("Failed to write evidence")
    starts = [0] + sorted(set(i for i in cuts if 0 < i < n))
    scenes = []
    for j, first in enumerate(starts):
        end = starts[j + 1] if j + 1 < len(starts) else n
        scenes.append(
            dict(
                id=f"S{j + 1:03}",
                first=first,
                end=end,
                start=pts[first],
                stop=pts[end] if end < n else duration,
                evidence=[i + 1 for i, p in enumerate(picks) if first <= p < end],
            )
        )
    save(
        ref / "measurements.json",
        dict(
            source=stream,
            duration=duration,
            frames=n,
            status="automatic candidates",
            method="PySceneDetect AdaptiveDetector",
            samples=[dict(frame=i, pts=pts[i]) for i in picks],
            scenes=scenes,
        ),
    )


def measure(path, ref, skill, deep=False, words=False):
    ref.mkdir(parents=True, exist_ok=True)
    if not (ref / "measurements.json").exists():
        visual(path, ref)

    def tool(name, *args):
        subprocess.run(
            [
                sys.executable,
                str(skill / "scripts" / (name + ".py")),
                str(path),
                *map(str, args),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
        )

    if words and not (ref / "words.json").exists():
        tool("words", "--out", ref / "words.json")
    if deep and not (ref / "cut_candidates.json").exists():
        tool("cut_candidates", "--out", ref / "cut_candidates.json")
    if deep and (
        not (ref / "ref_stems.json").is_file()
        or not all(
            (ref / "ref_stems" / f"{kind}.wav").is_file()
            for kind in ("dialogue", "music", "effects")
        )
    ):
        tool("stems", "--out", ref / "ref_stems", "--json", ref / "ref_stems.json")
    stems = (
        ["--stems", ref / "ref_stems.json"] if (ref / "ref_stems.json").exists() else []
    )
    if (skill / "scripts/audio_profile.py").exists():
        output = ref / "audio_profile.json"
        tmp = ref / ".audio.tmp"
        try:
            tool("audio_profile", *stems, "--json", tmp)
        except subprocess.CalledProcessError as err:
            # v0 returns 1 on a measured true-peak violation even for references.
            if err.returncode != 1 or not tmp.exists() or not read(tmp).get("차단"):
                raise
        tmp.replace(output)


def process(args, row):
    key = row["id"]
    if not ID.fullmatch(key):
        raise ValueError("Invalid video ID")
    ref = args.run / "references" / key
    ref.mkdir(parents=True, exist_ok=True)
    save(ref / "metadata.json", row)
    with tempfile.TemporaryDirectory(dir=ref) as tmp:
        try:
            original = ref / "reference.mp4"
            if args.media:
                path = args.media / (key + ".mp4")
                if not path.is_file():
                    raise FileNotFoundError(path)
                if original.is_symlink():
                    raise ValueError("Invalid reference file")
                if original.exists() and not filecmp.cmp(path, original, shallow=False):
                    raise ValueError("Local reference changed. Use a fresh run.")
                if args.keep_source and not original.exists():
                    shutil.copyfile(path, original)
                    path = original
            elif original.is_symlink():
                raise ValueError("Invalid reference file")
            elif original.is_file():
                path = original
            else:
                base = Path(tmp)
                subprocess.run(
                    [
                        "yt-dlp",
                        "--ignore-config",
                        "--no-playlist",
                        "--no-progress",
                        "-f",
                        "bv*+ba/b",
                        "--remux-video",
                        "mp4",
                        "-o",
                        str(base / "source.%(ext)s"),
                        "--",
                        "https://www.youtube.com/shorts/" + key,
                    ],
                    check=True,
                )
                path = base / "source.mp4"
                if args.keep_source:
                    # An exclusive link prevents concurrent runs overwriting a reference.
                    original.hardlink_to(path)
                    path = original
            measure(path, ref, args.skill, args.deep, args.words)
            print(key, "OK", flush=True)
            return True
        except Exception as exc:
            print(key, "ERROR", str(exc)[:400], file=sys.stderr, flush=True)
            return False


def selected_rows(root, ids=None):
    rows = read(root / "videos.json")["videos"]
    choices = selection(root, rows)
    if ids and not set(ids).issubset(choices):
        raise ValueError("Only approved reference IDs may be measured")
    return [r for r in rows if r["id"] in choices and (not ids or r["id"] in ids)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument(
        "--media", type=Path, help="Local directory with <id>.mp4 files"
    )
    parser.add_argument(
        "--skill",
        type=Path,
        default=Path.home() / ".codex/skills/reference-short-editor-v0",
    )
    parser.add_argument(
        "--deep",
        action="store_true",
        help="Also measure cuts and separate dialogue, music, effects",
    )
    parser.add_argument(
        "--words", action="store_true", help="Run v0 local transcription"
    )
    parser.add_argument(
        "--keep-source",
        action="store_true",
        help="Keep selected downloads for frame review",
    )
    parser.add_argument("--ids", nargs="+")
    args = parser.parse_args()
    rows = selected_rows(args.run, args.ids)
    results = [process(args, row) for row in rows]
    sys.exit(0 if all(results) else 1)
