"""Extract the supplied AUREUM scene and lossless texture payloads for Hugo."""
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


# Keep the artwork's React UI, layout, gestures and weather simulation together.
# Load the module after Hugo's deferred texture scripts in the head.
head, rest = split_once(source, '<script type="module">')
engine, page = split_once(rest, '</script>')
# The blog supplies the font and hides the original splash behind its transition.
page = re.sub(r'@font-face\{[^}]+\}', '', page)

for old, new in [
    ("if(!document.hidden&&e-C>=1e3/75)", "if(!holdingScene&&!document.hidden&&e-C>=1e3/75)"),
    ("async function o5(e,t,n,r){", "async function o5(e,t,n,r){"
     "if(Object.keys(window.museumMaps).length!==7)throw Error('博物馆材质未能载入');"),
    # The right-hand blog switcher gets a collision surface inside the native dock.
    ("$.jsxs(`footer`,{className:`scene-strip glass`",
     "$.jsx(`div`,{className:`museum-switch glass`,'aria-hidden':true}),"
     "$.jsxs(`footer`,{className:`scene-strip glass`"),
    # Fullscreen must include the parent's scene switcher.
    ("document.fullscreenEnabled&&(document.fullscreenElement?document.exitFullscreen():"
     "document.documentElement.requestFullscreen()).catch(()=>c(`无法进入全屏`))",
     "parent.postMessage('scene-ui:full','*')"),
    ("let s=()=>g(!!document.fullscreenElement)", "let s=()=>g(window.museumFullscreen)"),
    ("return D.useEffect(()=>{let r=!0,a=e=>{console.error(e)",
     "D.useLayoutEffect(window.syncMuseum,[r,a,p,l,_.photo]);"
     "return D.useEffect(()=>{let r=!0,a=e=>{console.error(e)"),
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

before, after = split_once(page, "</body>")
html = head.rstrip() + before + '<script type="module">' + engine + '</script></body>' + after
(assets / "aureum").mkdir(exist_ok=True)
for name, data in payloads.items():
    (assets / "aureum" / (name + ".jpg")).write_bytes(data)
(assets / "aureum-museum.html").write_text(html, encoding="utf-8")
