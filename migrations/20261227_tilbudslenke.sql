-- ============================================================================
-- TilbudsMaskinen — tilbudet som lenke til kunden
--
-- Kjøres manuelt i Supabase Dashboard > SQL Editor FØR koden legges ut.
-- Trygg å kjøre om igjen. Lager to nye tabeller; ingen eksisterende rad endres.
--
--   tilbud_lenker    — én lenke per tilbud. `innhold` er en KOPI av det kunden
--                      ser. Endres tilbudet etterpå, står kopien urørt til
--                      håndverkeren deler på nytt, og da øker `versjon`.
--   tilbud_meldinger — spørsmål og ønsker fra kunden.
-- ============================================================================

create table if not exists public.tilbud_lenker (
  id uuid primary key default gen_random_uuid(),
  tilbud_id uuid not null unique references public.tilbud(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  versjon integer not null default 1,
  innhold jsonb not null,
  gyldig_til date not null,
  delt_at timestamptz not null default now(),
  apnet_at timestamptz,
  godtatt_at timestamptz,
  godtatt_navn text,
  godtatt_epost text,
  -- Kunden ba om at arbeidet starter før angrefristen er ute.
  tidlig_start boolean not null default false,
  bekreftelse_sendt_at timestamptz,
  angret_at timestamptz,
  trukket_at timestamptz
);

create index if not exists tilbud_lenker_user_id_idx on public.tilbud_lenker (user_id);

create table if not exists public.tilbud_meldinger (
  id uuid primary key default gen_random_uuid(),
  lenke_id uuid not null references public.tilbud_lenker(id) on delete cascade,
  type text not null check (type in ('sporsmal', 'endring')),
  tekst text not null,
  kontakt text,
  created_at timestamptz not null default now()
);

create index if not exists tilbud_meldinger_lenke_id_idx on public.tilbud_meldinger (lenke_id);

-- Ingen policyer: all tilgang går via service_role på serveren.
alter table public.tilbud_lenker enable row level security;
alter table public.tilbud_meldinger enable row level security;

-- PostgREST må lese skjemaet på nytt, ellers finner ikke API-et tabellene.
notify pgrst, 'reload schema';
