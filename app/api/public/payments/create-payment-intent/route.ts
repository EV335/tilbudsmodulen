import { NextRequest } from 'next/server'
import { svarMedBetaling } from '@/lib/betalingsrute'
import { hentFakturaByPublicToken, klargjorPaymentIntent } from '@/lib/payments'

// Kundens utgave av /api/payments/create-payment-intent. Lenken er nøkkelen.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  return svarMedBetaling(
    () => hentFakturaByPublicToken(String(body?.token)),
    async (faktura) => ({ clientSecret: await klargjorPaymentIntent(faktura) })
  )
}
