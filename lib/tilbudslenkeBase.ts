// Server-only. Databasen bak tilbudslenken.
import { supabase } from '@/lib/supabase'
import { appUrl } from '@/lib/env'
import { erUuid } from '@/lib/uuid'
import { norskDato } from '@/lib/dato'
import {
  angrefrist,
  gyldigTil,
  type LenkeInfo,
  type LenkeInnhold,
  type Melding,
  type OffentligTilbud,
} from '@/lib/tilbudslenke'

const MAKS_MELDINGER = 30

export interface LenkeRad {
  id: string
  tilbud_id: string
  user_id: string
  token: string
  versjon: number
  innhold: LenkeInnhold
  gyldig_til: string
  delt_at: string
  apnet_at: string | null
  godtatt_at: string | null
  godtatt_navn: string | null
  godtatt_epost: string | null
  tidlig_start: boolean
  bekreftelse_sendt_at: string | null
  angret_at: string | null
  trukket_at: string | null
}

type RadMedMeldinger = LenkeRad & {
  meldinger: { type: Melding['type']; tekst: string; kontakt: string | null; created_at: string }[]
}

const MED_MELDINGER = '*, meldinger:tilbud_meldinger(type, tekst, kontakt, created_at)'

export const lenkeUrl = (token: string) => `${appUrl()}/tilbud/${token}`

/** Tidspunkter fra Postgres har ulik form. Som ISO kan de sammenlignes som tekst. */
const iso = (t: string | null) => (t ? new Date(t).toISOString() : null)

const frist = (rad: LenkeRad) =>
  rad.godtatt_at && rad.innhold.kundetype === 'privat' ? angrefrist(new Date(rad.godtatt_at)) : null

function tilInfo(rad: RadMedMeldinger): LenkeInfo {
  return {
    tilbudId: rad.tilbud_id,
    url: lenkeUrl(rad.token),
    versjon: rad.versjon,
    kundetype: rad.innhold.kundetype,
    total: rad.innhold.mva.total,
    gyldigTil: rad.gyldig_til,
    deltAt: iso(rad.delt_at)!,
    apnetAt: iso(rad.apnet_at),
    godtattAt: iso(rad.godtatt_at),
    godtattNavn: rad.godtatt_navn,
    godtattEpost: rad.godtatt_epost,
    tidligStart: rad.tidlig_start,
    bekreftelseSendt: rad.bekreftelse_sendt_at !== null,
    angrefrist: frist(rad),
    angretAt: iso(rad.angret_at),
    trukketAt: iso(rad.trukket_at),
    meldinger: rad.meldinger
      .map((m) => ({ type: m.type, tekst: m.tekst, kontakt: m.kontakt, tid: iso(m.created_at)! }))
      .sort((a, b) => a.tid.localeCompare(b.tid)),
  }
}

export function kanAngre(rad: LenkeRad, naa = new Date()): boolean {
  const siste = frist(rad)
  return siste !== null && !rad.angret_at && norskDato(naa) <= siste
}

export const erUtlopt = (rad: LenkeRad, naa = new Date()) => norskDato(naa) > rad.gyldig_til

export function tilOffentlig(rad: LenkeRad): OffentligTilbud {
  return {
    innhold: rad.innhold,
    versjon: rad.versjon,
    deltAt: iso(rad.delt_at)!,
    gyldigTil: rad.gyldig_til,
    utlopt: erUtlopt(rad),
    godtattAt: iso(rad.godtatt_at),
    godtattNavn: rad.godtatt_navn,
    bekreftelseSendt: rad.bekreftelse_sendt_at !== null,
    angrefrist: frist(rad),
    kanAngre: kanAngre(rad),
    angretAt: iso(rad.angret_at),
  }
}

export async function hentLenke(userId: string, tilbudId: string): Promise<LenkeInfo | null> {
  if (!erUuid(tilbudId)) return null
  const { data, error } = await supabase
    .from('tilbud_lenker')
    .select(MED_MELDINGER)
    .eq('tilbud_id', tilbudId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error(`Klarte ikke å hente lenken: ${error.message}`)
  return data ? tilInfo(data as unknown as RadMedMeldinger) : null
}

export async function hentLenker(userId: string): Promise<LenkeInfo[]> {
  const { data, error } = await supabase.from('tilbud_lenker').select(MED_MELDINGER).eq('user_id', userId)
  if (error) throw new Error(`Klarte ikke å hente lenkene: ${error.message}`)
  return (data as unknown as RadMedMeldinger[]).map(tilInfo)
}

/** Lager lenken, eller legger en ny versjon bak den samme. Null naar kunden alt har godtatt. */
export async function delTilbud(userId: string, tilbudId: string, innhold: LenkeInnhold): Promise<LenkeInfo | null> {
  const naa = new Date()
  const gammel = await hentLenke(userId, tilbudId)
  const felter = { innhold, gyldig_til: gyldigTil(naa), delt_at: naa.toISOString() }
  if (gammel) {
    const { data, error } = await supabase
      .from('tilbud_lenker')
      .update({ ...felter, versjon: gammel.versjon + 1, apnet_at: null, trukket_at: null })
      .eq('tilbud_id', tilbudId)
      .eq('user_id', userId)
      // Godtar kunden i samme øyeblikk, skal avtalen ikke byttes ut under føttene.
      .is('godtatt_at', null)
      .select('id')
    if (error) throw new Error(`Klarte ikke å oppdatere lenken: ${error.message}`)
    if (data.length === 0) return null
  } else {
    const { error } = await supabase.from('tilbud_lenker').insert({ ...felter, tilbud_id: tilbudId, user_id: userId })
    if (error) throw new Error(`Klarte ikke å lage lenken: ${error.message}`)
  }
  return hentLenke(userId, tilbudId)
}

export async function trekkTilbake(userId: string, tilbudId: string): Promise<boolean> {
  if (!erUuid(tilbudId)) return false
  const { data, error } = await supabase
    .from('tilbud_lenker')
    .update({ trukket_at: new Date().toISOString() })
    .eq('tilbud_id', tilbudId)
    .eq('user_id', userId)
    .is('godtatt_at', null)
    .select('id')
  if (error) throw new Error(`Klarte ikke å trekke tilbudet: ${error.message}`)
  return data.length > 0
}

/** Raden bak et token. Et tilbud som er trukket tilbake, finnes ikke for kunden. */
export async function hentVedToken(token: string): Promise<LenkeRad | null> {
  if (!erUuid(token)) return null
  const { data, error } = await supabase
    .from('tilbud_lenker')
    .select('*')
    .eq('token', token)
    .is('trukket_at', null)
    .maybeSingle()
  if (error) throw new Error(`Klarte ikke å hente tilbudet: ${error.message}`)
  return data as LenkeRad | null
}

export async function merkApnet(id: string): Promise<void> {
  await supabase.from('tilbud_lenker').update({ apnet_at: new Date().toISOString() }).eq('id', id).is('apnet_at', null)
}

/** Atomisk: bare det første svaret paa akkurat denne versjonen teller. */
export async function godta(
  rad: LenkeRad,
  svar: { navn: string; epost: string; tidligStart: boolean }
): Promise<LenkeRad | null> {
  const { data, error } = await supabase
    .from('tilbud_lenker')
    .update({
      godtatt_at: new Date().toISOString(),
      godtatt_navn: svar.navn,
      godtatt_epost: svar.epost,
      tidlig_start: svar.tidligStart,
    })
    .eq('id', rad.id)
    .eq('versjon', rad.versjon)
    .is('godtatt_at', null)
    .is('trukket_at', null)
    .select('*')
    .maybeSingle()
  if (error) throw new Error(`Klarte ikke å registrere svaret: ${error.message}`)
  return data as LenkeRad | null
}

export async function merkBekreftet(id: string): Promise<void> {
  await supabase.from('tilbud_lenker').update({ bekreftelse_sendt_at: new Date().toISOString() }).eq('id', id)
}

export async function angre(rad: LenkeRad): Promise<LenkeRad | null> {
  const { data, error } = await supabase
    .from('tilbud_lenker')
    .update({ angret_at: new Date().toISOString() })
    .eq('id', rad.id)
    .not('godtatt_at', 'is', null)
    .is('angret_at', null)
    .select('*')
    .maybeSingle()
  if (error) throw new Error(`Klarte ikke å registrere angringen: ${error.message}`)
  return data as LenkeRad | null
}

/** False naar taket er naadd. Lenken er aapen, saa noen maa si stopp. */
export async function lagreMelding(lenkeId: string, m: Omit<Melding, 'tid'>): Promise<boolean> {
  const { count, error } = await supabase
    .from('tilbud_meldinger')
    .select('id', { count: 'exact', head: true })
    .eq('lenke_id', lenkeId)
  if (error) throw new Error(`Klarte ikke å lagre meldingen: ${error.message}`)
  if ((count ?? 0) >= MAKS_MELDINGER) return false
  const { error: feil } = await supabase.from('tilbud_meldinger').insert({ lenke_id: lenkeId, ...m })
  if (feil) throw new Error(`Klarte ikke å lagre meldingen: ${feil.message}`)
  return true
}
