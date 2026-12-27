import type { Metadata } from 'next'

// Samme grunn som for /betal: tokenet skal være den eneste veien inn. Ingen
// referrer, ellers følger lenken med når kunden trykker seg videre.
export const metadata: Metadata = {
  title: 'Tilbud til deg',
  description: 'Se tilbudet, still spørsmål eller godta det.',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
}

export default function TilbudLayout({ children }: { children: React.ReactNode }) {
  return children
}
