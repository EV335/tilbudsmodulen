import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { hentTilbud } from '@/lib/historikk'
import { tekstNevnerPrisen, verifiserPris } from '@/lib/ai'
import { beregnMva } from '@/lib/mva'
import { byggInnhold, manglerIFirma } from '@/lib/tilbudslenke'
import { delTilbud, hentLenke, trekkTilbake } from '@/lib/tilbudslenkeBase'
import { lesPlan } from '@/lib/plan3d'

type Ctx = { params: Promise<{ id: string }> }

const feil = (error: string, status: number) => NextResponse.json({ error }, { status })
const GODTATT = 'Kunden har godtatt tilbudet. Lag et nytt tilbud hvis noe skal endres.'

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return feil('Unauthorized', 401)
  try {
    return NextResponse.json(await hentLenke(session.user.id, id))
  } catch (err) {
    console.error('Feil i GET lenke:', err)
    return feil('Klarte ikke å hente lenken.', 500)
  }
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return feil('Unauthorized', 401)
  try {
    const body = await req.json().catch(() => null)
    const kundetype = body?.kundetype
    if (kundetype !== 'privat' && kundetype !== 'bedrift') return feil('Velg om kunden er privat eller bedrift.', 400)

    const tilbud = await hentTilbud(session.user.id, id)
    if (!tilbud) return feil('Fant ikke tilbudet.', 404)
    const { input, resultat } = tilbud

    const { data: firma, error } = await supabase
      .from('firma')
      .select('firmanavn, orgnr, adresse, telefon, epost, logo_url, mva_sats')
      .eq('user_id', session.user.id)
      .maybeSingle()
    if (error) throw error
    const mangler = manglerIFirma(firma)
    if (mangler.length > 0) {
      return feil(`Kunden må se hvem tilbudet er fra. Fyll inn ${mangler.join(', ')} under «Mitt firma» først.`, 409)
    }

    // Her blir tilbudet bindende naar kunden trykker, saa tallene regnes paa nytt.
    const prisfeil = verifiserPris(input, resultat)
    if (prisfeil) return feil('Prisen kan ikke kontrolleres. Beregn tilbudet på nytt.', 409)
    const mva = beregnMva(resultat.pris, Number(firma!.mva_sats ?? 0), false)
    if (mva.total !== resultat.mva?.total || mva.sats !== resultat.mva?.sats) {
      return feil('Mva i dette tilbudet stemmer ikke med oppsettet ditt nå. Lag tilbudet på nytt.', 409)
    }
    if (!tekstNevnerPrisen(resultat.tilbudstekst, mva.total)) {
      return feil('Prisen i tilbudsteksten er ikke den samme som totalprisen. Rett teksten først.', 409)
    }

    const innhold = byggInnhold(
      { ...input, plan: lesPlan(input.plan) },
      resultat,
      mva,
      {
        firmanavn: firma!.firmanavn,
        orgnr: firma!.orgnr,
        adresse: firma!.adresse,
        telefon: firma!.telefon,
        epost: firma!.epost,
        mva_sats: firma!.mva_sats,
        logo_url: firma!.logo_url,
      },
      kundetype
    )
    const lenke = await delTilbud(session.user.id, id, innhold)
    return lenke ? NextResponse.json(lenke) : feil(GODTATT, 409)
  } catch (err) {
    console.error('Feil i POST lenke:', err)
    return feil('Klarte ikke å lage lenken. Prøv igjen.', 500)
  }
}

/** Trekker tilbudet tilbake. Lenken slutter aa virke, og kan deles paa nytt senere. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return feil('Unauthorized', 401)
  try {
    const trukket = await trekkTilbake(session.user.id, id)
    const lenke = await hentLenke(session.user.id, id)
    if (!lenke) return feil('Fant ikke lenken.', 404)
    return trukket ? NextResponse.json(lenke) : feil(GODTATT, 409)
  } catch (err) {
    console.error('Feil i DELETE lenke:', err)
    return feil('Klarte ikke å trekke tilbudet tilbake.', 500)
  }
}
