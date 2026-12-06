import sys, re, os, subprocess
HERE = os.path.dirname(os.path.abspath(__file__))
src, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
x = open(src, encoding="utf8").read()
pages = re.findall(r"<diagram .*?</diagram>", x, re.S)
only = sys.argv[3:] 
for i, p in enumerate(pages):
    pid = re.search(r'id="([^"]+)"', p).group(1)
    if only and pid not in only: continue
    f = os.path.join(out, pid + ".drawio"); open(f, "w", encoding="utf8").write('<mxfile>' + p + '</mxfile>')
    svg = f[:-7] + ".svg"
    r = subprocess.run([sys.executable, os.path.join(HERE, "dio2svg.py"), f, svg], capture_output=True, text=True); print(r.stdout.strip(), r.stderr[-200:])
    r = subprocess.run([sys.executable, os.path.join(HERE, "shot1.py"), svg, f[:-7] + ".png"], capture_output=True, text=True); print(r.stdout.strip(), r.stderr[-200:])
