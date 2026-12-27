// Kun i nettleseren. Tilbudet som PDF, samme fil for haandverker og kunde.
import type { MvaLinjer } from '@/lib/mva'
import type { TilbudPdfData } from '@/lib/tilbudPdf'

async function hentLogo(url: string): Promise<TilbudPdfData['logo']> {
  try {
    const blob = await (await fetch(url)).blob()
    const dataUrl = await new Promise<string>((ok, feil) => {
      const leser = new FileReader()
      leser.onload = () => ok(leser.result as string)
      leser.onerror = feil
      leser.readAsDataURL(blob)
    })
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    return { dataUrl, w: img.naturalWidth, h: img.naturalHeight }
  } catch {
    return null
  }
}

export async function lastNedTilbudPdf(d: {
  tekst: string
  pris: number
  mva?: MvaLinjer
  jobbType: string
  kundenavn?: string
  kundeadresse?: string
  dato: Date
  firma: (NonNullable<TilbudPdfData['firma']> & { logo_url?: string | null }) | null
}): Promise<void> {
  // Lastes først når brukeren trykker på knappen: jsPDF var klart tyngst i
  // startbunten til /result.
  const [{ jsPDF }, { tegnTilbud }] = await Promise.all([import('jspdf'), import('@/lib/tilbudPdf')])
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  tegnTilbud(doc, { ...d, logo: d.firma?.logo_url ? await hentLogo(d.firma.logo_url) : null })
  const navn = (d.kundenavn || d.jobbType).toLowerCase().replace(/[^a-z0-9æøå]+/gi, '-')
  doc.save(`tilbud-${navn}.pdf`)
}
