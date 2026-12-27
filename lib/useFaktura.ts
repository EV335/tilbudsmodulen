import { useEffect, useState } from 'react'
import type { FakturaStatus } from '@/lib/payments'
import { hent, HentFeil } from '@/lib/hent'

// Webhooken fra Stripe lander typisk på under et sekund, men vi gir den
// rikelig margin før betalingsknappen slippes fram igjen.
const MAKS_FORSOK = 10
const INTERVALL_MS = 2000

/**
 * Henter en faktura, for både håndverkeren og kunden. `url` er null til vi vet
 * hvem som spør.
 *
 * `betalt` betyr at kunden nettopp kom tilbake fra Stripe. Da er det webhooken
 * som markerer fakturaen betalt, et par sekunder senere, så vi spør til den har
 * landet. Uten det sto «Venter på betaling» rett etter at kunden betalte.
 */
export function useFaktura<T extends { status: FakturaStatus }>(url: string | null, betalt: boolean) {
  const [faktura, setFaktura] = useState<T | null>(null)
  const [feil, setFeil] = useState<HentFeil | null>(null)
  // Gir vi aldri opp, står en gammel bokmerket ?betalt=1-lenke uten
  // betalingsmulighet for alltid.
  const [utlopt, setUtlopt] = useState(false)

  useEffect(() => {
    if (!url) return
    let aktiv = true
    let forsok = 0
    let harVist = false
    let timer: ReturnType<typeof setTimeout> | undefined

    function provIgjen(): boolean {
      if (forsok >= MAKS_FORSOK) return false
      forsok++
      timer = setTimeout(spor, INTERVALL_MS)
      return true
    }

    async function spor() {
      try {
        const data = await hent<T>(url!, 'Klarte ikke å hente fakturaen. Prøv igjen om litt.')
        if (!aktiv) return
        setFaktura(data)
        harVist = true
        if (betalt && data.status !== 'paid' && !provIgjen()) setUtlopt(true)
      } catch (err) {
        if (!aktiv) return
        const f = err as HentFeil
        // Et blaff i nettet mens vi venter på bekreftelsen, skal ikke se ut som
        // om fakturaen kunden nettopp betalte, er borte.
        if (betalt && f.status !== 404 && provIgjen()) return
        // Fakturaen som alt vises, skal ikke byttes ut med en feilside.
        if (harVist) setUtlopt(true)
        else setFeil(f)
      }
    }

    spor()
    return () => {
      aktiv = false
      clearTimeout(timer)
    }
  }, [url, betalt])

  const venter = betalt && faktura !== null && faktura.status !== 'paid'
  return { faktura, feil, venterPaBekreftelse: venter && !utlopt, bekreftelseGaUt: venter && utlopt }
}
