"""How the Knowsis App's download (scripts/knowsis_app.py) runs on each system."""

import importlib.util
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

import knowsis_companion.server

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "knowsis_app.py"
STUDIO = "https://knowsis.vercel.app"
CHROME, EDGE, FIREFOX = "com.google.Chrome", "com.microsoft.edgemac", "org.mozilla.firefox"
SAFARI = "com.apple.Safari"
ALL_THREE = [["open", "-b", CHROME, STUDIO], ["open", "-b", EDGE, STUDIO], ["open", "-b", FIREFOX, STUDIO]]


def load():
    spec = importlib.util.spec_from_file_location("knowsis_app", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def app(monkeypatch):
    module = load()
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


def console(monkeypatch, platform):
    module = load()
    monkeypatch.setattr(sys, "platform", platform)
    timers, served = [], []
    monkeypatch.setattr(module.threading, "Timer", lambda *a: timers.append(a) or type("T", (), {"start": lambda self: None})())
    monkeypatch.setattr(module, "main", lambda arguments: served.append(arguments) or 0)
    assert module.console() == 0
    assert served == [["serve"]]
    return module, timers


def test_the_console_says_it_is_running_opens_the_studio_and_serves(monkeypatch, capsys):
    module, timers = console(monkeypatch, "win32")
    assert capsys.readouterr().out == (
        "The Knowsis App is running on this computer. Use it in Knowsis Studio: https://knowsis.vercel.app\n"
        "Close this window to stop it.\n\n"
    )
    assert timers == [(2, module.studio)]


def test_on_a_mac_the_console_also_names_the_browsers_that_reach_the_app(monkeypatch, capsys):
    module, timers = console(monkeypatch, "darwin")
    assert capsys.readouterr().out.splitlines() == [module.RUNNING, module.STOP, module.MAC, ""]
    assert timers == [(2, module.studio)]


def browsers(monkeypatch, app, installed, default=SAFARI):
    """Stands in for macOS: osascript answers the default browser; open succeeds for an installed app only."""
    asked = []

    def run(command, **options):
        if command[0] == "osascript":
            return SimpleNamespace(returncode=0, stdout=f"{default}\n")
        asked.append(command)
        return SimpleNamespace(returncode=0 if command[2] in installed else 1, stdout="")

    monkeypatch.setattr(app.subprocess, "run", run)
    monkeypatch.setattr(app.webbrowser, "open", lambda url: asked.append(["default browser", url]) or True)
    return asked


def test_on_a_mac_the_studio_opens_in_chrome_and_not_in_safari_the_default_browser(app, monkeypatch):
    # Safari blocks the Studio's https page from reaching the App on http://127.0.0.1 (#435); Chrome does not.
    on(monkeypatch, app, "darwin")
    asked = browsers(monkeypatch, app, installed={SAFARI, CHROME, EDGE, FIREFOX})
    assert app.studio() is True
    assert asked == [["open", "-b", CHROME, STUDIO]]


def test_on_a_mac_the_persons_default_browser_comes_first_when_it_reaches_the_app(app, monkeypatch):
    on(monkeypatch, app, "darwin")
    asked = browsers(monkeypatch, app, installed={CHROME, FIREFOX}, default=FIREFOX)
    assert app.studio() is True
    assert asked == [["open", "-b", FIREFOX, STUDIO]]


def test_on_a_mac_it_goes_on_to_edge_then_firefox_when_chrome_is_not_there(app, monkeypatch):
    on(monkeypatch, app, "darwin")
    asked = browsers(monkeypatch, app, installed={SAFARI, FIREFOX})
    assert app.studio() is True
    assert asked == ALL_THREE


def test_on_a_mac_with_none_of_them_it_opens_nothing_not_even_safari(app, monkeypatch):
    on(monkeypatch, app, "darwin")
    asked = browsers(monkeypatch, app, installed={SAFARI})
    assert app.studio() is False
    assert asked == ALL_THREE


def test_on_windows_the_studio_opens_in_the_default_browser_as_before(app, monkeypatch):
    on(monkeypatch, app, "win32")
    asked = browsers(monkeypatch, app, installed=set())
    assert app.studio() is True
    assert asked == [["default browser", STUDIO]]


def window(monkeypatch, starts=True, browser=True):
    """Runs the Mac window with a stand-in Tk and server: the server starts (or finds its port taken), Tk's
    loop turns a few times, then the person closes the window. Answers the module, Tk's root, the lines and
    the button."""
    module, made = load(), []

    class Var:
        def __init__(self, value=""):
            self.value = value

        def get(self):
            return self.value

        def set(self, value):
            self.value = value

    class Widget:
        def __init__(self, *args, **options):
            self.options, self.shown = options, False
            made.append(self)

        def pack(self, **options):
            self.shown = True

        def pack_forget(self):
            self.shown = False

        def __getattr__(self, name):
            return lambda *args, **options: None

    class Label(Widget):
        pass

    class Button(Widget):
        pass

    class Menu(Widget):
        pass

    class Tk(Widget):
        def __init__(self):
            super().__init__()
            self.later, self.handlers = [], {}

        def config(self, **options):
            self.options.update(options)

        def protocol(self, name, command):
            self.handlers[name] = command

        def createcommand(self, name, command):
            self.handlers[name] = command

        def after(self, ms, command, *args):
            self.later.append((command, args))

        def mainloop(self):
            for _ in range(10):
                if self.later:
                    command, args = self.later.pop(0)
                    time.sleep(0.02)
                    command(*args)
            self.handlers["WM_DELETE_WINDOW"]()

    class Companion:
        def __init__(self):
            self.started = self.should_exit = False

        def run(self):
            self.started = starts  # with its port taken, uvicorn ends before it starts
            while starts and not self.should_exit:
                time.sleep(0.01)

    ttk = SimpleNamespace(Frame=Widget, Label=Label, Button=Button)
    tk = SimpleNamespace(Tk=Tk, StringVar=Var, Menu=Menu, ttk=ttk)
    monkeypatch.setitem(sys.modules, "tkinter", tk)
    monkeypatch.setattr(knowsis_companion.server, "server", Companion)
    module.opened = []
    # Never a real browser, whatever the window calls.
    monkeypatch.setattr(module.webbrowser, "open", lambda url: module.opened.append(url) or True)
    monkeypatch.setattr(module, "studio", lambda: module.opened.append(STUDIO) or browser, raising=False)
    assert module.window() == 0
    lines = [w for w in made if isinstance(w, Label)]
    button = next(w for w in made if isinstance(w, Button))
    return module, made[0], lines, button


def shown(lines):
    return [line.options.get("text") or line.options["textvariable"].get() for line in lines if line.shown]


def test_the_mac_window_opens_the_studio_once_its_server_answers_and_names_the_browsers(monkeypatch):
    module, root, lines, button = window(monkeypatch)
    assert module.opened == [STUDIO]
    assert shown(lines) == [module.RUNNING, module.STOP, module.MAC]


def test_with_no_browser_that_reaches_the_app_the_window_says_why_and_its_button_tries_again(
    monkeypatch, capsys
):
    module, root, lines, button = window(monkeypatch, browser=False)
    assert shown(lines) == [module.RUNNING, module.STOP, module.NO_BROWSER]
    assert module.NO_BROWSER in capsys.readouterr().out  # in the App's log too, which CI reads
    # Open Knowsis Studio follows the same rule: with Chrome, Edge or Firefox installed, it opens the Studio.
    monkeypatch.setattr(module, "studio", lambda: module.opened.append(STUDIO) or True)
    button.options["command"]()
    assert module.opened == [STUDIO, STUDIO]
    assert shown(lines) == [module.RUNNING, module.STOP, module.MAC]


def test_when_its_server_has_stopped_the_window_no_longer_says_closing_it_stops_it(monkeypatch):
    # Another Knowsis App or Companion holds the port, so this one's server ends on its own.
    module, root, lines, button = window(monkeypatch, starts=False)
    assert module.opened == []
    assert module.STOP not in shown(lines)
    assert shown(lines) == [module.STOPPED, module.MAC]


def test_the_mac_window_has_a_menu_bar_of_its_own_instead_of_tks_file_menu_and_demo(monkeypatch):
    module, root, lines, button = window(monkeypatch)
    assert type(root.options["menu"]).__name__ == "Menu"
