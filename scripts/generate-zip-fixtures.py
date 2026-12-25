"""Generate deterministic original inspection and regression ZIPs."""
from pathlib import Path
import zipfile,json
r=Path(__file__).resolve().parents[1]
f=r/'fixtures'
def add(z,n,data):
    if isinstance(data,dict): data=json.dumps(data,ensure_ascii=False).encode()
    if isinstance(data,str): data=data.encode()
    zi=zipfile.ZipInfo(n,date_time=(2026,1,1,0,0,0))
    zi.compress_type=zipfile.ZIP_DEFLATED
    z.writestr(zi,data)
def pack(format=69): return {'pack':{'description':'Original test fixtures','min_format':[format,0],'max_format':[format,0]}}
def meta(indexes=None):
    a={'width':32,'height':32,'frametime':2,'interpolate':False}
    if indexes is not None:a['frames']=indexes
    return {'animation':a}
with zipfile.ZipFile(f/'sample-deflated.zip','w') as z:
    add(z,'pack.mcmeta',pack())
    add(z,'assets/oncilla/textures/block/abyss_crystal.png',(f/'abyss_crystal.png').read_bytes())
    add(z,'assets/oncilla/textures/block/abyss_crystal.png.mcmeta',(f/'abyss_crystal.png.mcmeta').read_bytes())
    add(z,'assets/oncilla/textures/item/ember_core.png',(f/'ember_core.png').read_bytes())
    add(z,'assets/oncilla/textures/item/ember_core.png.mcmeta',{'animation':{'width':16,'height':16,'frametime':3,'frames':[0,1,2,3,4,5,6,7,6,5,4,3,2,1]}})
    add(z,'assets/oncilla/textures/block/static.png',(f/'frames'/'ember_01.png').read_bytes())
    add(z,'notes.txt','This original test file is intentionally not imported.')
with zipfile.ZipFile(f/'sample-invalid.zip','w') as z:
    add(z,'pack.mcmeta',{'pack':{'description':'Wrong range','min_format':[70,0],'max_format':[69,0]}})
    add(z,'assets/oncilla/textures/block/wrong_index.png',(f/'abyss_crystal.png').read_bytes())
    add(z,'assets/oncilla/textures/block/wrong_index.png.mcmeta',meta([0,44]))
    add(z,'assets/oncilla/textures/block/partial.png',(f/'bad_partial_frame.png').read_bytes())
    add(z,'assets/oncilla/textures/block/partial.png.mcmeta',meta())
    add(z,'assets/oncilla/textures/block/missing.png.mcmeta',meta())
    add(z,'assets/oncilla/textures/block/grid.png',(f/'abyss_crystal.png').read_bytes())
    add(z,'assets/oncilla/textures/block/grid.png.mcmeta',{'animation':{'width':16,'height':16}})
    add(z,'assets/oncilla/textures/block/good.png',(f/'abyss_crystal.png').read_bytes())
    add(z,'assets/oncilla/textures/block/good.png.mcmeta',meta([0,1,2]))
print('Created',[(p.name,p.stat().st_size) for p in f.glob('*.zip')])
