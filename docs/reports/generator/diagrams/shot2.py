import sys,os,re,subprocess
EDGE=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
svg,out=os.path.abspath(sys.argv[1]),os.path.abspath(sys.argv[2])
s=open(svg,encoding="utf8").read(); m=re.search(r'viewBox="0 0 (\d+) (\d+)"',s); w,h=int(m.group(1))+2,int(m.group(2))+2
pg=svg+".html"; open(pg,"w",encoding="utf8").write(f'<!doctype html><html><body style="margin:0;background:#fff"><img style="display:block;width:{w}px;height:{h}px" src="file:///{svg.replace(os.sep,"/")}"></body></html>')
subprocess.run([EDGE,"--headless=new","--disable-gpu","--hide-scrollbars","--force-device-scale-factor=2",f"--window-size={w},{h}",f"--screenshot={out}","--allow-file-access-from-files","file:///"+pg.replace(os.sep,"/")],check=True,capture_output=True,timeout=90); print(out)
