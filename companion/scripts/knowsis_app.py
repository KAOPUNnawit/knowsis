"""The Knowsis App as one downloaded program: started with no arguments, it serves and opens Knowsis Studio.

On Windows it runs in a console window, which says it is running, and closing that window stops it. A Mac app has no
console, so on macOS a small window says the same, and closing it, or Quit, stops the server and the App. With
arguments it is `knowsis-companion` (for example `transcribe`), with no window.
"""

import multiprocessing
import sys
import threading
import webbrowser

from knowsis_companion.cli import main

STUDIO = "https://knowsis.vercel.app"
RUNNING = f"The Knowsis App is running on this computer. Use it in Knowsis Studio: {STUDIO}"
STOP = "Close this window to stop it."
STOPPED = "The Knowsis App has stopped. Another Knowsis App or Companion may be running already. Close this window."


def on_screen() -> bool:
    """Whether macOS lets this process draw a window. Where it cannot (over ssh, for example), Tk ends the process
    instead of raising an error, so the App asks first."""
    import ctypes

    quartz = ctypes.CDLL("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")
    quartz.CGSessionCopyCurrentDictionary.restype = ctypes.c_void_p
    return bool(quartz.CGSessionCopyCurrentDictionary())


def console() -> int:
    print(RUNNING)
    print(f"{STOP}\n", flush=True)
    # After the server has had a moment to start, so the Studio finds it on its first look.
    threading.Timer(2, webbrowser.open, [STUDIO]).start()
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
    frame = ttk.Frame(root, padding=20)
    frame.pack()
    said = tkinter.StringVar(value=RUNNING)
    ttk.Label(frame, textvariable=said, wraplength=380).pack(anchor="w")
    ttk.Label(frame, text=STOP).pack(anchor="w", pady=(8, 16))
    ttk.Button(frame, text="Open Knowsis Studio", command=lambda: webbrowser.open(STUDIO)).pack(anchor="e")

    def stop() -> None:
        companion.should_exit = True
        root.quit()

    root.protocol("WM_DELETE_WINDOW", stop)
    root.createcommand("::tk::mac::Quit", stop)  # Quit in the App's menu, Command-Q, and macOS closing apps to log out

    def watch(opened: bool) -> None:
        if companion.started and not opened:
            webbrowser.open(STUDIO)  # once the server answers, so the Studio finds it on its first look
            opened = True
        if serving.is_alive():
            root.after(200, watch, opened)
        elif not companion.should_exit:  # it stopped on its own, as when another program holds the port
            said.set(STOPPED)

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
