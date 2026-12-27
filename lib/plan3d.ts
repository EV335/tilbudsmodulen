// Formen paa rommene, slik at boligen kan vises i 3D.
//
// Formen er til aa SE paa. Pris og mengder kommer fra lengde, bredde og hoyde
// som haandverkeren har sett over, aldri herfra. Ren logikk, ingen three.js.

import type { Rom } from '@/lib/mengde'

export type Punkt = [number, number]

/** Et rom fra tegningen, ogsaa de som ikke er med i tilbudet. Meter. */
export interface PlanFlate {
  id: string
  /** Rom med samme gruppe staar paa samme tegning og kan vises sammen. */
  gruppe: string
  etasje: string
  enhet: string
  navn: string
  form: Punkt[]
  hoyde?: number
}

export const MAKS_FLATER = 200
const MAKS_HJORNER = 16
const MAKS_M = 200

/** Positivt naar hjoernene gaar en vei rundt, negativt den andre. */
function skoelisse(p: Punkt[]): number {
  let sum = 0
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i]
    const [x2, y2] = p[(i + 1) % p.length]
    sum += x1 * y2 - x2 * y1
  }
  return sum / 2
}

export const polygonAreal = (p: Punkt[]) => Math.abs(skoelisse(p))
export const polygonRetning = (p: Punkt[]) => (skoelisse(p) > 0 ? 1 : -1)

/** Flytter alle veggene like langt ut, eller inn naar avstanden er negativ. */
export function utvid(form: Punkt[], avstand: number): Punkt[] {
  const d = avstand * polygonRetning(form)
  const normal = (p: Punkt, q: Punkt): Punkt => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
    return [(q[1] - p[1]) / l, (p[0] - q[0]) / l]
  }
  return form.map((p, i) => {
    const a = normal(form[(i + form.length - 1) % form.length], p)
    const b = normal(p, form[(i + 1) % form.length])
    // Spisse hjoerner ville ellers stukket langt ut.
    const k = Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1])
    return [p[0] + ((a[0] + b[0]) * d) / k, p[1] + ((a[1] + b[1]) * d) / k]
  })
}

export function erInni(form: Punkt[], [x, y]: Punkt): boolean {
  let inne = false
  form.forEach(([x1, y1], i) => {
    const [x2, y2] = form[(i + 1) % form.length]
    if (y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)) inne = !inne
  })
  return inne
}

export interface Firkant {
  /** Midtpunktet. */
  x: number
  y: number
  b: number
  d: number
}

/** Stoerste rette firkant som faar plass i rommet. Moebler og navn staar her. */
export function storsteFirkant(form: Punkt[]): Firkant {
  const xs = [...new Set(form.map((p) => p[0]))].sort((a, b) => a - b)
  const ys = [...new Set(form.map((p) => p[1]))].sort((a, b) => a - b)
  let best: Firkant = { x: form[0][0], y: form[0][1], b: 0, d: 0 }
  const fri = (i: number, j: number, k: number, l: number) => {
    for (let a = i; a < j; a++) {
      for (let c = k; c < l; c++) if (!erInni(form, [(xs[a] + xs[a + 1]) / 2, (ys[c] + ys[c + 1]) / 2])) return false
    }
    return true
  }
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      for (let k = 0; k < ys.length; k++) {
        for (let l = k + 1; l < ys.length; l++) {
          const [b, d] = [xs[j] - xs[i], ys[l] - ys[k]]
          if (b * d > best.b * best.d && fri(i, j, k, l)) best = { x: (xs[i] + xs[j]) / 2, y: (ys[k] + ys[l]) / 2, b, d }
        }
      }
    }
  }
  return best
}

export function omkrets(former: Punkt[][]): Firkant {
  const xs = former.flat().map((p) => p[0])
  const ys = former.flat().map((p) => p[1])
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, b: x2 - x1, d: y2 - y1 }
}

function krysser(a: Punkt, b: Punkt, c: Punkt, d: Punkt): boolean {
  const side = (p: Punkt, q: Punkt, r: Punkt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

/** Et omriss som krysser seg selv kan ikke bli et gulv. */
export function gyldigForm(p: Punkt[]): boolean {
  if (p.length < 3 || p.length > MAKS_HJORNER || !(polygonAreal(p) > 0)) return false
  for (let i = 0; i < p.length; i++) {
    for (let j = i + 1; j < p.length; j++) {
      if (krysser(p[i], p[(i + 1) % p.length], p[j], p[(j + 1) % p.length])) return false
    }
  }
  return true
}

const cm = (n: number) => Math.round(n * 100) / 100

export interface TegnetRom {
  side: number
  hjorner: unknown
  /** Arealet vi stoler paa: trykt paa tegningen, ellers lengde ganger bredde. */
  areal: number
}

/**
 * Hjornene kommer som tusendeler av siden. Maalestokken finnes ved aa holde
 * tegnet areal opp mot kjent areal, og medianen gjor at ett feil rom ikke
 * drar med seg resten. Undefined for rom uten brukbar form.
 */
export function formerIMeter(rom: TegnetRom[], sideforhold: Map<number, number>): (Punkt[] | undefined)[] {
  const raa = rom.map((r): Punkt[] | undefined => {
    const forhold = sideforhold.get(r.side)
    if (!forhold || !Array.isArray(r.hjorner)) return undefined
    const p: Punkt[] = []
    for (const h of r.hjorner as { x?: unknown; y?: unknown }[]) {
      const x = Number(h?.x)
      const y = Number(h?.y)
      if (!(x >= 0 && x <= 1000 && y >= 0 && y <= 1000)) return undefined
      p.push([x * forhold, y])
    }
    return gyldigForm(p) ? p : undefined
  })
  const maalestokk = new Map<number, number>()
  for (const side of new Set(rom.map((r) => r.side))) {
    const forhold = rom
      .flatMap((r, i) => (r.side === side && raa[i] ? [Math.sqrt(r.areal / polygonAreal(raa[i]!))] : []))
      .sort((a, b) => a - b)
    if (forhold.length > 0) maalestokk.set(side, forhold[Math.floor(forhold.length / 2)])
  }
  return raa.map((p, i) => {
    const skala = maalestokk.get(rom[i].side)
    if (!p || !skala) return undefined
    const form = p.map(([x, y]): Punkt => [cm(x * skala), cm(y * skala)])
    // Stemmer ikke arealet, er omrisset tegnet av feil vegger.
    const avvik = Math.abs(polygonAreal(form) - rom[i].areal) / rom[i].areal
    return avvik <= 0.35 && gyldigForm(form) ? form : undefined
  })
}

/** Alt som kommer fra klienten og vises til en kunde, vaskes her. */
export function lesPlan(raa: unknown): PlanFlate[] | undefined {
  if (!Array.isArray(raa)) return undefined
  const tekst = (v: unknown, maks: number) => (typeof v === 'string' ? v.trim().slice(0, maks) : '')
  const flater: PlanFlate[] = []
  for (const post of raa.slice(0, MAKS_FLATER)) {
    if (!post || typeof post !== 'object') continue
    const r = post as Record<string, unknown>
    const id = tekst(r.id, 40)
    if (!id || !Array.isArray(r.form)) continue
    const form = r.form.map((p): Punkt => [cm(Number(p?.[0])), cm(Number(p?.[1]))])
    if (!form.every((p) => p.every((n) => n >= 0 && n <= MAKS_M)) || !gyldigForm(form)) continue
    const hoyde = Number(r.hoyde)
    flater.push({
      id,
      gruppe: tekst(r.gruppe, 80),
      etasje: tekst(r.etasje, 40),
      enhet: tekst(r.enhet, 30),
      navn: tekst(r.navn, 60),
      form,
      hoyde: hoyde >= 1.5 && hoyde <= 10 ? hoyde : undefined,
    })
  }
  return flater.length > 0 ? flater : undefined
}

export interface VistRom extends PlanFlate {
  med: boolean
  /** Samme gulvareal som i tilbudet. Omrisset er bare omtrentlig. */
  areal: number
}
export interface VistEtasje {
  gruppe: string
  navn: string
  rom: VistRom[]
}

/**
 * Etasjene kunden kan se paa. «Med» leses av rommene i tilbudet hver gang, saa
 * et rom haandverkeren har slettet ikke staar som med.
 */
export function visPlan(plan: PlanFlate[] | undefined, rom: Rom[] | undefined): VistEtasje[] {
  const iTilbudet = new Map((rom ?? []).flatMap((r) => (r.planId ? [[r.planId, r] as const] : [])))
  const etasjer = new Map<string, VistEtasje>()
  for (const f of plan ?? []) {
    const r = iTilbudet.get(f.id)
    const etasje = etasjer.get(f.gruppe) ?? { gruppe: f.gruppe, navn: f.etasje, rom: [] }
    const areal = (r?.lengde ?? 0) * (r?.bredde ?? 0) || polygonAreal(f.form)
    etasje.rom.push({ ...f, hoyde: r?.hoyde ?? f.hoyde, med: Boolean(r), areal: Math.round(areal * 10) / 10 })
    etasjer.set(f.gruppe, etasje)
  }
  return [...etasjer.values()].filter((e) => e.rom.some((r) => r.med))
}

/**
 * Punktet i hver etasje som skal ligge rett over det samme punktet i de andre.
 * Tegningene har hvert sitt nullpunkt, men trappen staar paa samme sted i alle.
 */
export function stablepunkt(etasjer: VistEtasje[]): Punkt[] {
  const trapper = etasjer.map((e) => e.rom.filter((r) => /trapp/i.test(r.navn)))
  const brukTrapp = trapper.every((t) => t.length === 1)
  return etasjer.map((e, i) => {
    const o = omkrets((brukTrapp ? trapper[i] : e.rom).map((r) => r.form))
    return [o.x, o.y]
  })
}
