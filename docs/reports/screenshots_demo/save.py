import sys
from PIL import Image
src, name = sys.argv[1], sys.argv[2]
Image.open(src).convert("RGB").save(r"D:\K9\Reports_Output\screenshots_demo\\" + name, "PNG")
print("saved", name, Image.open(src).size)
