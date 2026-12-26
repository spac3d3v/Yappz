"""Splits a decoration atlas SVG into one avatar frame per file.
Usage: python3 tools/split_atlas.py atlas.svg"""
import sys, re, json, pathlib, xml.etree.ElementTree as E
NS = "http://www.w3.org/2000/svg"
E.register_namespace("", NS)
root = E.parse(sys.argv[1]).getroot()
defs = {d.get("id"): d for d in root.find(f"{{{NS}}}defs")}
out = pathlib.Path("assets/cosmetics/frames")
for old in out.glob("*.svg"): old.unlink()
frames = {}
for g in root.findall(f"{{{NS}}}g"):
    label = g.get("{http://www.serif.com/}id") or g.get("id")
    code, name = label.split(" ", 1)
    key = code.lower().replace("-", "")
    body = "".join(E.tostring(c, encoding="unicode") for c in g).replace(f' xmlns="{NS}"', "")
    used = "".join(E.tostring(defs[i], encoding="unicode").replace(f' xmlns="{NS}"', "") for i in dict.fromkeys(re.findall(r"url\(#([\w-]+)\)", body)))
    (out / f"{key}.svg").write_text(f'<svg xmlns="{NS}" viewBox="0 0 240 240"><defs>{used}</defs>{body}</svg>\n')
    frames[key] = {"name": name, "set": name.rsplit(" ", 1)[0], "img": f"frames/{key}.svg"}
path = pathlib.Path("assets/cosmetics/cosmetics.json")
data = json.loads(path.read_text())
data["frame"] = frames
path.write_text(json.dumps(data, indent=1) + "\n")
print(len(frames), "frames")
