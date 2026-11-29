"""Produce a mobile-only derivative retaining the existing 57% cover focal point."""
import argparse
import base64
import hashlib
import io
import json
import math
from pathlib import Path
from PIL import Image, ImageChops, ImageStat

SOURCE = Path("images/web/hero2-1280.webp")
OUTPUT = Path("images/web/hero2-mobile.webp")
REPORT = Path("hero-delivery-report.json")
FOCUS = 0.57
MIN_PSNR = 36
MAX_FRACTION = 0.80

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def psnr(a,b):
    mse = sum(x*x for x in ImageStat.Stat(ImageChops.difference(a,b)).rms)/3
    return 100.0 if mse == 0 else 10*math.log10(255**2/mse)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--generate", action="store_true")
    p.add_argument("--emit-base64", action="store_true")
    args=p.parse_args()
    with Image.open(SOURCE) as im:
        original=im.convert("RGB")
    assert original.size == (1280,853), original.size
    digest=sha(SOURCE)
    # All <=600px screens have hero min-height 690px. A 768/853 crop
    # remains wider than any of these viewport aspect ratios, including
    # the 1.02 uniform transform. Retaining 57% on both images gives
    # the same cover window, to within the integer crop rounding.
    width=768
    left=round((original.width-width)*FOCUS)
    box=(left,0,left+width,original.height)
    reference=original.crop(box)
    if args.generate:
        assert not OUTPUT.exists() and not REPORT.exists()
        candidates=[]
        for quality in (82,85,88,90,92,94,96,98):
            buf=io.BytesIO()
            reference.save(buf,"WEBP",quality=quality,method=6)
            data=buf.getvalue()
            with Image.open(io.BytesIO(data)) as dec:
                score=psnr(reference,dec.convert("RGB"))
            if score>=MIN_PSNR and len(data)<=SOURCE.stat().st_size*MAX_FRACTION:
                candidates.append((len(data),quality,data))
        assert candidates, "No quality-qualified smaller delivery image"
        _,quality,data=min(candidates,key=lambda x:x[0])
        OUTPUT.write_bytes(data)
    else:
        quality=json.loads(REPORT.read_text())["quality"]
    with Image.open(OUTPUT) as im:
        assert im.format=="WEBP" and im.size==reference.size
        actual=im.convert("RGB")
    score=psnr(reference,actual)
    assert score>=MIN_PSNR and OUTPUT.stat().st_size<=SOURCE.stat().st_size*MAX_FRACTION
    assert sha(SOURCE)==digest
    # Verify actual cover windows for the full mobile width interval.
    for viewport_width in range(320,601):
        for height in (690,757,850):
            visible_width=viewport_width*original.height/height
            assert visible_width<=width
            prior_left=(original.width-visible_width)*FOCUS
            candidate_left=left+(width-visible_width)*FOCUS
            assert abs(prior_left-candidate_left)<=0.5
    row={"source":str(SOURCE),"source_sha256":digest,"source_bytes":SOURCE.stat().st_size,"source_size":list(original.size),"output":str(OUTPUT),"output_sha256":sha(OUTPUT),"bytes":OUTPUT.stat().st_size,"size":list(actual.size),"crop":list(box),"focus":FOCUS,"quality":quality,"psnr_db":round(score,3),"cover_geometry":"same focal window within 0.5 source pixels"}
    if args.generate:
        REPORT.write_text(json.dumps(row,indent=2)+"\n")
    else:
        assert row==json.loads(REPORT.read_text()), "hero receipt mismatch"
    if args.emit_base64:
        assert args.generate
        encoded=base64.b64encode(OUTPUT.read_bytes()).decode("ascii")
        for offset in range(0,len(encoded),2048):
            print(f"HERO_B64 {offset} {encoded[offset:offset+2048]}")
    print("HERO_REPORT "+json.dumps(row,separators=(",",":")))

if __name__=="__main__":
    main()
