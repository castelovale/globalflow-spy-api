import { pool, q } from "./db.js";
import { collectClickBank, collectDigistore } from "./collectors/feeds.js";
import { collectMeta } from "./collectors/meta.js";
import { collectPages } from "./collectors/pages.js";
import { enrichTraffic } from "./enrich.js";

const COLLECTORS = [["clickbank", collectClickBank], ["digistore24", collectDigistore], ["meta_ads", collectMeta], ["pages", collectPages]];
let running = false;

export async function runPipeline() {
  if (running) return console.log("[pipeline] ja em execucao");
  running = true;
  const runStart = new Date();
  try {
    const settled = await Promise.allSettled(COLLECTORS.map(([, fn]) => fn()));
    let items = [];
    settled.forEach((r, i) => r.status === "fulfilled" ? items.push(...r.value) : console.error(`[collector:${COLLECTORS[i][0]}]`, r.reason?.message));
    if (!items.length) return console.warn("[pipeline] nenhum item coletado; estados nao alterados");
    items = await enrichTraffic(items);
    await persist(items, runStart);
    await computeStates(runStart, [...new Set(items.map((i) => i.source))]);
    console.log(`[pipeline] ${items.length} itens em ${((Date.now() - runStart) / 1000).toFixed(1)}s`);
  } finally { running = false; }
}

async function persist(items, runStart) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    for (const it of items) {
      const { rows } = await c.query(
        `INSERT INTO offers (source, external_id, name, domain, platform, niche, commission_usd, affiliation, first_seen_at, last_seen_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)
         ON CONFLICT (source, external_id) DO UPDATE SET name = EXCLUDED.name,
           domain = COALESCE(EXCLUDED.domain, offers.domain), platform = EXCLUDED.platform,
           niche = COALESCE(EXCLUDED.niche, offers.niche), commission_usd = COALESCE(EXCLUDED.commission_usd, offers.commission_usd),
           affiliation = COALESCE(EXCLUDED.affiliation, offers.affiliation), last_seen_at = $9
         RETURNING id`,
        [it.source, it.externalId, it.name, it.domain ?? null, it.platform, it.niche ?? null, it.commissionUsd ?? null, it.affiliation ?? null, runStart]);
      await c.query(`INSERT INTO snapshots (offer_id, captured_at, rank, score, traffic_k, ad_count, raw) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [rows[0].id, runStart, it.rank ?? null, it.score ?? null, it.trafficK ?? null, it.adCount ?? null, it.raw ? JSON.stringify(it.raw) : null]);
    }
    await c.query("COMMIT");
  } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
}

// Compara o snapshot atual com o de ~24h atras (mais recente com pelo menos 20h de idade, ate 48h).
async function computeStates(runStart, sources) {
  const bootstrap = !(await q(`SELECT 1 FROM snapshots WHERE captured_at <= $1::timestamptz - interval '20 hours' LIMIT 1`, [runStart])).rowCount;
  const cur = (await q(
    `SELECT s.offer_id, s.score, o.first_seen_at,
       (SELECT p.score FROM snapshots p WHERE p.offer_id = s.offer_id
          AND p.captured_at <= $1::timestamptz - interval '20 hours' AND p.captured_at >= $1::timestamptz - interval '48 hours'
          ORDER BY p.captured_at DESC LIMIT 1) AS prev_score,
       EXISTS (SELECT 1 FROM snapshots p WHERE p.offer_id = s.offer_id AND p.captured_at < $1::timestamptz - interval '20 hours') AS had_history
     FROM snapshots s JOIN offers o ON o.id = s.offer_id WHERE s.captured_at = $1`, [runStart])).rows;
  const upsert = (id, status, pct) => q(
    `INSERT INTO offer_state (offer_id, status, change_pct, computed_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (offer_id) DO UPDATE SET status = EXCLUDED.status, change_pct = EXCLUDED.change_pct, computed_at = now()`, [id, status, pct]);
  for (const r of cur) {
    let status = "ESTÁVEL", pct = 0;
    if (!bootstrap) {
      if (!r.had_history) { if (new Date(r.first_seen_at) > new Date(runStart - 30 * 3600e3)) status = "NOVA ENTRADA"; }
      else if (r.prev_score != null && +r.prev_score > 0 && r.score != null) {
        pct = (+r.score / +r.prev_score - 1) * 100;
        if (pct > 30) status = "HOT / ESCALANDO";
      }
    }
    await upsert(r.offer_id, status, Math.round(pct));
  }
  if (bootstrap) return console.log("[pipeline] primeira execucao: sem historico de 24h, status = ESTÁVEL");
  const gone = (await q(`SELECT id FROM offers WHERE source = ANY($2) AND last_seen_at < $1 AND last_seen_at >= $1::timestamptz - interval '48 hours'`, [runStart, sources])).rows;
  for (const g of gone) await upsert(g.id, "SAIU DE ESCALA", -100);
}
