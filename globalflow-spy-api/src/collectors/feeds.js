// ClickBank e Digistore24: feeds configuraveis por .env (nao ha URL publica fixa garantida;
// use o feed a que a sua conta tem acesso e respeite os termos de uso de cada rede).
import { XMLParser } from "fast-xml-parser";
import AdmZip from "adm-zip";

const TOP = +process.env.TOP_N || 50;
const UA = process.env.USER_AGENT || "GlobalFlowSpyBot/1.0";
const xml = new XMLParser({ ignoreAttributes: true });
const num = (v) => (v == null || v === "" ? null : Number(String(v).replace(/[^0-9.\-]/g, "")) || null);
const get = (o, path) => path.split(".").reduce((a, k) => a?.[k], o);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return null; } };

async function download(url) {
  const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`${host(url)} -> HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// Top Gravity. Confira os nomes dos campos com o seu feed (Id, Title, Gravity, Category, ...).
export async function collectClickBank() {
  const url = process.env.CLICKBANK_FEED_URL;
  if (!url) return [];
  let buf = await download(url);
  if (url.split("?")[0].endsWith(".zip")) buf = new AdmZip(buf).getEntries().find((e) => e.entryName.endsWith(".xml")).getData();
  const doc = xml.parse(buf.toString("utf8"));
  const sites = [].concat(doc?.Catalog?.Site ?? doc?.MarketplaceFeed?.Site ?? []);
  return sites
    .map((s) => ({
      source: "clickbank", externalId: String(s.Id), name: String(s.Title ?? s.Id),
      domain: `${String(s.Id).toLowerCase()}.hop.clickbank.net`, platform: "ClickBank",
      niche: s.Category ?? null, commissionUsd: num(s.AverageEarningsPerSale ?? s.InitialEarningsPerSale),
      affiliation: "Aberta", score: num(s.Gravity),
    }))
    .filter((i) => i.score != null)
    .sort((a, b) => b.score - a.score).slice(0, TOP)
    .map((i, idx) => ({ ...i, rank: idx + 1 }));
}

// Digistore24: espera JSON com lista de {id,name,url,rank,commission_usd,category,requires_approval}. Ajuste o mapeamento abaixo.
export async function collectDigistore() {
  const url = process.env.DIGISTORE_FEED_URL;
  if (!url) return [];
  const data = JSON.parse((await download(url)).toString("utf8"));
  const list = get(data, process.env.DIGISTORE_LIST_PATH || "products") ?? [];
  return list.slice(0, TOP).map((p, i) => {
    const rank = num(p.rank) ?? i + 1;
    return {
      source: "digistore24", externalId: String(p.id ?? p.product_id), name: p.name ?? p.title,
      domain: host(p.url ?? p.sales_page_url), platform: "Digistore24", niche: p.category ?? null,
      commissionUsd: num(p.commission_usd ?? p.earnings_per_sale),
      affiliation: p.requires_approval ? "Por solicitação" : "Aberta", rank, score: 100 / rank,
    };
  });
}
