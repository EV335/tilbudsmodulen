import type { Metadata } from 'next'
import { hentVedToken } from '@/lib/tilbudslenkeBase'

// Forhåndsvisningen i SMS og Messenger er det første kunden ser. Firmaet skal stå
// der, men aldri kundens navn, adresse eller pris: den vises på låste skjermer.
//
// Samme grunn som for /betal: tokenet skal være den eneste veien inn. Ingen
// referrer, ellers følger lenken med når kunden trykker seg videre.
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params
  const firma = (await hentVedToken(token).catch(() => null))?.innhold.firma
  const title = firma ? `Tilbud fra ${firma.firmanavn}` : 'Tilbud til deg'
  const description = 'Se hva som er med, hva det koster, og spør om det du lurer på.'
  return {
    title,
    description,
    openGraph: { title, description, images: firma?.logo_url ? [firma.logo_url] : [] },
    robots: { index: false, follow: false, nocache: true },
    referrer: 'no-referrer',
  }
}

export default function TilbudLayout({ children }: { children: React.ReactNode }) {
  return children
}
