"""
Monthly river muddiness at each site from Sentinel-2 (free, via Microsoft Planetary Computer).

For each site we look at water pixels within RADIUS_M of the point (water = MNDWI > 0,
which still catches very muddy water; Sentinel-2's scene classification removes clouds), and compute

    NDTI = (red - green) / (red + green)

Clear water is greener than it is red, so NDTI is negative. Muddy water reflects a lot
of red, so NDTI goes up. It's a relative index, not NTU. We keep the median per scene
and then the median per month.

Usage: python pipeline/satellite.py [start-year]
Writes data/satellite_monthly.csv. Re-running skips months already done.
"""
import csv, json, os, sys, time
from collections import defaultdict
from datetime import date

import numpy as np
import planetary_computer as pc
import rasterio
from pyproj import Transformer
from pystac_client import Client
from rasterio.windows import from_bounds

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "satellite_monthly.csv")
RADIUS_M = 1500
SCENES_PER_MONTH = 3
CLOUDY = [0, 1, 3, 8, 9, 10]  # SCL: no data, saturated, cloud shadow, clouds, cirrus

sites = json.load(open(os.path.join(ROOT, "pipeline", "sites.json")))
api = Client.open("https://planetarycomputer.microsoft.com/api/stac/v1", modifier=pc.sign_inplace)


def read(href, bounds, crs_to_use, out_shape=None):
    with rasterio.open(href) as src:
        w = from_bounds(*bounds, transform=src.transform)
        kw = {"window": w, "boundless": True, "fill_value": 0}
        if out_shape:
            kw["out_shape"] = out_shape
            kw["resampling"] = rasterio.enums.Resampling.nearest
        return src.read(1, **kw)


def scene_value(item, site):
    epsg = item.properties.get("proj:epsg") or int(str(item.properties.get("proj:code", "EPSG:0")).split(":")[1])
    x, y = Transformer.from_crs(4326, epsg, always_xy=True).transform(site["lon"], site["lat"])
    b = (x - RADIUS_M, y - RADIUS_M, x + RADIUS_M, y + RADIUS_M)
    red = read(item.assets["B04"].href, b, epsg).astype("float32")
    green = read(item.assets["B03"].href, b, epsg).astype("float32")
    scl = read(item.assets["SCL"].href, b, epsg, out_shape=red.shape)
    swir = read(item.assets["B11"].href, b, epsg, out_shape=red.shape).astype("float32")
    # MNDWI > 0 finds water even when it's very muddy (the SCL water class often misses brown rivers).
    mndwi = (green - swir) / np.maximum(green + swir, 1)
    m = (mndwi > 0) & ~np.isin(scl, CLOUDY) & (red > 0) & (green > 0)
    if m.sum() < 15:
        return None, int(m.sum())
    ndti = (red[m] - green[m]) / (red[m] + green[m])
    return float(np.median(ndti)), int(m.sum())


def months(start_year):
    today = date.today()
    y, mo = start_year, 1
    while (y, mo) <= (today.year, today.month):
        yield y, mo
        y, mo = (y + 1, 1) if mo == 12 else (y, mo + 1)


def main():
    start = int(sys.argv[1]) if len(sys.argv) > 1 else 2017
    done = set()
    if os.path.exists(OUT):
        for r in csv.DictReader(open(OUT)):
            done.add((r["site_id"], r["month"]))
    new = not os.path.exists(OUT)
    f = open(OUT, "a", newline="")
    w = csv.writer(f)
    if new:
        w.writerow(["site_id", "river", "month", "ndti", "scenes", "water_pixels"])
    for s in sites:
        for y, mo in months(start):
            key = f"{y}-{mo:02d}"
            if (s["id"], key) in done:
                continue
            end = f"{y + (mo == 12)}-{(mo % 12) + 1:02d}-01"
            try:
                items = list(api.search(collections=["sentinel-2-l2a"], intersects={"type": "Point", "coordinates": [s["lon"], s["lat"]]},
                                        datetime=f"{key}-01/{end}", query={"eo:cloud_cover": {"lt": 60}}, max_items=40).items())
            except Exception as e:
                print("search failed", s["id"], key, e); time.sleep(5); continue
            items.sort(key=lambda i: i.properties.get("eo:cloud_cover", 100))
            vals, px = [], 0
            for it in items[: SCENES_PER_MONTH * 2]:
                try:
                    v, n = scene_value(it, s)
                except Exception as e:
                    print("read failed", it.id, e); continue
                if v is not None:
                    vals.append(v); px += n
                if len(vals) >= SCENES_PER_MONTH:
                    break
            w.writerow([s["id"], s["river"], key, f"{np.median(vals):.4f}" if vals else "", len(vals), px])
            f.flush()
            print(s["id"], key, f"{np.median(vals):.3f}" if vals else "-", len(vals))
    f.close()


if __name__ == "__main__":
    main()
