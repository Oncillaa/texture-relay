#!/usr/bin/env python3
"""Create a deterministic, self-contained offline index.html (no external dependencies)."""
from pathlib import Path
import base64,json,hashlib
ROOT=Path(__file__).resolve().parents[1]
src=ROOT/'src'
fixture=ROOT/'fixtures'
def entry(file,namespace,path,meta):
    return {'name':file,'namespace':namespace,'path':path,'base64':base64.b64encode((fixture/file).read_bytes()).decode('ascii'),'meta':meta}
demo=[
    entry('abyss_crystal.png','oncilla','block/abyss_crystal',json.loads((fixture/'abyss_crystal.png.mcmeta').read_text())),
    entry('ember_core.png','oncilla','item/ember_core',{'animation':{'width':16,'height':16,'frametime':3,'interpolate':False,'frames':[0,1,2,3,4,5,6,7,6,5,4,3,2,1]}})
]
data='window.RELAY_DEMO = '+json.dumps(demo,ensure_ascii=True,separators=(',',':'))+';'
html=(src/'index.template.html').read_text(encoding='utf-8')
for marker,content in {
    '/*__STYLE__*/':(src/'style.css').read_text(encoding='utf-8'),
    '/*__CORE__*/':(src/'core.js').read_text(encoding='utf-8'),
    '/*__APP__*/':(src/'app.js').read_text(encoding='utf-8'),
    '/*__DEMO__*/':data
}.items():
    assert html.count(marker)==1, marker
    if marker!='/*__STYLE__*/':assert '</script' not in content.lower(), 'unsafe script close sequence'
    html=html.replace(marker,content)
(ROOT/'index.html').write_text(html,encoding='utf-8',newline='\n')
print(f"Built {len(html.encode('utf-8')):,} bytes / sha256 {hashlib.sha256(html.encode('utf-8')).hexdigest()}")
