import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { hentLenker } from '@/lib/tilbudslenkeBase'

/** Status paa alle lenkene, til lista under «Mine tilbud». */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await hentLenker(session.user.id))
  } catch (err) {
    console.error('Feil i GET /api/tilbud/lenker:', err)
    return NextResponse.json({ error: 'Klarte ikke å hente lenkene.' }, { status: 500 })
  }
}
