"""The Knowsis App as one downloaded program: started with no arguments, it serves and opens Knowsis Studio."""

import sys
import threading
import webbrowser

from knowsis_companion.cli import main

STUDIO = "https://knowsis.vercel.app"

if __name__ == "__main__":
    arguments = sys.argv[1:]
    if not arguments:
        arguments = ["serve"]
        print(f"The Knowsis App is running on this computer. Use it in Knowsis Studio: {STUDIO}")
        print("Close this window to stop it.\n", flush=True)
        # After the server has had a moment to start, so the Studio finds it on its first look.
        threading.Timer(2, webbrowser.open, [STUDIO]).start()
    raise SystemExit(main(arguments))
