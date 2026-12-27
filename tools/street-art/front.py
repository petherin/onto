# Cuts what stands in front of the cut-outs from a finished picture.
#   python3 front.py PICTURE.png SHAPE.png OUT.webp
import sys
from PIL import Image

picture = Image.open(sys.argv[1]).convert("RGB")
picture.putalpha(Image.open(sys.argv[2]).getchannel("A"))
picture.save(sys.argv[3], quality=90)
