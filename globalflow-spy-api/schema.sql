create table if not exists offers (
  id bigserial primary key,
  source text not null,
  external_id text not null,
  name text not null,
  domain text,
  platform text not null,
  niche text,
  commission_usd numeric,
  affiliation text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (source, external_id)
);
create table if not exists snapshots (
  id bigserial primary key,
  offer_id bigint not null references offers(id) on delete cascade,
  captured_at timestamptz not null,
  rank int,
  score numeric,        -- indice de momentum: gravity (ClickBank), 100/rank, nº de anuncios ativos ou 1 (presenca)
  traffic_k numeric,    -- visitas mensais em milhares (opcional, via SimilarWeb)
  ad_count int,
  raw jsonb
);
create index if not exists snapshots_offer_time on snapshots (offer_id, captured_at desc);
create index if not exists snapshots_time on snapshots (captured_at);
create table if not exists offer_state (
  offer_id bigint primary key references offers(id) on delete cascade,
  status text not null,  -- NOVA ENTRADA | HOT / ESCALANDO | SAIU DE ESCALA | ESTÁVEL
  change_pct numeric not null default 0,
  computed_at timestamptz not null default now()
);
-- Supabase: bloqueia acesso publico via REST (a API Node conecta como role postgres e ignora RLS)
alter table offers enable row level security;
alter table snapshots enable row level security;
alter table offer_state enable row level security;
