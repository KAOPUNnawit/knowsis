"""The model files scripts/setup_whisper_cpp.py downloads with --model."""

import importlib.util
import sys
from pathlib import Path

import pytest

from knowsis_companion.models import VAD_MODEL, WHISPER_CPP

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "setup_whisper_cpp.py"


@pytest.fixture
def setup_script():
    spec = importlib.util.spec_from_file_location("setup_whisper_cpp", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_a_model_needs_its_ggml_file_and_the_voice_activity_model(setup_script):
    files = setup_script.model_files("large-v3")
    assert files == [WHISPER_CPP["large-v3"].source, VAD_MODEL]
    assert files[0].endswith("::ggml-large-v3.bin")


def test_an_unknown_model_names_the_ones_it_knows(setup_script):
    with pytest.raises(SystemExit) as stopped:
        setup_script.model_files("huge")
    assert "large-v3-q5_0" in str(stopped.value)


def test_without_huggingface_hub_it_names_the_command_that_installs_it(setup_script, monkeypatch):
    monkeypatch.setitem(sys.modules, "huggingface_hub", None)  # makes the module unimportable
    with pytest.raises(SystemExit) as stopped:
        setup_script.fetch_model("large-v3")
    assert "uv sync --extra asr" in str(stopped.value)
