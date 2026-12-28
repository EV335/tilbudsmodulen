// Deler tilbudsteksten opp, saa kundesiden kan vise den som mer enn en vegg av
// tekst. Haandverkeren kan ha endret teksten, saa ingenting faller ut: det som ikke
// kjennes igjen, vises som vanlige linjer. Alt siden lover, leses herfra.

export type Linje =
  | { type: 'punkt'; tekst: string }
  | { type: 'tekst'; tekst: string }
  | { type: 'pris'; navn: string; mengde: string | null; belop: string; sum: boolean }

export interface Del {
  tittel: string
  linjer: Linje[]
}

export interface Tilbudsdeler {
  /** Hilsenen foer foerste overskrift. Tom naar den er for lang til aa staa øverst. */
  hilsen: string[]
  innhold: Del[]
  vilkaar: Del[]
}

const VILKAAR = ['Prisen forutsetter', 'Betaling', 'Endringer', 'Når jobben er ferdig']
const MAKS_HILSEN = 420
const BELOP = 'kr\\s[\\d\\s]+(?:,\\d\\d|,-)'
const PRISLINJE = new RegExp(`^- (.+?)(?:: ([^:]+?) —|:) (${BELOP})$`)
const SUMLINJE = new RegExp(`^(Samlet fastpris.*|Sum eks\\. mva|Mva .+): (${BELOP})$`)

function lesLinje(linje: string): Linje {
  const sum = SUMLINJE.exec(linje)
  if (sum) return { type: 'pris', navn: sum[1], mengde: null, belop: sum[2], sum: true }
  const pris = PRISLINJE.exec(linje)
  if (pris) return { type: 'pris', navn: pris[1], mengde: pris[2] ?? null, belop: pris[3], sum: false }
  return linje.startsWith('- ') ? { type: 'punkt', tekst: linje.slice(2) } : { type: 'tekst', tekst: linje }
}

export function delTilbudstekst(tekst: string): Tilbudsdeler {
  const linjer = tekst
    .replace(/^\s*TILBUD[^\n]*\n+/, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

  const deler: Del[] = [{ tittel: '', linjer: [] }]
  const hilsen: string[] = []
  for (const linje of linjer) {
    if (linje.length < 70 && linje.endsWith(':') && !linje.startsWith('- ')) {
      deler.push({ tittel: linje.slice(0, -1), linjer: [] })
      continue
    }
    // Summen hoerer til hele jobben, ikke til romlisten den staar rett under.
    if (/^Samlet fastpris/.test(linje)) deler.push({ tittel: 'Pris', linjer: [] })
    const siste = deler[deler.length - 1]
    if (deler.length === 1 && siste.linjer.length === 0 && !/^Jobbtype: /.test(linje) && !linje.startsWith('- ')) hilsen.push(linje)
    else {
      // Eldre tilbud har linjeskift midt i setningen.
      const forrige = siste.linjer[siste.linjer.length - 1]
      if (forrige?.type === 'tekst' && /^[a-zæøå]/.test(linje)) forrige.tekst += ` ${linje}`
      else siste.linjer.push(lesLinje(linje))
    }
  }

  if (hilsen.join(' ').length > MAKS_HILSEN) {
    deler[0].linjer.unshift(...hilsen.splice(0).map((tekst): Linje => ({ type: 'tekst', tekst })))
  }
  const synlige = deler.filter((d) => d.tittel || d.linjer.length > 0)
  return {
    hilsen,
    innhold: synlige.filter((d) => !VILKAAR.includes(d.tittel)),
    vilkaar: synlige.filter((d) => VILKAAR.includes(d.tittel)),
  }
}

/** Det kunden oftest er redd for, besvart. Bare det som faktisk staar i avtalen. */
export function trygghet(tekst: string): string[] {
  const treff = (re: RegExp) => re.exec(tekst)?.[1]?.trim()
  const med = treff(/^Med i prisen:\n((?:- .*\n?)+)/m) ?? ''
  const varighet = treff(/^Estimert varighet: (.+)$/m)
  return [
    /^- Alle materialer/m.test(med) && 'Alle materialer er med i prisen',
    /avtaler vi prisen med deg før|bare når pris er avtalt skriftlig|avtales særskilt før/.test(tekst) &&
      'Ingen tillegg uten at prisen er avtalt med deg først',
    /tildekking.*opprydding/i.test(med) && 'Vi dekker til og rydder etter oss',
    varighet && `Beregnet tid: ${varighet}`,
  ].filter((p): p is string => Boolean(p))
}

/** Foerste del av betalingsplanen, naar den foerst kommer ved oppstart. */
export function forsteBetaling(tekst: string): string | null {
  return new RegExp(`^- \\d+ % ved avtalt oppstart: (${BELOP})$`, 'm').exec(tekst)?.[1] ?? null
}
