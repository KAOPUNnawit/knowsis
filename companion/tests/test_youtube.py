"""YouTube's description rules, as the misconception detector enforced them."""

import re

from synapse_companion.youtube import MAX_CHARS, MIN_GAP, build_description

CHAPTER = re.compile(r"^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s")


def chapter_seconds(description: str) -> list[int]:
    seconds = []
    for line in description.splitlines():
        m = CHAPTER.match(line)
        if m:
            h, mnt, s = (int(x) if x else 0 for x in m.groups())
            seconds.append(h * 3600 + mnt * 60 + s)
    return seconds


def analysis(chapters, intro="ติวสรีรวิทยา CVS: excitability <ของ> cardiac muscle", hashtags=None):
    return {
        "youtube": {
            "intro": intro,
            "chapters": [{"time": t, "title": title} for t, title in chapters],
            "hashtags": hashtags or ["CVS", "physiology", "MDCU"],
        }
    }


def test_chapters_start_at_zero_even_when_the_model_starts_later():
    text = build_description(analysis([("00:01:10", "Intro"), ("00:06:40", "Cardiac muscle"), ("00:18:15", "Phases")]),
                             duration=5892)
    assert chapter_seconds(text)[0] == 0


def test_no_angle_brackets_survive():
    text = build_description(analysis([("00:00:00", "K+ > Ca2+"), ("00:06:40", "a <-> b"), ("00:18:15", "c")]),
                             duration=5892)
    assert "<" not in text and ">" not in text


def test_chapters_stay_at_least_the_minimum_gap_apart():
    text = build_description(
        analysis([("00:00:00", "Intro"), ("00:00:04", "Too soon"), ("00:06:40", "Muscle"), ("00:18:15", "Phases")]),
        duration=5892,
    )
    seconds = chapter_seconds(text)
    assert all(b - a >= MIN_GAP for a, b in zip(seconds, seconds[1:]))


def test_description_fits_youtube_limit():
    long_intro = "สรุป " * 3000
    text = build_description(analysis([("00:00:00", "A"), ("00:06:40", "B"), ("00:18:15", "C")], intro=long_intro),
                             duration=5892)
    assert len(text) <= MAX_CHARS
