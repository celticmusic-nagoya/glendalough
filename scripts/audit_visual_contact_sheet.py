from PIL import Image
from pathlib import Path
import json,base64,io
root=Path('visual-audit')
for width in [390,1440]:
    folder=root/str(width)
    info=json.loads((folder/'geometry.json').read_text())
    g=info['geometry']; vh=info['height']; height=g['height']
    combined=Image.new('RGB',(width,height))
    covered=0
    for t in info['tiles']:
        im=Image.open(folder/t['file']).convert('RGB')
        assert im.size==(width,vh),im.size
        start=t['target']; stop=min(height,start+vh)
        assert start==covered and t['actual']<=start and stop<=t['actual']+vh
        combined.paste(im.crop((0,start-t['actual'],width,stop-t['actual'])),(0,start))
        covered=stop
    assert covered==height
    combined.save(folder/'full-document.png')
    for s in g['sections']:
        top=max(0,round(s['top'])); bottom=min(height,round(s['bottom']))
        assert bottom>top,s
        combined.crop((0,top,width,bottom)).save(folder/(s['id']+'-stitched.png'))
    # Confirm the reconstructed CTA is not replaced by a blank band. Compare its interior
    # to the unchanged viewport capture, excluding the hoverable underline.
    c=g['cta']; v=info['hit']['rect']
    box=(round(c['left']),round(c['top']),round(c['right']),round(c['bottom']))
    refbox=(round(v['x']),round(v['y']),round(v['x']+v['width']),round(v['y']+v['height']))
    crop=combined.crop(box); ref=Image.open(folder/'booking-viewport.png').convert('RGB').crop(refbox)
    # Bright ink relative to the known dark background (not a text recognition test).
    ink=lambda image:sum(1 for r,g,b in image.getdata() if r>90 and g>85 and b>55)
    assert ink(crop)>20 and ink(ref)>20,(width,ink(crop),ink(ref))
    print('STITCH_COVERAGE '+json.dumps({'width':width,'pixelsCovered':covered,'height':height,'ctaInkPixels':ink(crop),'referenceInkPixels':ink(ref)}))
    # Compact review sheets: preserve source aspect ratio, divide long pages into panels.
    # Originals remain in the artifact; previews are smaller for log transfer.
    scale=1 if width==390 else .5
    display_width=round(width*scale)
    groups=[['home','about'],['music'],['live'],['performance','works'],['gallery','social'],['contact','footer']]
    for i,group in enumerate(groups):
        sections=[s for s in g['sections'] if s['id'] in group]
        start=round(sections[0]['top']); end=round(sections[-1]['bottom'])
        strip=combined.crop((0,start,width,min(end,height)))
        # Divide the strip into consecutive vertical panels no taller than ~1100 display px.
        panel_src=round(1100/scale)
        panels=[]
        for top in range(0,strip.height,panel_src):
            panel=strip.crop((0,top,width,min(strip.height,top+panel_src)))
            panel=panel.resize((display_width,max(1,round(panel.height*scale))),Image.Resampling.LANCZOS)
            panels.append(panel)
        for k in range(0,len(panels),3):
            batch=panels[k:k+3]
            sheet=Image.new('RGB',(sum(p.width for p in batch)+8*(len(batch)-1),max(p.height for p in batch)),(55,55,55))
            x=0
            for p in batch:
                sheet.paste(p,(x,0)); x+=p.width+8
            name=f'{width}-{i}-{k//3}'
            sheet.save(root/(name+'.jpg'),quality=65,optimize=True)
            # Only one group per line family; reconstruct on demand.
            encoded=base64.b64encode((root/(name+'.jpg')).read_bytes()).decode()
            for off in range(0,len(encoded),2048): print(f'VISUAL_SHEET {name} {off} {encoded[off:off+2048]}')
            print(f'VISUAL_LENGTH {name} {len(encoded)}')

# Unused repository photo candidates: only collect review thumbnails, never publish or adopt them automatically.
from PIL import ImageOps, ImageDraw
candidates=[Path('images')/n for n in ['1000198320.jpg','perfomance2.png','performance2.png','performance4.jpg','wedding.jpg','hero.jpg','image.jpg']]
tiles=[]
for p in candidates:
    if not p.is_file(): continue
    with Image.open(p) as src:
        pic=ImageOps.exif_transpose(src).convert('RGB')
        original=pic.size
        pic.thumbnail((340,220),Image.Resampling.LANCZOS)
    tile=Image.new('RGB',(360,260),(30,35,30))
    tile.paste(pic,((360-pic.width)//2,8))
    draw=ImageDraw.Draw(tile)
    draw.text((10,232),f'{p.name}  {original[0]}x{original[1]}',fill=(232,227,213))
    tiles.append(tile)
if tiles:
    sheet=Image.new('RGB',(360*3,260*((len(tiles)+2)//3)),(30,35,30))
    for i,t in enumerate(tiles): sheet.paste(t,((i%3)*360,(i//3)*260))
    sheet.save(root/'photo-candidates.jpg',quality=70,optimize=True)
    encoded=base64.b64encode((root/'photo-candidates.jpg').read_bytes()).decode()
    for off in range(0,len(encoded),2048): print(f'PHOTO_CANDIDATES {off} {encoded[off:off+2048]}')
    print(f'PHOTO_CANDIDATES_LENGTH {len(encoded)}')
