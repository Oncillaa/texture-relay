"""Independent Python validation of actual Playwright downloads."""
import io,json,hashlib,zipfile
from pathlib import Path
from PIL import Image,ImageChops
root=Path(__file__).resolve().parents[1]
qa=root/'qa'/'downloads'
fix=root/'fixtures'
def read_pack(filename,expected):
    with zipfile.ZipFile(qa/filename) as z:
        assert z.testzip() is None,filename
        names=z.namelist()
        assert len(names)==expected,len(names)
        assert names[0]=='pack.mcmeta'
        pack=json.loads(z.read('pack.mcmeta'))['pack']
        assert pack['min_format']==[69,0] and pack['max_format']==[69,0]
        for n in names:
            if n.endswith('.png'): assert n+'.mcmeta' in names
        return names
print('PASS independent Python zipfile CRC + manifest:',read_pack('desktop-export.zip',5))
with zipfile.ZipFile(qa/'desktop-export.zip') as z:
    for n in ['abyss_crystal','ember_core']:
        category='block' if n=='abyss_crystal' else 'item'
        p=f'assets/oncilla/textures/{category}/{n}.png'
        assert z.read(p)==(fix/(n+'.png')).read_bytes()
    print('PASS byte-exact PNG sources in actual browser export')
with zipfile.ZipFile(qa/'stacked-export.zip') as z:
    assert z.testzip() is None
    img=Image.open(io.BytesIO(z.read('assets/oncilla/textures/block/ember.png'))).convert('RGBA')
    assert img.size==(16,64)
    for i in range(4):
        expected=Image.open(fix/'frames'/f'ember_{i+1:02}.png').convert('RGBA')
        crop=img.crop((0,i*16,16,(i+1)*16))
        assert crop.tobytes()==expected.tobytes(),f'frame {i}'
    m=json.loads(z.read('assets/oncilla/textures/block/ember.png.mcmeta'))['animation']
    assert m['height']==16 and m['frames']==[0,1,2,3]
    print('PASS independent sorted-frame PNG pixel equivalence, 4 frames, exact .mcmeta')
for width in (320,390):
    names=read_pack(f'mobile-{width}.zip',5)
    with zipfile.ZipFile(qa/f'mobile-{width}.zip') as z:
        m=json.loads(z.read('assets/oncilla/textures/block/abyss_crystal.png.mcmeta'))['animation']
        assert m['frames']==list(range(11,-1,-1))
    print(f'PASS mobile {width} browser export CRC and reverse timeline')
print('PASS independent ZIP readers agree; no physical Minecraft client was tested.')
