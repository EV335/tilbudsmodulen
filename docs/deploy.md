# Drift og utlegging

Appen ligger på Vercel og på https://tilbudsmaskinen.no. Alt som merges til
`master`, legges ut av seg selv.

## Legge ut en endring

1. `npm run typecheck` og `npm run test:pris`
2. `NEXT_DIST_DIR=.next-build npx next build`
3. Er det en ny fil i `migrations/`: kjør den i Supabase SQL Editor **før** merge
4. Merge til `master`, og åpne siden når Vercel er ferdig

## Miljøvariabler i Vercel

Endrer du en variabel, må du legge ut på nytt før den gjelder.

| Variabel | Merknad |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Full tilgang til databasen, bare på serveren |
| `NEXTAUTH_SECRET` | Byttes den, blir alle logget ut |
| `NEXTAUTH_URL`, `APP_URL` | `https://tilbudsmaskinen.no`. Feil verdi gir døde lenker hos kunden, uten at noe feiler synlig |
| `EMAIL_SERVER_HOST`, `EMAIL_SERVER_PORT`, `EMAIL_SERVER_USER`, `EMAIL_SERVER_PASSWORD`, `EMAIL_FROM` | Resend |
| `ALLOWED_EMAILS` | Hvem som får logge inn. Er den tom, slipper alle inn |
| `OPENAI_API_KEY` | Trengs for å lese plantegninger |
| `OPENAI_PLAN_MODELL` | Valgfri, bytter modell for plantegninger |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` | Se [payments-setup.md](payments-setup.md) |
| `CRON_SECRET`, `VARSEL_EPOST` | Se «Hold basen i live» |

## Gi noen tilgang

Legg adressen i `ALLOWED_EMAILS`, kommaseparert. `@firma.no` slipper inn et helt
domene. Legg ut på nytt. Fjernes en adresse, mister den tilgangen med én gang
etter neste utlegging, også om personen alt er logget inn.

## Domenet

DNS ligger hos Domeneshop. A-posten for `tilbudsmaskinen.no` peker til Vercel.
Ikke rør postene under `send.` og `resend._domainkey`: de signerer e-posten.

## Ny database fra bunnen

`npm run nyttprosjekt` lager et nytt Supabase-prosjekt, `npm run oppsett` fyller et
som finnes. Begge viser planen først og trenger `SUPABASE_ACCESS_TOKEN`.

---

## Hold basen i live — og få beskjed når den ikke er

**Dette er ikke en valgfri finpuss.** Supabases free-plan pauser prosjektet
etter rundt én uke uten aktivitet. Det skjedde i slutten av august 2026, og
appen lå nede i **fem uker uten at noen merket det**.

Grunnen til at ingen merket det er verdt å feste seg ved: forsiden og
`/logg-inn` er statiske og svarte 200 hele tiden. Det som var dødt var alt som
rører databasen — altså betalingslenken en kunde kan ha liggende i innboksen i
flere uker før han bruker den.

### Hva som er bygget

`vercel.json` planlegger ett kall i døgnet til `/api/cron/holdliv`. Ruten gjør
to ting:

1. **Ett oppslag mot databasen.** Det holder prosjektet aktivt. Oppslaget er en
   `count`-spørring uten rader — vi trenger aktivitet, ikke data.
2. **Feiler oppslaget, går det e-post.** Dette er den viktigste halvdelen: en
   cron-jobb som slutter å virke sier ingenting av seg selv, og det er nettopp
   da basen pauses. Uten varselet ville neste pause vært like usynlig som den
   forrige.

Ruten svarer alltid `200` når den selv virker — også når basen er nede. Vercel
prøver ikke cron-kall på nytt, så en 500 ville bare gjort utfallet vanskeligere
å lese i loggen. Status står i svarkroppen.

### To env-variabler hos Vercel

```
CRON_SECRET=<noe langt og tilfeldig>
VARSEL_EPOST=deg@firma.no
```

**`CRON_SECRET`** gjør at bare Vercels egen cron kan kalle ruten. Setter du den,
sender Vercel den automatisk som `Authorization: Bearer ...` — du trenger ikke
gjøre noe mer.

Er den **ikke** satt, slipper kallet gjennom likevel. Det er et bevisst valg:
alternativet — avvis alltid uten hemmelighet — betyr at en glemt variabel gir
401 hver dag, ingen oppslag mot basen, og en pause ingen får varsel om, siden
varselet sendes av samme rute. Feilen ville slått ut i presis den retningen vi
prøver å unngå. Ruten returnerer ingen data, så en åpen variant er til å leve
med.

**`VARSEL_EPOST`** er hvem som får beskjed. **Sett den.** Er den ikke satt,
brukes første konkrete adresse i `ALLOWED_EMAILS` — og den lista inneholder
kollegaer, ikke bare deg. Da kan feil person få
«databasen svarer ikke» klokka sju om morgenen.

Står det bare domeneregler (`@firma.no`) i lista, finnes ingen mottaker i det
hele tatt — da logger ruten det i Vercel-loggen i stedet, og ingen får e-post.

### Sjekk at den virker

Vercel → prosjektet → **Cron Jobs** viser jobben og siste kjøring. Du kan også
kalle den selv:

```bash
curl -s https://tilbudsmaskinen.no/api/cron/holdliv -H "Authorization: Bearer $CRON_SECRET"
```

Svaret er `{"oppe":true,"ms":...}` når alt står som det skal.

### Prøv varslingen med vilje

Den ene stien som ellers aldri blir prøvd er den som betyr noe: at e-posten
faktisk kommer frem når basen er borte. Den kan ikke testes ved å vente på at
det skjer — da er det for sent.

```bash
curl -s "https://tilbudsmaskinen.no/api/cron/holdliv?prove=1" -H "Authorization: Bearer $CRON_SECRET"
```

Tvinger nede-grenen uten å røre databasen, og sender et varsel som er tydelig
merket som prøve. Svaret sier hvem det gikk til.

### En vakt som står utenfor

`/api/helse` svarer **200** `{"oppe":true}` eller **503** `{"oppe":false}`, og
rører basen for å finne ut hvilken. Den er **åpen med vilje** — en ekstern
uptime-tjeneste kan ikke sende en hemmelighet. Den returnerer ingenting om
innholdet i basen.

Hullet den lukker: nedevarselet over sendes av den samme cron-jobben som gjør
sjekken. Slutter jobben å kjøre, stopper varslene samtidig — og da er det
ingenting igjen som sier fra. Et øye utenfor Vercel ser begge deler.

Sett opp en gratis overvåking (UptimeRobot e.l.):

| Felt | Verdi |
|---|---|
| Type | HTTPS |
| URL | `https://tilbudsmaskinen.no/api/helse` |
| Intervall | 5 minutter |
| Varsel til | din e-post |

503 er med vilje, ikke 200 med `oppe: false`: en uptime-vakt leser
statuskoden.

### Det dette ikke løser

Hobby-planen hos Vercel kjører cron-jobber **én gang i døgnet**, innenfor timen
du har oppgitt. Det er rikelig mot en grense på én uke. Men merk at jobben bare
kjører så lenge prosjektet er deployet hos Vercel — tar du appen ned der, er
pausevernet borte også.
