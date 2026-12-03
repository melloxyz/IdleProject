"""Generate original, illustrative catalog covers (not official game art).
Maintainer-only tool; Python 3 + Pillow. No network, game files, logos or game assets.
Run from the repository root to regenerate the four local WebP files and hashes.
"""
from pathlib import Path
import hashlib
import json
import random
from PIL import Image, ImageDraw, ImageColor

W, H = 320, 180
ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "catalog" / "assets"
def rgb(value):
    return ImageColor.getrgb(value) if isinstance(value, str) else value

def mix(a, b, t):
    return tuple(round(x + (y-x)*t) for x,y in zip(rgb(a),rgb(b)))

def sky(top, bottom):
    image=Image.new("RGB",(W,H))
    d=ImageDraw.Draw(image)
    for y in range(H):
        d.line((0,y,W,y),fill=mix(top,bottom,y/H))
    return image,d

def poly(d, points, color):
    d.polygon(points, fill=color)

def rect(d, x,y,w,h,color):
    d.rectangle((int(x),int(y),int(x+w-1),int(y+h-1)),fill=color)

def hill(d,rng,base,amplitude,color,step=14):
    points=[(x,base-int(rng.random()*amplitude)) for x in range(-step,W+step*2,step)]
    poly(d,points+[(W,H),(0,H)],color)

def stars(d,rng,n,color,ymax=68):
    for _ in range(n):
        x,y=rng.randrange(W),rng.randrange(5,ymax)
        rect(d,x,y,1,1,color)
        if rng.random()<.12:
            rect(d,x-1,y,3,1,color);rect(d,x,y-1,1,3,color)

def sun(d,x,y,r,col):
    d.ellipse((x-r,y-r,x+r,y+r),fill=col)

def cloud(d,x,y,c):
    for dx,dy,w,h in [(0,3,26,3),(5,0,13,4),(13,-3,10,6),(22,2,10,3)]:
        rect(d,x+dx,y+dy,w,h,c)

def tree(d,x,y,s,colors):
    # Distinct stepped pine silhouettes and lit branches.
    trunk, shade, light=colors
    rect(d,x-1,y-s//3,3,s//3+1,trunk)
    for i in range(3):
        top=y-s+i*s//6
        half=max(3,int(s*(.18+i*.075)))
        poly(d,[(x,top),(x-half,top+s//3),(x+half,top+s//3)],shade)
        poly(d,[(x,top),(x-half,top+s//3),(x-1,top+s//3)],light)

def tuft(d,x,y,c):
    d.line((x-2,y-2,x,y,x+2,y-3),fill=c)
    rect(d,x,y-3,1,4,c)

def ground_texture(d,rng,top,colors,n=140):
    for _ in range(n):
        x,y=rng.randrange(W),rng.randrange(top,H)
        rect(d,x,y,rng.randrange(1,5),1,rng.choice(colors))
        if rng.random()<.18:tuft(d,x,y,rng.choice(colors))

def creature(d,x,y,scale,body,shadow,light,ear,kind):
    # Small original fantasy companion silhouettes, unrelated to existing character art.
    def R(a,b,w,h,c):rect(d,x+a*scale,y+b*scale,w*scale,h*scale,c)
    def P(pts,c):poly(d,[(x+a*scale,y+b*scale) for a,b in pts],c)
    P([(-2,12),(19,12),(23,15),(-5,15)],shadow)
    if kind=="moss":
        P([(0,7),(3,2),(9,2),(11,-5),(14,-7),(14,0),(17,-3),(20,-3),(17,4),(20,7),(20,12),(17,14),(3,14),(0,11)],shadow)
        P([(2,7),(5,3),(10,3),(12,-4),(14,-5),(14,3),(17,-2),(18,-2),(16,5),(18,8),(18,12),(15,13),(4,13),(2,10)],body)
        P([(4,5),(8,3),(11,4),(10,7),(5,8)],light)
        R(12,6,2,2,ear);R(16,6,2,2,ear);R(13,10,3,1,shadow)
    elif kind=="fox":
        P([(1,8),(0,3),(3,0),(3,-6),(6,-7),(10,-2),(14,-7),(17,-6),(17,0),(21,4),(21,11),(17,14),(4,14),(0,12)],shadow)
        P([(2,7),(3,3),(5,2),(5,-5),(9,0),(11,0),(15,-5),(15,2),(19,5),(19,10),(16,12),(5,12),(2,10)],body)
        P([(4,7),(8,5),(11,8),(15,5),(18,7),(15,11),(7,11)],light)
        R(7,4,2,2,ear);R(14,4,2,2,ear);R(10,8,2,1,shadow)
        P([(19,9),(23,3),(26,2),(25,8),(21,12)],body)
    else:
        P([(0,10),(4,3),(8,0),(9,-5),(12,-8),(15,-5),(16,0),(21,3),(24,10),(20,15),(4,15)],shadow)
        P([(2,10),(6,4),(10,1),(11,-5),(12,-6),(14,-4),(14,1),(19,5),(22,10),(19,13),(5,13)],body)
        P([(11,-4),(12,-6),(14,-4),(14,1),(12,3),(10,1)],light)
        R(7,6,2,2,ear);R(16,6,2,2,ear);R(10,11,5,1,shadow)

def explorer(d,x,y,s,coat,hood,skin,outline):
    def R(a,b,w,h,c):rect(d,x+a*s,y+b*s,w*s,h*s,c)
    def P(pts,c):poly(d,[(x+a*s,y+b*s) for a,b in pts],c)
    P([(-6,20),(13,20),(17,23),(-9,23)],outline)
    R(1,15,4,7,outline);R(7,15,4,7,outline);R(0,21,5,2,hood);R(7,21,6,2,hood)
    P([(-3,7),(5,5),(12,7),(14,15),(10,18),(1,18),(-4,15)],outline)
    P([(-1,8),(5,7),(11,8),(11,16),(0,16)],coat)
    R(3,13,6,2,hood);R(4,13,2,2,skin)
    P([(-1,0),(2,-4),(8,-4),(11,0),(11,7),(-1,7)],outline)
    P([(0,0),(3,-2),(8,-2),(10,1),(10,5),(0,5)],hood)
    R(2,2,6,4,skin);R(7,3,1,1,outline)
    R(-5,8,3,8,coat);R(12,9,3,6,coat)

def crystal(d,x,y,s,body,bright,dark):
    poly(d,[(x,y-s),(x+s//3,y-s//2),(x+s//4,y),(x-s//4,y),(x-s//3,y-s//2)],dark)
    poly(d,[(x,y-s),(x,y),(x+s//4,y),(x+s//3,y-s//2)],body)
    poly(d,[(x,y-s),(x-s//3,y-s//2),(x-s//4,y),(x,y)],bright)

def finish(image):
    # Subtle vignette preserves the scene's central subject at small card sizes.
    px=image.load()
    for y in range(H):
        for x in range(W):
            edge=((x-W/2)/(W/2))**2+((y-H/2)/(H/2))**2
            factor=1-max(0,edge-.35)*.105
            px[x,y]=tuple(max(0,round(c*factor)) for c in px[x,y])
    return image.resize((640,360),Image.Resampling.NEAREST)

def pokeidle():
    rng=random.Random(819)
    im,d=sky("#10293e","#73a8a4")
    stars(d,rng,48,"#9fc3c4",57)
    sun(d,232,48,24,"#e3d4aa")
    for x,y in [(12,38),(78,55),(256,23)]:cloud(d,x,y,"#84a6ac")
    hill(d,rng,101,35,"#385967");hill(d,rng,117,28,"#284c57")
    for x in range(-5,335,14):tree(d,x,123,rng.randrange(25,47),("#223b43","#234b4f","#315c5e"))
    poly(d,[(0,117),(72,124),(135,114),(197,122),(267,111),(320,120),(320,H),(0,H)],"#2b575a")
    poly(d,[(155,119),(167,119),(184,133),(163,147),(184,H),(92,H),(132,151),(151,134)],"#a1ab90")
    poly(d,[(155,119),(162,119),(166,135),(149,151),(157,H),(92,H),(132,151),(151,134)],"#748c83")
    ground_texture(d,rng,124,["#417a71","#3b6965","#6e9480","#285052"],165)
    for x,y,s in [(16,169,57),(52,157,39),(304,173,66),(269,154,36)]:tree(d,x,y,s,("#233e43","#173b43","#32656a"))
    explorer(d,116,112,2,"#3b7189","#253849","#e9bf8e","#152c3a")
    creature(d,185,135,2,"#e6ad69","#263d49","#ffe1aa","#1a3544","fox")
    for x,y in [(72,144),(221,155),(81,166),(252,131)]:rect(d,x,y,3,2,"#e4ca8b")
    return finish(im)

def idleworld():
    rng=random.Random(921)
    im,d=sky("#31566a","#a7d5bb")
    sun(d,62,32,19,"#f9e7b2")
    for x,y in [(105,29),(209,42),(14,55),(271,17)]:cloud(d,x,y,"#d3e7d7")
    hill(d,rng,90,23,"#75978a");hill(d,rng,105,30,"#477b70")
    poly(d,[(0,96),(56,83),(119,101),(175,87),(236,103),(320,92),(320,H),(0,H)],"#588f72")
    poly(d,[(0,112),(51,98),(95,112),(75,134),(111,150),(90,H),(0,H)],"#448f9b")
    poly(d,[(0,120),(55,107),(86,116),(65,134),(98,153),(78,H),(0,H)],"#58b5bc")
    for _ in range(65):
        x,y=rng.randrange(0,65),rng.randrange(121,177);rect(d,x,y,rng.randrange(2,9),1,"#a5d7d1")
    poly(d,[(98,180),(120,143),(160,124),(201,115),(246,102),(258,107),(222,125),(193,148),(176,180)],"#cbb990")
    ground_texture(d,rng,122,["#77ad76","#3c795a","#96c184","#cfce90"],105)
    for x,y,s in [(109,113,34),(137,105,32),(214,108,31),(292,111,38),(306,169,57),(10,179,49)]:tree(d,x,y,s,("#635948","#38735a","#75a975"))
    # Small hilltop settlement.
    for x,y in [(232,90),(256,96)]:
        rect(d,x,y,15,12,"#e2d5ab");poly(d,[(x-3,y),(x+7,y-9),(x+18,y)],"#a35c46");rect(d,x+6,y+5,4,7,"#625648")
    explorer(d,167,115,2,"#a67749","#466847","#f3ca96","#27483e")
    creature(d,218,138,2,"#8bb66f","#254d43","#d7e7a0","#203d35","moss")
    return finish(im)

def legacy():
    rng=random.Random(401)
    im,d=sky("#211d3d","#8675a2")
    stars(d,rng,75,"#c7bbd8",94)
    sun(d,261,43,23,"#ccc5ee")
    hill(d,rng,105,32,"#514769");hill(d,rng,125,28,"#39344d")
    poly(d,[(0,124),(55,111),(112,124),(168,111),(240,122),(320,106),(320,H),(0,H)],"#3a3d56")
    poly(d,[(60,H),(115,135),(160,118),(198,135),(262,H)],"#655d80")
    # Ruined stone arch, carved blocks, fractured pillars.
    for x,y in [(85,48),(220,55)]:
        rect(d,x,y,16,84,"#242a43");rect(d,x+2,y+2,11,82,"#626383")
        for k in range(y+8,y+83,11):rect(d,x+1,k,14,2,"#3d405c")
        rect(d,x-4,y+77,24,7,"#454861")
    poly(d,[(84,52),(97,34),(119,20),(146,16),(172,19),(197,34),(236,59),(221,64),(191,43),(167,32),(143,30),(122,34),(103,54)],"#50546f")
    poly(d,[(102,51),(119,32),(144,26),(169,29),(190,43),(217,61),(210,67),(186,48),(168,36),(145,32),(123,39),(111,55)],"#8584a1")
    for x,y,s in [(38,151,30),(65,145,20),(256,152,34),(281,160,22),(155,110,22)]:
        crystal(d,x,y,s,"#967fc2","#c0addf","#504573")
    ground_texture(d,rng,138,["#6a6684","#555572","#837894","#b09abd"],100)
    explorer(d,113,111,2,"#765b96","#45476a","#dfbfa0","#272941")
    creature(d,179,136,2,"#a08bd0","#30334d","#e3d3ff","#282941","crystal")
    for _ in range(26):
        x,y=rng.randrange(60,260),rng.randrange(86,152);rect(d,x,y,1,1,"#d2bde9")
    return finish(im)

def baiak():
    rng=random.Random(100)
    im,d=sky("#201d2b","#ac7952")
    sun(d,235,49,28,"#f0bc7a")
    for x,y in [(8,35),(92,49),(268,22)]:cloud(d,x,y,"#b09180")
    hill(d,rng,104,32,"#71575b");hill(d,rng,119,28,"#4e4149")
    # Original citadel silhouette with battlements and warm windows.
    for x,y,width,height in [(24,66,27,63),(58,83,41,46),(101,55,31,74),(138,78,45,51),(186,44,36,85),(225,74,32,55),(262,61,29,68)]:
        rect(d,x,y,width,height,"#342e38");rect(d,x,y,4,height,"#665052")
        for k in range(x,x+width-3,8):rect(d,k,y-6,5,7,"#342e38")
        for k in range(y+12,y+height-7,18):
            rect(d,x+width//2-1,k,4,8,"#d6a362")
    poly(d,[(0,123),(55,112),(108,121),(161,113),(225,118),(320,110),(320,H),(0,H)],"#473a3b")
    poly(d,[(97,H),(127,146),(152,123),(175,123),(200,146),(241,H)],"#9b7960")
    ground_texture(d,rng,133,["#805f4f","#604d45","#ab8667","#352c35"],150)
    # Original adventurer in steel armor, shield and sword.
    explorer(d,141,111,2,"#9797a0","#606775","#dfb38a","#292c37")
    poly(d,[(124,131),(135,126),(144,131),(143,147),(134,155),(125,148)],"#302d34")
    poly(d,[(126,133),(135,129),(142,133),(140,146),(134,151),(128,146)],"#b4804b")
    rect(d,133,133,3,13,"#e2be84")
    poly(d,[(166,141),(169,143),(191,117),(188,113)],"#dadee2")
    poly(d,[(165,139),(170,143),(164,148),(161,144)],"#d1a264")
    for x,y in [(55,140),(259,142)]:
        rect(d,x,y,3,21,"#26252e");poly(d,[(x-4,y+3),(x+1,y-9),(x+6,y+3)],"#e39c58");rect(d,x,y-2,3,5,"#f7d18f")
    return finish(im)

def main():
    catalog_path=ROOT/"catalog"/"games.json"
    catalog=json.loads(catalog_path.read_text(encoding="utf-8"))
    designs={"pokeidle-io":pokeidle,"poke-idle-world":idleworld,"poke-legacy-online":legacy,"baiak-idle":baiak}
    changed=False
    for entry in catalog["entries"]:
        ident=entry["id"]
        if ident not in designs:continue
        target=ASSETS/(ident+".webp")
        designs[ident]().save(target,"WEBP",quality=87,method=6)
        data=target.read_bytes()
        if len(data)>=100*1024:raise ValueError(f"Cover over budget: {ident}")
        image={"kind":"asset","path":"catalog/assets/"+target.name,"sha256":hashlib.sha256(data).hexdigest()}
        if entry.get("image") != image:
            entry["image"]=image
            changed=True
        print(f"{target.name}: {len(data)} bytes")
    # Monotonic revision; do not silently overwrite existing same-revision inventory.
    if changed:
        catalog["revision"]+=1
        catalog_path.write_text(json.dumps(catalog,ensure_ascii=False,indent=2)+"\n",encoding="utf-8",newline="\n")
if __name__=="__main__":
    main()
