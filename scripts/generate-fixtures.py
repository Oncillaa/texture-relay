"""Generate original, deterministic sprites used as offline test fixtures."""
from pathlib import Path
from PIL import Image, ImageDraw
from math import sin, cos, pi
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'fixtures'
OUT.mkdir(exist_ok=True)
def join(frames,name):
    w,h=frames[0].size
    strip=Image.new("RGBA",(w,h*len(frames)))
    for i,fr in enumerate(frames): strip.paste(fr,(0,i*h))
    strip.save(OUT/name,optimize=True)
    return strip
def crystal(t):
    im=Image.new("RGBA",(32,32));d=ImageDraw.Draw(im)
    ang=(t/12)*2*pi
    dy=round(1.7*sin(ang))
    # Ambient rune diamond, below the crystal.
    d.polygon([(16,25),(24,28),(16,30),(8,28)],fill=(16,50,59,255))
    d.line([(16,25),(24,28),(16,30),(8,28),(16,25)],fill=(37,114,126,255))
    d.line([(11,28),(16,26),(21,28),(16,29),(11,28)],fill=(85,210,207,255))
    d.point((16,28),fill=(160,255,231,255))
    def pts(a): return [(x,y+dy) for x,y in a]
    # Faceted silhouette, intentionally hand-constructed pixel art.
    d.polygon(pts([(16,3),(22,9),(24,17),(17,24),(10,21),(8,12),(11,7)]),fill=(8,36,49,255))
    d.polygon(pts([(16,5),(21,10),(22,16),(17,21),(12,19),(10,12),(12,8)]),fill=(26,129,146,255))
    d.polygon(pts([(16,5),(17,12),(10,12),(12,8)]),fill=(115,235,216,255))
    d.polygon(pts([(16,5),(21,10),(17,12)]),fill=(202,255,240,255))
    d.polygon(pts([(17,12),(21,10),(22,16),(17,21)]),fill=(48,174,183,255))
    d.polygon(pts([(17,12),(17,21),(12,19),(10,12)]),fill=(18,87,111,255))
    d.polygon(pts([(12,12),(16,7),(15,14),(12,17)]),fill=(53,165,175,255))
    d.line(pts([(16,6),(17,12),(17,21)]),fill=(130,246,215,255))
    d.line(pts([(11,12),(13,9),(15,8)]),fill=(175,247,226,255))
    d.point((20,11+dy),fill=(242,255,221,255))
    for j in range(4):
        a=ang+j*pi/2
        x=round(16+12*cos(a));y=round(14+9*sin(a))
        if 1<=x<=30 and 1<=y<=30:
            d.point((x,y),fill=(212,251,230,255))
            d.point((x-1,y),fill=(40,125,147,255));d.point((x,y+1),fill=(40,125,147,255))
    # Subtle, cyclic twinkle.
    if t%3!=1:
        x=4+(t%4);y=5+(t%3)
        d.point((x,y),fill=(235,201,112,255))
    return im

def ember(t):
    im=Image.new("RGBA",(16,16));d=ImageDraw.Draw(im)
    a=t/8*2*pi;dy=round(sin(a))
    d.polygon([(8,1+dy),(12,5+dy),(14,9+dy),(10,14+dy),(5,13+dy),(2,9+dy),(4,5+dy)],fill=(12,28,47,255))
    d.polygon([(8,3+dy),(11,6+dy),(12,10+dy),(9,12+dy),(5,11+dy),(4,8+dy),(6,5+dy)],fill=(129,65,57,255))
    d.polygon([(8,4+dy),(10,8+dy),(9,11+dy),(6,10+dy),(5,8+dy)],fill=(233,153,80,255))
    d.polygon([(8,6+dy),(9,8+dy),(8,10+dy),(6,8+dy)],fill=(254,226,148,255))
    d.point((8,8+dy),fill=(255,250,222,255))
    x=round(7.5+6*cos(a));y=round(7.5+6*sin(a));d.point((x,y),fill=(255,192,109,255))
    return im

cr= [crystal(t) for t in range(12)]
em=[ember(t) for t in range(8)]
join(cr,'abyss_crystal.png')
join(em,'ember_core.png')
# Individual frames for a real stack-import fixture.
sub=OUT/'frames';sub.mkdir(exist_ok=True)
for i,f in enumerate(em[:4]): f.save(sub/f'ember_{i+1:02}.png',optimize=True)
# Partial last frame: valid PNG, invalid vertical strip geometry.
cr[0].resize((32,35)).save(OUT/'bad_partial_frame.png')
with open(OUT/'abyss_crystal.png.mcmeta','w',encoding='utf-8') as f:
    import json
    json.dump({'animation':{'width':32,'height':32,'frametime':2,'interpolate':False,'frames':[{'index':0,'time':4},1,2,3,4,5,6,7,8,9,10,11]}},f,indent=2);f.write('\n')
print('Created original PNG fixtures:',[(x.name,x.stat().st_size) for x in OUT.glob('*.png')])
