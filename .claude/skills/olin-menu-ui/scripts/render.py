#!/usr/bin/env python3
"""Screenshot an HTML mock or page at the rubric sizes, so items 11 and 12 (360px portrait, 4K) can be
checked, not just described. Uses a locally installed Chrome/Chromium in headless mode; installs nothing.

  render.py path/to/mock.html [--query "open=pause"] [--out DIR]
  render.py http://127.0.0.1:5173/ --out DIR        # the running dev server (npm run dev)

Writes DIR/phone-portrait.png (360x640 in an iframe, since headless Chrome won't open a window under 500px:
the grey strip on the right is not part of the page), DIR/phone-landscape.png (640x360), DIR/desktop.png (1440x900) and DIR/4k.png (3840x2160,
downscaled copy 4k-small.png if `sips` exists). Then open the PNGs with the Read tool and look at them.
Standard library only.
"""
from __future__ import annotations

import argparse
import functools
import http.server
import os
import shutil
import subprocess
import sys
import tempfile
import threading

CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "google-chrome", "chromium", "chromium-browser", "microsoft-edge",
]


def find_chrome():
    for c in CANDIDATES:
        if os.path.isabs(c) and os.path.exists(c):
            return c
        p = shutil.which(c)
        if p:
            return p
    return None


def shot(chrome, url, size, out, profile, wait=2000):
    # SwiftShader gives headless Chrome software WebGL, so the live game (Three.js) renders too
    subprocess.run([chrome, "--headless=new", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars",
                    "--allow-file-access-from-files", f"--user-data-dir={profile}", f"--virtual-time-budget={wait}",
                    f"--window-size={size}",
                    f"--screenshot={out}", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
    return os.path.exists(out)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("target", help="HTML file path or http(s) URL")
    ap.add_argument("--query", default="", help="query string appended to the URL (e.g. open=pause)")
    ap.add_argument("--out", default=None, help="output folder (default: a new temp folder)")
    ap.add_argument("--wait", type=int, default=None,
                    help="ms of page time before the shot (default 2000 for files, 20000 for http, e.g. the game)")
    a = ap.parse_args(argv)
    chrome = find_chrome()
    if not chrome:
        print("No Chrome/Chromium/Edge found, so nothing was rendered. Say so in the hand-back and mark "
              "rubric items 11-12 as 'described, not rendered'.")
        return 2
    url = a.target if a.target.startswith(("http://", "https://", "file://")) else "file://" + os.path.abspath(a.target)
    if a.query:
        url += ("&" if "?" in url else "?") + a.query
    out = os.path.abspath(a.out or tempfile.mkdtemp(prefix="olin-render-"))
    os.makedirs(out, exist_ok=True)
    profile = os.path.join(out, ".profile")
    # Portrait (360px) needs an iframe, because headless Chrome won't open a window under 500px wide.
    # The wrapper page is served over a throwaway local http server: a file:// wrapper around an http
    # game page comes out blank. Landscape (640x360) is shot directly at its real size.
    hp = os.path.join(out, "phone-portrait.html")
    with open(hp, "w", encoding="utf-8") as f:
        f.write(f'<html><body style="margin:0;background:#888"><iframe src="{url}" '
                f'style="width:360px;height:640px;border:0;display:block"></iframe></body></html>')
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(Quiet, directory=out)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    wrapper = f"http://127.0.0.1:{server.server_address[1]}/phone-portrait.html"
    wait = a.wait or (20000 if url.startswith("http") else 2000)
    results = {
        "phone-portrait.png": shot(chrome, wrapper, "500,640", os.path.join(out, "phone-portrait.png"), profile, wait),
        "phone-landscape.png": shot(chrome, url, "640,360", os.path.join(out, "phone-landscape.png"), profile, wait),
        "desktop.png": shot(chrome, url, "1440,900", os.path.join(out, "desktop.png"), profile, wait),
        "4k.png": shot(chrome, url, "3840,2160", os.path.join(out, "4k.png"), profile, wait),
    }
    if results["4k.png"] and shutil.which("sips"):
        subprocess.run(["sips", "-Z", "1400", os.path.join(out, "4k.png"), "--out", os.path.join(out, "4k-small.png")],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    server.shutdown()
    shutil.rmtree(profile, ignore_errors=True)
    for k, ok in results.items():
        print(f"{'ok  ' if ok else 'FAIL'} {os.path.join(out, k)}")
    print("Now open each PNG with the Read tool and check: nothing clipped at 360px, no horizontal scroll, "
          "text >= 12px, layout adapted (not shrunk); at 4K the UI is scaled, not tiny.")
    return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
