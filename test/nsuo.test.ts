import { describe, it, expect } from "vitest";
import { parseFeed, titleKey } from "../src/news";
import { jpegHasExif, scrubVideo, sniff } from "../src/media";

const rss = (items: string) => `<rss><channel>${items}</channel></rss>`;
const item = (t: string, d = "") => `<item><title><![CDATA[${t}]]></title><link>https://x.test/${encodeURIComponent(t)}</link><pubDate>Thu, 03 Dec 2026 10:00:00 GMT</pubDate><description>${d}</description></item>`;

describe("news", () => {
  it("keeps galamsey stories and drops the rest", () => {
    const out = parseFeed(rss(item("NAIMOS seizes 12 excavators in Amansie") + item("Black Stars squad named") + item("Cybersecurity summit opens", "galamsey")), "https://www.myjoyonline.com/feed/");
    expect(out.map((s) => s.title)).toEqual(["NAIMOS seizes 12 excavators in Amansie"]);
    expect(out[0].source).toBe("myjoyonline.com");
  });
  it("splits the outlet off Google News titles", () => {
    const [s] = parseFeed(rss(item("Galamsey: Pra river turns brown again - Ghana News Agency")), "https://news.google.com/rss/search?q=galamsey");
    expect(s.title).toBe("Galamsey: Pra river turns brown again");
  });
  it("treats near-identical headlines as one story", () => {
    expect(titleKey("Galamsey: Pra river turns brown again!")).toBe(titleKey("Galamsey - Pra River turns brown again"));
  });
});

describe("media", () => {
  it("knows files by their bytes, not their name", () => {
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniff(new TextEncoder().encode("<html>"))).toBeNull();
  });
  it("spots EXIF in a JPEG", () => {
    expect(jpegHasExif(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 4, 0, 0, 0xff, 0xda]))).toBe(true);
    expect(jpegHasExif(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xda]))).toBe(false);
  });
  it("wipes the GPS string from a phone video", () => {
    const gps = "+05.6116-001.5497/";
    const box = new Uint8Array(8 + 4 + gps.length);
    const size = box.length;
    box.set([0, 0, 0, size, 0xa9, 0x78, 0x79, 0x7a], 0);
    box.set(new TextEncoder().encode(gps), 12);
    const file = new Uint8Array([...new Uint8Array(20), ...box, ...new Uint8Array(20)]);
    expect(scrubVideo(file)).toBe(1);
    expect(new TextDecoder().decode(file)).not.toContain("05.6116");
  });
});

describe("topics", () => {
  it("drops stories that only mention galamsey in the body", () => {
    const out = parseFeed(rss(item("Cyberattacks and new cedi notes up for discussion", "also galamsey")), "https://www.bing.com/news/search?q=galamsey&format=rss");
    expect(out).toHaveLength(0);
  });
  it("tags health stories", () => {
    const [s] = parseFeed(rss(item("Galamsey: children in mining areas now need dialysis, doctors say")), "https://gna.org.gh/feed/");
    expect(s.topic).toBe("health");
  });
});

describe("bing", () => {
  it("unwraps Bing redirect links and keeps the outlet name", () => {
    const xml = `<rss><channel><item><title>Galamsey: Navy to set up river bases</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fwww.adomonline.com%2fnavy-bases%2f&amp;c=1</link><pubDate>Fri, 04 Dec 2026 12:58:00 GMT</pubDate><News:Source>Adomonline.com</News:Source></item></channel></rss>`;
    const [s] = parseFeed(xml, "https://www.bing.com/news/search?q=galamsey&format=rss");
    expect(s.url).toBe("https://www.adomonline.com/navy-bases/");
    expect(s.source).toBe("Adomonline.com");
  });
});
