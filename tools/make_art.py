"""Draws the site's season scenes and cosmetics. Run from the repo root: python3 tools/make_art.py"""
import math, random, json
from PIL import Image, ImageDraw, ImageFilter

W, H, S = 1600, 1000, 2  # S = supersampling

def rgb(h): return tuple(int(h[i:i+2], 16) for i in (1, 3, 5))

class Scene:
    def __init__(self, top, bottom, w=W, h=H, seed=1):
        self.w, self.h, self.r = w, h, random.Random(seed)
        col = Image.new("RGB", (1, 256))
        a, b = rgb(top), rgb(bottom)
        for y in range(256):
            col.putpixel((0, y), tuple(round(a[i] + (b[i]-a[i]) * y/255) for i in range(3)))
        self.im = col.resize((w*S, h*S)).convert("RGBA")

    def layer(self, fn, blur=0):
        l = Image.new("RGBA", self.im.size, (0, 0, 0, 0))
        fn(ImageDraw.Draw(l))
        if blur: l = l.filter(ImageFilter.GaussianBlur(blur*S))
        self.im = Image.alpha_composite(self.im, l)

    def disc(self, x, y, r, color, alpha=255, blur=0):
        self.layer(lambda d: d.ellipse([(x-r)*S, (y-r)*S, (x+r)*S, (y+r)*S], fill=rgb(color)+(alpha,)), blur)

    def poly(self, pts, color, alpha=255, blur=0):
        self.layer(lambda d: d.polygon([(x*S, y*S) for x, y in pts], fill=rgb(color)+(alpha,)), blur)

    def stars(self, n, maxy=1.0):
        def f(d):
            for _ in range(n):
                x, y = self.r.random()*self.w*S, self.r.random()*self.h*maxy*S
                s = self.r.choice([1, 1, 1, 2, 2, 3])
                d.ellipse([x, y, x+s, y+s], fill=(230, 236, 255, self.r.randint(70, 220)))
        self.layer(f)

    def ridge(self, base, amp, step, color, snow=None, jag=True):
        pts = [(x, base - self.r.random()*amp) for x in range(-step, self.w+2*step, step)]
        self.poly(pts + [(self.w+step, self.h), (-step, self.h)], color)
        if snow:
            for i in range(1, len(pts)-1):
                (px, py), (x, y), (nx, ny) = pts[i-1], pts[i], pts[i+1]
                if y < py and y < ny:
                    l = (x + (px-x)*.38, y + (py-y)*.38); rr = (x + (nx-x)*.38, y + (ny-y)*.38)
                    mid = [(x + (rr[0]-x)*.45, l[1]-6), (x, rr[1]+10), (x + (l[0]-x)*.5, rr[1]-8)]
                    self.poly([(x, y), rr] + mid + [l], snow)

    def hills(self, base, amp, color, waves=2.0, phase=0.0):
        pts = [(x, base + amp*math.sin(x/self.w*math.pi*waves + phase)) for x in range(0, self.w+21, 20)]
        self.poly(pts + [(self.w, self.h), (0, self.h)], color)

    def pine(self, x, y, h, color):
        for i in range(3):
            top = y - h + i*h*.22; half = h*(.16 + i*.07)
            self.poly([(x, top), (x+half, top+h*.45), (x-half, top+h*.45)], color)
        self.poly([(x-h*.03, y-h*.12), (x+h*.03, y-h*.12), (x+h*.03, y), (x-h*.03, y)], color)

    def forest(self, base, color, size, gap, edge_only=False):
        x = -20
        while x < self.w+20:
            if not edge_only or x < self.w*.22 or x > self.w*.78:
                self.pine(x, base + self.r.random()*14, size*(.7 + self.r.random()*.6), color)
            x += gap*(.6 + self.r.random()*.8)

    def save(self, path, size=None, q=80):
        self.im.convert("RGB").resize(size or (self.w, self.h), Image.LANCZOS).save(path, "WEBP", quality=q, method=6)

def space(w=W, h=H, seed=3):
    s = Scene("#05070f", "#0c1024", w, h, seed)
    for x, y, r, c in [(.75, .25, .22, "#2b2a72"), (.62, .4, .16, "#14466b"), (.15, .8, .25, "#2a1a55")]:
        s.disc(w*x, h*y, w*r*.6, c, 110, blur=w*.06)
    s.stars(int(w*h/1800))
    px, py, pr = w*.84, h*.74, h*.17
    s.disc(px, py, pr, "#3d4f8f"); s.disc(px-pr*.18, py-pr*.18, pr*.78, "#4b63ad", 190, blur=pr*.12)
    s.layer(lambda d: [d.arc([(px-pr*1.7)*S, (py-pr*.45)*S, (px+pr*1.7)*S, (py+pr*.45)*S], -20, 200, fill=(170, 190, 255, a), width=int(wd*S)) for wd, a in [(pr*.07, 170)]])
    s.disc(w*.12, h*.18, h*.035, "#c9d4f2"); s.disc(w*.12+h*.012, h*.17, h*.03, "#8d9ac4", 120)
    return s

def winter(w=W, h=H, seed=5):
    s = Scene("#0a1428", "#27466b", w, h, seed)
    s.stars(int(w*h/6000), .55)
    s.disc(w*.9, h*.16, h*.04, "#dbe8ff", 45, blur=h*.025); s.disc(w*.9, h*.16, h*.026, "#c4d4f0")
    s.ridge(h*.74, h*.26, w//9, "#2f4f75", snow="#a9c3e4")
    s.ridge(h*.84, h*.18, w//11, "#1d3557", snow="#7f9fc8")
    s.hills(h*.86, h*.025, "#8fb0d6", 3, 1)
    s.forest(h*.88, "#12243d", h*.11, w*.03, True)
    s.hills(h*.93, h*.02, "#c3d8f0", 2, 3)
    return s

def spring(w=W, h=H, seed=7):
    s = Scene("#1b2a44", "#6b7fa3", w, h, seed)
    s.disc(w*.2, h*.3, h*.09, "#ffe3c2")
    s.hills(h*.72, h*.06, "#3f6b62", 2.5, 2); s.hills(h*.82, h*.05, "#2f5a4c", 3, 0); s.hills(h*.9, h*.03, "#1f4236", 2, 4)
    def branch(x, y, ang, ln, wd):
        x2, y2 = x + math.cos(ang)*ln, y + math.sin(ang)*ln
        s.layer(lambda d: d.line([(x*S, y*S), (x2*S, y2*S)], fill=(58, 36, 44, 255), width=max(1, int(wd*S))))
        if ln < h*.06:
            for _ in range(7):
                s.disc(x2+s.r.uniform(-ln, ln)*.6, y2+s.r.uniform(-ln, ln)*.6, h*s.r.uniform(.006, .014), s.r.choice(["#f6b8d2", "#ee93bb", "#ffd9e8"]))
            return
        for d in (-.55, .4): branch(x2, y2, ang+d+s.r.uniform(-.2, .2), ln*.72, wd*.65)
    branch(w*1.02, h*.05, math.radians(165), h*.19, h*.018)
    return s

def summer(w=W, h=H, seed=9):
    s = Scene("#14284d", "#e08a5b", w, h, seed)
    s.disc(w*.5, h*.7, h*.16, "#ffd58a", 90, blur=h*.05); s.disc(w*.5, h*.7, h*.11, "#ffe2a6")
    s.poly([(0, h*.7), (w, h*.7), (w, h), (0, h)], "#1c3b63")
    for i in range(70):
        y = h*.71 + s.r.random()*h*.2; half = s.r.uniform(.01, .05)*w
        x = w*.5 + s.r.uniform(-.13, .13)*w*(1 + (y-h*.7)/h*4)
        s.poly([(x-half, y), (x, y-2), (x+half, y), (x, y+2)], "#ffd08a", 150)
    s.hills(h*.95, h*.02, "#0e1c33", 3, 1)
    for bx, lean in [(.07, 1), (.93, -1)]:
        top = (w*bx + lean*h*.05, h*.55)
        s.poly([(w*bx-9, h*.97), (top[0]-4, top[1]), (top[0]+5, top[1]), (w*bx+11, h*.97)], "#0a1426")
        for a in (-170, -135, -95, -55, -15, 20):
            e = (top[0]+math.cos(math.radians(a))*h*.16, top[1]+math.sin(math.radians(a))*h*.1+h*.04)
            m = ((top[0]+e[0])/2, (top[1]+e[1])/2 - h*.05)
            s.poly([top, m, e, ((top[0]+e[0])/2, (top[1]+e[1])/2 - h*.01)], "#0a1426")
    return s

def autumn(w=W, h=H, seed=11):
    s = Scene("#22182a", "#9a5436", w, h, seed)
    s.disc(w*.74, h*.45, h*.1, "#f6c177")
    s.hills(h*.7, h*.07, "#6b3a32", 2.5, 1); s.forest(h*.8, "#4a2a2b", h*.12, w*.022)
    s.hills(h*.83, h*.04, "#3a2124", 3, 2); s.forest(h*.93, "#261619", h*.17, w*.035, True)
    s.hills(h*.93, h*.02, "#1c1013", 2, 0)
    for _ in range(int(w/18)):
        x, y, z = s.r.random()*w, h*.9 + s.r.random()*h*.1, h*.008
        s.poly([(x-z, y), (x, y-z*.6), (x+z, y), (x, y+z*.6)], s.r.choice(["#e0772f", "#c2451f", "#e8a63a"]))
    return s

SCENES = {"space": space, "winter": winter, "spring": spring, "summer": summer, "autumn": autumn}
for name, fn in SCENES.items():
    fn().save(f"assets/seasons/{name}.webp")
    fn(600, 200, 21).save(f"assets/cosmetics/banners/{name}.webp", q=82)

a = Scene("#06121f", "#0b2233", 600, 200, 4); a.stars(120)
for i, c in enumerate(["#2ee6a6", "#3ab7ff", "#8b6cff"]):
    a.poly([(x, 50+i*28 + 26*math.sin(x/90+i*1.7)) for x in range(-20, 641, 20)] + [(x, 110+i*24 + 20*math.sin(x/70+i)) for x in range(640, -21, -20)], c, 75, blur=9)
a.ridge(200, 60, 70, "#08131f"); a.save("assets/cosmetics/banners/aurora.webp", q=82)
i = Scene("#8fc4ea", "#d9efff", 600, 200, 8); i.ridge(190, 130, 60, "#5f97c4", snow="#f4fbff"); i.ridge(215, 80, 45, "#3f74a3", snow="#dff1ff"); i.save("assets/cosmetics/banners/glacier.webp", q=82)

def svg(path, box, body):
    open(path, "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}">{body}</svg>\n')

def ring(color, width=5, r=53): return f'<circle cx="68" cy="68" r="{r}" fill="none" stroke="{color}" stroke-width="{width}"/>'
def at(deg, r=53): return 68 + r*math.cos(math.radians(deg)), 68 + r*math.sin(math.radians(deg))
def star(x, y, r, color, n=4, inner=.35):
    pts = " ".join(f"{x+math.cos(math.pi*k/n-math.pi/2)*(r if k%2==0 else r*inner):.1f},{y+math.sin(math.pi*k/n-math.pi/2)*(r if k%2==0 else r*inner):.1f}" for k in range(2*n))
    return f'<polygon points="{pts}" fill="{color}"/>'
def dot(x, y, r, color): return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" fill="{color}"/>'
def leaf(x, y, rot, color, k=1.0): return f'<path transform="translate({x:.1f} {y:.1f}) rotate({rot}) scale({k})" d="M0-10C7-6 7 5 0 10C-7 5-7-6 0-10Z" fill="{color}"/><path transform="translate({x:.1f} {y:.1f}) rotate({rot}) scale({k})" d="M0-8V13" stroke="#0004" stroke-width="1" fill="none"/>'
def flower(x, y, r, petal, mid):
    return "".join(dot(x+math.cos(math.radians(a))*r*.8, y+math.sin(math.radians(a))*r*.8, r*.62, petal) for a in range(-90, 270, 72)) + dot(x, y, r*.45, mid)

frames = {}
# snow cap with icicles
drips = "".join(f'<path d="M{x-4} {y}Q{x} {y+ln*.6} {x} {y+ln}Q{x} {y+ln*.6} {x+4} {y}Z" fill="#cfeaff"/>' for x, y, ln in [(26, 39, 17), (38, 27, 11), (52, 21, 16), (84, 21, 12), (100, 28, 19), (111, 41, 10)])
frames["icicle"] = ("Icicles", ring("#9fd3f7") + drips + '<path d="M19 46C18 22 44 8 68 9C94 9 119 23 117 46C108 40 106 30 96 30C88 30 86 20 74 22C62 24 58 17 48 23C40 28 34 26 30 34C28 40 24 43 19 46Z" fill="#f4fbff"/>')
frames["orbit"] = ("Orbit", ring("#6d7cc9", 3) + '<ellipse cx="68" cy="68" rx="65" ry="22" transform="rotate(-24 68 68)" fill="none" stroke="#aab8ff" stroke-width="2" stroke-dasharray="150 75" stroke-dashoffset="-20"/>' + dot(123, 36, 9, "#f2a65a") + dot(120, 33, 3, "#ffd29a") + dot(14, 101, 5, "#c9d4f2") + star(20, 24, 7, "#fff") + star(112, 116, 5, "#fff"))
frames["stars"] = ("Starlight", ring("#2a3466") + "".join(star(*at(a, 55), r, c) for a, r, c in [(-90, 11, "#ffe58a"), (-40, 6, "#fff"), (5, 8, "#bcd0ff"), (60, 5, "#fff"), (125, 10, "#ffe58a"), (180, 6, "#bcd0ff"), (-145, 8, "#fff")]))
frames["holly"] = ("Holly", ring("#1f7a47", 6) + "".join(leaf(*at(a), a+t, c, 1.1) for a in (110, 135, 160) for t, c in [(30, "#2f9e5b"), (150, "#227c46")]) + "".join(dot(x, y, 5.5, "#d63b3b") + dot(x-1.6, y-1.6, 1.4, "#ffd0d0") for x, y in [(26, 101), (36, 104), (31, 111)]) + "".join(dot(*at(a), 2.6, "#f4fbff") for a in range(-100, 90, 24)))
frames["blossom"] = ("Blossom", ring("#7b4a5e", 4) + "".join(leaf(*at(a), a+40, "#5aa86b", .8) for a in (-60, -15, 150, 195)) + "".join(flower(*at(a), r, c, "#ffd76a") for a, r, c in [(-38, 11, "#ffc2da"), (-68, 7, "#ee93bb"), (-10, 6, "#ffd9e8"), (145, 10, "#ffc2da"), (172, 7, "#ee93bb")]))
frames["sun"] = ("Sunburst", "".join(f'<path d="M{at(a-6,56)[0]:.1f} {at(a-6,56)[1]:.1f}L{at(a,67)[0]:.1f} {at(a,67)[1]:.1f}L{at(a+6,56)[0]:.1f} {at(a+6,56)[1]:.1f}Z" fill="#ffc44d"/>' for a in range(0, 360, 30)) + ring("#ff9f3d", 6))
frames["leaves"] = ("Autumn", ring("#7a4228", 4) + "".join(leaf(*at(a), a+t, c, k) for a, t, c, k in [(25, 20, "#e0772f", 1.2), (48, -30, "#c2451f", 1), (70, 40, "#e8a63a", 1.3), (95, -10, "#c2451f", 1.1), (118, 35, "#e0772f", .9), (-150, 20, "#e8a63a", 1), (-125, -35, "#e0772f", 1.2), (-100, 15, "#c2451f", .8)]))
frames["aurora"] = ("Northern", ring("#123a4a", 8) + "".join(f'<circle cx="68" cy="68" r="{r}" fill="none" stroke="{c}" stroke-width="3" stroke-linecap="round" stroke-dasharray="{d}" transform="rotate({t} 68 68)"/>' for r, c, d, t in [(56, "#2ee6a6", "90 260", -160), (53, "#3ab7ff", "110 230", 30), (50.5, "#8b6cff", "70 250", 140)]))

flake = "".join(f'<g transform="rotate({a} 12 12)" stroke="#aee0ff" stroke-width="1.8" stroke-linecap="round" fill="none"><path d="M12 12V2M12 6l-3-3M12 6l3-3"/></g>' for a in range(0, 360, 60))
badges = {
    "snowflake": ("Snowflake", flake),
    "planet": ("Planet", '<circle cx="12" cy="12" r="6.5" fill="#f2a65a"/><ellipse cx="12" cy="12" rx="11" ry="3.6" transform="rotate(-20 12 12)" fill="none" stroke="#ffd9a8" stroke-width="1.6"/>'),
    "rocket": ("Rocket", '<g transform="rotate(45 12 12)"><path d="M12 1C16 5 17 10 16 16H8C7 10 8 5 12 1Z" fill="#e9eefc"/><circle cx="12" cy="9" r="2.4" fill="#4b7bec"/><path d="M8 12L4 18L8 17ZM16 12L20 18L16 17Z" fill="#e5484d"/><path d="M9.5 17H14.5L12 23Z" fill="#ffb020"/></g>'),
    "moon": ("Moon", '<path d="M15 2A10.5 10.5 0 1 0 22 18A9 9 0 0 1 15 2Z" fill="#ffe58a"/>'),
    "crystal": ("Ice crystal", '<path d="M12 1L20 9L12 23L4 9Z" fill="#7cc8f5"/><path d="M12 1L16 9L12 23L8 9Z" fill="#bfe8ff"/><path d="M4 9H20" stroke="#fff" stroke-width="1"/>'),
    "tree": ("Pine tree", '<path d="M12 1L18 9H15L20 16H4L9 9H6Z" fill="#2f9e5b"/><rect x="10.5" y="16" width="3" height="6" fill="#8a5a3b"/><circle cx="12" cy="3" r="1.6" fill="#ffd54a"/>'),
    "blossom": ("Blossom", '<g transform="translate(12 12)">' + "".join(f'<ellipse cx="0" cy="-6" rx="4.2" ry="5.5" fill="#f6a8c9" transform="rotate({a})"/>' for a in range(0, 360, 72)) + '<circle r="3" fill="#ffd76a"/></g>'),
    "sun": ("Sun", '<circle cx="12" cy="12" r="5.5" fill="#ffc44d"/>' + "".join(f'<path d="M12 1V4" stroke="#ffc44d" stroke-width="2" stroke-linecap="round" transform="rotate({a} 12 12)"/>' for a in range(0, 360, 45))),
    "leaf": ("Maple", '<path d="M12 1L14.5 7L19 5L17.5 11L22 13L16 16L17 19L12.8 18V23H11.2V18L7 19L8 16L2 13L6.500 11L5 5L9.500 7Z" fill="#e0772f"/>'),
}
for key, (_, body) in frames.items(): svg(f"assets/cosmetics/frames/{key}.svg", "0 0 136 136", body)
for key, (_, body) in badges.items(): svg(f"assets/cosmetics/badges/{key}.svg", "0 0 24 24", body)
banners = {"space": "Deep space", "winter": "Snow peaks", "aurora": "Aurora", "glacier": "Glacier", "spring": "Spring", "summer": "Summer sea", "autumn": "Autumn woods"}
data = {"frame": {k: {"name": n, "img": f"frames/{k}.svg"} for k, (n, _) in frames.items()},
        "badge": {k: {"name": n, "img": f"badges/{k}.svg"} for k, (n, _) in badges.items()},
        "banner": {k: {"name": n, "img": f"banners/{k}.webp"} for k, n in banners.items()}}
open("assets/cosmetics/cosmetics.json", "w").write(json.dumps(data, indent=2) + "\n")

# falling / drifting particles, one repeating tile per season
rnd = random.Random(2)
def tile(name, draw, n):
    svg(f"assets/seasons/{name}-fx.svg", "0 0 400 400", "".join(draw(rnd.uniform(12, 388), rnd.uniform(12, 388)) for _ in range(n)))
tile("space", lambda x, y: star(x, y, rnd.choice([2, 2.5, 4]), "#ffffff88"), 14)
tile("winter", lambda x, y: dot(x, y, rnd.choice([0.8, 1.2, 1.8]), "#ffffffaa"), 34)
tile("spring", lambda x, y: leaf(x, y, rnd.randint(0, 360), "#f6b8d2aa", .45), 12)
tile("summer", lambda x, y: dot(x, y, rnd.choice([1.2, 1.8]), "#ffe58a99"), 16)
tile("autumn", lambda x, y: leaf(x, y, rnd.randint(0, 360), rnd.choice(["#e0772fbb", "#e8a63abb", "#c2451fbb"]), .6), 10)
