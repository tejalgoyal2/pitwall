"""Fetch the CC0 files the sets are built from (Poly Haven, see docs/credits/scenes.md) into ./dl.

  python get.py hdri qwantani_late_afternoon_puresky qwantani_dusk_1_puresky
  python get.py tex clean_asphalt concrete_floor_worn_001 concrete_wall_008 grass_ground gravel_floor aerial_sand
  python get.py model tree_small_02 jacaranda_tree island_tree_03
  blender -b --factory-startup --python monza.py -- dl out bake .45      # also baku.py, lusail.py, garage.py
"""
import json,urllib.request,os,sys
UA={'User-Agent':'asset-browser/1.0'}
def j(u): return json.load(urllib.request.urlopen(urllib.request.Request(u,headers=UA)))
def dl(u,p):
    os.makedirs(os.path.dirname(p),exist_ok=True)
    if os.path.exists(p): return
    open(p,'wb').write(urllib.request.urlopen(urllib.request.Request(u,headers=UA)).read()); print(p,os.path.getsize(p)//1024,'KB')
what=sys.argv[1]
if what=='hdri':
    for h in sys.argv[2:]:
        f=j(f'https://api.polyhaven.com/files/{h}'); dl(f['hdri']['2k']['hdr']['url'],f'dl/hdri/{h}_2k.hdr'); dl(f['tonemapped']['url'],f'dl/hdri/{h}.jpg')
if what=='tex':
    for t in sys.argv[2:]:
        f=j(f'https://api.polyhaven.com/files/{t}')
        for k in ('Diffuse','nor_gl','Rough','arm'):
            if k in f: dl(f[k]['2k']['jpg']['url'],f'dl/tex/{t}_{k}.jpg')
if what=='model':
    for m in sys.argv[2:]:
        f=j(f'https://api.polyhaven.com/files/{m}'); g=f['gltf']['1k']['gltf']; dl(g['url'],f'dl/model/{m}/{m}.gltf')
        for p,i in g['include'].items(): dl(i['url'],f'dl/model/{m}/{p}')
