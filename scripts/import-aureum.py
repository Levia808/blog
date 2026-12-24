"""Extract the supplied AUREUM renderer and lossless texture payloads for Hugo."""
import base64
from pathlib import Path
import re
import sys

source = Path(sys.argv[1]).read_text(encoding="utf-8")
assets = Path(__file__).resolve().parents[1] / "assets" / "about"


def split_once(text, marker):
    if text.count(marker) != 1:
        raise ValueError(f"Check AUREUM integration at {marker!r}")
    return text.split(marker)


# Keep Three, the renderer, physics and vanilla store. The blog supplies its own UI.
start = "function vn(){let e,t=[];"
engine = start + split_once(source, start)[1]
engine = split_once(engine, 'var s5=o((e=>{var t=Symbol.for(`react.transitional.element`)')[0]
left, right = split_once(engine, ",Tx=e=>e;function Ex(e,t=Tx)")
engine = left + ",t5=wx,n5=" + split_once(right, ",t5=(e=>e?e5(e):e5),n5=")[1]

# Let the original weather simulation collide with the blog's actual UI bounds.
for old, new in [
    (".dock:not([inert]) > .glass:not([inert])", ".museum-glass:not([hidden]),#scene-panel:not([inert])"),
    ("n.classList.contains(`popup`)?24:c/2", "n.id==='scene-panel'?22:c/2"),
    ("if(!document.hidden&&e-C>=1e3/75)", "if(!holdingScene&&!document.hidden&&e-C>=1e3/75)"),
]:
    engine = new.join(split_once(engine, old))

# A single original page is larger than the Pages limit. Never re-encode JPEGs.
names = ["facade-normal", "facade-roughness", "stone-normal", "stone-roughness",
         "wood-diffuse", "wood-normal", "wood-roughness"]
payloads = {}
def extract(match):
    name = names[len(payloads)]
    payloads[name] = base64.b64decode(match.group(1), validate=True)
    return f'window.museumMaps["{name}"]'


engine = re.sub(r'`data:image/jpeg;base64,([A-Za-z0-9+/=]+)`', extract, engine)
if len(payloads) != len(names) or not all(p.startswith(b"\xff\xd8") for p in payloads.values()):
    raise ValueError("Check the texture list in the source")

html = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>AUREUM — The Living Museum</title>
<script type="module">
""" + engine + """
window.museumEngine = { start: o5, store: i5, times: m3, weather: u3, views: d3, quality: f3 };
</script>
</head>
<body>
<main>
  <canvas class="scene" tabindex="0" aria-label="博物馆三维场景，左键旋转，右键平移，双击聚焦，滚轮缩放"></canvas>
  <div class="museum-glass" hidden aria-hidden="true"></div>
  <div class="museum-glass" hidden aria-hidden="true"></div>
  <canvas class="weather-layer" aria-hidden="true"></canvas>
</main>
</body>
</html>
"""
(assets / "aureum").mkdir(exist_ok=True)
for name, data in payloads.items():
    (assets / "aureum" / (name + ".jpg")).write_bytes(data)
(assets / "aureum-museum.html").write_text(html, encoding="utf-8")
