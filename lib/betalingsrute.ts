import { NextResponse } from 'next/server'
import { ikkeBetalbarGrunn } from '@/lib/fakturaStatus'
import { erBetaltHosStripe, type Faktura } from '@/lib/payments'

/**
 * Felles for de fire rutene som starter en betaling: innlogget og offentlig,
 * kort hos Stripe og kort på siden. De skiller seg bare i hvordan fakturaen
 * finnes og hva som startes.
 */
export async function svarMedBetaling<T extends object>(
  finnFaktura: () => Promise<Faktura | null>,
  start: (faktura: Faktura) => Promise<T>
): Promise<NextResponse> {
  try {
    const faktura = await finnFaktura()
    if (!faktura) {
      return NextResponse.json({ error: 'Fant ikke faktura.' }, { status: 404 })
    }
    const ikkeBetalbar = ikkeBetalbarGrunn(faktura.status)
    if (ikkeBetalbar) {
      return NextResponse.json({ error: ikkeBetalbar }, { status: 400 })
    }
    if (await erBetaltHosStripe(faktura)) {
      return NextResponse.json(
        { error: 'Betalingen er alt registrert hos Stripe. Vent et par minutter og last siden på nytt.' },
        { status: 409 }
      )
    }
    return NextResponse.json(await start(faktura))
  } catch (err) {
    // Detaljene blir i loggen. err.message har vært rå tekst fra databasen og Stripe.
    console.error('Klarte ikke å starte betaling:', err)
    return NextResponse.json({ error: 'Klarte ikke å starte betaling.' }, { status: 500 })
  }
}
