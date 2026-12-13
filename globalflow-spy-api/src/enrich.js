// Opcional: trafego mensal real via SimilarWeb (consome creditos). Cache de 7 dias no proprio banco.
import { q } from "./db.js";

const ym = (back) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() - back, 1); return d.toISOString().slice(0, 7); };

export async function enrichTraffic(items) {
  const key = process.env.SIMILARWEB_API_KEY;
  if (!key) return items;
  const cached = new Map((await q(`SELECT DISTINCT ON (o.domain) o.domain, s.traffic_k, s.captured_at
    FROM offers o JOIN snapshots s ON s.offer_id = o.id
    WHERE s.traffic_k IS NOT NULL AND o.domain IS NOT NULL ORDER BY o.domain, s.captured_at DESC`)).rows.map((r) => [r.domain, r]));
  let budget = +process.env.SIMILARWEB_MAX_PER_RUN || 20;
  for (const it of items) {
    if (!it.domain || it.domain.endsWith("hop.clickbank.net")) continue;
    const c = cached.get(it.domain);
    if (c && Date.now() - new Date(c.captured_at) < 7 * 864e5) { it.trafficK = +c.traffic_k; continue; }
    if (budget-- <= 0) { if (c) it.trafficK = +c.traffic_k; continue; }
    try {
      const url = `https://api.similarweb.com/v1/website/${it.domain}/total-traffic-and-engagement/visits?api_key=${key}&start_date=${ym(1)}&end_date=${ym(1)}&granularity=monthly&main_domain_only=false&format=json`;
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      const v = (await res.json())?.visits?.[0]?.visits;
      if (res.ok && v != null) it.trafficK = v / 1000;
    } catch (e) { console.warn("[enrich]", it.domain, e.message); }
  }
  return items;
}
