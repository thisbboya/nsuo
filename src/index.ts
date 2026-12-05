import { MAX_BYTES, jpegHasExif, scrubVideo, sniff } from "./media";
import { pullNews } from "./news";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  MEDIA: KVNamespace;
  REPORTS: RateLimit;
  READS: RateLimit;
  ADMIN_TOKEN: string;
  SALT: string;
}

const KINDS = ["river", "forest", "farmland", "near_homes", "other"];
const REGIONS = ["Ahafo", "Ashanti", "Bono", "Bono East", "Central", "Eastern", "Greater Accra", "North East", "Northern", "Oti", "Savannah", "Upper East", "Upper West", "Volta", "Western", "Western North"];

const json = (data: unknown, status = 200, cache = "no-store") =>
  Response.json(data, { status, headers: { "cache-control": cache } });
const bad = (msg: string, status = 400) => json({ error: msg }, status);

async function ipHash(req: Request, env: Env) {
  const ip = req.headers.get("cf-connecting-ip") ?? "x";
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.SALT + ip)));
  return [...d.slice(0, 12)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const isAdmin = (req: Request, env: Env) => {
  const t = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (!env.ADMIN_TOKEN || t.length !== env.ADMIN_TOKEN.length) return false;
  let diff = 0;
  for (let i = 0; i < t.length; i++) diff |= t.charCodeAt(i) ^ env.ADMIN_TOKEN.charCodeAt(i);
  return diff === 0;
};

// ~1 km grid. Enough to show the area, not enough to lead someone to a reporter's door.
const coarse = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== "" && v !== null ? Math.round(n * 100) / 100 : null;
};

const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max);

type ReportRow = { id: string; created: number; region: string; place: string; lat: number | null; lon: number | null; kind: string; body: string; media: string; status: string; seen: number };
const publicReport = (r: ReportRow) => ({ ...r, media: JSON.parse(r.media) as { key: string; type: string }[] });

async function createReport(req: Request, env: Env) {
  const form = await req.formData().catch(() => null);
  if (!form) return bad("Send the report as a form.");
  const place = clean(form.get("place"), 120);
  const body = clean(form.get("body"), 2000);
  const kind = clean(form.get("kind"), 20);
  const region = clean(form.get("region"), 30);
  if (place.length < 2) return bad("Say roughly where it is: a town, village or river.");
  if (body.length < 10) return bad("Add a few words about what you saw.");
  if (!KINDS.includes(kind)) return bad("Pick what kind of land it's on.");
  if (region && !REGIONS.includes(region)) return bad("Unknown region.");

  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const media: { key: string; type: string }[] = [];
  const files = form.getAll("media").filter((f): f is File => typeof f !== "string").slice(0, 4);
  for (const f of files) {
    if (f.size > MAX_BYTES) return bad("Each file has to be under 24 MB. Trim the video a bit.");
    const bytes = new Uint8Array(await f.arrayBuffer());
    const type = sniff(bytes);
    if (!type) return bad("Only photos (JPG, PNG, WebP) and videos (MP4, MOV) for now.");
    if (type === "image/jpeg" && jpegHasExif(bytes)) return bad("That photo still has location data in it. Upload it from the form so it can be cleaned.");
    if (type.startsWith("video/")) scrubVideo(bytes);
    const key = `${id}-${media.length}`;
    await env.MEDIA.put(key, bytes, { metadata: { type } });
    media.push({ key, type });
  }

  await env.DB.prepare(
    "INSERT INTO reports (id, created, region, place, lat, lon, kind, body, media, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, Date.now(), region || null, place, coarse(form.get("lat")), coarse(form.get("lon")), kind, body, JSON.stringify(media), await ipHash(req, env)).run();
  return json({ id, status: "pending" }, 201);
}

async function serveMedia(key: string, req: Request, env: Env) {
  const id = key.split("-")[0];
  if (!isAdmin(req, env)) {
    const r = await env.DB.prepare("SELECT status FROM reports WHERE id = ?").bind(id).first<{ status: string }>();
    if (r?.status !== "live") return new Response("Not found", { status: 404 });
  }
  const { value, metadata } = await env.MEDIA.getWithMetadata<{ type: string }>(key, "stream");
  if (!value) return new Response("Not found", { status: 404 });
  return new Response(value, { headers: { "content-type": metadata?.type ?? "application/octet-stream", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } });
}

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const p = url.pathname;
  const m = req.method;

  if (m === "POST" && !(await env.REPORTS.limit({ key: await ipHash(req, env) })).success) return bad("Slow down a bit and try again in a minute.", 429);
  if (m === "GET" && !(await env.READS.limit({ key: req.headers.get("cf-connecting-ip") ?? "x" })).success) return bad("Too many requests.", 429);

  if (p === "/api/news" && m === "GET") {
    const before = Number(url.searchParams.get("before")) || Date.now() + 1;
    const topic = url.searchParams.get("topic");
    const r = topic
      ? await env.DB.prepare("SELECT title, url, source, published, topic FROM news WHERE published < ? AND topic = ? ORDER BY published DESC LIMIT 30").bind(before, topic).all()
      : await env.DB.prepare("SELECT title, url, source, published, topic FROM news WHERE published < ? ORDER BY published DESC LIMIT 30").bind(before).all();
    return json(r.results, 200, "public, max-age=60");
  }

  if (p === "/api/reports" && m === "GET") {
    const region = url.searchParams.get("region");
    const q = region
      ? env.DB.prepare("SELECT id, created, region, place, lat, lon, kind, body, media, status, seen FROM reports WHERE status = 'live' AND region = ? ORDER BY created DESC LIMIT 200").bind(region)
      : env.DB.prepare("SELECT id, created, region, place, lat, lon, kind, body, media, status, seen FROM reports WHERE status = 'live' ORDER BY created DESC LIMIT 200");
    return json((await q.all<ReportRow>()).results.map(publicReport), 200, "public, max-age=20");
  }
  if (p === "/api/reports" && m === "POST") return createReport(req, env);

  const one = p.match(/^\/api\/reports\/([a-f0-9]{12})(\/seen|\/comments)?$/);
  if (one) {
    const [, id, sub] = one;
    const r = await env.DB.prepare("SELECT id, created, region, place, lat, lon, kind, body, media, status, seen FROM reports WHERE id = ? AND status = 'live'").bind(id).first<ReportRow>();
    if (!r) return bad("Not found", 404);
    if (!sub && m === "GET") {
      const c = await env.DB.prepare("SELECT id, created, name, body FROM comments WHERE report_id = ? AND hidden = 0 ORDER BY created LIMIT 200").bind(id).all();
      return json({ ...publicReport(r), comments: c.results });
    }
    if (sub === "/seen" && m === "POST") {
      const ins = await env.DB.prepare("INSERT OR IGNORE INTO seen (report_id, ip_hash) VALUES (?, ?)").bind(id, await ipHash(req, env)).run();
      if (ins.meta.changes) await env.DB.prepare("UPDATE reports SET seen = seen + 1 WHERE id = ?").bind(id).run();
      return json({ seen: r.seen + (ins.meta.changes ? 1 : 0) });
    }
    if (sub === "/comments" && m === "POST") {
      const b = (await req.json().catch(() => ({}))) as { name?: string; body?: string };
      const body = clean(b.body, 600);
      if (body.length < 2) return bad("Write something first.");
      const name = clean(b.name, 40) || null;
      await env.DB.prepare("INSERT INTO comments (report_id, created, name, body, ip_hash) VALUES (?, ?, ?, ?, ?)").bind(id, Date.now(), name, body, await ipHash(req, env)).run();
      return json({ ok: true }, 201);
    }
  }

  // moderation
  if (p.startsWith("/api/admin/")) {
    if (!isAdmin(req, env)) return bad("Not allowed", 401);
    if (p === "/api/admin/reports" && m === "GET") {
      const status = url.searchParams.get("status") ?? "pending";
      const r = await env.DB.prepare("SELECT id, created, region, place, lat, lon, kind, body, media, status, seen FROM reports WHERE status = ? ORDER BY created DESC LIMIT 100").bind(status).all<ReportRow>();
      return json(r.results.map(publicReport));
    }
    const a = p.match(/^\/api\/admin\/reports\/([a-f0-9]{12})$/);
    if (a && m === "POST") {
      const b = (await req.json().catch(() => ({}))) as { status?: string; body?: string; place?: string };
      if (!["live", "rejected", "pending"].includes(b.status ?? "")) return bad("status must be live, rejected or pending");
      // a moderator can edit the text first, e.g. to take out a person's name
      await env.DB.prepare("UPDATE reports SET status = ?, body = COALESCE(?, body), place = COALESCE(?, place) WHERE id = ?")
        .bind(b.status, b.body ? clean(b.body, 2000) : null, b.place ? clean(b.place, 120) : null, a[1]).run();
      if (b.status === "rejected") {
        const r = await env.DB.prepare("SELECT media FROM reports WHERE id = ?").bind(a[1]).first<{ media: string }>();
        for (const f of JSON.parse(r?.media ?? "[]")) await env.MEDIA.delete(f.key);
        await env.DB.prepare("UPDATE reports SET media = '[]' WHERE id = ?").bind(a[1]).run();
      }
      return json({ ok: true });
    }
    const c = p.match(/^\/api\/admin\/comments\/(\d+)\/hide$/);
    if (c && m === "POST") {
      await env.DB.prepare("UPDATE comments SET hidden = 1 WHERE id = ?").bind(Number(c[1])).run();
      return json({ ok: true });
    }
    if (p === "/api/admin/pull-news" && m === "POST") return json(await pullNews(env.DB));
  }

  return bad("Not found", 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith("/media/")) return await serveMedia(url.pathname.slice(7), req, env);
      if (url.pathname.startsWith("/api/")) return await api(req, env, url);
      return env.ASSETS.fetch(req);
    } catch (e) {
      console.error(e);
      return bad("Something broke on our side.", 500);
    }
  },
  async scheduled(_c: ScheduledController, env: Env) {
    console.log("news", JSON.stringify(await pullNews(env.DB)));
  },
};
