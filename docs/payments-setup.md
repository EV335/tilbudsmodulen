# Betaling og fakturering

## Slik virker det

Kunden åpner `/betal/<token>` fra e-posten eller PDF-en.

| Kunde | Kortbetaling |
|---|---|
| Privat | Stripes egen betalingsside (Checkout) |
| Bedrift | Kortskjema inne på siden (Stripe Elements) |

Kortbetaling vises bare i produksjon når nøkkelen er en live-nøkkel
(`kortbetalingAktiv()` i [lib/kortbetaling.ts](../lib/kortbetaling.ts)). Til da betaler kunden
til kontonummeret, og håndverkeren registrerer betalingen selv.

- Beløpet hentes alltid fra fakturaen på serveren, aldri fra nettleseren.
- Webhooken `/api/webhooks/stripe` markerer fakturaen betalt, lagrer beløpet Stripe
  trakk, lager PDF-en og sender den.
- Samme hendelse fra Stripe kan komme flere ganger uten at noe skjer dobbelt.
- Når en faktura kanselleres eller betales til konto, stenges åpne kortbetalinger.
- Feiler e-posten etter en betaling, er fakturaen fortsatt betalt. Håndverkeren
  bruker «Send» på fakturaen.

## Miljøvariabler

| Variabel | Merknad |
|---|---|
| `STRIPE_SECRET_KEY` | Bare på serveren |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Den eneste som tåler å være synlig |
| `STRIPE_WEBHOOK_SECRET` | Lokalt: den `stripe listen` viser. I produksjon: den fra dashbordet |
| `APP_URL` | Uten den peker betalingslenkene til localhost |

## Teste lokalt

```bash
stripe login
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

Bruk testnøkler og kortet `4242 4242 4242 4242`. Prøv også:

- en privatkunde og en bedriftskunde
- `stripe events resend <id>` på en hendelse som alt er behandlet: ingen ny betaling, ingen ny e-post
- å kansellere en faktura mens betalingssiden er åpen: den skal ikke kunne betales

## Før ekte kort

1. Aktiver Stripe-kontoen og legg live-nøklene i Vercel.
2. Lag en webhook i live-modus mot `https://tilbudsmaskinen.no/api/webhooks/stripe`.
   Hendelser: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `payment_intent.succeeded`, `payment_intent.payment_failed`. Payload: Snapshot.
3. Alle betalinger går til én Stripe-konto. Skal flere håndverkere ta imot kort,
   trengs Stripe Connect først.

## Åpen mappe for PDF-er

`invoices` i Supabase Storage er offentlig. Adressene kan ikke gjettes, men de er
ikke låst. Det bør byttes til en privat mappe med tidsbegrensede lenker.
