"""The Knowsis App as one downloaded program: started with no arguments, it serves and opens Knowsis Studio.

On Windows it runs in a console window, which says it is running, and closing that window stops it. A Mac app has no
console, so on macOS a small window says the same, and closing it, or Quit, stops the server and the App. With
arguments it is `knowsis-companion` (for example `transcribe`), with no window.

On a Mac it opens the Studio in Chrome, Edge or Firefox, never in Safari: Safari blocks the Studio's https page from
the App's http://127.0.0.1 as mixed content, so the Studio there never sees the App (#435).
"""

import multiprocessing
import subprocess
import sys
import threading
import webbrowser

from knowsis_companion.cli import main

STUDIO = "https://knowsis.vercel.app"
RUNNING = f"The Knowsis App is running on this computer. Use it in Knowsis Studio: {STUDIO}"
STOP = "Close this window to stop it."
STOPPED = "The Knowsis App has stopped. Another Knowsis App or Companion may be running already. Close this window."
SAFARI_NOT_YET = "Knowsis Studio reaches the Knowsis App from Chrome, Edge or Firefox, not from Safari yet"
MAC = (
    f"{SAFARI_NOT_YET}, so it opens in one of them. If Chrome asks to let the Studio look for and connect to devices "
    "on your local network, allow it."
)
NO_BROWSER = f"{SAFARI_NOT_YET}, and none of them is on this Mac. Install one, then click Open Knowsis Studio."
# By bundle id, in this order unless the person's default browser is one of them.
MAC_BROWSERS = ["com.google.Chrome", "com.microsoft.edgemac", "org.mozilla.firefox"]
# AppKit's answer to which app opens web links, through osascript's JavaScript.
DEFAULT_BROWSER = (
    "ObjC.import('AppKit'); $.NSBundle.bundleWithURL($.NSWorkspace.sharedWorkspace"
    f".URLForApplicationToOpenURL($.NSURL.URLWithString('{STUDIO}'))).bundleIdentifier.js"
)


def on_screen() -> bool:
    """Whether macOS lets this process draw a window. Where it cannot (over ssh, for example), Tk ends the process
    instead of raising an error, so the App asks first."""
    import ctypes

    quartz = ctypes.CDLL("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")
    quartz.CGSessionCopyCurrentDictionary.restype = ctypes.c_void_p
    return bool(quartz.CGSessionCopyCurrentDictionary())


def studio() -> bool:
    """Opens Knowsis Studio and says whether a browser took it: on a Mac in Chrome, Edge or Firefox, the person's
    default first if it is one of them, and never in Safari; elsewhere in the default browser."""
    if sys.platform != "darwin":
        return webbrowser.open(STUDIO)
    default = subprocess.run(["osascript", "-l", "JavaScript", "-e", DEFAULT_BROWSER], capture_output=True, text=True)
    for browser in sorted(MAC_BROWSERS, key=lambda b: b != default.stdout.strip()):
        # open fails, and opens nothing, when no app on this Mac has that bundle id.
        if subprocess.run(["open", "-b", browser, STUDIO], capture_output=True).returncode == 0:
            return True
    return False


def console() -> int:
    print(RUNNING)
    print(STOP)
    if sys.platform == "darwin":  # a Mac where the App cannot draw its window, as over ssh
        print(MAC)
    print(flush=True)
    # After the server has had a moment to start, so the Studio finds it on its first look.
    threading.Timer(2, studio).start()
    return main(["serve"])


def window() -> int:
    import tkinter
    from tkinter import ttk

    from knowsis_companion.server import server

    companion = server()
    serving = threading.Thread(target=companion.run, daemon=True)
    serving.start()

    root = tkinter.Tk()
    root.title("Knowsis App")
    root.resizable(False, False)
    # A menu bar of its own, with no menus in it: macOS's app menu (About, Quit) and not Tk's File menu and demo.
    root.config(menu=tkinter.Menu(root))
    frame = ttk.Frame(root, padding=20)
    frame.pack()
    said = tkinter.StringVar(value=RUNNING)
    ttk.Label(frame, textvariable=said, wraplength=380).pack(anchor="w")
    stop_line = ttk.Label(frame, text=STOP)
    stop_line.pack(anchor="w", pady=(8, 0))
    browsers = tkinter.StringVar(value=MAC)
    ttk.Label(frame, textvariable=browsers, wraplength=380).pack(anchor="w", pady=(8, 16))

    def open_studio() -> None:
        browsers.set(MAC if studio() else NO_BROWSER)
        print(browsers.get(), flush=True)  # in the log too, for a person who started the App in the Terminal

    ttk.Button(frame, text="Open Knowsis Studio", command=open_studio).pack(anchor="e")

    def stop() -> None:
        companion.should_exit = True
        root.quit()

    root.protocol("WM_DELETE_WINDOW", stop)
    root.createcommand("::tk::mac::Quit", stop)  # Quit in the App's menu, Command-Q, and macOS closing apps to log out

    def watch(opened: bool) -> None:
        if companion.started and not opened:
            open_studio()  # once the server answers, so the Studio finds it on its first look
            opened = True
        if serving.is_alive():
            root.after(200, watch, opened)
        elif not companion.should_exit:  # it stopped on its own, as when another program holds the port
            said.set(STOPPED)
            stop_line.pack_forget()

    watch(False)
    root.mainloop()
    root.destroy()
    serving.join(timeout=10)
    return 0


def run(arguments: list[str]) -> int:
    # The App is also the program multiprocessing starts for its helpers (on macOS a lock starts a resource tracker):
    # such a helper runs here and ends, before its "-c ..." could be read as a command.
    multiprocessing.freeze_support()
    # macOS may give an app opened from the Finder its process number (-psn_...), which is not an argument.
    arguments = [a for a in arguments if not a.startswith("-psn_")]
    if arguments:
        return main(arguments)
    return window() if sys.platform == "darwin" and on_screen() else console()


if __name__ == "__main__":
    raise SystemExit(run(sys.argv[1:]))
