from pathlib import Path
import hashlib, json, math, os, shutil
from PIL import Image, ImageChops, ImageStat
root=Path('/tmp/hero-experiment')
out=Path('hero-experiment')
out.mkdir(exist_ok=True)
source=Path('images/web/hero2-mobile.webp')
original=Image.open(source).convert('RGB')
source_bytes=source.read_bytes()
assert hashlib.sha256(source_bytes).hexdigest()=='e293b46cf085ed8e162ba34ab1116de2796f317dbf340f231bc509717f1e548f'
assert original.size==(768,853)
def psnr(a,b):
    means=ImageStat.Stat(ImageChops.difference(a,b)).rms
    mse=sum(x*x for x in means)/3
    return 99 if mse==0 else 10*math.log10(255**2/mse)
records=[]
for q in [78,76,74,72,70,68]:
    path=out/f'hero-q{q}.webp'
    original.save(path,'WEBP',quality=q,method=6)
    decoded=Image.open(path).convert('RGB')
    size=path.stat().st_size
    score=psnr(original,decoded)
    records.append(dict(quality=q,bytes=size,psnr=score,sha256=hashlib.sha256(path.read_bytes()).hexdigest(),eligible=score>=38 and size<=len(source_bytes)*.85))
eligible=[x for x in records if x['eligible']]
report=dict(source_bytes=len(source_bytes),source_sha256=hashlib.sha256(source_bytes).hexdigest(),dimensions=list(original.size),candidates=records,selected=min(eligible,key=lambda x:x['bytes']) if eligible else None)
(out/'quality.json').write_text(json.dumps(report,indent=2))
print('HERO_QUALITY '+json.dumps(report),flush=True)
assert eligible,'No derivative meets predeclared quality and size gates'
chosen=report['selected']
assert chosen['sha256']=='8b2c5f2e7a30de4fc3150df697bef6f5d4ae9f07189796274edbfed600f0effc', 'Candidate reproduction SHA differs'
for side in ['base','head']:
    site=root/side/'glendalough'
    site.mkdir(parents=True,exist_ok=True)
    for name in ['index.html','style.min.css']:
        shutil.copy2(name,site/name)
    # Keep the original controlled comparison independent of the production filename.
    html=site/'index.html'
    data=html.read_bytes()
    assert data.count(b'images/web/hero2-mobile-q76.webp')==2
    html.write_bytes(data.replace(b'images/web/hero2-mobile-q76.webp',b'images/web/hero2-mobile.webp'))
    shutil.copytree('images',site/'images',copy_function=os.link)
    if side=='head':
        target=site/'images/web/hero2-mobile.webp'
        target.unlink()
        shutil.copy2(out/f"hero-q{chosen['quality']}.webp",target)
assert source.read_bytes()==source_bytes
# Serve both same-origin variants with identical gzip compression for HTML/CSS.
