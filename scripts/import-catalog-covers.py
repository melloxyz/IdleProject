"""Import maintainer-reviewed game covers from local raster files.
Run: python scripts/import-catalog-covers.py PATH_TO_SOURCE_DIR
The source directory contains <game-id>.source files downloaded from the URLs
recorded in catalog/cover-sources.json. No network or runtime dependencies.
"""
import hashlib
import io
import json
import sys
from pathlib import Path
from PIL import Image, ImageOps, ImageFilter, ImageEnhance

ROOT=Path(__file__).resolve().parents[1]
SIZE=(640,360)
MAX_SOURCE=8*1024*1024
MAX_OUTPUT=100*1024
Image.MAX_IMAGE_PIXELS=16_000_000

def convert(source):
    if source.stat().st_size>MAX_SOURCE: raise ValueError("Source exceeds byte limit")
    with Image.open(source) as im:
        if im.format not in ("PNG","JPEG","WEBP") or im.width*im.height>16_000_000 or getattr(im,"n_frames",1)!=1:
            raise ValueError("Expected single bounded PNG/JPEG/WebP")
        im=ImageOps.exif_transpose(im).convert("RGBA")
    # Preserve the full supplied banner or logo, with a subtle dark backdrop.
    base=Image.new("RGBA",im.size,(20,24,33,255))
    base.alpha_composite(im)
    background=ImageOps.fit(base.convert("RGB"),SIZE,Image.Resampling.LANCZOS)
    background=ImageEnhance.Brightness(background.filter(ImageFilter.GaussianBlur(22))).enhance(.45).convert("RGBA")
    fit=ImageOps.contain(im,SIZE,Image.Resampling.LANCZOS)
    background.alpha_composite(fit,((SIZE[0]-fit.width)//2,(SIZE[1]-fit.height)//2))
    for quality in (86,78,70,62,54,46):
        stream=io.BytesIO()
        background.convert("RGB").save(stream,"WEBP",quality=quality,method=6)
        if stream.tell()<MAX_OUTPUT: return stream.getvalue()
    raise ValueError("Cover exceeds optimized byte limit")

def main():
    if len(sys.argv)!=2: raise SystemExit(__doc__)
    directory=Path(sys.argv[1])
    path=ROOT/"catalog"/"games.json"
    catalog=json.loads(path.read_text(encoding="utf-8"))
    sources=json.loads((ROOT/"catalog"/"cover-sources.json").read_text(encoding="utf-8"))
    changed=False
    for entry in catalog["entries"]:
        key=entry["id"]
        if key not in sources: continue
        source=directory/(key+".source")
        if not source.is_file(): continue
        data=convert(source)
        target=ROOT/"catalog"/"assets"/(key+".webp")
        metadata={"kind":"asset","path":"catalog/assets/"+target.name,"sha256":hashlib.sha256(data).hexdigest()}
        if entry.get("image")!=metadata or not target.is_file() or target.read_bytes()!=data:
            target.write_bytes(data)
            entry["image"]=metadata
            changed=True
        print(f"{key}: {len(data)} bytes")
    if changed:
        catalog["revision"]+=1
        path.write_text(json.dumps(catalog,ensure_ascii=False,indent=2)+"\n",encoding="utf-8",newline="\n")
    else:
        print("No changes")
if __name__=="__main__":
    main()
