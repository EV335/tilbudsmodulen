# TilbudsMaskinen: status

Sist oppdatert 28. desember 2026. Dette er bare hvor vi står nå. Den gamle
loggen, punkt 1–58, ligger i git: `git show d82fafe:CURRENT_TASK.md`.

## Tilstand

| | |
|---|---|
| Produksjon | https://tilbudsmaskinen.no, Vercel legger ut `master` av seg selv |
| Database | Supabase, free-plan. `/api/cron/holdliv` holder den våken |
| E-post | Resend via SMTP, fra `noreply@tilbudsmaskinen.no` |
| Betaling | Kortbetaling er av i produksjon til Stripe har live-nøkler. Kunden betaler til kontonummeret |
| Innlogging | Bare adressene i `ALLOWED_EMAILS` |
| AI | OpenAI leser plantegninger og skriver innledningen. Prisen regnes alltid av koden |

## Hva som er bygget siden oktober

- Tilbud med rom, vilkår, betalingsplan og mva lagt på toppen
- Rom fra plantegning (PDF eller bilde)
- Tilbudet som lenke til kunden: 3D av boligen, spørsmål, endringer, godta og angre
- Egne farger per rom og per vegg i 3D
- Faktura uten kortbetaling, delfakturaer, og sperre mot å fakturere mer enn tilbudet

## Venter på maleren

1. Logge inn og fylle ut «Mitt firma»
2. Lage det første ekte tilbudet
3. Fortelle hvor lang tid det tok, og hva som måtte rettes

## Gjenstår for eieren

- `VARSEL_EPOST` og `CRON_SECRET` i Vercel
- Live-nøkler hos Stripe når kortbetaling skal på
- Stripe Connect før andre enn eieren tar imot kortbetaling: i dag går alt til én konto
- Rotere nøklene som har ligget i klartekst
- Få en jurist til å lese teksten om angrerett

## Kjente begrensninger

- Faktura-PDF-ene ligger i en åpen mappe. Adressen kan ikke gjettes, men den som har lenken, kan åpne den.
- Tabellen `public.kunder` er ikke i bruk. Appen bruker `public.customers`.
- `overrides` i package.json holder `postcss` (under next) og `nodemailer` (under next-auth) på trygge versjoner. next-auth 4 støtter offisielt bare nodemailer 7, så innlogging må prøves når en av dem oppgraderes. Fjern dem når pakkene selv krever trygge versjoner.
- Ingen eksport til regnskapsprogram.

## Slik jobber vi

- Nye hemmeligheter limes aldri inn i chatten. Eieren redigerer `.env.local` selv.
- `npm run typecheck` og `npm run test:pris` skal være grønne før noe legges ut.
- Migrasjoner kjøres før koden som trenger dem.
