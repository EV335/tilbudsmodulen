import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { hentFakturaer, hentKunde, opprettFaktura, fakturertPaaTilbud, FakturaStatus } from '@/lib/payments'
import { beskrivelseFraTilbud, fakturaAndel, manglerForFaktura, mvaInkludertITilbud } from '@/lib/fakturagrunnlag'
import { kortbetalingAktiv } from '@/lib/kortbetaling'
import { hentTilbud } from '@/lib/historikk'
import { supabase } from '@/lib/supabase'
import { formatTall } from '@/lib/format'
import { erDato, norskDato, plussDager } from '@/lib/dato'

const GYLDIGE_STATUSER: FakturaStatus[] = ['draft', 'pending', 'paid', 'failed', 'cancelled']

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const statusParam = req.nextUrl.searchParams.get('status')
    const status = statusParam && GYLDIGE_STATUSER.includes(statusParam as FakturaStatus) ? (statusParam as FakturaStatus) : undefined

    const fakturaer = await hentFakturaer(session.user.id, status)
    return NextResponse.json(fakturaer)
  } catch (err) {
    console.error('Feil i GET /api/invoices:', err)
    return NextResponse.json({ error: 'Klarte ikke å hente fakturaer.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = (await req.json()) as {
      customerId?: string
      tilbudId?: string
      amount?: number
      dueDate?: string
      mvaInkludert?: boolean
      beskrivelse?: string
      utfort?: string
      andelProsent?: number
    }

    if (!body.customerId) {
      return NextResponse.json({ error: 'Mangler customerId.' }, { status: 400 })
    }

    // Autorisasjon: kunden må eies av innlogget bruker.
    const kunde = await hentKunde(session.user.id, body.customerId)
    if (!kunde) {
      return NextResponse.json({ error: 'Fant ikke kunde.' }, { status: 404 })
    }

    let amount = body.amount
    let tilbudId: string | null = null
    let tilbudInkludert: boolean | null = null
    let beskrivelse = String(body.beskrivelse ?? '').trim().slice(0, 2000)

    if (body.tilbudId) {
      // Autorisasjon: tilbudet må eies av innlogget bruker.
      const tilbud = await hentTilbud(session.user.id, body.tilbudId)
      if (!tilbud) {
        return NextResponse.json({ error: 'Fant ikke tilbud.' }, { status: 404 })
      }
      tilbudId = tilbud.id
      tilbudInkludert = mvaInkludertITilbud(tilbud.resultat)
      const prosent = body.andelProsent ?? 100
      const andel = fakturaAndel(tilbud.resultat.pris, prosent, await fakturertPaaTilbud(session.user.id, tilbud.id))
      if ('feil' in andel) return NextResponse.json({ error: andel.feil }, { status: 400 })
      amount = andel.belop
      beskrivelse ||= beskrivelseFraTilbud(tilbud)
      if (prosent < 100) beskrivelse = `Delbetaling, ${formatTall(prosent)} % av avtalt pris\n${beskrivelse}`
    }

    if (!beskrivelse) {
      return NextResponse.json({ error: 'Skriv hva fakturaen gjelder.' }, { status: 400 })
    }
    const utfort = String(body.utfort ?? '').trim().slice(0, 100)
    if (!utfort) {
      return NextResponse.json({ error: 'Skriv når arbeidet ble eller blir utført.' }, { status: 400 })
    }

    if (body.dueDate && !erDato(body.dueDate)) {
      return NextResponse.json({ error: 'Forfallsdatoen er ikke en gyldig dato.' }, { status: 400 })
    }

    // Number.isFinite stopper NaN og Infinity — sistnevnte slapp gjennom
    // `!amount || amount <= 0` og ville truffet Stripe som et ugyldig beløp.
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'Mangler eller ugyldig beløp.' }, { status: 400 })
    }
    if (amount > 10_000_000) {
      return NextResponse.json({ error: 'Beløpet er urealistisk høyt. Sjekk tallet.' }, { status: 400 })
    }

    // Ett oppslag — firmaet styrer både forfallsfrist og mva-sats.
    const { data: firma, error: firmafeil } = await supabase
      .from('firma')
      .select('firmanavn, orgnr, adresse, bankkonto, betalingsbetingelser_dager, mva_sats, mva_inkludert_standard')
      .eq('user_id', session.user.id)
      .maybeSingle()
    // Stopp heller enn aa lage en faktura som stille mangler mva. Samme valg som
    // i /api/calc.
    if (firmafeil) throw firmafeil
    const mangler = manglerForFaktura(firma, kortbetalingAktiv())
    if (mangler) return NextResponse.json({ error: mangler }, { status: 400 })

    const dueDate = body.dueDate || plussDager(norskDato(), firma?.betalingsbetingelser_dager ?? 14)

    // Satsen fryses på fakturaen nå. Endrer firmaet sats senere, skal denne
    // fakturaen stå urørt — den er allerede sendt til kunden.
    const mvaSats = Number(firma?.mva_sats ?? 0)
    // Et tilbud har alt sagt om mva ligger inne i prisen. Firmaets standardvalg
    // gjelder bare beløp som skrives inn for hånd.
    const mvaInkludert = body.mvaInkludert ?? tilbudInkludert ?? Boolean(firma?.mva_inkludert_standard)

    const faktura = await opprettFaktura(session.user.id, {
      customerId: kunde.id,
      amount,
      tilbudId,
      dueDate,
      mvaSats,
      mvaInkludert,
      beskrivelse: `${beskrivelse}\nUtført: ${utfort}`,
    })

    return NextResponse.json(faktura)
  } catch (err) {
    console.error('Feil i POST /api/invoices:', err)
    return NextResponse.json({ error: 'Klarte ikke å opprette faktura.' }, { status: 500 })
  }
}
