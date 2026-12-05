# Privacy

Short version: we don't want to know who you are, and we try hard not to find out by accident.

## When you send a report

What we keep:
- the place you typed, the region and the kind of land
- what you wrote
- the spot you marked on the map, rounded to about 1 km (rounded on your phone before it's sent, and again on our side)
- your photos and videos, cleaned first (see below)
- the time you sent it

What we don't keep:
- your name, phone number or email (we never ask)
- your IP address. We keep a scrambled version (a salted hash) for 24-hour spam limits only, and it can't be turned back into your IP
- the GPS, phone model or date stamps inside your photos. Photos are redrawn in your browser before upload, which drops all of that
- location tags inside videos. We wipe the `©xyz`, `loci` and Apple location fields on our side. Videos can still show things in the picture (a road sign, your voice, your face in a reflection), so watch yours before sending

Nothing you send is public until a person has read it. We can edit a report to take out names or details that could identify you or someone else before it goes up.

If we reject a report, its photos and videos are deleted straight away.

## Comments

Comments are public. The name field is optional. Same IP rule as reports.

## News

The news feed only stores headlines, links, outlet names and dates. Clicking a story takes you to the outlet's site, where their own privacy policy applies.

## Cookies and tracking

None. No analytics, no ads, no trackers. The map tiles come from OpenStreetMap and the map library from unpkg, so those sites see your IP when your browser loads them, the same as any website using them.

## Getting something taken down

If a report or comment is about you, or you sent one and want it gone, open an issue on GitHub with the report link (don't put personal details in the issue), or see [ABUSE.md](ABUSE.md). We take things down first and ask questions later.

## Where it's stored

Cloudflare (D1 database and KV storage), on their free plan.
