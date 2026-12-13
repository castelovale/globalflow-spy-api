// Monitora paginas publicas listadas em WATCH_PAGES e extrai links de checkout (Hotmart, Kiwify, BuyGoods, MaxWeb).
// Respeita robots.txt, usa User-Agent identificado e espera 1,5 s entre requisicoes.
import * as cheerio from "cheerio";
import robotsParser from "robots-parser";

const UA = process.env.USER_AGENT || "GlobalFlowSpyBot/1.0";
// Padroes de checkout. Os de BuyGoods e MaxWeb sao um ponto de partida: valide contra links reais.
const PATTERNS = [
  { platform: "Hotmart", re: /https?:\/\/pay\.hotmart\.com\/([A-Za-z0-9]+)/g },
  { platform: "Kiwify", re: /https?:\/\/pay\.kiwify\.com\.br\/([A-Za-z0-9]+)/g },
  { platform: "BuyGoods", re: /https?:\/\/(?:www\.)?buygoods\.com\/secure\/[^\s"'<>]*?product_codename=([A-Za-z0-9_-]+)/g },
  { platform: "MaxWeb", re: /https?:\/\/(?:[a-z0-9-]+\.)*maxweb\.com\/[^\s"'<>]*?(?:offer|product)[=/]([A-Za-z0-9_-]+)/g },
];
const robots = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function allowed(url) {
  const { origin } = new URL(url);
  if (!robots.has(origin)) {
    let txt = "";
    try { const r = await fetch(origin + "/robots.txt", { headers: { "user-agent": UA }, signal: AbortSignal.timeout(10000) }); if (r.ok) txt = await r.text(); } catch {}
    robots.set(origin, robotsParser(origin + "/robots.txt", txt));
  }
  return robots.get(origin).isAllowed(url, UA) !== false;
}

export async function collectPages() {
  const watch = JSON.parse(process.env.WATCH_PAGES || "[]");
  const out = new Map();
  for (const w of watch) {
    try {
      if (!(await allowed(w.url))) { console.warn("[pages] bloqueado por robots.txt:", w.url); continue; }
      const res = await fetch(w.url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) continue;
      const html = await res.text();
      const title = cheerio.load(html)("title").first().text().trim().slice(0, 120);
      for (const { platform, re } of PATTERNS) {
        for (const m of html.matchAll(re)) {
          const key = `${platform}:${m[1]}`;
          if (!out.has(key)) out.set(key, {
            source: platform.toLowerCase() + "_pages", externalId: m[1], name: title || `${platform} ${m[1]}`,
            domain: new URL(w.url).hostname.replace(/^www\./, ""), platform, affiliation: "Por solicitação",
            score: 1, raw: { page: w.url, checkout: m[0] },
          });
        }
      }
    } catch (e) { console.warn("[pages]", w.url, e.message); }
    await sleep(1500);
  }
  return [...out.values()];
}
