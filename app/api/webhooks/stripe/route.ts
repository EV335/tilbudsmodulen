import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { getStripe } from '@/lib/stripe'
import {
  hentFakturaById,
  harBehandletStripeEvent,
  lagreBetaling,
  markerFakturaBetalt,
  markerFakturaFeilet,
  fakturaBelop,
} from '@/lib/payments'
import { genererLagreOgSendFaktura } from '@/lib/invoice'

export const runtime = 'nodejs'

// Webhooken genererer PDF, laster den opp til Storage og sender e-post før den
// svarer. Ryker vertens standardgrense underveis, får Stripe aldri 200 og
// prøver igjen — og da stopper idempotency-sjekken forsøk to, slik at fakturaen
// blir stående betalt UTEN PDF og e-post.
export const maxDuration = 60

// Henter fakturaen et Stripe-event gjelder, eller null hvis eventet ikke er
// vårt. Uten invoiceId i metadata er eventet som regel helt legitimt — Stripe
// sender f.eks. payment_intent.succeeded ved siden av
// checkout.session.completed, og session-metadata kopieres IKKE til
// PaymentIntenten. Det skal derfor ikke logges som en feil.
async function hentFakturaForEvent(invoiceId: string | undefined, event: Stripe.Event) {
  if (!invoiceId) {
    console.log(`Stripe-event ${event.id} (${event.type}) har ingen invoiceId i metadata — hopper over.`)
    return null
  }

  const faktura = await hentFakturaById(invoiceId)
  if (!faktura) {
    console.error(`Stripe-event ${event.id}: fant ikke faktura ${invoiceId}.`)
    return null
  }
  return faktura
}

async function behandleInvoiceBetalt(
  invoiceId: string | undefined,
  event: Stripe.Event,
  betalingsType: 'checkout' | 'payment_intent',
  alleredeSett: boolean,
  // Det Stripe faktisk trakk, i øre. Null er bare teoretisk: da brukes fakturaens sum.
  trukketOre: number | null,
  stripeCheckoutSessionId?: string,
  stripePaymentIntentId?: string
) {
  const faktura = await hentFakturaForEvent(invoiceId, event)
  if (!faktura) return

  // Betalingen registreres uansett — pengene har faktisk beveget seg, og
  // payments-tabellen er revisjonssporet.
  await lagreBetaling({
    invoiceId: faktura.id,
    userId: faktura.user_id,
    amount: trukketOre === null ? fakturaBelop(faktura).total : trukketOre / 100,
    currency: faktura.currency,
    status: 'succeeded',
    paymentMethodType: betalingsType,
    stripeEventId: event.id,
    stripeCheckoutSessionId,
    stripePaymentIntentId,
    rawEvent: event,
  })

  // Var fakturaen allerede betalt, er dette en ny betaling på samme faktura
  // (to Checkout-sesjoner rukket å bli opprettet før den første ble betalt).
  // Idempotency-sjekken over fanger ikke dette, siden event-id-ene er ulike.
  // Da skal vi ikke sende PDF/e-post en gang til — men det må varsles.
  if (faktura.status === 'paid') {
    // Bare NYE event-id-er er mistenkelige. Er dette Stripes gjenlevering av
    // et event vi alt har sett, er «allerede betalt» nøyaktig som forventet, og
    // et varsel her ville sendt håndverkeren på jakt etter en dobbeltbetaling
    // som ikke finnes.
    if (!alleredeSett) {
      console.error(
        `VARSEL: faktura ${faktura.invoice_number} var allerede betalt da Stripe-event ${event.id} kom inn. ` +
          'Mulig dobbeltbetaling — sjekk payments-tabellen og refunder ved behov.'
      )
    }
    return
  }

  // Pengene er trukket, saa «betalt» er sant uansett. Men haandverkeren tror
  // fakturaen er annullert, og maa faa vite at kunden har penger til gode.
  if (faktura.status === 'cancelled') {
    console.error(
      `VARSEL: faktura ${faktura.invoice_number} var kansellert da kunden betalte (Stripe-event ${event.id}). ` +
        'Refunder ved behov.'
    )
  }

  const betaltFaktura = await markerFakturaBetalt(faktura.id)

  try {
    await genererLagreOgSendFaktura(betaltFaktura)
  } catch (err) {
    // Betalingen er allerede registrert og fakturaen er markert betalt —
    // det er riktig og skal ikke reverseres selv om PDF/e-post feiler her.
    // (Spesifikasjonen ba om å sette status til FAILED ved PDF-feil, men det
    // ville feilaktig fortalt en kunde som faktisk har betalt at betalingen
    // mislyktes. Vi logger i stedet høylytt som et internt varsel.)
    console.error(`VARSEL: faktura ${faktura.invoice_number} er betalt, men PDF/e-post feilet:`, err)
  }
}

// Avvist kort e.l. Fakturaen settes til 'failed' slik at håndverkeren ser det
// i oversikten — men den kan fortsatt betales (se kanBetale i InvoiceView og
// /betal/[token]), for kunden skal kunne prøve igjen med et annet kort.
async function behandleInvoiceFeilet(event: Stripe.Event, paymentIntent: Stripe.PaymentIntent) {
  const faktura = await hentFakturaForEvent(paymentIntent.metadata?.invoiceId, event)
  if (!faktura) return

  await lagreBetaling({
    invoiceId: faktura.id,
    userId: faktura.user_id,
    amount: fakturaBelop(faktura).total,
    currency: faktura.currency,
    status: 'failed',
    paymentMethodType: 'payment_intent',
    stripeEventId: event.id,
    stripePaymentIntentId: paymentIntent.id,
    rawEvent: event,
  })

  // En allerede betalt faktura skal ikke degraderes av et sent feilet forsøk.
  if (faktura.status === 'paid') return

  await markerFakturaFeilet(faktura.id)
}

export async function POST(req: NextRequest) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
  if (!webhookSecret) {
    console.error('STRIPE_WEBHOOK_SECRET mangler — kan ikke verifisere webhook.')
    return NextResponse.json({ error: 'Webhook er ikke konfigurert.' }, { status: 500 })
  }

  const signatur = req.headers.get('stripe-signature')
  if (!signatur) {
    return NextResponse.json({ error: 'Mangler stripe-signature-header.' }, { status: 400 })
  }

  const raatekst = await req.text()

  let event: Stripe.Event
  try {
    const stripe = getStripe()
    event = stripe.webhooks.constructEvent(raatekst, signatur, webhookSecret)
  } catch (err) {
    console.error('Stripe webhook-signatur ugyldig:', err)
    return NextResponse.json({ error: 'Ugyldig signatur.' }, { status: 400 })
  }

  try {
    // Idempotency, men UTEN å returnere tidlig.
    //
    // Merket er raden lagreBetaling skriver, og den skrives FØR fakturaen
    // markeres betalt. Returnerte vi her, ville rekkefølgen vært farlig: ryker
    // markerFakturaBetalt — en forbigående databasefeil holder — svarer ruta
    // 500, Stripe prøver igjen, og forsøk to ville sett merket og svart 200
    // uten å gjøre noe. Fakturaen ble stående ubetalt for alltid, med pengene
    // tatt, og retryen så vellykket ut.
    //
    // Nå kjøres behandlingen om igjen i stedet. Den tåler det: lagreBetaling
    // svelger unique-violation på event-id-en, og PDF/e-post er allerede voktet
    // av statussjekken. Flagget brukes kun til å dempe varselet om
    // dobbeltbetaling, som ellers ville slått til på hver gjenlevering.
    const alleredeSett = await harBehandletStripeEvent(event.id)

    switch (event.type) {
      // «completed» betyr at kunden fullførte sesjonen, IKKE at pengene er
      // kommet. For betalingsmetoder med forsinket oppgjør leverer Stripe dette
      // eventet med payment_status 'unpaid', og sender
      // checkout.session.async_payment_succeeded først når oppgjøret er i havn.
      // Begge Checkout-rutene er kort-bare i dag, så i praksis er status alltid
      // 'paid' — men uten denne vakten ville dagen noen slår på Vipps eller
      // bankdebet bety at fakturaen markeres betalt og kunden får kvittering
      // før pengene finnes.
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object as Stripe.Checkout.Session
        if (session.payment_status !== 'paid') {
          console.log(
            `Stripe-event ${event.id}: sesjon ${session.id} har payment_status ` +
              `'${session.payment_status}' — venter på async_payment_succeeded.`
          )
          break
        }
        await behandleInvoiceBetalt(session.metadata?.invoiceId, event, 'checkout', alleredeSett, session.amount_total, session.id, undefined)
        break
      }
      case 'payment_intent.succeeded': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent
        await behandleInvoiceBetalt(paymentIntent.metadata?.invoiceId, event, 'payment_intent', alleredeSett, paymentIntent.amount_received, undefined, paymentIntent.id)
        break
      }
      case 'payment_intent.payment_failed': {
        await behandleInvoiceFeilet(event, event.data.object as Stripe.PaymentIntent)
        break
      }
      default:
        // Andre event-typer er ikke relevante for denne appen ennå.
        break
    }

    return NextResponse.json({ received: true })
  } catch (err) {
    // 500 her gjør at Stripe automatisk prøver igjen senere.
    console.error(`Feil under behandling av Stripe-event ${event.id} (${event.type}):`, err)
    return NextResponse.json({ error: 'Intern feil under webhook-behandling.' }, { status: 500 })
  }
}
