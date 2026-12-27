'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { hent } from '@/lib/hent'

/** Firmaprofilen slik /api/firma gir den. */
export interface Firma {
  firmanavn: string
  logo_url?: string | null
  orgnr?: string | null
  adresse?: string | null
  telefon?: string | null
  epost?: string | null
  bankkonto?: string | null
  betalingsbetingelser_dager?: number | null
  // Standardverdiene for tilbudsskjemaet. De hentes her og ikke i kalkulatoren,
  // av samme grunn som navn og logo: /api/firma ble ellers kalt to ganger paa
  // samme sidevisning.
  standard_timepris?: number | null
  standard_margin_prosent?: number | null
  standard_fag?: string | null
  mva_sats?: number | null
  mva_inkludert_standard?: boolean | null
}

interface FirmaTilstand {
  firma: Firma | null
  // Skiller «har ikke firma» fra «vet ikke». Uten det skillet ville
  // oppsett-varselet blinket til på hver sidelast, og stått der når kallet feilet.
  hentet: boolean
}

// Firmaopplysningene trengs både i headeren (navn/logo) og på resultatsiden
// (avsender i PDF-en). Før dette hentet begge sin egen kopi, så /result fyrte
// av to identiske /api/firma-kall ved hver visning.
const FirmaContext = createContext<FirmaTilstand & { settFirma: (firma: Firma) => void }>({
  firma: null,
  hentet: false,
  settFirma: () => {},
})

export function useFirma(): Firma | null {
  return useContext(FirmaContext).firma
}

/** Kalles når «Mitt firma» er lagret, ellers viser resten av appen det gamle til siden lastes på nytt. */
export function useSettFirma(): (firma: Firma) => void {
  return useContext(FirmaContext).settFirma
}

export function useManglerFirma(): boolean {
  const { firma, hentet } = useContext(FirmaContext)
  return hentet && !firma?.firmanavn
}

export default function FirmaProvider({ children }: { children: React.ReactNode }) {
  const { status } = useSession()
  const [tilstand, setTilstand] = useState<FirmaTilstand>({ firma: null, hentet: false })

  useEffect(() => {
    if (status === 'loading') return
    if (status !== 'authenticated') {
      setTilstand({ firma: null, hentet: false })
      return
    }

    let aktiv = true
    hent<Firma | null>('/api/firma', 'Klarte ikke å hente firmaet ditt.')
      .then((firma) => {
        if (aktiv) setTilstand({ firma, hentet: true })
      })
      .catch(() => {})
    return () => {
      aktiv = false
    }
  }, [status])

  return (
    <FirmaContext.Provider value={{ ...tilstand, settFirma: (firma) => setTilstand({ firma, hentet: true }) }}>
      {children}
    </FirmaContext.Provider>
  )
}
