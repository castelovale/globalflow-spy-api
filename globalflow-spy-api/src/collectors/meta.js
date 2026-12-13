// Meta Ad Library API (oficial). Atencao: fora da UE/Reino Unido a API cobre apenas anuncios politicos/sociais;
// para anuncios comerciais use paises da UE/UK em META_COUNTRIES ou um provedor terceiro.
const TOP = +process.env.TOP_N || 50;
const MIN_ADS = +process.env.META_MIN_ADS || 5;
const isDomain = (s) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s || "");

export async function collectMeta() {
  const token = process.env.META_ACCESS_TOKEN;
  if (!token) return [];
  const ver = process.env.META_GRAPH_VERSION || "v21.0";
  const countries = JSON.stringify((process.env.META_COUNTRIES || "GB,DE,FR").split(",").map((s) => s.trim()));
  const kws = (process.env.META_KEYWORDS || "limited stock,watch free presentation,desconto exclusivo").split(",").map((s) => s.trim()).filter(Boolean);
  const pages = new Map();
  for (const kw of kws) {
    const u = new URL(`https://graph.facebook.com/${ver}/ads_archive`);
    u.search = new URLSearchParams({
      access_token: token, search_terms: kw, ad_type: "ALL", ad_active_status: "ACTIVE",
      ad_reached_countries: countries, limit: "100",
      fields: "id,page_id,page_name,ad_creative_link_captions,ad_delivery_start_time",
    }).toString();
    let next = u.toString();
    for (let i = 0; i < 3 && next; i++) {
      const res = await fetch(next, { signal: AbortSignal.timeout(20000) });
      const j = await res.json();
      if (!res.ok) throw new Error(`Meta API: ${j.error?.message || res.status}`);
      for (const ad of j.data || []) {
        const p = pages.get(ad.page_id) || { name: ad.page_name, domain: null, ads: new Set(), kws: new Set() };
        p.ads.add(ad.id); p.kws.add(kw);
        const cap = ad.ad_creative_link_captions?.[0];
        if (!p.domain && isDomain(cap)) p.domain = cap.toLowerCase();
        pages.set(ad.page_id, p);
      }
      next = j.paging?.next;
    }
  }
  return [...pages]
    .map(([id, p]) => ({ source: "meta_ads", externalId: String(id), name: p.name, domain: p.domain, platform: "Meta Ads", adCount: p.ads.size, score: p.ads.size, raw: { keywords: [...p.kws] } }))
    .filter((x) => x.adCount >= MIN_ADS)
    .sort((a, b) => b.adCount - a.adCount).slice(0, TOP)
    .map((x, i) => ({ ...x, rank: i + 1 }));
}
