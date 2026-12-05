"""
Moves each site onto its river: in a clear recent image, finds the largest connected body of
water within 4 km and moves the point to the nearest pixel of it. Reservoirs are left alone.
Usage: python pipeline/snap.py [site ids...]   (updates pipeline/sites.json)
"""
import json, os, sys
import numpy as np
import planetary_computer as pc
import rasterio
from pyproj import Transformer
from pystac_client import Client
from rasterio.windows import from_bounds
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = 4000
path = os.path.join(ROOT, "pipeline", "sites.json")
sites = json.load(open(path))
api = Client.open("https://planetarycomputer.microsoft.com/api/stac/v1", modifier=pc.sign_inplace)
only = sys.argv[1:]

for s in sites:
    if (only and s["id"] not in only) or "reservoir" in s["kind"]:
        continue
    items = sorted(api.search(collections=["sentinel-2-l2a"], intersects={"type": "Point", "coordinates": [s["lon"], s["lat"]]},
                              datetime="2024-11-01/2026-03-01", query={"eo:cloud_cover": {"lt": 10}}, max_items=20).items(),
                   key=lambda i: i.properties["eo:cloud_cover"])
    done = False
    for it in items[:4]:
        epsg = it.properties.get("proj:epsg") or int(str(it.properties.get("proj:code")).split(":")[1])
        fwd = Transformer.from_crs(4326, epsg, always_xy=True)
        back = Transformer.from_crs(epsg, 4326, always_xy=True)
        x, y = fwd.transform(s["lon"], s["lat"])
        b = (x - R, y - R, x + R, y + R)
        try:
            with rasterio.open(it.assets["B03"].href) as src:
                w = from_bounds(*b, transform=src.transform)
                g = src.read(1, window=w, boundless=True, fill_value=0).astype("float32")
                tr = src.window_transform(w)
            with rasterio.open(it.assets["B11"].href) as src:
                sw = src.read(1, window=from_bounds(*b, transform=src.transform), boundless=True, fill_value=0, out_shape=g.shape).astype("float32")
        except Exception as e:
            print(s["id"], "read failed", str(e)[:50]); continue
        water = (g - sw) / np.maximum(g + sw, 1) > 0.05
        lab, n = ndimage.label(water)
        if n == 0:
            continue
        sizes = ndimage.sum(water, lab, range(1, n + 1))
        big = np.argmax(sizes) + 1
        if sizes[big - 1] < 200:
            continue
        rows, cols = np.nonzero(lab == big)
        cy, cx = g.shape[0] / 2, g.shape[1] / 2
        k = np.argmin((rows - cy) ** 2 + (cols - cx) ** 2)
        px, py = rasterio.transform.xy(tr, rows[k], cols[k])
        lon, lat = back.transform(px, py)
        moved = ((px - x) ** 2 + (py - y) ** 2) ** 0.5
        print(f"{s['id']}: moved {moved:.0f} m onto water ({int(sizes[big-1])} px)")
        s["lat"], s["lon"] = round(lat, 5), round(lon, 5)
        done = True
        break
    if not done:
        print(s["id"], "no clear water found, left as is")

json.dump(sites, open(path, "w"), indent=1)
