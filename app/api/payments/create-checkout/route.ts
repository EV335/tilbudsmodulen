import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { svarMedBetaling } from '@/lib/betalingsrute'
import { hentFaktura, lagCheckout } from '@/lib/payments'

// Privatkunder betaler på Stripes egen side.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await req.json().catch(() => null)
  return svarMedBetaling(
    () => hentFaktura(session.user.id, String(body?.invoiceId)),
    async (faktura) => ({ url: await lagCheckout(faktura, `/historikk/invoices/${faktura.id}`) })
  )
}
