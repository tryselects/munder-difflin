"""Build the channel report from the snapshot, measurements and researcher notes."""

import argparse
from pathlib import Path
from datetime import datetime
from statistics import median
import re

from style import status
from collect import ID, REPORT, save, read, rank, selection

FIELDS = {
    "topic": "소재",
    "hook": "후킹 방식",
    "layout": "화면 구성",
    "captions": "자막",
}


def cell(value):
    return (
        " ".join(str(value).split())
        .replace("|", r"\|")
        .replace("[", r"\[")
        .replace("]", r"\]")
    )


def optional(path):
    return read(path) if path.exists() else {}


def date(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).date()


def prepare(data):
    rows = data["videos"]
    for r in rows:
        if not ID.fullmatch(r["id"]):
            raise ValueError("Invalid video ID")
        if r.get("published"):
            r["ageDays"] = (date(data["collected"]) - date(r["published"])).days
        r["titleLength"] = len(r["title"])
        r["question"] = "?" in r["title"]
        r["money"] = "$" in r["title"]
        r["numeric"] = bool(re.search(r"\d", r["title"]))
        r["cohort"] = "보류"
    rank(rows)
    # Preserve list order. Compare near-neighbours as a sensitivity check
    # for unequal exposure time. No imputation of unavailable views.
    for i in range(0, len(rows), 10):
        block = rows[i : i + 10]
        if len(block) == 10 and all(
            r.get("views") is not None and r.get("ageDays", 0) >= 2 for r in block
        ):
            for j, r in enumerate(sorted(block, key=lambda x: -x["views"])):
                r["cohort"] = "상위" if j < 2 else "하위" if j >= 8 else "중위"
    return rows


def link(r):
    slug = r["id"]
    return f"[{cell(r['title'])}](references/{slug}/장면표.md)"


def section(path):
    content = path.read_text(encoding="utf-8").strip()
    if re.search(r"^# ", content, re.MULTILINE):
        return re.sub(r"^(#{1,5}) ", r"#\1 ", content, flags=re.MULTILINE)
    return content


def scene_table(root, r):
    ref = root / "references" / r["id"]
    ref.mkdir(parents=True, exist_ok=True)
    measurements = optional(ref / "measurements.json")
    audio = optional(ref / "audio_profile.json")
    notes = optional(ref / "observations.json")
    views = f"{r['views']:,}" if r.get("views") is not None else "미확인"
    lines = [
        f"# {cell(r['title'])}",
        "",
        f"[원본 영상]({r['url']}) · 조회 {views}회 · {r['group']} · {r.get('published') or '게시일 미확인'}",
        "",
        "## 첫 장면과 편집 방식",
        "",
    ]
    lines.extend(["**선정 이유** · " + r["reason"], ""])
    for k, label in FIELDS.items():
        lines.append(f"- **{label}** · {notes.get(k) or '미확인'}")
    if notes.get("observation"):
        lines.extend(["", notes["observation"]])
    if measurements:
        source = measurements["source"]
        lines.extend(
            [
                "",
                "## 화면 근거",
                "",
                f"{source['width']}×{source['height']} · {source['codec_name']} · {source['avg_frame_rate']} fps · {measurements['frames']:,}프레임",
                "",
                "![시간순 화면 표본](frames.jpg)",
                "",
                "왼쪽 위부터 행 순서로 읽는다. 표본 시각(초) · "
                + " / ".join(f"{s['pts']:.2f}" for s in measurements["samples"]),
                "",
                "## 구간별 전환 후보",
                "",
                "자동 탐지 기준이다. 자막이나 동작도 전환으로 잡힐 수 있다. 표본이 없는 구간은 원본 대조가 필요하다.",
                "",
                "| 구간 ID | 인–아웃(초, PTS) | 프레임 범위(끝 제외) | 근거 표본 |",
                "|---|---|---|---|",
            ]
        )
        for s in measurements["scenes"]:
            samples = ", ".join(map(str, s["evidence"])) or "미확인"
            lines.append(
                f"| {s['id']} | {s['start']:.3f}–{s['stop']:.3f} | {s['first']}–{s['end']} | {samples} |"
            )
    else:
        lines.extend(["", "영상 측정 미완료. 수집 정보만 기록함."])
    lines.extend(["", "## 소리", ""])
    if audio:
        lines.append(
            f"통합 {audio['통합_LUFS']} LUFS · 피크 {audio['피크_dBTP']} dBTP · 배경음 {audio['배경음']}"
        )
    lines.append(
        "음성·음악·효과음 분리 측정 완료."
        if (ref / "ref_stems.json").exists()
        else "음원 미분리. 배경음과 현장음 구분은 보류."
    )
    for name in ("장면 검수.md", "분석 메모.md", "스타일 분석.md"):
        if (ref / name).exists():
            lines.extend(["", section(ref / name)])
    save(ref / "장면표.md", "\n".join(lines))
    save(ref / "metadata.json", {k: v for k, v in r.items() if k != "notes"})


def compare(rows, key):
    groups = [[r for r in rows if r[key] == g] for g in ["상위", "중위", "하위"]]
    if not all(groups):
        return ["비교할 수 있는 표본이 부족하다."]
    out = [
        "| 지표 | "
        + " | ".join(
            f"{g} {len(items)}편" for g, items in zip(["상위", "중위", "하위"], groups)
        )
        + " |",
        "|---|---:|---:|---:|",
    ]
    for label, field in [
        ("조회수", "views"),
        ("게시 후 일수", "ageDays"),
        ("길이(초)", "seconds"),
        ("제목 글자 수", "titleLength"),
        ("물음표 제목", "question"),
        ("숫자 제목", "numeric"),
        ("달러 기호 제목", "money"),
    ]:
        cells = []
        for group in groups:
            values = [r[field] for r in group if r.get(field) is not None]
            if not values:
                cells.append("—")
            elif isinstance(values[0], bool):
                cells.append(f"{sum(values)}/{len(values)}")
            else:
                m = median(values)
                cells.append(
                    f"{m:,.2f}".rstrip("0").rstrip(".")
                    + (f" ({len(values)}편)" if len(values) < len(group) else "")
                )
        out.append("| " + label + " | " + " | ".join(cells) + " |")
    return out


def report(root):
    data = read(root / "videos.json")
    rows = prepare(data)
    choices = selection(root, rows)
    save(root / "videos.json", data)
    picked = sorted(
        (dict(r, reason=choices[r["id"]]) for r in rows if r["id"] in choices),
        key=lambda r: r["rank"],
    )
    for r in picked:
        scene_table(root, r)
    lines = [
        f"# {cell(data['channel'])} · 쇼츠 분석",
        "",
        f"{data['collected'][:10]} UTC 수집 · 최신 {len(rows)}편 · 조회수 확인 {sum(r.get('views') is not None for r in rows)}편 · 레퍼런스 {len(picked)}편",
        "",
        data["url"],
        "",
        "## 선택한 레퍼런스",
        "",
    ]
    for r in picked:
        ref = root / "references" / r["id"]
        notes = optional(ref / "observations.json")
        lines.extend([f"### {r['rank']}위 · {link(r)}", "", r["reason"], ""])
        lines.extend([status(ref), ""])
        if (
            not all(notes.get(k) for k in FIELDS)
            or not (ref / "measurements.json").exists()
        ):
            lines.extend(["분석 대기 · 자료가 완비되지 않았습니다.", ""])
        else:
            lines.extend(
                [f"- {field} · {notes[k]}" for k, field in FIELDS.items()] + [""]
            )
    notes = root / "PD 메모.md"
    if notes.exists():
        lines += [section(notes), ""]
    lines += [
        "## 누적 조회수 비교",
        "",
        "최신 공개 쇼츠 중 조회수가 확인된 영상의 상하위 각 20%를 비교했다. 숫자는 중앙값, 분수는 해당 편수/관측 편수다. 소재·컷·자막에 대한 정밀 관찰은 선정한 레퍼런스에 한정된다.",
        "",
        *compare(rows, "group"),
        "",
        "## 비슷한 게시 시기끼리 비교",
        "",
        "최신순 10편씩 묶어 각 묶음의 상위 2편과 하위 2편을 모았다. 게시 후 이틀 미만이거나 날짜·조회수가 빠진 묶음은 제외했다. 동일 기간 조회수나 편집 효과의 인과 추정으로 해석할 수 없다.",
        "",
        *compare(rows, "cohort"),
        "",
        "## 영상별 자료",
        "",
        "선정한 영상은 장면표로, 나머지는 유튜브 원본으로 연결된다.",
        "",
        "| 순위 | 제목 | 조회수 | 초 | 게시일 |",
        "|---:|---|---:|---:|---|",
    ]
    for r in sorted(rows, key=lambda r: r.get("rank") or 999):
        views = f"{r['views']:,}" if r.get("views") is not None else "미확인"
        title = link(r) if r["id"] in choices else f"[{cell(r['title'])}]({r['url']})"
        lines.append(
            f"| {r['rank'] or '—'} | {title} | {views} | {r.get('seconds') or '—'} | {(r.get('published') or '—')[:10]} |"
        )
    save(root / REPORT, "\n".join(lines))
    print(root / REPORT)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    report(parser.parse_args().run)
