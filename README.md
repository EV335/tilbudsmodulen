# TilbudsMaskinen

AI-drevet kalkulator, tilbudsgenerator og fakturering for norske håndverkere.

Next.js App Router + TypeScript + Tailwind, Supabase (Postgres + Storage) som
database, NextAuth med magic-link-innlogging, og Stripe for betaling.

## Ruter

**Offentlige** (krever ikke innlogging):
- `/` — landingsside
- `/logg-inn` — magic-link via e-post
- `/logg-inn/sjekk-e-post` — bekreftelse etter utsendt lenke
- `/betal/[token]` — **sluttkundens betalingsside**. Nås via lenken i
  faktura-e-posten/PDF-en. Tokenet (uuid på fakturaraden) *er*
  autentiseringen; siden er `noindex` og henter data fra
  `/api/public/invoices/[token]`, som kun returnerer et whitelistet utdrag av
  fakturaen — aldri hele raden.
- `/tilbud/[token]` — **tilbudet slik kunden ser det**, med 3D av boligen.
  Kunden kan spørre, be om endring, godta og angre

**Beskyttede** (håndheves av `middleware.ts`):
- `/oversikt` — forsiden for den som er logget inn
- `/calc` — lag et tilbud
- `/historikk` — lagrede tilbud
- `/historikk/invoices` — fakturaoversikt med statusfilter
- `/historikk/invoices/ny` — opprett faktura (fritt beløp eller fra et tilbud)
- `/historikk/invoices/[id]` — fakturadetalj, PDF, "send på nytt", betaling
- `/kunder` — kunderegister (privat/bedrift)
- `/historikk/etterkalkyle/[tilbudId]` — timene jobben faktisk tok
- `/innstillinger/priser` — egne satser
- `/innstillinger/firma` — firmanavn, logo, org.nr, adresse, kontonummer,
  betalingsfrist. `/innstillinger` redirecter hit.

`/result` er ikke middleware-beskyttet (leser kun `sessionStorage`), men
API-ene den bruker (`/api/calc`, `/api/tilbud`, `/api/firma`) krever gyldig
sesjon server-side.

## Betaling

Kunden betaler til kontonummeret på fakturaen, eller med kort når Stripe har
live-nøkler. Hvordan det virker, og hva som må gjøres først, står i
[docs/payments-setup.md](docs/payments-setup.md).

## Database

- [supabase/schema.sql](supabase/schema.sql) — **oppsett for et tomt
  prosjekt**. Dropper `public.users cascade` og tar dermed med seg alt annet.
  Filen har en vakt som avbryter hvis det allerede finnes brukere.
- [migrations/](migrations/) — alt som kommer etterpå, i dato-rekkefølge.
  Kjøres manuelt i Supabase SQL Editor. Nye skjemaendringer skal inn her, ikke
  i `schema.sql`.

`20260808_create_payments_invoices_customers.sql` avsluttes med en
skjemakontroll som feiler høylytt hvis tabellene finnes fra før med feil
kolonner — den fellen har utløst i praksis én gang.

## Deploy

Merge til `master` legger ut. Miljøvariabler, tilgang og overvåking står i
[docs/deploy.md](docs/deploy.md). Hvor prosjektet står, står i
[CURRENT_TASK.md](CURRENT_TASK.md).

## Kom i gang

```bash
cp .env.local.example .env.local   # fyll inn egne nøkler
npm install
npm run dev
```

Pris, rom og vilkår regnes og skrives alltid av koden. Med `OPENAI_API_KEY`
skriver AI-en bare innledningen i tilbudet ([lib/ai.ts](lib/ai.ts)); uten
nøkkelen brukes en fast innledning. Lesing av plantegninger ([lib/plantegning.ts](lib/plantegning.ts))
krever nøkkelen; `OPENAI_PLAN_MODELL` kan bytte modell.

Kunden får tilbudet som lenke (`/tilbud/<token>`) med 3D av boligen, og kan
spørre, be om endring, godta og angre ([lib/tilbudslenke.ts](lib/tilbudslenke.ts)).

For lokal webhook-testing må Stripe CLI kjøre samtidig:

```bash
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

`STRIPE_WEBHOOK_SECRET` må matche **den kjørende listen-sesjonen**, ikke
secreten fra Stripe-dashbordet.

## Merk

- Skal du bygge mens `npm run dev` kjører: `NEXT_DIST_DIR=.next-build npx next build`.
  Uten den variabelen ødelegger bygget `.next` for dev-serveren.
- `npm run typecheck` og `npm run test:pris` før du legger ut.
- Hemmeligheter hører bare hjemme i `.env.local`. Alle `.env*`-filer er unntatt fra git.
