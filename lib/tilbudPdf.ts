import type { jsPDF } from 'jspdf'
import { formatDato, formatKr, formatTall } from '@/lib/format'
import type { MvaLinjer } from '@/lib/mva'
import { tilPdfTekst } from '@/lib/pdftekst'

export interface TilbudPdfData {
  tekst: string
  pris: number
  mva?: MvaLinjer
  jobbType: string
  kundenavn?: string
  kundeadresse?: string
  dato: Date
  firma: {
    firmanavn?: string | null
    orgnr?: string | null
    adresse?: string | null
    telefon?: string | null
    epost?: string | null
    mva_sats?: number | null
  } | null
  logo?: { dataUrl: string; w: number; h: number } | null
}

const GRONN: [number, number, number] = [16, 60, 61]
const VENSTRE = 56
const TOPP = 56
const BUNN = 64

/**
 * Tegner tilbudet kunden får. Teksten er den håndverkeren har lest og kanskje
 * rettet: en linje som slutter med kolon blir overskrift, «- » blir punkt.
 */
export function tegnTilbud(doc: jsPDF, d: TilbudPdfData): void {
  const bredde = doc.internal.pageSize.getWidth()
  const hoyde = doc.internal.pageSize.getHeight()
  const hoyre = bredde - VENSTRE
  const tekstBredde = hoyre - VENSTRE
  let y = TOPP

  const skriv = (t: string, x: number, yy: number, o?: Parameters<typeof doc.text>[3]) =>
    doc.text(tilPdfTekst(t), x, yy, o)
  const plass = (behov: number) => {
    if (y + behov > hoyde - BUNN) {
      doc.addPage()
      y = TOPP
    }
  }
  const stil = (storrelse: number, fet = false, farge: number | [number, number, number] = 30) => {
    doc.setFontSize(storrelse)
    doc.setFont('helvetica', fet ? 'bold' : 'normal')
    if (typeof farge === 'number') doc.setTextColor(farge)
    else doc.setTextColor(...farge)
  }

  // Avsender til venstre, dato til høyre.
  if (d.logo && d.logo.w > 0 && d.logo.h > 0) {
    try {
      const skala = Math.min(150 / d.logo.w, 48 / d.logo.h)
      doc.addImage(d.logo.dataUrl, VENSTRE, y - 12, d.logo.w * skala, d.logo.h * skala, undefined, 'FAST')
      y += d.logo.h * skala + 10
    } catch {
      // ugyldig bildeformat for PDF – hopp over logo
    }
  }
  const gyldigTil = new Date(d.dato.getTime() + 14 * 24 * 60 * 60 * 1000)
  stil(9, false, 90)
  skriv(`Dato: ${formatDato(d.dato.toISOString())}`, hoyre, TOPP, { align: 'right' })
  skriv(`Gyldig til: ${formatDato(gyldigTil.toISOString())}`, hoyre, TOPP + 13, { align: 'right' })

  stil(13, true)
  skriv(d.firma?.firmanavn || 'TilbudsMaskinen', VENSTRE, y)
  y += 14
  stil(9, false, 90)
  const orgnr = d.firma?.orgnr ? `Org.nr. ${d.firma.orgnr}${(d.firma.mva_sats ?? 0) > 0 ? ' MVA' : ''}` : null
  const kontakt = [d.firma?.telefon, d.firma?.epost].filter(Boolean).join('  |  ')
  for (const del of [orgnr, d.firma?.adresse, kontakt]) {
    if (!del) continue
    for (const l of doc.splitTextToSize(tilPdfTekst(del), tekstBredde - 130) as string[]) {
      doc.text(l, VENSTRE, y)
      y += 12
    }
  }

  y += 24
  stil(24, true, GRONN)
  skriv('Pristilbud', VENSTRE, y)
  y += 18
  stil(11, false, 60)
  const til = [d.kundenavn, d.kundeadresse].filter(Boolean).join(', ')
  for (const l of doc.splitTextToSize(tilPdfTekst(til ? `Til ${til}` : `${d.jobbType}arbeid`), tekstBredde) as string[]) {
    doc.text(l, VENSTRE, y)
    y += 14
  }

  // Prisboksen
  y += 6
  doc.setFillColor(232, 238, 237)
  doc.rect(VENSTRE, y, tekstBredde, 62, 'F')
  const sats = d.mva?.sats ?? 0
  stil(24, true, GRONN)
  skriv(formatKr(d.mva?.total ?? d.pris), VENSTRE + 16, y + 39)
  stil(9, false, 60)
  skriv(sats > 0 ? 'Fastpris inkl. mva' : 'Fastpris. Det er ikke lagt til mva.', hoyre - 16, y + 27, { align: 'right' })
  if (d.mva && sats > 0) {
    skriv(`Herav ${formatTall(sats)} % mva: ${formatKr(d.mva.mva)}`, hoyre - 16, y + 41, { align: 'right' })
  }
  y += 62 + 24

  // Overskriften «TILBUD – navn» står allerede øverst i dokumentet.
  const linjer = d.tekst.replace(/^\s*TILBUD[^\n]*\n+/, '').trim().split('\n')
  for (const raa of linjer) {
    const linje = raa.trimEnd()
    if (!linje.trim()) {
      y += 7
      continue
    }
    const overskrift = linje.length < 70 && linje.endsWith(':') && !linje.startsWith('- ')
    const punkt = linje.startsWith('- ')
    stil(overskrift ? 11 : 10, overskrift, overskrift ? GRONN : 30)
    const innrykk = punkt ? 12 : 0
    const deler = doc.splitTextToSize(
      tilPdfTekst(punkt ? linje.slice(2) : linje),
      tekstBredde - innrykk
    ) as string[]
    // En overskrift skal ikke bli stående alene nederst på siden.
    plass(overskrift ? 44 : 14)
    if (punkt) doc.text('-', VENSTRE, y)
    for (const del of deler) {
      plass(14)
      doc.text(del, VENSTRE + innrykk, y)
      y += overskrift ? 15 : 14
    }
  }

  // Aksept. Holdes samlet, så ingen skriver under på en side uten pris.
  y += 18
  plass(118)
  doc.setFillColor(232, 238, 237)
  doc.rect(VENSTRE, y, tekstBredde, 112, 'F')
  stil(12, true, GRONN)
  skriv('Aksept av tilbudet', VENSTRE + 16, y + 24)
  stil(10)
  skriv(
    `Jeg godtar tilbudet til fast pris, ${formatKr(d.mva?.total ?? d.pris)}${sats > 0 ? ' inkl. mva' : ''}.`,
    VENSTRE + 16,
    y + 42
  )
  doc.setDrawColor(60)
  const midt = VENSTRE + tekstBredde / 2
  doc.line(VENSTRE + 16, y + 84, midt - 12, y + 84)
  doc.line(midt + 12, y + 84, hoyre - 16, y + 84)
  stil(8, false, 90)
  skriv('Sted og dato', VENSTRE + 16, y + 96)
  skriv('Kundens underskrift', midt + 12, y + 96)

  const sider = doc.getNumberOfPages()
  for (let s = 1; s <= sider; s++) {
    doc.setPage(s)
    stil(8, false, 120)
    skriv(d.firma?.firmanavn || 'TilbudsMaskinen', VENSTRE, hoyde - 32)
    skriv(`Side ${s} av ${sider}`, hoyre, hoyde - 32, { align: 'right' })
  }
}
