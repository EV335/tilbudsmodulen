import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { hentFaktura, kansellerFaktura, markerFakturaBetaltMedBank, stengApneBetalinger } from '@/lib/payments'
import { betaltTidspunkt } from '@/lib/fakturagrunnlag'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const faktura = await hentFaktura(session.user.id, id)
    if (!faktura) {
      return NextResponse.json({ error: 'Fant ikke faktura.' }, { status: 404 })
    }
    return NextResponse.json(faktura)
  } catch (err) {
    console.error('Feil i GET /api/invoices/[id]:', err)
    return NextResponse.json({ error: 'Klarte ikke å hente faktura.' }, { status: 500 })
  }
}

// To endringer er tillatt: kansellere, og registrere at kunden betalte til kontoen. Beløp og kunde skal ikke
// kunne endres etter at fakturaen er opprettet — da er den allerede sendt eller
// har et betalingsforsøk knyttet til seg.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = (await req.json()) as { status?: string; betaltDato?: string }

    if (body.status === 'paid') {
      const tid = betaltTidspunkt(body.betaltDato)
      if (!tid) {
        return NextResponse.json({ error: 'Velg datoen pengene kom inn. Den kan ikke være i fremtiden.' }, { status: 400 })
      }
      const betalt = await markerFakturaBetaltMedBank(session.user.id, id, tid)
      if (!betalt) {
        return NextResponse.json(
          { error: 'Fakturaen er allerede betalt eller kansellert. Last siden på nytt.' },
          { status: 409 }
        )
      }
      await stengApneBetalinger(betalt)
      return NextResponse.json(betalt)
    }

    if (body.status !== 'cancelled') {
      return NextResponse.json({ error: 'Ugyldig status.' }, { status: 400 })
    }

    const faktura = await hentFaktura(session.user.id, id)
    if (!faktura) {
      return NextResponse.json({ error: 'Fant ikke faktura.' }, { status: 404 })
    }
    if (faktura.status === 'paid') {
      return NextResponse.json(
        { error: 'En betalt faktura kan ikke kanselleres. Lag en kreditnota i stedet.' },
        { status: 400 }
      )
    }

    const kansellert = await kansellerFaktura(session.user.id, id)
    if (!kansellert) {
      return NextResponse.json({ error: 'Klarte ikke å kansellere faktura.' }, { status: 409 })
    }
    await stengApneBetalinger(kansellert)
    return NextResponse.json(kansellert)
  } catch (err) {
    console.error('Feil i PATCH /api/invoices/[id]:', err)
    return NextResponse.json({ error: 'Klarte ikke å oppdatere faktura.' }, { status: 500 })
  }
}
