"""Transcript formats round-trip, so a saved SRT can be checked again without re-transcribing."""

from knowsis_companion.asr import Segment
from knowsis_companion.transcript import hms, load_transcript, to_srt


def test_hms_formats_long_lectures():
    assert hms(5892) == "01:38:12"


def test_srt_round_trip_keeps_thai_and_timing(tmp_path):
    segments = [
        Segment(2371.0, 2380.5, "ส่วน hypercalcemia ก็จะ block excitability"),
        Segment(2392.0, 2401.0, "เวลาอ่าน ECG ให้ดูทั้ง T wave และ QT interval"),
    ]
    path = tmp_path / "lecture.srt"
    path.write_text(to_srt(segments), encoding="utf-8")
    loaded = load_transcript(path)
    assert [s.text for s in loaded] == [s.text for s in segments]
    assert abs(loaded[0].start - 2371.0) < 0.01 and abs(loaded[1].end - 2401.0) < 0.01
