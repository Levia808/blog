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
    # Reuse the original plant shader, but budget geometry per render pass.
    ("e.removeFromParent()}),s.add(r)}return b3", "e.removeFromParent()}),window.museumBudget.plant(r,new sp),s.add(r)}return b3"),
    ("w.updateMatrixWorld();let N=!A.equals", "w.updateMatrixWorld();"
     "window.museumBudget.detail(w,d.controls,M||n.photo||n.quality>=3);let N=!A.equals"),
    ("h.elapsed-_>(b<2?4:2)", "window.museumBudget.refresh(h,y,h.elapsed-_)"),
    ("ee||N&&!n.orbit,N", "M||C||(ee&&!N&&s.flash<.01),N"),
    ("p=l?.045:t<2?.25:.14", "p=l?.06:t<2?.25:.14"),
    # Fade continuously to a single layer at either end of the roof transition.
    ("let{mask:l,nextMask:u,mix:d}=s;d<1&&c(e,t,l,1)",
     "let{mask:l,nextMask:u,mix:d}=s;"
     "if(!n.quality&&!n.photo)d=Math.max(0,Math.min(1,(d-.025)/.95));d<1&&c(e,t,l,1)"),
    # Keep the full original sampling for high, film and photography.
    ("Math.min(devicePixelRatio,1.7)*[.68,.88,1,1.37][r]*(n.quality?1:y)",
     "window.museumBudget.ratio(i,l,n.quality||n.photo,r,u.progress)"),
    ("y=1,b=0,x=0,S=``,C=performance.now()", "S=``,C=performance.now()"),
    ("x=[r,_,b,n.photo].join", "x=[r,_,b,n.photo,n.quality].join"),
    ("h.size(_,b,r)", "h.size(_,b,n.quality||n.photo||M?r:Math.min(1,r))"),
    ("!i5.getState().quality&&t<.25&&T>25&&(b++,(x+=t)>=4&&(b/x<(g?23:40)?"
     "y>.82?y=.81:v>0&&(v--,y=1):b/x>57&&y<1&&(y=1),x=b=0))",
     "!i5.getState().quality&&!i5.getState().photo&&T>5&&window.museumBudget.sample(t)"),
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
