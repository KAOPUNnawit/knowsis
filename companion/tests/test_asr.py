"""Which speech-to-text backend `auto` picks, on a machine with none or only some of them installed."""

import platform
import sys
import threading
import time

import pytest

from knowsis_companion import asr
from knowsis_companion.cli import main

INSTALL = "uv sync --extra asr"


@pytest.fixture(autouse=True)
def nothing_installed(monkeypatch, tmp_path):
    monkeypatch.setitem(sys.modules, "faster_whisper", None)  # makes the module unimportable
    monkeypatch.setattr(asr, "WHISPER_CPP_DIR", tmp_path / "no-builds")
    monkeypatch.setattr(asr.hardware, "cuda_status", lambda: (False, "ctranslate2 not installed"))


def test_doctor_says_no_backend_is_installed_and_how_to_install_one(monkeypatch, capsys):
    monkeypatch.setitem(sys.modules, "huggingface_hub", None)
    assert main(["doctor"]) == 0
    out = capsys.readouterr().out
    assert "No speech-to-text backend is installed" in out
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


def radeon_with_builds(monkeypatch, tmp_path, *variants):
    """An AMD card and whisper.cpp builds under tools/whisper-cpp/, as setup_whisper_cpp.py leaves them."""
    root = tmp_path / "whisper-cpp"
    for variant in variants:
        (root / variant).mkdir(parents=True)
        (root / variant / ("whisper-cli.exe" if platform.system() == "Windows" else "whisper-cli")).touch()
    monkeypatch.setattr(asr, "WHISPER_CPP_DIR", root)
    monkeypatch.setattr(asr.hardware, "gpu_names", lambda: ("AMD Radeon RX 9070 XT",))
    monkeypatch.delenv("WHISPER_CPP_CLI", raising=False)


def test_doctor_does_not_offer_a_whisper_cpp_build_without_huggingface_hub(monkeypatch, tmp_path, capsys):
    radeon_with_builds(monkeypatch, tmp_path, "vulkan")
    monkeypatch.setitem(sys.modules, "huggingface_hub", None)  # the light install: no asr extra
    assert main(["doctor"]) == 0
    out = capsys.readouterr().out
    assert "whisper.cpp builds installed: vulkan" in out
    assert "auto backend -> whisper.cpp-" not in out
    assert "No speech-to-text backend is installed" not in out  # a build is installed; what is missing is the library
    assert "huggingface_hub" in out
    assert INSTALL in out


def test_transcribe_auto_names_huggingface_hub_when_only_that_is_missing(monkeypatch, tmp_path):
    radeon_with_builds(monkeypatch, tmp_path, "vulkan")
    monkeypatch.setitem(sys.modules, "huggingface_hub", None)
    with pytest.raises(RuntimeError, match="huggingface_hub"):
        asr.transcribe(tmp_path / "audio.wav", asr.AsrOptions(), lambda f, m: None)
    with pytest.raises(SystemExit) as exit:
        main(["transcribe", str(tmp_path / "lecture.mp4"), "--out", str(tmp_path / "out")])
    assert "huggingface_hub" in str(exit.value.code)


def test_a_chosen_whisper_cpp_build_without_huggingface_hub_names_the_install_command(monkeypatch, tmp_path):
    radeon_with_builds(monkeypatch, tmp_path, "vulkan")
    monkeypatch.setitem(sys.modules, "huggingface_hub", None)
    with pytest.raises(RuntimeError, match=INSTALL):
        asr.transcribe(tmp_path / "audio.wav", asr.AsrOptions(backend="whisper.cpp-vulkan"), lambda f, m: None)


@pytest.mark.parametrize(
    ("builds", "picked"),
    [(("rocm-gfx120X", "vulkan"), "whisper.cpp-rocm"), (("vulkan",), "whisper.cpp-vulkan")],
)
def test_on_amd_auto_runs_the_rocm_build_when_there_is_one(monkeypatch, tmp_path, builds, picked):
    # RX 9070 XT, 10 min of Thai: the ROCm build took about 170 s, the Vulkan build about 425 s (#9).
    radeon_with_builds(monkeypatch, tmp_path, *builds)
    monkeypatch.setattr(asr.importlib.util, "find_spec", lambda name: object() if name == "huggingface_hub" else None)
    assert asr.resolve_backend("auto") == picked


def test_whisper_cpp_is_ended_when_the_transcription_is_stopped(monkeypatch, tmp_path):
    model = tmp_path / "ggml.bin"
    model.write_bytes(b"model")
    monkeypatch.setattr(asr, "_whisper_cpp_cli", lambda kind: tmp_path / "whisper-cli")
    ended = []

    class Running:
        stdout = iter(["progress = 10%\n", "progress = 20%\n"])

        def kill(self):
            ended.append("kill")

        def wait(self):
            ended.append("wait")
            return -9

    monkeypatch.setattr(asr.subprocess, "Popen", lambda *a, **k: Running())

    class Stopped(Exception):
        pass

    def progress(fraction, message):
        if fraction:
            raise Stopped

    with pytest.raises(Stopped):
        asr._whisper_cpp(tmp_path / "a.wav", asr.AsrOptions(backend="whisper.cpp-cpu", model=str(model), vad=False), "cpu", progress)
    assert ended == ["kill", "wait"]


def test_whisper_cpp_is_killed_as_soon_as_it_is_stopped_not_at_its_next_progress_line(monkeypatch, tmp_path):
    model = tmp_path / "ggml.bin"
    model.write_bytes(b"model")
    monkeypatch.setattr(asr, "_whisper_cpp_cli", lambda kind: tmp_path / "whisper-cli")
    # A whisper-cli that reports one step, then works for a minute without another line, as large-v3 on a CPU does.
    slow = [sys.executable, "-c", "import time; print('progress = 10%', flush=True); time.sleep(60)"]
    real, ran = asr.subprocess.Popen, []
    monkeypatch.setattr(asr.subprocess, "Popen", lambda cmd, **options: ran.append(real(slow, **options)) or ran[-1])
    stop = threading.Event()

    def progress(fraction, message):
        if fraction:
            stop.set()  # the Studio's Stop arrives just after the first step

    began = time.monotonic()
    with pytest.raises(RuntimeError, match="stopped"):
        asr._whisper_cpp(tmp_path / "a.wav", asr.AsrOptions(backend="whisper.cpp-cpu", model=str(model), vad=False, stop=stop), "cpu", progress)
    assert time.monotonic() - began < 10
    assert ran[0].poll() is not None
