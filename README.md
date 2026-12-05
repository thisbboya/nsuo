# nsuo

Tracking what galamsey is doing to Ghana's rivers.

https://nsuo.safeship.workers.dev

Nsuo means water in Twi. Ghana Water keeps shutting treatment plants because the rivers are too muddy to treat (Kyebi has been shut for over a year), but the turbidity readings only ever show up as numbers quoted in news articles. So I put together what I could:

- **River map.** Monthly muddiness at 11 points on the Pra, Offin, Birim, Densu, Ayensu and Tano since 2017, worked out from Sentinel-2 satellite images. Click a point to see the chart and what officials have said about that river, with links.
- **Reports.** Anyone can report galamsey near them, with photos or a short video. No name needed.
- **News.** Every galamsey story from Ghanaian outlets in one feed, updated every 30 minutes.
- **Who to call.** Police, the District Assembly, Forestry Commission, Minerals Commission, EPA, WRC. There's still no working galamsey hotline, and the page says so.

## Keeping reporters safe

People have been attacked for exposing galamsey, so:

- photos are redrawn in the browser before upload, which drops the EXIF data (GPS, phone model)
- location tags inside videos (`©xyz`, `loci`, Apple's ISO 6709 field) get zeroed on the server
- locations are rounded to about 1 km, in the browser and again on the server
- IPs are never stored, only a salted hash used for rate limits
- nothing goes public until someone approves it at `/admin.html`, and the reviewer can edit out names first
- rejecting a report deletes its files

## How the river numbers work

`pipeline/satellite.py` looks at water pixels within 1.5 km of each point (MNDWI > 0, since the Sentinel-2 water class misses very muddy water) and works out

```
NDTI = (red - green) / (red + green)
```

Clear water reflects more green than red, so it comes out negative. Muddy water reflects a lot of red. It's a relative index, so use it for change over time and for comparing places. It doesn't convert to NTU. Each month is the median of up to 3 of the clearest images.

`data/reported_turbidity.csv` has every NTU reading I could find in the news, with who said it and a link. A lot of them come from officials, and some are disputed, so check the notes column.

## Data

- `data/satellite_monthly.csv`: site, river, month, NDTI, scenes used
- `data/reported_turbidity.csv`: reported NTU readings with sources
- `pipeline/sites.json`: the points

Satellite images: Copernicus Sentinel-2, through Microsoft Planetary Computer (free, no account).

## Running it

```
npm install
npx wrangler d1 execute nsuo --local --file schema.sql
npx wrangler dev
```

Needs `ADMIN_TOKEN` and `SALT` as secrets (`.dev.vars` locally). Uses D1, KV (for photos and videos) and a cron trigger, all on the Cloudflare free plan.

Refresh the river data:

```
pip install rasterio pystac-client planetary-computer numpy pyproj
python pipeline/satellite.py 2017
python pipeline/export.py
```

## Help

- more river points, especially intakes I've missed
- turbidity readings with a source
- a working number for reporting galamsey, with a link to where it's officially published

## License

Code MIT. Data CC BY 4.0.
