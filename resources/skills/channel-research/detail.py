"""Extract original evidence using only the researcher's verified shots and text boxes."""

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from collect import read, save
from style import digest, required, selected_ref


def extract(ref, skill):
    source = required(ref / "reference.mp4")
    info = read(required(ref / "measurements.json"))
    index = read(required(ref / "style.json"))
    if index["id"] != ref.name or index["sourceSha256"] != digest(source):
        raise ValueError("Check reference ID and SHA-256")
    folder = ref / "evidence"
    if folder.is_symlink():
        raise ValueError("Unsafe evidence directory")
    folder.mkdir(exist_ok=True)

    def tool(name, *args):
        return subprocess.check_output(
            [sys.executable, str(skill / "scripts" / (name + ".py")), *map(str, args)]
        )

    shots = {}
    cursor = 0
    for item in index["shots"]:
        sample = item["sample"]
        if (
            item["id"] in shots
            or item["first"] != cursor
            or type(sample) is not int
            or not cursor <= sample < item["end"] <= info["frames"]
        ):
            raise ValueError("Check shot and sample positions")
        shots[item["id"]] = item
        item["frame"] = f"evidence/F{sample}.png"
        cursor = item["end"]
    if cursor != info["frames"] or not shots:
        raise ValueError("Provide all verified shot boundaries")
    for item in index["captions"]:
        shot = shots[item["shot"]]
        n = item["sample"]
        x, y, w, h = item["box"]
        if not (
            type(n) is int
            and shot["first"] <= n < shot["end"]
            and all(type(v) is int for v in (x, y, w, h))
            and x >= 0
            and y >= 0
            and w > 0
            and h > 0
            and x + w <= info["source"]["width"]
            and y + h <= info["source"]["height"]
        ):
            raise ValueError("Check caption frame and original pixel bounds")
        base = f"evidence/F{n}-{x}-{y}-{w}-{h}"
        item.update(strip=base + ".png", colors=base + ".json")

    # Stream only the requested frames at native size. Reuse unmodified crops and measurements.
    needed = {
        i["sample"]
        for i in [*shots.values(), *index["captions"]]
        if not (ref / (i.get("strip") or i["frame"])).exists()
    }
    frames = sorted(n for n in needed if not (folder / f"F{n}.png").exists())
    if frames:
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            # Select by decoded frame index, including variable FPS inputs.
            select = "+".join(f"eq(n\\,{n})" for n in frames)
            subprocess.run(
                [
                    "ffmpeg",
                    "-nostdin",
                    "-v",
                    "error",
                    "-n",
                    "-i",
                    str(source),
                    "-vf",
                    "select=" + select,
                    "-fps_mode",
                    "passthrough",
                    "-frames:v",
                    str(len(frames)),
                    str(Path(tmp) / "%d.png"),
                ],
                check=True,
            )
            for i, n in enumerate(frames, 1):
                required(Path(tmp) / f"{i}.png").rename(folder / f"F{n}.png")
    for item in index["captions"]:
        x, y, w, h = item["box"]
        strip = ref / item["strip"]
        n = item["sample"]
        if not strip.exists():
            subprocess.run(
                [
                    "ffmpeg",
                    "-nostdin",
                    "-v",
                    "error",
                    "-n",
                    "-i",
                    str(required(folder / f"F{n}.png")),
                    "-vf",
                    f"crop={w}:{h}:{x}:{y}",
                    "-frames:v",
                    "1",
                    str(strip),
                ],
                check=True,
            )
        if not (ref / item["colors"]).exists():
            save(
                ref / item["colors"],
                json.loads(tool("caption_colors", required(strip))),
            )
    starts = [s["first"] for s in shots.values()]
    setups = folder / "setup_returns.json"
    if (
        not setups.exists()
        or [s["start"] for s in read(required(setups))["shots"]] != starts
    ):
        save(
            setups,
            json.loads(
                tool("setup_returns", source, "--cuts", ",".join(map(str, starts)))
            ),
        )
    save(ref / "style.json", index)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("run", type=Path)
    cli.add_argument("id")
    cli.add_argument(
        "--skill",
        type=Path,
        default=Path.home() / ".codex/skills/reference-short-editor-v0",
    )
    args = cli.parse_args()
    extract(selected_ref(args.run.resolve(), args.id), args.skill.resolve())
