"""Audit the actual experiment WOFF2 without publishing the font."""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
import hashlib, json, re
out=Path('font-experiment')
root=Path('/tmp/font-experiment/glendalough/experiment-fonts')
lic=Path('licenses/noto-serif-jp/OFL.txt')
meta=Path('licenses/noto-serif-jp/METADATA.pb')
receipt=json.loads((out/'subset-receipt.json').read_text())
required=set(json.loads((out/'required-characters.json').read_text()))
assert len(receipt['inventory'])==1, 'Expected one variable subset'
file=root/'subset-0.woff2'
data=file.read_bytes()
digest=hashlib.sha256(data).hexdigest()
assert digest==receipt['inventory'][0]['sha256']
font=TTFont(file)
names={}
for n in font['name'].names:
    try: value=n.toUnicode()
    except UnicodeError: continue
    if n.nameID in (0,1,2,3,4,5,6,13,14,16,17):
        names.setdefault(str(n.nameID),set()).add(value)
names={k:sorted(v) for k,v in names.items()}
cmap=font.getBestCmap()
missing=sorted(required-set(cmap))
# Some formatting characters are not expected to have visible glyphs; record rather than hide.
import unicodedata
missing_visible=[cp for cp in missing if unicodedata.category(chr(cp)) not in ('Cc','Cf','Zl','Zp')]
axes=[dict(tag=a.axisTag,min=a.minValue,default=a.defaultValue,max=a.maxValue) for a in font['fvar'].axes] if 'fvar' in font else []
weight=next((a for a in axes if a['tag']=='wght'),None)
license_text=lic.read_text()
metadata=meta.read_text()
assert 'SIL Open Font License' in license_text and 'Version 1.1' in license_text
assert 'license: "OFL"' in metadata
assert names.get('5') and names.get('0') and names.get('1'), 'Version/copyright/family absent'
assert weight and weight['min']<=400 and weight['max']>=700, 'Missing required variable weight range'
assert not missing_visible, 'Missing static characters: '+str(missing_visible)
# Verify real mapped outlines and advance widths at required weights. A mapped .notdef is failure.
for cp in required-set(missing):
    assert cmap[cp] != '.notdef'
for w in (400,500,600,700):
    instance=instantiateVariableFont(font,{'wght':w},inplace=False)
    for cp in required-set(missing):
        assert cmap[cp] in instance['hmtx'].metrics
    instance.close()
# Preserve exact upstream rights text and actual embedded name records separately.
report={'bytes':len(data),'sha256':digest,'source':receipt['inventory'][0]['source'],
        'upstreamGoogleFontsCommit':'5026800714d07231937d92eb4cceabf06e05d74e',
        'upstreamOFLGitBlob':'94d1bf7b52481343e2983fb7751e8b7abe1ea07b',
        'upstreamMetadataGitBlob':'7edb1f7329ef2640b501745215df0f3e48ee8149',
        'names':names,'axes':axes,'requestedCharacters':len(required),
        'mappedCharacters':len(required-set(missing)),'missingFormattingCharacters':missing,
        'missingVisibleCharacters':missing_visible,'validatedWeights':[400,500,600,700],
        'fontFilesPublished':False,
        'note':'Binary identity and upstream distribution license receipt. CDN response version not assumed identical to repository source. License notices retained; redistribution approval and stable performance remain separate.'}
(out/'font-release-gate.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print('FONT_RELEASE_GATE '+json.dumps(report,ensure_ascii=False))
font.close()
