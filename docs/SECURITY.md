# Security

The people most at risk here are the ones sending reports. Most of this is about them.

## Reporters

| Risk | What we do |
| --- | --- |
| Photo GPS (EXIF) gives away where they stood | Photos are redrawn on a canvas in the browser, which drops EXIF. The server also refuses any JPEG that still has an EXIF block |
| Video location tags | `scrubVideo` zeroes `©xyz`, `loci` and Apple `ISO6709` values in MP4/MOV before storing (tested) |
| Exact pin points to a house | Lat/lon rounded to 0.01° (~1 km) in the browser and again on the server |
| IP address links a report to a person | Only `SHA-256(SALT + IP)` is stored, cut to 96 bits. SALT is a secret |
| Report goes public with identifying details | Everything is `pending` until a moderator approves. Moderators can edit text first |
| Files stay around after rejection | Rejecting deletes the KV files |

What we can't fix: what's visible in a video or photo itself (faces, voices, signs). The form tells people to check.

## Media

- File type is decided by the bytes (magic numbers), not the name or the browser's claim. Only JPEG, PNG, WebP, MP4 and MOV are accepted
- 24 MB a file, 4 files a report
- Served with `x-content-type-options: nosniff` and the stored content type
- Media from pending or rejected reports isn't served, except to the admin

## Admin

- `ADMIN_TOKEN` secret, compared in constant time, sent as a Bearer header (never in a URL)
- The admin page keeps the token in `sessionStorage` only (gone when the tab closes)
- `/admin.html` has `noindex`

## Abuse

- Posts (reports, comments, "seen it") limited to 8 a minute per hashed IP
- Reads limited to 120 a minute per IP
- "I've seen this too" counts once per hashed IP per report
- All user text is length-limited, control characters stripped, and escaped on display (`esc()` in app.js). No HTML is ever rendered from user input

## News feed

- Only Bing News and outlet RSS feeds we list are fetched. Nothing user-supplied is ever fetched
- Links are shown as-is with `rel="noopener"`

## Secrets

`ADMIN_TOKEN`, `SALT` are Wrangler secrets. Locally they're in `.dev.vars` and `.admin-token`, both gitignored.

## Reporting a security problem

Open a GitHub issue that only says you found something, and we'll find a private way to talk. Please don't post details publicly.
