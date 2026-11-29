"""Generate and verify small delivery copies of the existing brand artwork."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
from PIL import Image, ImageOps, ImageChops

ROOT = Path("images")
OUT = ROOT / "web"
REPORT = Path("brand-delivery-report.json")
SPECS = [
    ("logo-gold-full.png", "brand-logo-320.webp", 320, "WEBP"),
    ("apple-touch-icon.png", "brand-symbol-192.webp", 192, "WEBP"),
    ("apple-touch-icon.png", "brand-favicon-64.png", 64, "PNG"),
]

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--generate", action="store_true")
    parser.add_argument("--emit-base64", action="store_true")
    args = parser.parse_args()
    assert not args.emit_base64 or args.generate
    OUT.mkdir(exist_ok=True)
    rows = []
    for source, output, width, fmt in SPECS:
        src, dst = ROOT / source, OUT / output
        digest = sha(src)
        with Image.open(src) as raw:
            im = ImageOps.exif_transpose(raw).convert("RGBA")
        assert im.width >= width
        target = im.resize((width, round(im.height * width / im.width)), Image.Resampling.LANCZOS)
        if args.generate:
            assert not dst.exists(), dst
            if fmt == "WEBP":
                target.save(dst, fmt, lossless=True, method=6, exact=True)
            else:
                target.save(dst, fmt, optimize=True)
        with Image.open(dst) as raw:
            assert raw.format == fmt and raw.size == target.size, dst
            actual = raw.convert("RGBA")
        # Compare alpha and visible pixels, ignoring RGB hidden behind fully transparent pixels.
        assert actual.getchannel("A").tobytes() == target.getchannel("A").tobytes(), dst
        for background in ((16, 21, 16, 255), (241, 237, 226, 255)):
            a = Image.alpha_composite(Image.new("RGBA", target.size, background), target)
            b = Image.alpha_composite(Image.new("RGBA", target.size, background), actual)
            assert a.tobytes() == b.tobytes(), dst
        assert sha(src) == digest
        assert dst.stat().st_size < src.stat().st_size * .5, dst
        rows.append({"source": str(src), "source_sha256": digest, "source_bytes": src.stat().st_size, "source_size": list(im.size), "output": str(dst), "sha256": sha(dst), "bytes": dst.stat().st_size, "size": list(target.size), "format": fmt, "visible_pixel_comparison": "exact"})
        if args.emit_base64:
            encoded = base64.b64encode(dst.read_bytes()).decode("ascii")
            for offset in range(0, len(encoded), 2048):
                print(f"BRAND_B64 {output} {offset} {encoded[offset:offset+2048]}")
    receipt = json.dumps(rows, indent=2) + "\n"
    if args.generate:
        assert not REPORT.exists()
        REPORT.write_text(receipt)
    else:
        assert json.loads(REPORT.read_text()) == rows, "Brand delivery receipt mismatch"
    print("BRAND_REPORT " + json.dumps(rows, separators=(",", ":")))
    print("Brand delivery assets verified: 3/3")

if __name__ == "__main__":
    main()
