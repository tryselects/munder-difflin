"""Check the evidence index. All creative observations stay in the original files."""

import argparse
import hashlib
import json
from pathlib import Path

from collect import ID, read, save, selection

FILES = (
    "장면표.md",
    "장면 검수.md",
    "분석 메모.md",
    "스타일 분석.md",
    "observations.json",
    "measurements.json",
    "words.json",
    "cut_candidates.json",
    "frames.jpg",
    "ref_stems.json",
    "audio_profile.json",
    "style.json",
)
DIMENSIONS = ("layout", "cuts", "returns", "motion", "sound")


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def required(path):
    if (
        path.resolve() != path.absolute()
        or not path.is_file()
        or not path.stat().st_size
    ):
        raise ValueError(f"Missing or unsafe file: {path}")
    return path


def evidence(ref, rel):
    if (
        not isinstance(rel, str)
        or not rel.startswith("evidence/")
        or ".." in Path(rel).parts
    ):
        raise ValueError(f"Invalid evidence path: {rel}")
    return required(ref / rel)


def present(value):
    return isinstance(value, str) and value.strip() not in ("", "미확인", "TODO", "NA")


def validate(ref):
    for name in FILES:
        required(ref / name)
    for s in ("dialogue", "music", "effects"):
        required(ref / "ref_stems" / (s + ".wav"))
    index = read(ref / "style.json")
    if index["id"] != ref.name or not all(present(index.get(k)) for k in DIMENSIONS):
        raise ValueError("Check video ID, layout, cuts, returns, motion and sound")
    cursor = 0
    seen = set()
    for row in index["shots"]:
        if (
            not present(row["id"])
            or row["id"] in seen
            or row["first"] != cursor
            or type(row["end"]) is not int
            or row["end"] <= cursor
        ):
            raise ValueError(f"Invalid shot at frame {cursor}")
        seen.add(row["id"])
        if evidence(ref, row["frame"]).suffix.lower() not in (".jpg", ".png", ".webp"):
            raise ValueError("Expected an image for each verified shot")
        cursor = row["end"]
    if not seen or cursor != read(ref / "measurements.json")["frames"]:
        raise ValueError("Verified shots must cover the complete reference")
    setups = read(evidence(ref, "evidence/setup_returns.json"))
    if [s["start"] for s in setups["shots"]] != [s["first"] for s in index["shots"]]:
        raise ValueError("Setup returns do not match the verified shots")
    captions = index["captions"]
    if (
        not isinstance(captions, list)
        or not captions
        and not present(index.get("noTextReason"))
    ):
        raise ValueError("Missing caption evidence or an explanation for absent text")
    for sample in captions:
        if (
            sample["shot"] not in seen
            or not present(sample["kind"])
            or not isinstance(sample["heightPx"], (int, float))
            or sample["heightPx"] <= 0
            or evidence(ref, sample["strip"]).suffix.lower() != ".png"
            or not read(evidence(ref, sample["colors"]))
        ):
            raise ValueError("Missing caption strip, size or color measurement")
    if index["sourceSha256"] != digest(required(ref / "reference.mp4")):
        raise ValueError("Reference media changed. Check the analysis again.")


def status(ref):
    if not (ref / "style.json").exists():
        return "스타일 분석 보강 필요 · 검수한 장면과 자막·모션 근거를 확인하세요."
    try:
        validate(ref)
        return "스타일 분석 자료 확인 완료"
    except (OSError, KeyError, TypeError, ValueError) as exc:
        return f"스타일 분석 보강 필요 · {exc}"


def selected_ref(run, video):
    if not ID.fullmatch(video) or video not in selection(
        run, read(run / "videos.json")["videos"]
    ):
        raise ValueError("Reference must be a PD selection from this channel run")
    ref = run / "references" / video
    if ref.resolve() != ref.absolute():
        raise ValueError("Unsafe reference directory")
    return ref


def packet(run, video):
    ref = selected_ref(run, video)
    if not (ref / "style.json").exists():
        raise ValueError(status(ref))
    validate(ref)
    # Include all evidence, not just the frames explicitly called out in the index.
    files = [ref / name for name in FILES]
    for folder in ("ref_stems", "ref_sfx", "evidence"):
        files.extend(p for p in (ref / folder).rglob("*") if p.is_file())
    files += [p for p in [ref / "누락 기록.md", ref / "ref_sfx.json"] if p.is_file()]
    checks = {str(p.relative_to(ref)): digest(required(p)) for p in sorted(files)}
    fingerprint = hashlib.sha256(
        json.dumps(checks, sort_keys=True).encode()
    ).hexdigest()
    return {
        "reference": video,
        "folder": str(ref),
        "files": checks,
        "sha256": fingerprint,
    }


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("run", type=Path)
    cli.add_argument("id")
    cli.add_argument("job", type=Path)
    args = cli.parse_args()
    try:
        bundle = packet(args.run.resolve(), args.id)
        args.job.mkdir(parents=True, exist_ok=True)
        dest = args.job / "reference.json"
        if dest.exists():
            old = read(dest)
            if old["folder"] != bundle["folder"]:
                raise ValueError("Reference changed. Use a new job directory.")
        save(dest, bundle)
        print(dest)
    except (OSError, KeyError, TypeError, ValueError) as e:
        cli.error(str(e))
