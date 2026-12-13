import "dotenv/config";
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import cron from "node-cron";
import { q } from "./db.js";
import { runPipeline } from "./pipeline.js";

const app = express();
app.set("trust proxy", 1);
app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",") : "*" }));
app.use(rateLimit({ windowMs: 60_000, limit: 60 }));

const ST = { "NOVA ENTRADA": "Rising", "HOT / ESCALANDO": "Hot", "SAIU DE ESCALA": "Caindo", "ESTÁVEL": "Estável" };
const pct = (a, b) => (b > 0 && a != null ? Math.round((a / b - 1) * 100) : 0);
const delta = (cur, old) => !old ? 0 : cur.traffic_k != null && old.traffic_k != null ? pct(+cur.traffic_k, +old.traffic_k) : pct(+cur.score, +old.score);
const ago = (d) => `(SELECT to_jsonb(x) FROM (SELECT score, traffic_k FROM snapshots WHERE offer_id = o.id AND captured_at <= now() - interval '${d} days' ORDER BY captured_at DESC LIMIT 1) x)`;

// Formato consumido por fetchLivePlatformData() do GlobalFlow Spy: { newOffers, spikes, drops }
app.get("/api/offers", async (req, res) => {
  try {
    const limit = Math.min(+req.query.limit || 20, 100);
    const { rows } = await q(`
      SELECT o.id, o.name, o.domain, o.platform, o.niche, o.commission_usd, o.affiliation, o.first_seen_at,
             st.status, st.change_pct, cur.score AS cur_score, cur.traffic_k AS cur_traffic, cur.raw AS cur_raw,
             ${ago(30)} AS m30, ${ago(60)} AS m60, ${ago(90)} AS m90
      FROM offer_state st JOIN offers o ON o.id = st.offer_id
      JOIN LATERAL (SELECT score, traffic_k, raw FROM snapshots WHERE offer_id = o.id ORDER BY captured_at DESC LIMIT 1) cur ON true
      WHERE st.computed_at > now() - interval '3 days' AND st.status <> 'ESTÁVEL'`);
    const shaped = rows.map((r) => {
      const cur = { score: r.cur_score, traffic_k: r.cur_traffic };
      return {
        id: 3_000_000 + Number(r.id), name: r.name, dom: r.domain || "", platform: r.platform, niche: r.niche || "",
        tr: r.cur_traffic != null ? +(+r.cur_traffic).toFixed(1) : 0,
        v1: delta(cur, r.m30), v2: delta(cur, r.m60), v3: delta(cur, r.m90),
        com: r.commission_usd != null ? +r.commission_usd : null,
        st: ST[r.status], status: r.status, aff: r.affiliation || "Por solicitação",
        h24: Math.round(+r.change_pct), checkout: r.cur_raw?.checkout ?? null, firstSeen: r.first_seen_at, _s: +r.cur_score || 0,
      };
    });
    const pick = (status, cmp) => shaped.filter((o) => o.status === status).sort(cmp).slice(0, limit).map(({ _s, ...o }) => o);
    const byStrength = (a, b) => b.tr - a.tr || b._s - a._s;
    res.set("Cache-Control", "public, max-age=300");
    res.json({
      date: new Date().toISOString().slice(0, 10), generatedAt: new Date().toISOString(),
      newOffers: pick("NOVA ENTRADA", byStrength),
      spikes: pick("HOT / ESCALANDO", (a, b) => b.h24 - a.h24),
      drops: pick("SAIU DE ESCALA", byStrength),
    });
  } catch (e) { console.error(e); res.status(500).json({ error: "internal_error" }); }
});

app.get("/health", (_req, res) => res.json({ ok: true }));
app.post("/api/admin/run", (req, res) => {
  if (!process.env.ADMIN_TOKEN || req.get("x-admin-token") !== process.env.ADMIN_TOKEN) return res.status(401).json({ error: "unauthorized" });
  runPipeline().catch(console.error);
  res.status(202).json({ started: true });
});

// A cada 6 horas (00:00, 06:00, 12:00, 18:00 UTC)
cron.schedule("0 */6 * * *", () => runPipeline().catch(console.error), { timezone: "UTC" });
if (process.env.RUN_ON_START !== "false") runPipeline().catch(console.error);

app.listen(process.env.PORT || 3000, () => console.log("GlobalFlow Spy API no ar"));
