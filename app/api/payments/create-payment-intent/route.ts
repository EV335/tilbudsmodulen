import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { svarMedBetaling } from '@/lib/betalingsrute'
import { hentFaktura, klargjorPaymentIntent } from '@/lib/payments'

// Bedriftskunder betaler med kortskjemaet inne på siden (Stripe Elements).
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await req.json().catch(() => null)
  return svarMedBetaling(
    () => hentFaktura(session.user.id, String(body?.invoiceId)),
    async (faktura) => ({ clientSecret: await klargjorPaymentIntent(faktura) })
  )
}
