from pathlib import Path
import hashlib, shutil
from PIL import Image
source=Path('images/web/hero2-mobile.webp')
original_sha='e293b46cf085ed8e162ba34ab1116de2796f317dbf340f231bc509717f1e548f'
candidate_sha='8b2c5f2e7a30de4fc3150df697bef6f5d4ae9f07189796274edbfed600f0effc'
assert hashlib.sha256(source.read_bytes()).hexdigest()==original_sha
root=Path('/tmp/hero-integration/glendalough')
root.mkdir(parents=True,exist_ok=True)
for name in ['index.html','style.min.css']: shutil.copy2(name,root/name)
shutil.copytree('images',root/'images')
shutil.copytree('en',root/'en')
shutil.copytree('events',root/'events')
dest=root/'images/web/hero2-mobile-q76.webp'
assert hashlib.sha256(Path('images/web/hero2-mobile-q76.webp').read_bytes()).hexdigest()==candidate_sha
assert dest.stat().st_size==70390
assert hashlib.sha256(dest.read_bytes()).hexdigest()==candidate_sha
html=root/'index.html'
data=html.read_bytes()
assert data.count(b'images/web/hero2-mobile-q76.webp')==2
assert b'images/web/hero2-mobile.webp' not in data
assert Image.open(dest).size==(768,853)
assert hashlib.sha256((root/'images/web/hero2-mobile.webp').read_bytes()).hexdigest()==original_sha
assert hashlib.sha256(source.read_bytes()).hexdigest()==original_sha
print('HERO_INTEGRATION_SOURCE '+candidate_sha,flush=True)
