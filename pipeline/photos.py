"""
Before/after satellite photos for each site: the clearest dry-season (Nov-Feb) Sentinel-2
image near the start of the record and the most recent one, same 5 km square.

Writes public/img/<site>-<year>.jpg and public/data/photos.json
"""
import json, os, sys
import numpy as np
import planetary_computer as pc
import rasterio
from PIL import Image
from pyproj import Transformer
from pystac_client import Client
from rasterio.windows import from_bounds

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HALF = int(os.environ.get("HALF", 2500))  # metres either side of the point
OUT = os.path.join(ROOT, "public", "img")
os.makedirs(OUT, exist_ok=True)
api = Client.open("https://planetarycomputer.microsoft.com/api/stac/v1", modifier=pc.sign_inplace)
sites = json.load(open(os.path.join(ROOT, "pipeline", "sites.json")))

# dry season windows, oldest and newest first
EARLY = [("2016-11-01", "2017-03-15"), ("2017-11-01", "2018-03-15"), ("2018-11-01", "2019-03-15")]
LATE = [("2025-11-01", "2026-03-15"), ("2024-11-01", "2025-03-15"), ("2026-03-15", "2026-12-31")]


def best(site, windows):
    for a, b in windows:
        try:
            items = list(api.search(collections=["sentinel-2-l2a"], intersects={"type": "Point", "coordinates": [site["lon"], site["lat"]]},
                                datetime=f"{a}/{b}", query={"eo:cloud_cover": {"lt": 15}}, max_items=30).items())
        except Exception as e:
            print("  search failed", str(e)[:60]); continue
        items.sort(key=lambda i: i.properties["eo:cloud_cover"])
        for it in items[:4]:
            try:
                img = crop(it, site)
            except Exception as e:
                print("  skip", it.id, str(e)[:60]); continue
            if img is not None:
                return it, img
    return None, None


def crop(item, site):
    epsg = item.properties.get("proj:epsg") or int(str(item.properties.get("proj:code")).split(":")[1])
    x, y = Transformer.from_crs(4326, epsg, always_xy=True).transform(site["lon"], site["lat"])
    with rasterio.open(item.assets["visual"].href) as src:
        w = from_bounds(x - HALF, y - HALF, x + HALF, y + HALF, transform=src.transform)
        a = src.read([1, 2, 3], window=w, boundless=True, fill_value=0)
    if a.shape[1] < 100 or (a.sum(axis=0) == 0).mean() > 0.05:
        return None  # edge of a tile
    bright = (a.mean(axis=0) > 200).mean()
    if bright > 0.15:
        return None  # cloud over the spot
    img = np.transpose(a, (1, 2, 0)).astype("float32")
    lo, hi = np.percentile(img, 1), np.percentile(img, 99.5)
    img = np.clip((img - lo) / max(hi - lo, 1) * 255, 0, 255).astype("uint8")
    return Image.fromarray(img).resize((500, 500), Image.LANCZOS)


out = []
only = sys.argv[1:]
for s in sites:
    if only and s["id"] not in only:
        continue
    row = {"id": s["id"]}
    for label, wins in (("before", EARLY), ("after", LATE)):
        it, img = best(s, wins)
        if img is None:
            print(s["id"], label, "no clear image"); continue
        date = it.datetime.strftime("%Y-%m-%d")
        name = f"{s['id']}-{label}.jpg"
        img.save(os.path.join(OUT, name), quality=82)
        row[label] = {"src": f"/img/{name}", "date": date}
        print(s["id"], label, date)
    out.append(row)

path = os.path.join(ROOT, "public", "data", "photos.json")
old = {r["id"]: r for r in json.load(open(path))} if os.path.exists(path) else {}
old.update({r["id"]: r for r in out})
json.dump(list(old.values()), open(path, "w"), indent=1)
