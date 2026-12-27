// Fargene kunden prøver i 3D-visningen. Et ønske, ikke en del av avtalen: valget
// sendes som en vanlig melding, og haandverkeren svarer. Ren logikk, ingen three.js.

import { formatTall } from '@/lib/format'
import { polygonRetning, type Punkt, type VistEtasje, type VistRom } from '@/lib/plan3d'

export const FARGER = [
  { navn: 'Varm hvit', hex: '#f3ede0' },
  { navn: 'Lys sand', hex: '#d9c8ab' },
  { navn: 'Lys grå', hex: '#c3c6c6' },
  { navn: 'Dus grønn', hex: '#a3b09a' },
  { navn: 'Dyp grønn', hex: '#4f6457' },
  { navn: 'Støvet blå', hex: '#8fa5b3' },
  { navn: 'Mørk blå', hex: '#3b4f63' },
  { navn: 'Terrakotta', hex: '#c4886b' },
] as const

export const fargenavn = (hex: string) => FARGER.find((f) => f.hex === hex)?.navn ?? 'Egen farge'

export interface Vegg {
  /** 1, 2, 3 rundt rommet. Det samme tallet staar paa knappen og i meldingen. */
  nr: number
  lengde: number
  side: string
  /** Hjørnene veggen gaar mellom, som indekser: strekk i gaar fra form[i] til form[i + 1]. */
  strekk: number[]
}

/** Kortere strekk er hakk og pipekasser. De males sammen med veggen foer. */
const KORT_M = 0.5

export function romVegger(form: Punkt[]): Vegg[] {
  const n = form.length
  const lengde = form.map(([x, y], i) => Math.hypot(form[(i + 1) % n][0] - x, form[(i + 1) % n][1] - y))
  const lange = lengde.flatMap((l, i) => (l >= KORT_M ? [i] : []))
  const starter = lange.length > 0 ? lange : [0]
  const fortegn = polygonRetning(form)
  return starter.map((start, k) => {
    const slutt = starter[(k + 1) % starter.length]
    const strekk = [start]
    for (let i = (start + 1) % n; i !== slutt && i !== start; i = (i + 1) % n) strekk.push(i)
    const [a, b] = [form[start], form[(start + 1) % n]]
    const ut = [(b[1] - a[1]) * fortegn, (a[0] - b[0]) * fortegn]
    const side = Math.abs(ut[0]) > Math.abs(ut[1]) ? (ut[0] > 0 ? 'til høyre' : 'til venstre') : ut[1] > 0 ? 'nederst' : 'øverst'
    return { nr: k + 1, lengde: lengde[start], side, strekk }
  })
}

/** Noekkelen er ALLE, en rom-id, eller rom-id og veggnummer. Den mest presise vinner. */
export type Fargevalg = Record<string, string>
export interface Maal {
  rom?: string
  vegg?: number
}
const ALLE = '*'
const noekkel = ({ rom, vegg }: Maal) => (!rom ? ALLE : vegg ? `${rom}#${vegg}` : rom)

export function fargePaa(valg: Fargevalg, rom: string, vegg?: number): string | undefined {
  return (vegg ? valg[`${rom}#${vegg}`] : undefined) ?? valg[rom] ?? valg[ALLE]
}

/**
 * Maler man et helt rom, forsvinner fargene paa enkeltveggene i det. Fargen for
 * hele boligen gjelder bare resten, ellers mister kunden rommene som er valgt.
 * Uten hex fjernes valget.
 */
export function settFarge(valg: Fargevalg, maal: Maal, hex: string | null): Fargevalg {
  const mal = noekkel(maal)
  const ny = Object.fromEntries(
    Object.entries(valg).filter(([k]) => k !== mal && (maal.vegg || !k.startsWith(`${mal}#`)))
  )
  if (hex) ny[mal] = hex
  return ny
}

const romnavn = (r: VistRom) =>
  `${r.navn || 'Rom'} ${formatTall(r.areal)} m²${[r.etasje, r.enhet].some(Boolean) ? ` (${[r.etasje, r.enhet].filter(Boolean).join(', ')})` : ''}`

/** Det haandverkeren faar lese. Arealet er med fordi flere rom kan hete det samme. */
export function fargeTekst(etasjer: VistEtasje[], valg: Fargevalg): string {
  const med = (hex: string) => `${fargenavn(hex)} (${hex})`
  const linjer: string[] = []
  if (valg[ALLE]) linjer.push(`- ${Object.keys(valg).length > 1 ? 'Hele boligen, unntatt det under' : 'Hele boligen'}: ${med(valg[ALLE])}`)
  for (const r of etasjer.flatMap((e) => e.rom.filter((x) => x.med))) {
    const vegger = romVegger(r.form).flatMap((v) => {
      const hex = valg[`${r.id}#${v.nr}`]
      return hex ? [`  - vegg ${v.nr}, ${formatTall(Math.round(v.lengde * 10) / 10)} m, ${v.side} på tegningen: ${med(hex)}`] : []
    })
    if (valg[r.id]) linjer.push(`- ${romnavn(r)}: ${med(valg[r.id])}`)
    else if (vegger.length > 0) linjer.push(`- ${romnavn(r)}:`)
    linjer.push(...vegger)
  }
  return linjer.length > 0 ? `Jeg ønsker disse veggfargene:\n${linjer.join('\n')}` : ''
}
