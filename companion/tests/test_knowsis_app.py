"""How the Knowsis App's download (scripts/knowsis_app.py) runs on each system."""

import importlib.util
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "knowsis_app.py"


@pytest.fixture
def app(monkeypatch):
    spec = importlib.util.spec_from_file_location("knowsis_app", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.ran = []
    monkeypatch.setattr(module, "console", lambda: module.ran.append("console") or 0)
    monkeypatch.setattr(module, "window", lambda: module.ran.append("window") or 0)
    monkeypatch.setattr(module, "main", lambda arguments: module.ran.append(arguments) or 0)
    return module


def on(monkeypatch, app, platform, screen=True):
    monkeypatch.setattr(sys, "platform", platform)
    monkeypatch.setattr(app, "on_screen", lambda: screen)


def test_on_windows_it_keeps_its_console_window(app, monkeypatch):
    on(monkeypatch, app, "win32")
    assert app.run([]) == 0
    assert app.ran == ["console"]


def test_on_macos_it_shows_its_own_window(app, monkeypatch):
    on(monkeypatch, app, "darwin")
    app.run([])
    assert app.ran == ["window"]


def test_on_macos_without_a_screen_it_serves_in_the_terminal(app, monkeypatch):
    # Over ssh, or on a computer with no one signed in, Tk would end the process instead of drawing a window.
    on(monkeypatch, app, "darwin", screen=False)
    app.run([])
    assert app.ran == ["console"]


def test_with_arguments_it_is_the_command_line_with_no_window(app, monkeypatch):
    on(monkeypatch, app, "darwin")
    app.run(["transcribe", "lecture.mp4"])
    assert app.ran == [["transcribe", "lecture.mp4"]]


def test_the_number_the_finder_may_add_on_a_first_open_is_not_an_argument(app, monkeypatch):
    on(monkeypatch, app, "darwin")
    app.run(["-psn_0_1234567"])
    assert app.ran == ["window"]


def test_a_helper_that_multiprocessing_starts_runs_before_anything_reads_the_arguments(app, monkeypatch):
    # Frozen, the App is also the program multiprocessing starts for its helpers, such as the resource tracker that
    # a lock starts on macOS; without this, the App took the helper's "-c ..." for a command and refused it.
    on(monkeypatch, app, "darwin")
    monkeypatch.setattr(app.multiprocessing, "freeze_support", lambda: app.ran.append("helper"))
    app.run([])
    assert app.ran == ["helper", "window"]


def test_the_console_says_it_is_running_opens_the_studio_and_serves(monkeypatch, capsys):
    spec = importlib.util.spec_from_file_location("knowsis_app", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    timers, served = [], []
    monkeypatch.setattr(module.threading, "Timer", lambda *a: timers.append(a) or type("T", (), {"start": lambda self: None})())
    monkeypatch.setattr(module, "main", lambda arguments: served.append(arguments) or 0)
    assert module.console() == 0
    assert capsys.readouterr().out == (
        "The Knowsis App is running on this computer. Use it in Knowsis Studio: https://knowsis.vercel.app\n"
        "Close this window to stop it.\n\n"
    )
    assert timers == [(2, module.webbrowser.open, ["https://knowsis.vercel.app"])]
    assert served == [["serve"]]
