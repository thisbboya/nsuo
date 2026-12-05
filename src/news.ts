// Pulls galamsey stories from Ghanaian outlets. Google News covers almost everyone;
// the outlet feeds catch stories Google is slow on. Only stories that mention
// galamsey or illegal mining are kept.

export const FEEDS = [
  "https://www.bing.com/news/search?q=galamsey&format=rss",
  "https://www.bing.com/news/search?q=%22illegal+mining%22+Ghana&format=rss",
  ...["mercury", "health", "kidney", "water", "river", "cocoa", "arrested", "forest"].map((w) => `https://www.bing.com/news/search?q=galamsey+${w}&format=rss`),
  "https://www.myjoyonline.com/feed/",
  "https://citinewsroom.com/feed/",
  "https://www.graphic.com.gh/news/general-news.feed?type=rss",
  "https://gna.org.gh/feed/",
  "https://3news.com/feed/",
];

// The headline itself has to be about illegal mining.
const KEEP = /galamsey|illegal (small[- ]scale )?(gold )?mining|illegal miners?|naimos|chanfan|excavators? (seized|burnt|burned|impounded)|mining in (forest|river|water)|mercury (poisoning|pollution|contamination|exposure)|(river|water) (pollution|turbidity)/i;

export const TOPICS: [string, RegExp][] = [
  ["health", /health|mercury|arsenic|cyanide|kidney|dialysis|hospital|birth|deform|disease|cancer|placenta|doctor|paediatric|pediatric|poison|abortion|miscarriage/i],
  ["water", /river|water|turbidity|gwl|ghana water|treatment plant|pra|offin|birim|densu|ankobra|tano|weija|fish/i],
  ["arrests", /arrest|court|prosecut|jail|sentenc|seiz|excavator|naimos|task force|military|navy|soldier|police|raid|crackdown|operation/i],
  ["land", /forest|cocoa|farm|land|reclam|reserve|crop|tree|food/i],
  ["politics", /mahama|minister|parliament|gov'?t|government|ndc|npp|ban|policy|state of emergency|mp|president|chief|chiefs|king|otumfuo|okyenhene/i],
];
export const topicOf = (title: string) => TOPICS.find(([, re]) => re.test(title))?.[0] ?? "other";

export type Story = { url: string; title: string; source: string; published: number; topic: string };

const decode = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&#8217;|&rsquo;/g, "’")
    .replace(/&#8216;|&lsquo;/g, "‘").replace(/&#8220;|&#8221;/g, '"').replace(/&#8211;|&ndash;/g, "–").replace(/&#8212;|&mdash;/g, "—")
    .replace(/<[^>]+>/g, "").trim();

const tag = (item: string, name: string) => {
  const m = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : "";
};

export function parseFeed(xml: string, feedUrl: string): Story[] {
  const out: Story[] = [];
  const google = feedUrl.includes("news.google.com");
  const bing = feedUrl.includes("bing.com");
  for (const item of xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? []) {
    let title = tag(item, "title");
    let link = tag(item, "link");
    // Bing links go through a redirect; the real address is in ?url=
    if (bing) { try { link = new URL(link).searchParams.get("url") || link; } catch { /* keep it */ } }
    let source = tag(item, "News:Source") || tag(item, "source") || new URL(bing && link ? link : feedUrl).hostname.replace(/^www\./, "");
    // Google News titles end in " - Outlet"
    if (google) {
      const i = title.lastIndexOf(" - ");
      if (i > 0) { source = source || title.slice(i + 3); title = title.slice(0, i); }
    }
    if (!link || !title || !KEEP.test(title)) continue;
    if (/^(livestream|live:|watch:|video:|podcast)/i.test(title)) continue;
    const when = Date.parse(tag(item, "pubDate")) || Date.now();
    out.push({ url: link, title, source, published: when, topic: topicOf(title) });
  }
  return out;
}

// Same story from two feeds: compare titles loosely.
export const titleKey = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(" ").filter((w) => w.length > 3).slice(0, 8).join(" ");

export async function pullNews(db: D1Database): Promise<{ added: number; feeds: Record<string, string> }> {
  const all: Story[] = [];
  const feeds: Record<string, string> = {};
  await Promise.all(FEEDS.map(async (u) => {
    const name = new URL(u).hostname + (u.includes("q=") ? " " + new URL(u).searchParams.get("q") : "");
    try {
      const r = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", accept: "application/rss+xml, application/xml, text/xml, */*" }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) { feeds[name] = `http ${r.status}`; return; }
      const got = parseFeed(await r.text(), u);
      all.push(...got);
      feeds[name] = `${got.length} stories`;
    } catch (e) { feeds[name] = String(e).slice(0, 60); /* one feed down shouldn't stop the rest */ }
  }));
  const recent = await db.prepare("SELECT title FROM news WHERE published > ?").bind(Date.now() - 7 * 864e5).all<{ title: string }>();
  const seen = new Set(recent.results.map((r) => titleKey(r.title)));
  let added = 0;
  for (const s of all.sort((a, b) => b.published - a.published)) {
    const k = titleKey(s.title);
    if (seen.has(k)) continue;
    seen.add(k);
    const r = await db.prepare("INSERT OR IGNORE INTO news (url, title, source, published, added, topic) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(s.url, s.title.slice(0, 300), s.source.slice(0, 80), Math.min(s.published, Date.now()), Date.now(), s.topic).run();
    added += r.meta.changes ?? 0;
  }
  return { added, feeds };
}
