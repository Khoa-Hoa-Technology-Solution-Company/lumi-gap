"""Render .drawio -> .svg with headless Edge and the draw.io viewer. Usage: python dio2svg.py in.drawio out.svg"""
import sys, json, html, subprocess, re, os, tempfile
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
src, out = sys.argv[1], sys.argv[2]
x = open(src, encoding="utf8").read()
cfg = json.dumps({"xml": x, "highlight": "none", "nav": False, "resize": False, "toolbar": None, "lightbox": False, "fit": False})
page = ('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#fff">'
        '<div id="g" class="mxgraph" data-mxgraph="' + html.escape(cfg) + '"></div>'
        '<pre id="o"></pre><script src="https://viewer.diagrams.net/js/viewer-static.min.js"></script>'
        '<script>setTimeout(function(){var s=document.querySelector("#g svg");'
        'document.getElementById("o").textContent="@@SVG@@"+btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(s))))+"@@END@@";},3000);</script></body></html>')
d = tempfile.mkdtemp(dir=os.path.dirname(os.path.abspath(__file__)))
p = os.path.join(d, "p.html"); open(p, "w", encoding="utf8").write(page)
r = subprocess.run([EDGE, "--headless=new", "--disable-gpu", "--virtual-time-budget=15000", "--dump-dom", "file:///" + p.replace(os.sep, "/")],
                   capture_output=True, timeout=120)
m = re.search(rb"@@SVG@@([A-Za-z0-9+/=]+)@@END@@", r.stdout)
if not m: sys.exit("render failed: " + r.stderr.decode(errors="ignore")[-500:])
import base64
s = base64.b64decode(m.group(1)).decode("utf8")
if 'xmlns="http://www.w3.org/2000/svg"' not in s[:300]: s = s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"', 1)
mw = re.search(r"min-width: (\d+)px", s).group(1); mh = re.search(r"min-height: (\d+)px", s).group(1)
s = re.sub(r'<svg xmlns="http://www.w3.org/2000/svg" style="[^"]*"', f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="{mw}px" height="{mh}px" viewBox="0 0 {mw} {mh}" style="background-color: #ffffff; color-scheme: light;"', s, 1)
s = re.sub(r'<[^<>]*visibility="hidden"[^<>]*/>', "", s)
open(out, "w", encoding="utf8").write(s); print(out, len(s), mw, mh)
