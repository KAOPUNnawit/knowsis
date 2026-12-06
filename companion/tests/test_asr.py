"""Which speech-to-text backend `auto` picks, on a machine with none installed."""

import sys

import pytest

from knowsis_companion import asr
from knowsis_companion.cli import main

INSTALL = "uv sync --extra asr"


@pytest.fixture(autouse=True)
def nothing_installed(monkeypatch, tmp_path):
    monkeypatch.setitem(sys.modules, "faster_whisper", None)  # makes the module unimportable
    monkeypatch.setattr(asr, "WHISPER_CPP_DIR", tmp_path / "no-builds")
    monkeypatch.setattr(asr.hardware, "cuda_status", lambda: (False, "ctranslate2 not installed"))


def test_doctor_says_no_backend_is_installed_and_how_to_install_one(capsys):
    assert main(["doctor"]) == 0
    out = capsys.readouterr().out
    assert "faster-whisper-cpu" not in out
    assert INSTALL in out


def test_transcribe_auto_exits_with_the_same_message_before_reading_the_file(tmp_path):
    with pytest.raises(SystemExit) as exit:
        main(["transcribe", str(tmp_path / "lecture.mp4"), "--out", str(tmp_path / "out")])
    assert INSTALL in str(exit.value.code)
    assert not (tmp_path / "out").exists()


def test_the_local_api_reports_the_message_instead_of_a_module_error(tmp_path):
    with pytest.raises(RuntimeError, match=INSTALL):
        asr.transcribe(tmp_path / "audio.wav", asr.AsrOptions(), lambda f, m: None)


def test_auto_still_picks_the_cpu_when_faster_whisper_is_installed(monkeypatch):
    monkeypatch.setattr(asr.importlib.util, "find_spec", lambda name: object())
    assert asr.resolve_backend("auto") == "faster-whisper-cpu"
