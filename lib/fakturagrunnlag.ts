import type { TilbudInput, TilbudResult } from '@/lib/ai'
import { formatKr, formatTall } from '@/lib/format'
import { romTekst } from '@/lib/mengde'

// Ingen Supabase-import: brukes også i nettleseren.

/** Forslag til hva fakturaen gjelder, hentet fra tilbudet. Aldri timer. */
export function beskrivelseFraTilbud(tilbud: { input: TilbudInput; resultat: TilbudResult }): string {
  const { input, resultat } = tilbud
  const rom = input.rom ? romTekst(input.rom) : null
  const linjer = (resultat.linjer ?? []).map((l) =>
    l.enhet === 'time' ? `- ${l.navn}` : `- ${l.navn}: ${formatTall(l.antall)} ${l.enhetstekst}`
  )
  return [
    `${input.jobbType}arbeid etter tilbud`,
    input.kundeadresse ? `Sted: ${input.kundeadresse}` : null,
    rom ? `Rom: ${rom}` : null,
    ...linjer,
  ]
    .filter(Boolean)
    .join('\n')
}

export type Andel = { belop: number } | { feil: string }

/**
 * Beløpet for en delbetaling. Stopper at samme tilbud faktureres for mer enn
 * avtalt, og lar siste del ta øreavrundingen.
 */
export function fakturaAndel(pris: number, prosent: number, alleredeFakturert: number): Andel {
  if (!Number.isFinite(prosent) || prosent <= 0 || prosent > 100) {
    return { feil: 'Andelen må være mellom 0 og 100 prosent.' }
  }
  const rest = Math.round((pris - alleredeFakturert) * 100) / 100
  if (rest <= 0) return { feil: 'Hele tilbudet er allerede fakturert.' }
  const belop = Math.round(pris * prosent) / 100
  if (Math.abs(belop - rest) <= 0.02) return { belop: rest }
  if (belop > rest) {
    return {
      feil: `Det gjenstår bare ${formatKr(rest)} å fakturere på dette tilbudet (samme grunnlag som tilbudsprisen).`,
    }
  }
  return { belop }
}

/** Det som må være på plass i firmaprofilen før en kunde kan få faktura. */
export function manglerForFaktura(
  firma: { firmanavn?: string | null; orgnr?: string | null; adresse?: string | null; bankkonto?: string | null } | null,
  kortAktiv: boolean
): string | null {
  const mangler = [
    !firma?.firmanavn?.trim() && 'firmanavn',
    !firma?.orgnr?.trim() && 'org.nr',
    !firma?.adresse?.trim() && 'adresse',
    !firma?.bankkonto?.trim() && !kortAktiv && 'kontonummer',
  ].filter(Boolean)
  return mangler.length ? `Fyll ut ${mangler.join(', ')} under «Mitt firma» før du fakturerer.` : null
}

/** Datoen betalingen kom, som tidsstempel midt på dagen så den ikke skifter dato. */
export function betaltTidspunkt(dato: unknown, naa: Date = new Date()): string | null {
  if (typeof dato !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dato)) return null
  const tid = new Date(`${dato}T11:00:00Z`)
  if (Number.isNaN(tid.getTime()) || tid.toISOString().slice(0, 10) !== dato) return null
  const iDag = naa.toLocaleDateString('sv-SE', { timeZone: 'Europe/Oslo' })
  return dato <= iDag ? tid.toISOString() : null
}
