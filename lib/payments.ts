import { supabase } from '@/lib/supabase'
import { getStripe } from '@/lib/stripe'
import { fakturaBelop, type MvaLinjer } from '@/lib/mva'
import { erUuid } from '@/lib/uuid'
import { appUrl } from '@/lib/env'

// Re-eksport for server-side kallere, som allerede importerer fra payments.
export { fakturaBelop }

export type KundeType = 'privat' | 'bedrift'

export interface Kunde {
  id: string
  user_id: string
  type: KundeType
  navn: string
  epost: string | null
  telefon: string | null
  adresse: string | null
  orgnr: string | null
  stripe_customer_id: string | null
  created_at: string
}

export type FakturaStatus = 'draft' | 'pending' | 'paid' | 'failed' | 'cancelled'
type BetalingsType = 'checkout' | 'payment_intent'

export interface Faktura {
  id: string
  invoice_number: string
  user_id: string
  tilbud_id: string | null
  customer_id: string
  amount: number
  currency: string
  status: FakturaStatus
  payment_type: BetalingsType | null
  pdf_url: string | null
  stripe_checkout_session_id: string | null
  stripe_payment_intent_id: string | null
  due_date: string | null
  paid_at: string | null
  created_at: string
  public_token: string
  // Snapshot av satsen da fakturaen ble laget — endrer firmaet sats senere,
  // skal en allerede sendt faktura stå urørt. 0 = ingen mva.
  mva_sats: number
  // Om `amount` allerede inneholder mva.
  mva_inkludert: boolean
  /** Hva fakturaen gjelder. Mangler på fakturaer fra før 2026-12-26. */
  beskrivelse?: string | null
  kunde?: Kunde
}

// ---------------------------------------------------------------------------
// Kunderegister (customers)
// ---------------------------------------------------------------------------

export async function hentKunder(userId: string): Promise<Kunde[]> {
  const { data, error } = await supabase
    .from('customers')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) throw new Error(`Klarte ikke å hente kunder: ${error.message}`)
  return data as Kunde[]
}

// Vakten hoerer hjemme her, ikke i hver rute: en feilformet id ga ellers
// «invalid input syntax for type uuid» fra Postgres og ble til 500, der
// riktig svar er 404. Samme grunn som i hentFakturaByPublicToken.
export async function hentKunde(userId: string, id: string): Promise<Kunde | null> {
  if (!erUuid(id)) return null
  const { data, error } = await supabase
    .from('customers')
    .select('*')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw new Error(`Klarte ikke å hente kunde: ${error.message}`)
  return data as Kunde | null
}

export interface OpprettKundeInput {
  type: KundeType
  navn: string
  epost?: string | null
  telefon?: string | null
  adresse?: string | null
  orgnr?: string | null
}

export async function opprettKunde(userId: string, input: OpprettKundeInput): Promise<Kunde> {
  const { data, error } = await supabase
    .from('customers')
    .insert({
      user_id: userId,
      type: input.type,
      navn: input.navn,
      epost: input.epost || null,
      telefon: input.telefon || null,
      adresse: input.adresse || null,
      orgnr: input.type === 'bedrift' ? input.orgnr || null : null,
    })
    .select('*')
    .single()

  if (error) throw new Error(`Klarte ikke å opprette kunde: ${error.message}`)
  return data as Kunde
}

export async function oppdaterKunde(
  userId: string,
  id: string,
  input: OpprettKundeInput
): Promise<Kunde | null> {
  if (!erUuid(id)) return null
  const { data, error } = await supabase
    .from('customers')
    .update({
      type: input.type,
      navn: input.navn,
      epost: input.epost || null,
      telefon: input.telefon || null,
      adresse: input.adresse || null,
      orgnr: input.type === 'bedrift' ? input.orgnr || null : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('user_id', userId)
    .select('*')
    .maybeSingle()

  if (error) throw new Error(`Klarte ikke å oppdatere kunde: ${error.message}`)
  return data as Kunde | null
}

// Kaster HarFakturaerError hvis kunden er brukt på en faktura. Det er ikke en
// feil som skal skjules: invoices.customer_id har `on delete restrict` nettopp
// fordi en faktura uten kunde ikke gir mening i et regnskap.
export class KundeHarFakturaerError extends Error {
  constructor() {
    super('Kunden har fakturaer og kan ikke slettes.')
    this.name = 'KundeHarFakturaerError'
  }
}

export async function slettKunde(userId: string, id: string): Promise<void> {
  if (!erUuid(id)) return
  const { error } = await supabase.from('customers').delete().eq('id', id).eq('user_id', userId)

  // 23503 = foreign_key_violation
  if ((error as { code?: string } | null)?.code === '23503') {
    throw new KundeHarFakturaerError()
  }
  if (error) throw new Error(`Klarte ikke å slette kunde: ${error.message}`)
}

// Sikrer at kunden har en Stripe Customer-id. Oppretter i Stripe + lagrer
// på raden hvis den mangler. Kun intern — går via klargjorPaymentIntent().
async function hentEllerOpprettStripeCustomerId(kunde: Kunde): Promise<string> {
  if (kunde.stripe_customer_id) return kunde.stripe_customer_id

  const stripe = getStripe()
  const stripeCustomer = await stripe.customers.create({
    name: kunde.navn,
    email: kunde.epost || undefined,
    phone: kunde.telefon || undefined,
    metadata: { kundeId: kunde.id, userId: kunde.user_id },
  })

  const { error } = await supabase
    .from('customers')
    .update({ stripe_customer_id: stripeCustomer.id, updated_at: new Date().toISOString() })
    .eq('id', kunde.id)

  if (error) throw new Error(`Klarte ikke å lagre Stripe-kunde-id: ${error.message}`)

  return stripeCustomer.id
}

// ---------------------------------------------------------------------------
// Fakturaer (invoices)
// ---------------------------------------------------------------------------

export async function hentFakturaer(userId: string, status?: FakturaStatus): Promise<Faktura[]> {
  let query = supabase
    .from('invoices')
    .select('*, kunde:customers(*)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (status) {
    query = query.eq('status', status)
  }

  const { data, error } = await query
  if (error) throw new Error(`Klarte ikke å hente fakturaer: ${error.message}`)
  return data as unknown as Faktura[]
}

// Uscopet oppslag — brukes KUN fra webhook-handleren, som autentiserer via
// Stripe-signatur (STRIPE_WEBHOOK_SECRET) i stedet for en innlogget sesjon.
export async function hentFakturaById(id: string): Promise<Faktura | null> {
  const { data, error } = await supabase
    .from('invoices')
    .select('*, kunde:customers(*)')
    .eq('id', id)
    .maybeSingle()

  if (error) throw new Error(`Klarte ikke å hente faktura: ${error.message}`)
  return data as unknown as Faktura | null
}

// Uscopet oppslag via public_token — brukes av de token-baserte /api/public/*-
// rutene slik at en sluttkunde uten TilbudsMaskinen-konto kan se og betale
// egen faktura. Tokenet (uuid, se migrasjonen) ER autentiseringen her.
export async function hentFakturaByPublicToken(token: string): Promise<Faktura | null> {
  // public_token er en uuid-kolonne. Uten denne vakten ble et feilformet token
  // sendt rett til Postgres, som svarte «invalid input syntax for type uuid» —
  // og rutene gjorde det om til 500 med databasefeilen i klartekst, til en
  // uautentisert kaller. En kunde med en avkortet lenke fra e-posten skal se
  // «fant ikke faktura», ikke en serverfeil.
  if (!erUuid(token)) return null

  const { data, error } = await supabase
    .from('invoices')
    .select('*, kunde:customers(*)')
    .eq('public_token', token)
    .maybeSingle()

  if (error) throw new Error(`Klarte ikke å hente faktura: ${error.message}`)
  return data as unknown as Faktura | null
}

// Det sluttkunden på /betal/[token] faktisk trenger å se. Ruten er
// uautentisert (tokenet ER autentiseringen), så den skal ikke røpe interne
// felter: user_id, customer_id, tilbud_id, Stripe-id-er, eller håndverkerens
// org.nr/bankkonto/kundens kontaktopplysninger.
export interface OffentligFaktura {
  invoice_number: string
  amount: number
  currency: string
  status: FakturaStatus
  due_date: string | null
  paid_at: string | null
  created_at: string
  pdf_url: string | null
  // Avgjør om kunden får Stripe Checkout (privat) eller Elements (bedrift).
  kundetype: KundeType | null
  firmanavn: string | null
  // Kunden skal kunne se hva de betaler mva av.
  mva: MvaLinjer
}

export function tilOffentligFaktura(faktura: Faktura, firmanavn: string | null): OffentligFaktura {
  return {
    invoice_number: faktura.invoice_number,
    amount: faktura.amount,
    currency: faktura.currency,
    status: faktura.status,
    due_date: faktura.due_date,
    paid_at: faktura.paid_at,
    created_at: faktura.created_at,
    pdf_url: faktura.pdf_url,
    kundetype: faktura.kunde?.type ?? null,
    firmanavn,
    mva: fakturaBelop(faktura),
  }
}

// Vakten hoerer hjemme her, ikke i hver rute: en feilformet id ga ellers
// «invalid input syntax for type uuid» fra Postgres og ble til 500, der
// riktig svar er 404. Samme grunn som i hentFakturaByPublicToken.
export async function hentFaktura(userId: string, id: string): Promise<Faktura | null> {
  if (!erUuid(id)) return null
  const { data, error } = await supabase
    .from('invoices')
    .select('*, kunde:customers(*)')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw new Error(`Klarte ikke å hente faktura: ${error.message}`)
  return data as unknown as Faktura | null
}

export interface OpprettFakturaInput {
  customerId: string
  amount: number
  tilbudId?: string | null
  dueDate?: string | null
  mvaSats?: number
  mvaInkludert?: boolean
  beskrivelse: string
}

// Fakturanummer er en egen, fortløpende serie PER bruker — bokføringsforskriften
// krever nummerering uten hull per utsteder, og appen er flerbruker.
// Se migrations/20260810_per_user_invoice_numbering.sql.
//
// Faller tilbake på den gamle globale sekvensen hvis migrasjonen ikke er kjørt,
// slik at fakturering ikke stopper opp — men logger høylytt, for da har hver
// bruker fortsatt en hullete serie.
async function nesteFakturanummer(userId: string): Promise<string> {
  const { data, error } = await supabase.rpc('next_invoice_number', { p_user_id: userId })
  if (!error) return data as string

  const { data: globalt, error: globalFeil } = await supabase.rpc('next_invoice_number')
  if (globalFeil) {
    throw new Error(`Klarte ikke å generere fakturanummer: ${error.message}`)
  }

  console.error(
    'VARSEL: migrations/20260810_per_user_invoice_numbering.sql er ikke kjørt ennå. ' +
      'Bruker den globale fakturasekvensen — nummerseriene blir hullete per bruker.'
  )
  return globalt as string
}

export async function opprettFaktura(userId: string, input: OpprettFakturaInput): Promise<Faktura> {
  const invoiceNumber = await nesteFakturanummer(userId)

  const { data, error } = await supabase
    .from('invoices')
    .insert({
      invoice_number: invoiceNumber,
      user_id: userId,
      tilbud_id: input.tilbudId || null,
      customer_id: input.customerId,
      amount: input.amount,
      currency: 'nok',
      status: 'draft',
      due_date: input.dueDate || null,
      mva_sats: input.mvaSats ?? 0,
      mva_inkludert: input.mvaInkludert ?? false,
      beskrivelse: input.beskrivelse,
    })
    .select('*, kunde:customers(*)')
    .single()

  if (error) throw new Error(`Klarte ikke å opprette faktura: ${error.message}`)
  return data as unknown as Faktura
}

// Statusene en betaling kan starte fra. Brukes som BETINGELSE i databasen, ikke
// bare som sjekk i ruta: mellom sjekken og skrivingen ligger et kall til Stripe,
// og i det vinduet kan fakturaen bli betalt eller kansellert.
const BETALBARE_STATUSER: FakturaStatus[] = ['draft', 'pending', 'failed']

export async function settFakturaCheckoutSession(invoiceId: string, sessionId: string): Promise<void> {
  const { data, error } = await supabase
    .from('invoices')
    .update({
      stripe_checkout_session_id: sessionId,
      payment_type: 'checkout',
      status: 'pending',
      updated_at: new Date().toISOString(),
    })
    .eq('id', invoiceId)
    .in('status', BETALBARE_STATUSER)
    .select('id')

  if (error) throw new Error(`Klarte ikke å oppdatere faktura med checkout-session: ${error.message}`)
  if (!data?.length) throw new Error('Fakturaen ble betalt eller kansellert mens betalingen startet.')
}

// Kun intern — rutene går via klargjorPaymentIntent(), som også gjenbruker en
// eksisterende PaymentIntent i stedet for å lage en ny per sidevisning.
async function settFakturaPaymentIntent(invoiceId: string, paymentIntentId: string): Promise<void> {
  const { data, error } = await supabase
    .from('invoices')
    .update({
      stripe_payment_intent_id: paymentIntentId,
      payment_type: 'payment_intent',
      status: 'pending',
      updated_at: new Date().toISOString(),
    })
    .eq('id', invoiceId)
    .in('status', BETALBARE_STATUSER)
    .select('id')

  if (error) throw new Error(`Klarte ikke å oppdatere faktura med payment intent: ${error.message}`)
  if (!data?.length) throw new Error('Fakturaen ble betalt eller kansellert mens betalingen startet.')
}

// PaymentIntent-statuser der intenten fortsatt kan betales av kunden.
// 'succeeded'/'processing'/'canceled' er ferdigbehandlet og kan ikke gjenbrukes.
const GJENBRUKBARE_PI_STATUSER = [
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
] as const

// Klargjør en betaling på fakturaen og returnerer client_secret til Stripe
// Elements. Gjenbruker en eksisterende PaymentIntent når den fortsatt kan
// betales — uten dette opprettet hver eneste visning av betalingsskjemaet en
// ny PaymentIntent (og risikerte en ny Stripe Customer i samme slengen), som
// ble liggende igjen som støy i Stripe-kontoen.
export async function klargjorPaymentIntent(faktura: Faktura): Promise<string> {
  if (!faktura.kunde) throw new Error('Fakturaen mangler kundeinformasjon.')

  const stripe = getStripe()
  // Total, ikke amount: legges mva på toppen, er totalen det kunden skylder.
  const belopIOre = Math.round(fakturaBelop(faktura).total * 100)

  if (faktura.stripe_payment_intent_id) {
    try {
      const eksisterende = await stripe.paymentIntents.retrieve(faktura.stripe_payment_intent_id)
      const kanBetalesFortsatt = (GJENBRUKBARE_PI_STATUSER as readonly string[]).includes(eksisterende.status)

      if (kanBetalesFortsatt && eksisterende.amount === belopIOre && eksisterende.currency === faktura.currency) {
        if (eksisterende.client_secret) return eksisterende.client_secret
      } else if (kanBetalesFortsatt) {
        // Beløp eller valuta er endret siden sist — den gamle intenten ville
        // trukket feil sum, så den kanselleres i stedet for å bli liggende.
        await stripe.paymentIntents.cancel(eksisterende.id)
      }
    } catch (err) {
      // Intenten finnes ikke lenger, eller tilhører en annen Stripe-konto
      // (typisk etter nøkkelbytte test/live). Lag en ny i stedet for å feile.
      console.warn(`Kunne ikke gjenbruke PaymentIntent ${faktura.stripe_payment_intent_id}:`, err)
    }
  }

  const stripeCustomerId = await hentEllerOpprettStripeCustomerId(faktura.kunde)

  const paymentIntent = await stripe.paymentIntents.create({
    amount: belopIOre,
    currency: faktura.currency,
    customer: stripeCustomerId,
    automatic_payment_methods: { enabled: true },
    // Bevisst UTEN setup_future_usage. Den ba om fullmakt til å trekke kortet
    // senere uten kunden til stede — en fullmakt appen aldri har brukt: det
    // finnes ingen kode som belaster off-session noe sted. I EØS endrer den
    // hva kunden faktisk samtykker til, så den skal ikke stå her «i tilfelle».
    // Skal lagret kort tas i bruk senere, hører den hjemme sammen med koden
    // som bruker den, og med en tekst i skjemaet som sier fra.
    metadata: { invoiceId: faktura.id },
  })

  await settFakturaPaymentIntent(faktura.id, paymentIntent.id)

  if (!paymentIntent.client_secret) {
    throw new Error('Stripe returnerte ingen client secret for betalingen.')
  }
  return paymentIntent.client_secret
}

/**
 * Lager Stripe-siden kunden betaler på, og gir adressen til den. `retur` er
 * siden kunden kommer tilbake til. Beløpet hentes alltid fra fakturaen.
 */
export async function lagCheckout(faktura: Faktura, retur: string): Promise<string | null> {
  // Ellers ligger det en betalbar side igjen for hvert trykk på knappen.
  await stengApneBetalinger(faktura)

  const okt = await getStripe().checkout.sessions.create({
    mode: 'payment',
    payment_method_types: ['card'],
    line_items: [
      {
        price_data: {
          currency: faktura.currency,
          product_data: { name: `Faktura ${faktura.invoice_number}` },
          // Totalen, ikke amount: legges mva på toppen, er totalen det kunden skylder.
          unit_amount: Math.round(fakturaBelop(faktura).total * 100),
        },
        quantity: 1,
      },
    ],
    customer_email: faktura.kunde?.epost || undefined,
    metadata: { invoiceId: faktura.id },
    success_url: `${appUrl()}${retur}?betalt=1`,
    cancel_url: `${appUrl()}${retur}?avbrutt=1`,
  })
  await settFakturaCheckoutSession(faktura.id, okt.id)
  return okt.url
}

/**
 * Har kunden betalt hos Stripe uten at beskjeden har kommet hit? Da står
 * fakturaen ubetalt her, og en ny betaling ville trukket kunden to ganger.
 */
export async function erBetaltHosStripe(
  faktura: Pick<Faktura, 'stripe_checkout_session_id' | 'stripe_payment_intent_id'>
): Promise<boolean> {
  const { stripe_checkout_session_id: okt, stripe_payment_intent_id: intent } = faktura
  if (!okt && !intent) return false
  const stripe = getStripe()
  // En id fra en annen Stripe-konto (nøkkelbytte test/live) finnes ikke, og er ingen betaling.
  const [o, i] = await Promise.allSettled([
    okt ? stripe.checkout.sessions.retrieve(okt) : null,
    intent ? stripe.paymentIntents.retrieve(intent) : null,
  ])
  return (
    (o.status === 'fulfilled' && o.value?.status === 'complete') ||
    (i.status === 'fulfilled' && (i.value?.status === 'succeeded' || i.value?.status === 'processing'))
  )
}

/**
 * Stenger betalinger som fortsatt står åpne hos Stripe, så en kansellert eller
 * betalt faktura ikke kan betales en gang til. Kaster aldri: er betalingen alt
 * ferdig eller utløpt, sier Stripe nei, og da er det ingenting å stenge.
 */
export async function stengApneBetalinger(
  faktura: Pick<Faktura, 'stripe_checkout_session_id' | 'stripe_payment_intent_id'>
): Promise<void> {
  const { stripe_checkout_session_id: okt, stripe_payment_intent_id: intent } = faktura
  if (!okt && !intent) return
  try {
    const stripe = getStripe()
    await Promise.allSettled([
      okt && stripe.checkout.sessions.expire(okt),
      intent && stripe.paymentIntents.cancel(intent),
    ])
  } catch (err) {
    console.warn('Kunne ikke stenge åpne betalinger hos Stripe:', err instanceof Error ? err.message : err)
  }
}

export async function markerFakturaBetalt(invoiceId: string): Promise<Faktura> {
  const { data, error } = await supabase
    .from('invoices')
    .update({ status: 'paid', paid_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', invoiceId)
    .select('*, kunde:customers(*)')
    .single()

  if (error) throw new Error(`Klarte ikke å markere faktura som betalt: ${error.message}`)
  return data as unknown as Faktura
}

/**
 * Kunden betalte til kontoen. Betingelsen på status ligger i databasen, så en
 * kansellert eller alt betalt faktura ikke kan endres. payment_type nulles:
 * «betalt uten payment_type» er bankbetaling, og payments-tabellen er for Stripe.
 */
export async function markerFakturaBetaltMedBank(
  userId: string,
  id: string,
  betaltTid: string
): Promise<Faktura | null> {
  if (!erUuid(id)) return null
  const { data, error } = await supabase
    .from('invoices')
    .update({ status: 'paid', payment_type: null, paid_at: betaltTid, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .in('status', BETALBARE_STATUSER)
    .select('*, kunde:customers(*)')
    .maybeSingle()

  if (error) throw new Error(`Klarte ikke å registrere betalingen: ${error.message}`)
  return data as unknown as Faktura | null
}

/** Summen som alt er fakturert på et tilbud, i samme grunnlag som tilbudsprisen. */
export async function fakturertPaaTilbud(userId: string, tilbudId: string): Promise<number> {
  const { data, error } = await supabase
    .from('invoices')
    .select('amount')
    .eq('user_id', userId)
    .eq('tilbud_id', tilbudId)
    .neq('status', 'cancelled')

  if (error) throw new Error(`Klarte ikke å hente tidligere fakturaer: ${error.message}`)
  return (data as { amount: number }[]).reduce((sum, f) => sum + Number(f.amount), 0)
}

// Annullerer en faktura som ikke skulle vært sendt. En BETALT faktura kan ikke
// kanselleres — da har penger skiftet hender, og riktig behandling er en
// kreditnota/refusjon, ikke å omskrive historikken. `.neq('status', 'paid')`
// gjør den regelen til en databasebetingelse, ikke bare en sjekk i ruten.
export async function kansellerFaktura(userId: string, id: string): Promise<Faktura | null> {
  if (!erUuid(id)) return null
  const { data, error } = await supabase
    .from('invoices')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .neq('status', 'paid')
    .select('*, kunde:customers(*)')
    .maybeSingle()

  if (error) throw new Error(`Klarte ikke å kansellere faktura: ${error.message}`)
  return data as unknown as Faktura | null
}

// «failed» kan betales paa nytt. Uten betingelsen aapnet et sent avvist kort en
// kansellert faktura for betaling igjen.
export async function markerFakturaFeilet(invoiceId: string): Promise<void> {
  const { error } = await supabase
    .from('invoices')
    .update({ status: 'failed', updated_at: new Date().toISOString() })
    .eq('id', invoiceId)
    .in('status', BETALBARE_STATUSER)

  if (error) throw new Error(`Klarte ikke å markere faktura som feilet: ${error.message}`)
}

export async function settFakturaPdfUrl(invoiceId: string, pdfUrl: string): Promise<void> {
  const { error } = await supabase
    .from('invoices')
    .update({ pdf_url: pdfUrl, updated_at: new Date().toISOString() })
    .eq('id', invoiceId)

  if (error) throw new Error(`Klarte ikke å lagre faktura-PDF-url: ${error.message}`)
}

// ---------------------------------------------------------------------------
// Betalinger (payments) — idempotency-grunnlag for webhook
// ---------------------------------------------------------------------------

// stripe_event_id har en unique-constraint i databasen. Denne sjekken +
// constrainten sammen gjør webhook-behandlingen trygg mot Stripes
// at-least-once levering (samme event kan i prinsippet komme flere ganger).
export async function harBehandletStripeEvent(stripeEventId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('payments')
    .select('id')
    .eq('stripe_event_id', stripeEventId)
    .maybeSingle()

  if (error) throw new Error(`Klarte ikke å sjekke idempotency: ${error.message}`)
  return !!data
}

export interface LagreBetalingInput {
  invoiceId: string
  userId: string
  amount: number
  currency: string
  status: 'pending' | 'succeeded' | 'failed'
  paymentMethodType: BetalingsType
  stripeEventId: string
  stripePaymentIntentId?: string | null
  stripeCheckoutSessionId?: string | null
  rawEvent?: unknown
}

export async function lagreBetaling(input: LagreBetalingInput): Promise<void> {
  const { error } = await supabase.from('payments').insert({
    invoice_id: input.invoiceId,
    user_id: input.userId,
    amount: input.amount,
    currency: input.currency,
    status: input.status,
    payment_method_type: input.paymentMethodType,
    stripe_event_id: input.stripeEventId,
    stripe_payment_intent_id: input.stripePaymentIntentId || null,
    stripe_checkout_session_id: input.stripeCheckoutSessionId || null,
    raw_event: input.rawEvent ?? null,
  })

  // 23505 = unique_violation. Samme event forsøkt lagret to ganger —
  // dette er forventet ved Stripes at-least-once levering, ikke en feil.
  if (error && (error as { code?: string }).code !== '23505') {
    throw new Error(`Klarte ikke å lagre betaling: ${error.message}`)
  }
}
