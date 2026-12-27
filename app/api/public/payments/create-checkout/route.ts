import { NextRequest } from 'next/server'
import { svarMedBetaling } from '@/lib/betalingsrute'
import { hentFakturaByPublicToken, lagCheckout } from '@/lib/payments'

// Kundens utgave av /api/payments/create-checkout. Lenken er nøkkelen, så her
// er det ingen innlogging. Beløpet hentes fra fakturaen, aldri fra nettleseren.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  return svarMedBetaling(
    () => hentFakturaByPublicToken(String(body?.token)),
    async (faktura) => ({ url: await lagCheckout(faktura, `/betal/${faktura.public_token}`) })
  )
}
