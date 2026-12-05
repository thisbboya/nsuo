# Runbook: what to do when something breaks

Each problem: **how you notice → how to confirm → how to fix**.
Tools: `/admin.html` on the site, live logs `npx wrangler tail nsuo`, Cloudflare dashboard → Workers & Pages → nsuo.
For every wrangler command use the projects account:

```
export XDG_CONFIG_HOME="C:/Users/Sadick/Desktop/Egboya OTP/.projects-wrangler" NODE_OPTIONS=--dns-result-order=ipv4first
```

---

## 1. News feed stopped updating
- **Notice:** newest story on the News page is more than a day old.
- **Confirm:** `curl -X POST -H "authorization: Bearer $(cat .admin-token)" https://nsuo.safeship.workers.dev/api/admin/pull-news` shows what each feed returned.
- **Fix:** if Bing returns errors, it's usually temporary. If a feed keeps failing, remove it from `FEEDS` in `src/news.ts`. Google News blocks Cloudflare (503), so don't add it back.

## 2. Wrong stories in the feed
- **Confirm:** look at the titles. The rule is the headline must match `KEEP` in `src/news.ts`.
- **Fix:** tighten `KEEP`, add a test in `test/nsuo.test.ts`, deploy. Remove a bad story: `npx wrangler d1 execute nsuo --remote --command "DELETE FROM news WHERE url = '...'"`.

## 3. Reports waiting too long
- **Notice:** pending list at `/admin.html` is growing.
- **Fix:** review them. If you can't keep up, ask a trusted person to help and give them the token, then rotate it afterwards: `openssl rand -base64 32 > .admin-token && cat .admin-token | npx wrangler secret put ADMIN_TOKEN`.

## 4. Someone is flooding reports or comments
- **Confirm:** many pending reports with the same text, or `wrangler tail` shows lots of 429s.
- **Fix:** reject the junk (files get deleted). Lower the `REPORTS` limit in `wrangler.jsonc` and deploy. Hide comments with `POST /api/admin/comments/<id>/hide`.

## 5. A reporter's identity got out
- **Do now:** set the report to `rejected` (deletes files), or `pending` if you only need to edit it. Check whether the outlet or anyone copied it.
- **Then:** work out how (photo content? text?) and add a check or a warning to the form.

## 6. KV storage full (1 GB free) or writes limit (1,000/day)
- **Notice:** uploads fail with 500, `wrangler tail` shows KV errors.
- **Fix:** delete files of old rejected reports. Long term, move media to R2 (needs a card on the Cloudflare account, ask before enabling).

## 7. River data is old
- **Fix:** run on a computer with Python:
  ```
  python pipeline/satellite.py 2017   # only fetches months it doesn't have
  python pipeline/photos.py
  python pipeline/export.py
  npx wrangler deploy
  ```
  Planetary Computer sometimes drops connections. Just run it again; it carries on where it stopped.

## 8. Daily request limit (100,000/day, Workers free plan)
- **Notice:** site shows Cloudflare error 1027.
- **Fix:** resets at 00:00 UTC. Check Metrics for a single IP hammering it and lower `READS`.

## Database changes
Schema is `schema.sql` (fresh installs). Changes go in `migrations/NNN-*.sql` and are run once with
`npx wrangler d1 execute nsuo --remote --file migrations/NNN-....sql`.
