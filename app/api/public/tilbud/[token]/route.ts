import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { erEpost } from '@/lib/epost'
import { formatDatoTid, formatKr } from '@/lib/format'
import { sendEpost } from '@/lib/sendEpost'
import { bekreftelseTilKunde, MAKS_MELDING, visDato } from '@/lib/tilbudslenke'
import {
  angre,
  erUtlopt,
  godta,
  hentVedToken,
  kanAngre,
  lagreMelding,
  lenkeUrl,
  merkApnet,
  merkBekreftet,
  tilOffentlig,
  type LenkeRad,
} from '@/lib/tilbudslenkeBase'

// Samme grunner som i /api/public/invoices: ingen sesjon, og aldri et gammelt svar.
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const revalidate = 0
export const maxDuration = 60

type Ctx = { params: Promise<{ token: string }> }
const feil = (error: string, status: number) => NextResponse.json({ error }, { status })
const tekst = (v: unknown, maks: number) => (typeof v === 'string' ? v.trim().slice(0, maks) : '')
const enLinje = (v: unknown, maks: number) => tekst(v, maks).replace(/\s+/g, ' ')

export async function GET(_req: NextRequest, { params }: Ctx) {
  const { token } = await params
  try {
    const rad = await hentVedToken(token)
    return rad ? NextResponse.json(tilOffentlig(rad)) : feil('Fant ikke tilbudet.', 404)
  } catch (err) {
    console.error('Feil i GET offentlig tilbud:', err)
    return feil('Klarte ikke å hente tilbudet.', 500)
  }
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const { token } = await params
  try {
    const rad = await hentVedToken(token)
    if (!rad) return feil('Fant ikke tilbudet.', 404)
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>
    switch (body.handling) {
      case 'apnet':
        return await apnet(rad)
      case 'melding':
        return await melding(rad, body)
      case 'godta':
        return await godtaTilbud(rad, body)
      case 'angre':
        return await angreAvtalen(rad, body)
      default:
        return feil('Ukjent handling.', 400)
    }
  } catch (err) {
    console.error('Feil i POST offentlig tilbud:', err)
    return feil('Noe gikk galt. Prøv igjen.', 500)
  }
}

/** Kalles fra siden, ikke fra GET: forhaandsvisning i SMS og Messenger er ikke en kunde. */
async function apnet(rad: LenkeRad) {
  const session = await getServerSession(authOptions)
  if (session?.user?.id !== rad.user_id) await merkApnet(rad.id)
  return NextResponse.json({ ok: true })
}

const jobben = (rad: LenkeRad) => rad.innhold.kundeadresse || rad.innhold.kundenavn || rad.innhold.jobbType

async function melding(rad: LenkeRad, body: Record<string, unknown>) {
  const type = body.type === 'endring' ? 'endring' : 'sporsmal'
  const innhold = tekst(body.tekst, MAKS_MELDING + 1)
  const kontakt = enLinje(body.kontakt, 120)
  if (innhold.length < 2) return feil('Skriv hva du lurer på.', 400)
  // Et fargevalg som blir kuttet, gir feil farge paa veggen.
  if (innhold.length > MAKS_MELDING) return feil('Meldingen er for lang. Del den i to.', 400)
  if (!kontakt) return feil('Skriv telefon eller e-post, så du kan få svar.', 400)
  if (!(await lagreMelding(rad.id, { type, tekst: innhold, kontakt }))) {
    return feil(`Det er sendt mange meldinger her. Ring ${rad.innhold.firma.telefon} i stedet.`, 429)
  }
  await sendEpost({
    til: rad.innhold.firma.epost!,
    emne: type === 'endring' ? 'Kunden ønsker en endring i tilbudet' : 'Spørsmål om tilbudet ditt',
    tekst: `${rad.innhold.kundenavn || 'Kunden'} har skrevet om tilbudet for ${jobben(rad)}:\n\n${innhold}\n\nSvar til: ${kontakt}\n\nTilbudet: ${lenkeUrl(rad.token)}`,
    svarTil: erEpost(kontakt) ? kontakt : null,
  })
  return NextResponse.json({ ok: true })
}

async function godtaTilbud(rad: LenkeRad, body: Record<string, unknown>) {
  const navn = enLinje(body.navn, 100)
  const epost = enLinje(body.epost, 200)
  const privat = rad.innhold.kundetype === 'privat'
  if (rad.godtatt_at) return feil('Tilbudet er allerede godtatt.', 409)
  if (erUtlopt(rad)) return feil('Tilbudet er utløpt. Be om et nytt.', 409)
  if (body.versjon !== rad.versjon) return feil('Tilbudet er endret siden du åpnet det. Last siden på nytt.', 409)
  if (navn.length < 2) return feil('Skriv navnet ditt.', 400)
  if (!erEpost(epost)) return feil('Skriv en gyldig e-postadresse. Bekreftelsen sendes dit.', 400)
  if (privat && body.lestAngrerett !== true) return feil('Kryss av for at du har lest om angreretten.', 400)

  const godtatt = await godta(rad, { navn, epost, tidligStart: privat && body.tidligStart === true })
  if (!godtatt) return feil('Tilbudet er endret siden du åpnet det. Last siden på nytt.', 409)

  const i = godtatt.innhold
  const offentlig = tilOffentlig(godtatt)
  const totalTekst = `${formatKr(i.mva.total)}${i.mva.sats > 0 ? ' inkl. mva' : ''}`
  const start = !privat
    ? ''
    : godtatt.tidlig_start
      ? '\nKunden har bedt om at du kan starte før angrefristen er ute.'
      : `\nKunden har IKKE bedt om tidlig oppstart. Ikke start før etter ${visDato(offentlig.angrefrist!)}.`
  const [tilKunde] = await Promise.all([
    sendEpost({
      til: epost,
      emne: `Bekreftelse: du har godtatt tilbudet fra ${i.firma.firmanavn}`,
      tekst: bekreftelseTilKunde(i, {
        navn,
        tid: formatDatoTid(godtatt.godtatt_at!),
        tidligStart: godtatt.tidlig_start,
        url: lenkeUrl(rad.token),
        frist: offentlig.angrefrist ?? '',
        totalTekst,
      }),
      svarTil: i.firma.epost,
    }),
    sendEpost({
      til: i.firma.epost!,
      emne: 'Tilbudet ditt er godtatt',
      tekst: `${navn} har godtatt tilbudet for ${jobben(rad)} på ${totalTekst}.\n${start}\n\nKundens e-post: ${epost}\nTilbudet: ${lenkeUrl(rad.token)}`,
      svarTil: epost,
    }),
  ])
  if (tilKunde) await merkBekreftet(rad.id)
  return NextResponse.json({ ...offentlig, bekreftelseSendt: tilKunde })
}

async function angreAvtalen(rad: LenkeRad, body: Record<string, unknown>) {
  const navn = enLinje(body.navn, 100)
  const epost = enLinje(body.epost, 200)
  if (!kanAngre(rad)) return feil('Avtalen kan ikke angres her. Ta kontakt med firmaet.', 409)
  if (navn.length < 2) return feil('Skriv navnet ditt.', 400)
  if (!erEpost(epost)) return feil('Skriv en gyldig e-postadresse. Kvitteringen sendes dit.', 400)
  const angret = await angre(rad)
  if (!angret) return feil('Avtalen er allerede angret.', 409)

  const i = rad.innhold
  const tid = formatDatoTid(angret.angret_at!)
  const kvittering = `${navn} gikk fra avtalen med ${i.firma.firmanavn} om ${jobben(rad)} ${tid}.\nAvtalen ble inngått ${formatDatoTid(rad.godtatt_at!)}.`
  await Promise.all([
    sendEpost({ til: epost, emne: `Kvittering: du har angret avtalen med ${i.firma.firmanavn}`, tekst: `${kvittering}\n\nTa vare på denne e-posten.`, svarTil: i.firma.epost }),
    sendEpost({ til: i.firma.epost!, emne: 'Kunden har angret avtalen', tekst: `${kvittering}\n\nKundens e-post: ${epost}\nHar du fått betalt, skal pengene tilbake innen 14 dager.`, svarTil: epost }),
  ])
  return NextResponse.json(tilOffentlig(angret))
}
