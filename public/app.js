const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const KIND = { river: "River", forest: "Forest", farmland: "Farmland", near_homes: "Near homes", other: "Other" };
const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

// how muddy, from the satellite index (NDTI)
function mud(v) {
  if (v == null) return { color: "#999", label: "no clear images yet" };
  if (v < -0.05) return { color: "#2f80ed", label: "clear" };
  if (v < 0) return { color: "#a3b14b", label: "a bit cloudy" };
  if (v < 0.05) return { color: "#b7791f", label: "muddy" };
  return { color: "#7b341e", label: "very muddy" };
}

/* ---------- routing ---------- */
const views = document.querySelectorAll(".view");
function route() {
  const h = location.hash.slice(1) || "map";
  const [name, arg] = h.split("/");
  views.forEach((v) => (v.hidden = v.dataset.view !== name && !(name === "map" && v.dataset.view === "map")));
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + name));
  if (name === "map") setTimeout(() => map.invalidateSize(), 50);
  if (name === "report") setTimeout(initPicker, 50);
  if (name === "news" && !newsLoaded) loadNews();
  if (name === "r" && arg) showReport(arg);
  window.scrollTo(0, 0);
}
addEventListener("hashchange", route);

/* ---------- map ---------- */
const map = L.map("map", { scrollWheelZoom: false }).setView([6.1, -1.3], 7);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 15, attribution: "© OpenStreetMap" }).addTo(map);
let rivers = [];

fetch("/data/rivers.json").then((r) => r.json()).then((list) => {
  rivers = list;
  for (const s of list) {
    const m = mud(s.latest);
    L.circleMarker([s.lat, s.lon], { radius: 11, color: "#fff", weight: 2, fillColor: m.color, fillOpacity: 1 })
      .addTo(map).bindTooltip(`${s.name} · ${s.river}`).on("click", () => showSite(s));
  }
});

function chart(monthly) {
  if (!monthly.length) return "<p class='meta'>No clear satellite images here yet.</p>";
  const W = 600, H = 180, P = 24;
  const t = (m) => { const [y, mo] = m.split("-").map(Number); return y + (mo - 1) / 12; };
  const x0 = t(monthly[0][0]), x1 = t(monthly[monthly.length - 1][0]) || x0 + 1;
  const vs = monthly.map((d) => d[1]);
  const lo = Math.min(-0.1, ...vs), hi = Math.max(0.1, ...vs);
  const X = (m) => P + ((t(m) - x0) / (x1 - x0 || 1)) * (W - 2 * P);
  const Y = (v) => H - P - ((v - lo) / (hi - lo)) * (H - 2 * P);
  const dots = monthly.map(([m, v]) => `<circle cx="${X(m).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="2.6" fill="${mud(v).color}"><title>${m}: ${v.toFixed(3)}</title></circle>`).join("");
  // 12-month rolling average line
  const avg = monthly.map((d, i) => { const w = monthly.slice(Math.max(0, i - 11), i + 1); return [d[0], w.reduce((a, b) => a + b[1], 0) / w.length]; });
  const line = avg.map(([m, v], i) => `${i ? "L" : "M"}${X(m).toFixed(1)},${Y(v).toFixed(1)}`).join("");
  const years = []; for (let y = Math.ceil(x0); y <= x1; y++) years.push(y);
  const ticks = years.map((y) => `<text x="${X(y + "-01").toFixed(1)}" y="${H - 6}" font-size="11" fill="currentColor" opacity=".5" text-anchor="middle">${y}</text>`).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="River muddiness by month">
    <line x1="${P}" x2="${W - P}" y1="${Y(0)}" y2="${Y(0)}" stroke="currentColor" opacity=".15" stroke-dasharray="4 4"/>
    <text x="${W - P}" y="${Y(0) - 4}" font-size="11" fill="currentColor" opacity=".45" text-anchor="end">muddier ↑</text>
    ${dots}<path d="${line}" fill="none" stroke="currentColor" stroke-width="2" opacity=".7"/>${ticks}</svg>`;
}

function showSite(s) {
  const m = mud(s.latest);
  const first = s.monthly.slice(0, 12).map((d) => d[1]);
  const base = first.length ? first.reduce((a, b) => a + b, 0) / first.length : null;
  const change = base != null && s.latest != null ? s.latest - base : null;
  const p = $("#panel");
  p.hidden = false;
  p.innerHTML = `
    <h3>${esc(s.name)} · ${esc(s.river)} river</h3>
    <p class="meta">${esc(s.kind)}. Last 12 months: <b style="color:${m.color}">${m.label}</b>${change != null && Math.abs(change) > 0.015 ? ` · ${change > 0 ? "muddier" : "clearer"} than ${s.monthly[0][0].slice(0, 4)}` : ""}</p>
    ${photos[s.id]?.before && photos[s.id]?.after ? pairHtml(s, photos[s.id]).replace('<div class="pair"><h3>' + esc(s.name) + " · " + esc(s.river) + "</h3>", '<div class="pair" style="padding:0;margin-bottom:12px">') : ""}
    ${chart(s.monthly)}
    <p class="meta">Each dot is one month from Sentinel-2 satellite images (red vs green light reflected by the water). The line is the 12-month average. It shows change over time. It isn't the same scale as the NTU numbers below.</p>
    ${s.reported.length ? `<b>What officials have said</b><ul class="readings">${s.reported.map((r) => `<li><b>${Number(r.ntu).toLocaleString()} NTU</b>${r.design_limit_ntu ? ` (plant built for ${Number(r.design_limit_ntu).toLocaleString()})` : ""} · ${esc(r.place)}, ${esc(r.date || "date not given")}<br><small>${esc(r.who_said_it)}${r.notes ? ". " + esc(r.notes) : ""} · <a href="${esc(r.source_url)}" target="_blank" rel="noopener">source</a></small></li>`).join("")}</ul><p class="meta">Safe drinking water is under 5 NTU.</p>` : ""}`;
  p.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ---------- before / after ---------- */
let photos = {};
const fmtDate = (d) => new Date(d).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
const pairHtml = (s, p) => `<div class="pair"><h3>${esc(s.name)} · ${esc(s.river)}</h3><div class="two">
  <figure><img src="${p.before.src}" alt="${esc(s.name)} from satellite, ${fmtDate(p.before.date)}" loading="lazy"><figcaption>${fmtDate(p.before.date)}</figcaption></figure>
  <figure><img src="${p.after.src}" alt="${esc(s.name)} from satellite, ${fmtDate(p.after.date)}" loading="lazy"><figcaption>${fmtDate(p.after.date)}</figcaption></figure></div></div>`;
Promise.all([fetch("/data/photos.json").then((r) => r.json()).catch(() => []), fetch("/data/rivers.json").then((r) => r.json())]).then(([ph, rv]) => {
  photos = Object.fromEntries(ph.map((p) => [p.id, p]));
  $("#photos").innerHTML = rv.filter((s) => photos[s.id]?.before && photos[s.id]?.after).map((s) => pairHtml(s, photos[s.id])).join("");
});

/* ---------- reports on the map + list ---------- */
const pinIcon = L.divIcon({ className: "", html: '<i class="pin" style="width:16px;height:16px"></i>', iconSize: [16, 16], iconAnchor: [8, 16] });
function card(r) {
  const m = r.media[0];
  const media = m ? (m.type.startsWith("video/") ? `<video src="/media/${m.key}" muted playsinline preload="metadata"></video>` : `<img src="/media/${m.key}" alt="" loading="lazy">`) : "";
  return `<a class="card report" href="#r/${r.id}">${media}<span class="chip">${KIND[r.kind] ?? r.kind}</span><span class="tagline">${ago(r.created)}${r.seen ? ` · ${r.seen} seen it too` : ""}</span><h3>${esc(r.place)}</h3><p>${esc(r.body.slice(0, 140))}${r.body.length > 140 ? "…" : ""}</p></a>`;
}
fetch("/api/reports").then((r) => r.json()).then((list) => {
  $("#feed").innerHTML = list.length ? list.slice(0, 12).map(card).join("") : `<p class="lead">No reports up yet. <a href="#report">Be the first.</a></p>`;
  for (const r of list) if (r.lat != null) L.marker([r.lat, r.lon], { icon: pinIcon }).addTo(map).bindTooltip(esc(r.place)).on("click", () => (location.hash = "r/" + r.id));
}).catch(() => {});

/* ---------- one report ---------- */
async function showReport(id) {
  const el = $("#one");
  el.innerHTML = "<p class='lead'>Loading…</p>";
  const r = await fetch("/api/reports/" + id).then((x) => (x.ok ? x.json() : null));
  if (!r) { el.innerHTML = "<p class='lead'>This report isn't up (yet), or it was taken down.</p>"; return; }
  const url = location.origin + "/#r/" + id;
  const text = `Galamsey reported at ${r.place}`;
  el.innerHTML = `
    <span class="chip">${KIND[r.kind] ?? r.kind}</span><span class="tagline">${r.region ? esc(r.region) + " · " : ""}${ago(r.created)}</span>
    <h1>${esc(r.place)}</h1>
    <p style="white-space:pre-wrap">${esc(r.body)}</p>
    <div class="gallery">${r.media.map((m) => m.type.startsWith("video/") ? `<video src="/media/${m.key}" controls playsinline preload="metadata"></video>` : `<img src="/media/${m.key}" alt="">`).join("")}</div>
    <div class="actions">
      <button class="ghost" id="seen">👁 I've seen this too · <span id="seencount">${r.seen}</span></button>
      <button class="ghost" id="share">Share</button>
      <a class="ghost" href="https://wa.me/?text=${encodeURIComponent(text + " " + url)}" target="_blank" rel="noopener">WhatsApp</a>
      <a class="ghost" href="https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}" target="_blank" rel="noopener">X</a>
      <a class="ghost" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}" target="_blank" rel="noopener">Facebook</a>
    </div>
    <h2 class="sub">Comments</h2>
    <ul class="comments">${r.comments.map((c) => `<li><b>${esc(c.name || "Anonymous")}</b> <small>${ago(c.created)}</small><br>${esc(c.body)}</li>`).join("") || "<li><small>No comments yet.</small></li>"}</ul>
    <form id="cform" class="card form">
      <label>Name (optional)<input name="name" maxlength="40" placeholder="Anonymous"></label>
      <label>Comment<textarea name="body" required maxlength="600" rows="3" placeholder="Is it still happening? Has anyone acted?"></textarea></label>
      <button class="primary">Post</button><p class="msg" id="cmsg" hidden></p>
    </form>`;
  $("#seen").onclick = async () => { const j = await fetch(`/api/reports/${id}/seen`, { method: "POST" }).then((x) => x.json()); $("#seencount").textContent = j.seen ?? r.seen; $("#seen").disabled = true; };
  $("#share").onclick = async () => { if (navigator.share) navigator.share({ title: text, url }).catch(() => {}); else { await navigator.clipboard.writeText(url); $("#share").textContent = "Link copied"; } };
  $("#cform").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const res = await fetch(`/api/reports/${id}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: f.get("name"), body: f.get("body") }) });
    if (res.ok) showReport(id); else { const j = await res.json(); $("#cmsg").hidden = false; $("#cmsg").className = "msg err"; $("#cmsg").textContent = j.error; }
  };
}

/* ---------- report form ---------- */
let picker, pickMarker, picked = null;
function initPicker() {
  if (picker) { picker.invalidateSize(); return; }
  picker = L.map("pickmap").setView([6.1, -1.3], 7);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 15, attribution: "© OpenStreetMap" }).addTo(picker);
  picker.on("click", (e) => setPick(e.latlng.lat, e.latlng.lng));
}
function setPick(lat, lon) {
  // only ever keep it to about 1 km, here in the browser too
  picked = [Math.round(lat * 100) / 100, Math.round(lon * 100) / 100];
  if (pickMarker) pickMarker.remove();
  pickMarker = L.circle(picked, { radius: 600, color: "#0b6e4f" }).addTo(picker);
}
$("#here").onclick = () => navigator.geolocation?.getCurrentPosition((p) => { setPick(p.coords.latitude, p.coords.longitude); picker.setView(picked, 12); }, () => alert("Couldn't get your location. Tap the map instead."));

// photos are redrawn on a canvas: shrinks them and drops EXIF (GPS, phone model)
function cleanImage(file) {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? ok(new File([b], "photo.jpg", { type: "image/jpeg" })) : fail()), "image/jpeg", 0.82);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = fail;
    img.src = URL.createObjectURL(file);
  });
}
let chosen = [];
$("#files").onchange = async (e) => {
  chosen = [];
  $("#thumbs").innerHTML = "";
  for (const f of [...e.target.files].slice(0, 4)) {
    if (f.type.startsWith("image/")) {
      const c = await cleanImage(f).catch(() => null);
      if (c) { chosen.push(c); $("#thumbs").insertAdjacentHTML("beforeend", `<img src="${URL.createObjectURL(c)}" alt="">`); }
    } else if (f.type.startsWith("video/")) {
      if (f.size > 24 * 1024 * 1024) { alert("That video is over 24 MB. Trim it to under a minute and try again."); continue; }
      chosen.push(f); $("#thumbs").insertAdjacentHTML("beforeend", `<video src="${URL.createObjectURL(f)}" muted></video>`);
    }
  }
};
$("#form").onsubmit = async (e) => {
  e.preventDefault();
  const btn = $("#send"), msg = $("#formmsg");
  const fd = new FormData(e.target);
  fd.delete("media");
  if (picked) { fd.set("lat", picked[0]); fd.set("lon", picked[1]); }
  for (const f of chosen) fd.append("media", f);
  btn.disabled = true; btn.textContent = chosen.length ? "Uploading…" : "Sending…";
  msg.hidden = true;
  try {
    const res = await fetch("/api/reports", { method: "POST", body: fd });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error);
    e.target.reset(); chosen = []; $("#thumbs").innerHTML = ""; picked = null; pickMarker?.remove();
    msg.className = "msg"; msg.hidden = false;
    msg.textContent = "Thank you. Someone will check it and it'll show up on the map, usually within a day.";
  } catch (err) {
    msg.className = "msg err"; msg.hidden = false; msg.textContent = err.message || "Couldn't send. Check your connection and try again.";
  } finally { btn.disabled = false; btn.textContent = "Send report"; }
};

/* ---------- news ---------- */
let newsLoaded = false, oldest = null, lastDay = "", topic = "";
const TOPIC = { health: "Health", water: "Water", arrests: "Arrests & courts", land: "Land & forests", politics: "Politics" };
async function loadNews() {
  newsLoaded = true;
  const q = new URLSearchParams();
  if (oldest) q.set("before", oldest);
  if (topic) q.set("topic", topic);
  const list = await fetch("/api/news?" + q).then((r) => r.json()).catch(() => []);
  const box = $("#news");
  if (!list.length && !oldest) { box.innerHTML = "<p style='padding:18px'>No stories yet. Check back soon.</p>"; return; }
  for (const n of list) {
    const day = new Date(n.published).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    if (day !== lastDay) { box.insertAdjacentHTML("beforeend", `<div class="day">${day}</div>`); lastDay = day; }
    box.insertAdjacentHTML("beforeend", `<a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}<small>${TOPIC[n.topic] ? TOPIC[n.topic] + " · " : ""}${esc(n.source)} · ${ago(n.published)}</small></a>`);
    oldest = n.published;
  }
  $("#more").hidden = list.length < 30;
}
$("#more").onclick = loadNews;
document.querySelectorAll("input[name=topic]").forEach((i) => (i.onchange = () => { topic = i.value; oldest = null; lastDay = ""; $("#news").innerHTML = ""; loadNews(); }));

route();
