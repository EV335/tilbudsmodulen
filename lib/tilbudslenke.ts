// Tilbudet slik kunden ser det bak lenken, og reglene for aa godta og angre.
// Ren logikk uten nettverk, brukt av baade server, kundesiden og testene.

import type { TilbudInput, TilbudResult } from '@/lib/ai'
import type { MvaLinjer } from '@/lib/mva'
import { visPlan, type VistEtasje } from '@/lib/plan3d'

/** Lang nok til egne farger i alle rom i et stort hus. */
export const MAKS_MELDING = 6000

export type Kundetype = 'privat' | 'bedrift'
export const GYLDIG_DAGER = 14
export const ANGREFRIST_DAGER = 14

export interface LenkeFirma {
  firmanavn: string
  orgnr: string | null
  adresse: string | null
  telefon: string | null
  epost: string | null
  mva_sats: number | null
  logo_url: string | null
}

export interface LenkeInnhold {
  kundetype: Kundetype
  tekst: string
  pris: number
  mva: MvaLinjer
  jobbType: string
  kundenavn: string
  kundeadresse: string
  firma: LenkeFirma
  etasjer: VistEtasje[]
}

export interface Melding {
  type: 'sporsmal' | 'endring'
  tekst: string
  kontakt: string | null
  tid: string
}

/** Det haandverkeren ser om lenken sin. */
export interface LenkeInfo {
  tilbudId: string
  url: string
  versjon: number
  kundetype: Kundetype
  total: number
  gyldigTil: string
  deltAt: string
  apnetAt: string | null
  godtattAt: string | null
  godtattNavn: string | null
  godtattEpost: string | null
  tidligStart: boolean
  bekreftelseSendt: boolean
  angrefrist: string | null
  angretAt: string | null
  trukketAt: string | null
  meldinger: Melding[]
}

/** Det kunden faar. Aldri kostnader, margin, timer eller interne id-er. */
export interface OffentligTilbud {
  innhold: LenkeInnhold
  versjon: number
  deltAt: string
  gyldigTil: string
  utlopt: boolean
  godtattAt: string | null
  godtattNavn: string | null
  bekreftelseSendt: boolean
  angrefrist: string | null
  kanAngre: boolean
  angretAt: string | null
}

/** Feltene angrerettloven § 8 krever om selgeren. Mangler ett, kan lenken ikke lages. */
export function manglerIFirma(f: Partial<LenkeFirma> | null): string[] {
  return (
    [
      ['firmanavn', 'firmanavn'],
      ['adresse', 'adresse'],
      ['telefon', 'telefon'],
      ['epost', 'e-post'],
    ] as const
  ).flatMap(([felt, navn]) => (f?.[felt]?.trim() ? [] : [navn]))
}

export function byggInnhold(
  input: TilbudInput,
  resultat: TilbudResult,
  mva: MvaLinjer,
  firma: LenkeFirma,
  kundetype: Kundetype
): LenkeInnhold {
  return {
    kundetype,
    tekst: resultat.tilbudstekst,
    pris: resultat.pris,
    mva,
    jobbType: input.jobbType,
    kundenavn: input.kundenavn ?? '',
    kundeadresse: input.kundeadresse ?? '',
    firma,
    etasjer: visPlan(input.plan, input.rom),
  }
}

// ---------------------------------------------------------------------------
// Datoer. Alltid norsk dato, som YYYY-MM-DD, saa de kan sammenlignes som tekst.
// ---------------------------------------------------------------------------

export function norskDato(tid: Date): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(tid)
}

function plussDager(dato: string, dager: number): string {
  const d = new Date(`${dato}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dager)
  return d.toISOString().slice(0, 10)
}

function paaskedag(aar: number): string {
  const a = aar % 19
  const b = Math.floor(aar / 100)
  const c = aar % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return `${aar}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`
}

function erFridag(dato: string): boolean {
  const ukedag = new Date(`${dato}T12:00:00Z`).getUTCDay()
  if (ukedag === 0 || ukedag === 6) return true
  if (['01-01', '05-01', '05-17', '12-25', '12-26'].includes(dato.slice(5))) return true
  const p = paaskedag(Number(dato.slice(0, 4)))
  return [-3, -2, 1, 39, 50].some((d) => plussDager(p, d) === dato)
}

export function gyldigTil(delt: Date): string {
  return plussDager(norskDato(delt), GYLDIG_DAGER)
}

/** Siste dag kunden kan angre. Faller den paa en fridag, flyttes den til neste virkedag. */
export function angrefrist(godtatt: Date): string {
  let dato = plussDager(norskDato(godtatt), ANGREFRIST_DAGER)
  while (erFridag(dato)) dato = plussDager(dato, 1)
  return dato
}

export function visDato(dato: string): string {
  const [aar, mnd, dag] = dato.slice(0, 10).split('-').map(Number)
  return `${dag}.${mnd}.${aar}`
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

export function lenkeStatus(l: LenkeInfo, naa = new Date()): { tekst: string; tone: 'god' | 'obs' | 'noytral' } {
  if (l.angretAt) return { tekst: 'Kunden har angret', tone: 'obs' }
  if (l.godtattAt) return { tekst: 'Godtatt', tone: 'god' }
  if (l.trukketAt) return { tekst: 'Trukket tilbake', tone: 'noytral' }
  // Bare meldinger etter siste deling. Eldre er besvart med en ny versjon.
  if (l.meldinger.some((m) => m.tid > l.deltAt)) return { tekst: 'Kunden har skrevet', tone: 'obs' }
  if (norskDato(naa) > l.gyldigTil) return { tekst: 'Utløpt', tone: 'noytral' }
  if (l.apnetAt) return { tekst: 'Åpnet av kunden', tone: 'noytral' }
  return { tekst: 'Lenke laget', tone: 'noytral' }
}

// ---------------------------------------------------------------------------
// Angrerett. Følger mønsteret i forskrift 2014-06-20-777 (direktiv 2011/83/EU
// vedlegg I). Staar paa siden FØR kunden godtar, og i bekreftelsen paa e-post:
// Forbrukertilsynet regner aldri en lenke som «varig medium».
// ---------------------------------------------------------------------------

const kontakt = (f: LenkeFirma) =>
  [f.firmanavn, f.adresse, f.telefon && `tlf. ${f.telefon}`, f.epost].filter(Boolean).join(', ')

export function angrerettTekst(f: LenkeFirma): string {
  return `Du har rett til å gå fra denne avtalen innen 14 dager uten å oppgi noen grunn. Angrefristen utløper 14 dager etter dagen avtalen ble inngått.

For å bruke angreretten må du gi oss (${kontakt(f)}) tydelig beskjed om at du går fra avtalen, for eksempel i et brev eller en e-post. Du kan bruke angreskjemaet under, men du må ikke. Du kan også trykke «Angre avtalen» på siden der du godtok tilbudet. Da får du en bekreftelse på e-post med en gang.

Det er nok at du sender beskjeden før fristen er ute.

Går du fra avtalen, betaler vi tilbake alt vi har fått av deg, uten unødig opphold og senest 14 dager etter at vi fikk beskjeden. Vi bruker samme betalingsmåte som du brukte, og det koster deg ikke noe.

Har du bedt om at arbeidet starter før angrefristen er ute, betaler du for det som er gjort frem til du ga beskjed. Beløpet regnes som en andel av hele avtalen. Er hele jobben ferdig, kan du ikke lenger angre.

Blir vi ikke enige om noe, kan du klage til Forbrukertilsynet (forbrukertilsynet.no).`
}

export function angreskjema(f: LenkeFirma): string {
  return `Fyll ut og send tilbake dette skjemaet hvis du vil gå fra avtalen.

Til: ${kontakt(f)}

Jeg/vi gir med dette beskjed om at jeg/vi går fra min/vår avtale om følgende tjeneste:

Avtalen ble inngått (dato):
Forbrukerens navn:
Forbrukerens adresse:
Dato:
Forbrukerens underskrift (bare hvis skjemaet sendes på papir):`
}

// ---------------------------------------------------------------------------
// E-postene
// ---------------------------------------------------------------------------

/** Bekreftelsen kunden sparer paa. Hele avtalen staar i teksten, ikke bak en lenke. */
export function bekreftelseTilKunde(
  i: LenkeInnhold,
  o: { navn: string; tid: string; tidligStart: boolean; url: string; frist: string; totalTekst: string }
): string {
  const deler = [
    `Hei ${o.navn},`,
    `Du har godtatt tilbudet fra ${i.firma.firmanavn} ${o.tid}. Ta vare på denne e-posten, den er bekreftelsen på avtalen.`,
    `Pris: ${o.totalTekst}`,
    `Tilbudet: ${o.url}`,
  ]
  if (i.kundetype === 'privat') {
    deler.push(
      o.tidligStart
        ? 'Du har bedt om at arbeidet kan starte før angrefristen er ute.'
        : `Du har ikke bedt om tidlig oppstart. Arbeidet starter derfor etter ${visDato(o.frist)}.`
    )
  }
  deler.push(`----- TILBUDET DU GODTOK -----\n\n${i.tekst}`)
  if (i.kundetype === 'privat') {
    deler.push(`----- ANGRERETT -----\n\n${angrerettTekst(i.firma)}`, `----- ANGRESKJEMA -----\n\n${angreskjema(i.firma)}`)
  }
  deler.push(`Med vennlig hilsen\n${kontakt(i.firma)}`)
  return deler.join('\n\n')
}
