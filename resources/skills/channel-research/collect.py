"""Collect the latest public Shorts only. Requires yt-dlp on PATH."""

import argparse
import json
import re
import subprocess
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ID = re.compile(r"[A-Za-z0-9_-]{11}")
REPORT = "채널 분석 보고서.md"


def save(path, value):
    text = (
        value
        if isinstance(value, str)
        else json.dumps(value, ensure_ascii=False, indent=2)
    )
    tmp = path.with_name("." + path.name + ".tmp")
    tmp.write_text(text + "\n", encoding="utf-8")
    tmp.replace(path)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def shorts_url(url):
    match = re.fullmatch(
        r"https://(?:www\.|m\.)?youtube\.com/(@[\w.-]+|channel/[\w-]+)(?:/(?:videos|shorts))?/?",
        url,
    )
    if not match:
        raise ValueError("Use a YouTube channel or Shorts tab URL")
    return "https://www.youtube.com/" + match[1] + "/shorts"


def public_details(video_id, channel):
    with urllib.request.urlopen(
        "https://www.youtube.com/watch?v=" + video_id + "&hl=en", timeout=15
    ) as response:
        text = response.read(8_000_000).decode("utf-8", errors="replace")
    data, _ = json.JSONDecoder().raw_decode(
        text.split("var ytInitialPlayerResponse = ", 1)[1]
    )
    details = data["videoDetails"]
    if details["videoId"] != video_id or (channel and details["channelId"] != channel):
        raise ValueError("Video identity mismatch")
    published = (
        data.get("microformat", {})
        .get("playerMicroformatRenderer", {})
        .get("publishDate")
    )
    return dict(
        title=details["title"],
        views=int(details["viewCount"]),
        seconds=int(details["lengthSeconds"]),
        published=published,
        observed=datetime.now(timezone.utc).isoformat(),
    )


def rank(rows):
    ordered = sorted(
        (r for r in rows if r.get("views") is not None), key=lambda r: -r["views"]
    )
    for r in rows:
        r.update(group="미확인", rank=None)
    count = len(ordered) // 5
    for i, row in enumerate(ordered):
        row.update(
            rank=i + 1,
            group="상위"
            if i < count
            else "하위"
            if i >= len(ordered) - count
            else "중위",
        )


def metadata(video_id, channel):
    try:
        return public_details(video_id, channel)
    except (OSError, LookupError, ValueError, TypeError):
        # Some watch pages omit counts. Request only metadata, never the media.
        entry = json.loads(
            subprocess.check_output(
                [
                    "yt-dlp",
                    "--ignore-config",
                    "--skip-download",
                    "--no-playlist",
                    "--dump-single-json",
                    "--",
                    "https://www.youtube.com/shorts/" + video_id,
                ]
            )
        )
        if entry.get("id") != video_id or (
            channel and entry.get("channel_id") != channel
        ):
            raise ValueError("Video identity mismatch")
        published = entry.get("timestamp")
        return dict(
            title=entry["title"],
            views=int(entry["view_count"]),
            seconds=entry.get("duration"),
            published=datetime.fromtimestamp(published, timezone.utc).isoformat()
            if published
            else None,
            observed=datetime.now(timezone.utc).isoformat(),
        )


def selection(root, rows):
    """Only the PD's explicit shortlist may trigger any media work."""
    rank(rows)
    choices = read(root / "selection.json")["selected"]
    if not isinstance(choices, list) or not 1 <= len(choices) <= 3:
        raise ValueError("Select one to three references")
    eligible = {
        r["id"]: r for r in rows if r["group"] == "상위" and ID.fullmatch(r["id"])
    }
    if 0 < len(rows) < 5:
        eligible = {
            r["id"]: r for r in rows if r.get("rank") == 1 and ID.fullmatch(r["id"])
        }
    result = {}
    for choice in choices:
        key = choice["id"]
        reason = choice.get("reason")
        if (
            key not in eligible
            or key in result
            or not isinstance(reason, str)
            or not reason.strip()
        ):
            raise ValueError(
                "Each reference must be unique, in the top group and have a selection reason"
            )
        result[key] = reason.strip()
    return result


def collect(url, root):
    url = shorts_url(url)
    root.mkdir(parents=True, exist_ok=True)
    manifest = root / "videos.json"
    if (root / "selection.json").exists():
        raise ValueError(
            "Snapshot already selected. Start a new run to refresh metadata."
        )
    if manifest.exists():
        data = read(manifest)
        if data["url"] != url:
            raise ValueError("Use a fresh directory for a different channel")
    else:
        playlist = json.loads(
            subprocess.check_output(
                [
                    "yt-dlp",
                    "--ignore-config",
                    "--flat-playlist",
                    "--playlist-end",
                    "100",
                    "--dump-single-json",
                    "--",
                    url,
                ]
            )
        )
        rows = {}
        for entry in playlist["entries"][:100]:
            if not entry or not ID.fullmatch(entry.get("id") or ""):
                continue
            key = entry["id"]
            rows[key] = dict(
                id=key,
                title=entry.get("title") or key,
                url="https://www.youtube.com/shorts/" + key,
            )
        if not rows:
            raise ValueError("No public Shorts found")
        data = dict(
            url=url,
            channel=playlist.get("channel"),
            channelId=playlist.get("channel_id"),
            collected=datetime.now(timezone.utc).isoformat(),
            videos=list(rows.values()),
        )
        save(manifest, data)
        save(
            root / REPORT,
            "# 채널 분석 진행 중\n\n최신 쇼츠 목록을 수집했습니다. 조회수와 게시일, 길이를 확인하고 있습니다.",
        )
    for i, row in enumerate(data["videos"]):
        if row.get("observed"):
            continue
        key = row["id"]
        if not ID.fullmatch(key):
            raise ValueError("Invalid video ID")
        try:
            row.update(metadata(key, data["channelId"]))
            row.pop("error", None)
        except (
            OSError,
            LookupError,
            ValueError,
            TypeError,
            subprocess.SubprocessError,
        ) as err:
            row["error"] = str(err)[:150]
        save(manifest, data)
        print(i + 1, key, row.get("views"), row.get("error", ""), flush=True)
        time.sleep(0.45)
    rank(data["videos"])
    save(manifest, data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    collect(args.url, args.run)
