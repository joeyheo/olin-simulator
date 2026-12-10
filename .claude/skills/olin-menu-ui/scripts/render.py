#!/usr/bin/env python3
"""Screenshot an HTML mock or page at the rubric sizes, so items 11 and 12 (360px portrait, 4K) can be
checked, not just described. Uses a locally installed Chrome/Chromium in headless mode; installs nothing.

  render.py path/to/mock.html [--query "open=pause"] [--out DIR]
  render.py http://127.0.0.1:5173/ --out DIR        # the running dev server (npm run dev)

Writes DIR/phones.png (360x640 portrait, 640x360 landscape, side by side; rendered in iframes because
headless Chrome won't go below a 500px window), DIR/desktop.png (1440x900) and DIR/4k.png (3840x2160,
downscaled copy 4k-small.png if `sips` exists). Then open the PNGs with the Read tool and look at them.
Standard library only.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile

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


def shot(chrome, url, size, out, profile):
    subprocess.run([chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
                    f"--user-data-dir={profile}", "--virtual-time-budget=2000", f"--window-size={size}",
                    f"--screenshot={out}", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
    return os.path.exists(out)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("target", help="HTML file path or http(s) URL")
    ap.add_argument("--query", default="", help="query string appended to the URL (e.g. open=pause)")
    ap.add_argument("--out", default=None, help="output folder (default: a new temp folder)")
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
    harness = os.path.join(out, "harness.html")
    with open(harness, "w", encoding="utf-8") as f:
        f.write(f"""<html><body style="margin:0;background:#888;display:flex;gap:12px;padding:12px;align-items:flex-start">
<iframe src="{url}" style="width:360px;height:640px;border:0"></iframe>
<iframe src="{url}" style="width:640px;height:360px;border:0"></iframe></body></html>""")
    results = {
        "phones.png": shot(chrome, "file://" + harness, "1040,670", os.path.join(out, "phones.png"), profile),
        "desktop.png": shot(chrome, url, "1440,900", os.path.join(out, "desktop.png"), profile),
        "4k.png": shot(chrome, url, "3840,2160", os.path.join(out, "4k.png"), profile),
    }
    if results["4k.png"] and shutil.which("sips"):
        subprocess.run(["sips", "-Z", "1400", os.path.join(out, "4k.png"), "--out", os.path.join(out, "4k-small.png")],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    shutil.rmtree(profile, ignore_errors=True)
    for k, ok in results.items():
        print(f"{'ok  ' if ok else 'FAIL'} {os.path.join(out, k)}")
    print("Now open each PNG with the Read tool and check: nothing clipped at 360px, no horizontal scroll, "
          "text >= 12px, layout adapted (not shrunk); at 4K the UI is scaled, not tiny.")
    return 0 if all(results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
