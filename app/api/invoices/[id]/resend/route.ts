import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { hentFaktura } from '@/lib/payments'
import { genererLagreOgSendFaktura, hentFirmaForBruker } from '@/lib/invoice'
import { manglerForFaktura } from '@/lib/fakturagrunnlag'
import { kortbetalingAktiv } from '@/lib/kortbetaling'

// Genererer PDF-en på nytt (fanger opp evt. endringer i firmaoppsett siden
// sist) og sender den til kunden igjen. Fungerer for alle fakturastatuser —
// nyttig for både "jeg mistet e-posten" og "fikk aldri PDF-en generert".
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const faktura = await hentFaktura(session.user.id, id)
    if (!faktura) {
      return NextResponse.json({ error: 'Fant ikke faktura.' }, { status: 404 })
    }
    if (faktura.status === 'cancelled') {
      return NextResponse.json(
        { error: 'Fakturaen er kansellert og kan ikke sendes til kunden.' },
        { status: 400 }
      )
    }

    // En betalt faktura er en kvittering, og skal alltid kunne sendes.
    const mangler = faktura.status === 'paid' ? null : manglerForFaktura(await hentFirmaForBruker(session.user.id), kortbetalingAktiv())
    if (mangler) return NextResponse.json({ error: mangler }, { status: 400 })

    const { pdfUrl, epost } = await genererLagreOgSendFaktura(faktura)

    // PDF-en er laget og lagret uansett, så den blir med i svaret. Gikk ikke
    // e-posten, står grunnen i `feil`, og siden viser den: dette er den manuelle
    // utveien håndverkeren bruker nettopp fordi kunden ikke fikk fakturaen.
    return NextResponse.json({ pdfUrl, feil: epost.sendt ? null : epost.grunn })
  } catch (err) {
    console.error('Feil i POST /api/invoices/[id]/resend:', err)
    return NextResponse.json({ error: 'Klarte ikke å sende faktura på nytt.' }, { status: 500 })
  }
}
