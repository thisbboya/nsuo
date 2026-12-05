"""Builds public/data/rivers.json from the CSVs, for the map."""
import csv, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sites = json.load(open(os.path.join(ROOT, "pipeline", "sites.json")))
by = {s["id"]: {**s, "monthly": [], "reported": []} for s in sites}

for r in csv.DictReader(open(os.path.join(ROOT, "data", "satellite_monthly.csv"))):
    if r["ndti"] and r["site_id"] in by:
        by[r["site_id"]]["monthly"].append([r["month"], float(r["ndti"])])

# reported readings sit with the satellite site on the same stretch of river
NEAR = {"sekyere_hemang": "daboase", "kwanyaku": "swedru", "kyebi": "kibi", "adiembra": "dunkwa"}
extra = {}
for r in csv.DictReader(open(os.path.join(ROOT, "data", "reported_turbidity.csv"), encoding="utf8")):
    sid = r["site_id"] if r["site_id"] in by else NEAR.get(r["site_id"])
    row = {k: r[k] for k in ("place", "date", "ntu", "design_limit_ntu", "who_said_it", "source_url", "notes")}
    if sid:
        by[sid]["reported"].append(row)

for s in by.values():
    s["monthly"].sort()
    s["reported"].sort(key=lambda x: x["date"] or "0")
    recent = [v for m, v in s["monthly"][-12:]]
    s["latest"] = round(sum(recent) / len(recent), 4) if recent else None

os.makedirs(os.path.join(ROOT, "public", "data"), exist_ok=True)
json.dump(list(by.values()), open(os.path.join(ROOT, "public", "data", "rivers.json"), "w"), separators=(",", ":"))
print("sites:", len(by), "with data:", sum(1 for s in by.values() if s["monthly"]))
