'use client'

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import Section from '@/components/ui/Section'
import Card from '@/components/ui/Card'
import Input from '@/components/ui/Input'
import TallInput from '@/components/ui/TallInput'
import Button from '@/components/ui/Button'
import Checkbox from '@/components/ui/Checkbox'
import Select from '@/components/ui/Select'
import { tilTall, tilTallIOmraade, tilFeltTekst } from '@/lib/tall'
import { FAG, FAGNAVN, hentFag, marginSomPaaslag } from '@/lib/priser'

// «Ikke bestemt» må være et eget valg og ikke bare et tomt felt: uten det kan
// den som en gang satte Murer aldri gå tilbake til å velge fag per tilbud.
const FAG_OPTIONS = [
  { value: '', label: 'Ingen — velg fag hver gang' },
  ...FAGNAVN.map((navn) => ({ value: navn, label: FAG[navn].navn })),
]

interface Firma {
  firmanavn: string
  orgnr?: string | null
  adresse?: string | null
  telefon?: string | null
  epost?: string | null
  logo_url?: string | null
  bankkonto?: string | null
  betalingsbetingelser_dager?: number | null
  mva_sats?: number | null
  mva_inkludert_standard?: boolean | null
  standard_timepris?: number | null
  standard_margin_prosent?: number | null
  standard_fag?: string | null
}

export default function InnstillingerFirmaPage() {
  const { status } = useSession()
  const [firmanavn, setFirmanavn] = useState('')
  const [orgnr, setOrgnr] = useState('')
  const [adresse, setAdresse] = useState('')
  const [telefon, setTelefon] = useState('')
  const [epost, setEpost] = useState('')
  const [bankkonto, setBankkonto] = useState('')
  const [betalingsbetingelserDager, setBetalingsbetingelserDager] = useState('14')
  const [mvaRegistrert, setMvaRegistrert] = useState(false)
  const [mvaSats, setMvaSats] = useState('25')
  const [mvaInkludertStandard, setMvaInkludertStandard] = useState(false)
  const [standardTimepris, setStandardTimepris] = useState('')
  const [standardMargin, setStandardMargin] = useState('')
  const [standardFag, setStandardFag] = useState('')
  const [logoDataUrl, setLogoDataUrl] = useState<string | undefined>(undefined)
  const [eksisterendeLogoUrl, setEksisterendeLogoUrl] = useState<string | null>(null)
  const [lasterInn, setLasterInn] = useState(true)
  const [lagrerStatus, setLagrerStatus] = useState<'idle' | 'lagrer' | 'lagret' | 'feil'>('idle')

  useEffect(() => {
    if (status === 'loading') return

    if (status !== 'authenticated') {
      setLasterInn(false)
      return
    }

    fetch('/api/firma')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Firma | null) => {
        if (data) {
          setFirmanavn(data.firmanavn ?? '')
          setOrgnr(data.orgnr ?? '')
          setAdresse(data.adresse ?? '')
          setTelefon(data.telefon ?? '')
          setEpost(data.epost ?? '')
          setBankkonto(data.bankkonto ?? '')
          setBetalingsbetingelserDager(tilFeltTekst(data.betalingsbetingelser_dager ?? 14))
          const sats = Number(data.mva_sats ?? 0)
          setMvaRegistrert(sats > 0)
          // Beholder 25 i feltet nar satsen er 0, sa avkrysningen gir en
          // brukbar sats med en gang i stedet for a starte pa null.
          if (sats > 0) setMvaSats(tilFeltTekst(sats))
          setMvaInkludertStandard(Boolean(data.mva_inkludert_standard))
          // Tomt felt betyr «ikke bestemt», og skal bli stående tomt — ikke
          // fylles med 0, som ville vært en timepris appen faktisk avviser.
          setStandardTimepris(data.standard_timepris ? tilFeltTekst(data.standard_timepris) : '')
          setStandardMargin(
            data.standard_margin_prosent !== null && data.standard_margin_prosent !== undefined
              ? tilFeltTekst(data.standard_margin_prosent)
              : ''
          )
          setStandardFag(data.standard_fag ?? '')
          setEksisterendeLogoUrl(data.logo_url ?? null)
        }
      })
      .finally(() => setLasterInn(false))
  }, [status])

  function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const fil = e.target.files?.[0]
    if (!fil) return
    const reader = new FileReader()
    reader.onload = () => setLogoDataUrl(reader.result as string)
    reader.readAsDataURL(fil)
  }

  async function handleLagre(e: React.FormEvent) {
    e.preventDefault()
    setLagrerStatus('lagrer')
    try {
      const res = await fetch('/api/firma', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firmanavn,
          orgnr,
          adresse,
          telefon,
          epost,
          logoDataUrl,
          bankkonto,
          betalingsbetingelserDager: tilTallIOmraade(betalingsbetingelserDager, 1, 365) ?? 14,
          mvaSats: mvaRegistrert ? tilTall(mvaSats) ?? 0 : 0,
          mvaInkludertStandard,
          // null og ikke 0 for tomme felter: 0 er en timepris, «ikke bestemt» er
          // ingen verdi. API-et vokter grensene på nytt uansett.
          standardTimepris: tilTall(standardTimepris),
          standardMarginProsent: tilTall(standardMargin),
          standardFag: standardFag || null,
        }),
      })
      if (!res.ok) throw new Error('Lagring feilet')
      setLagrerStatus('lagret')
      setTimeout(() => setLagrerStatus('idle'), 2500)
    } catch {
      setLagrerStatus('feil')
    }
  }

  if (status === 'loading' || lasterInn) {
    return (
      <Section spacing="none" className="py-16 text-center">
        <p className="text-white/50">Laster...</p>
      </Section>
    )
  }

  if (status === 'unauthenticated') {
    return (
      <Section spacing="none" className="py-16 text-center">
        <h1 className="text-2xl font-black mb-4">Du må logge inn</h1>
        <p className="text-white/70 mb-8">Firmaoppsett krever innlogging.</p>
        <Button href="/logg-inn" size="md">
          Logg inn
        </Button>
      </Section>
    )
  }

  const visLogo = logoDataUrl ?? eksisterendeLogoUrl

  return (
    <Section>
      <h1 className="text-3xl md:text-4xl font-black mb-2">Mitt firma</h1>
      <p className="text-white/70 mb-8">
        Firmaopplysningene brukes som avsender på tilbud, fakturaer og PDF-eksport, og lagres på kontoen din.
      </p>

      <Card as="form" onSubmit={handleLagre} className="space-y-6">
        <Input
          id="firmanavn"
          label="Firmanavn"
          type="text"
          required
          value={firmanavn}
          onChange={(e) => setFirmanavn(e.target.value)}
          placeholder="f.eks. Ola Nordmann Maler AS"
        />

        <Input
          id="orgnr"
          label="Org.nr (kreves for faktura)"
          type="text"
          value={orgnr}
          onChange={(e) => setOrgnr(e.target.value)}
          placeholder="f.eks. 923 456 789"
        />

        <Input
          id="adresse"
          label="Adresse (kreves for faktura)"
          type="text"
          value={adresse}
          onChange={(e) => setAdresse(e.target.value)}
          placeholder="f.eks. Storgata 1, 0155 Oslo"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Input
            id="telefon"
            label="Telefon"
            type="tel"
            value={telefon}
            onChange={(e) => setTelefon(e.target.value)}
            hint="Står på tilbudet, så kunden kan ringe."
          />
          <Input
            id="epost"
            label="E-post til kunder"
            type="email"
            value={epost}
            onChange={(e) => setEpost(e.target.value)}
            hint="Står på tilbudet. Svar på faktura-e-post går hit."
          />
        </div>

        <div>
          <Input id="logo" label="Logo (valgfritt)" type="file" accept="image/*" onChange={handleLogoChange} className="text-base" />
          {visLogo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={visLogo} alt="Firmalogo" className="mt-4 h-16 object-contain" />
          )}
        </div>

        <div className="border-t border-black/10 pt-6">
          <div className="text-sm font-bold text-black/50 uppercase tracking-wide mb-4">Faktura-innstillinger</div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Input
              id="bankkonto"
              label="Kontonummer (kreves for faktura)"
              type="text"
              value={bankkonto}
              onChange={(e) => setBankkonto(e.target.value)}
              placeholder="f.eks. 1234.56.78901"
              hint="Kunden betaler hit. Vises på alle ubetalte fakturaer."
            />

            <TallInput
              id="betalingsbetingelser"
              label="Betalingsfrist (dager)"
              value={betalingsbetingelserDager}
              onChange={(e) => setBetalingsbetingelserDager(e.target.value)}
              hint="Standard forfallsdato på nye fakturaer, med mindre annet velges."
            />
          </div>
        </div>

        <div className="border-t border-black/10 pt-6 space-y-6">
          <div className="text-sm font-bold text-black/50 uppercase tracking-wide">
            Standard for nye tilbud
          </div>
          <p className="text-sm text-black/60">
            Timeprisen din er den samme hver gang, men skjemaet startet likevel tomt og
            krevde at den ble tastet inn på nytt for hvert eneste tilbud. Setter du den
            her, står den ferdig utfylt. Alt kan fortsatt overstyres per tilbud.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <TallInput
              id="standard-timepris"
              label="Timepris (kr, eks. mva)"
              value={standardTimepris}
              onChange={(e) => setStandardTimepris(e.target.value)}
              placeholder="f.eks. 750"
              hint="Tomt felt = skjemaet starter tomt, som før."
            />

            <div>
              <TallInput
                id="standard-margin"
                label="Margin (% av salgspris)"
                value={standardMargin}
                onChange={(e) => setStandardMargin(e.target.value)}
                placeholder={`f.eks. ${hentFag(standardFag || 'Maler').marginProsent}`}
                hint="Tomt felt = fagets egen standardmargin."
              />
              {(tilTall(standardMargin) ?? -1) > 0 && (tilTall(standardMargin) ?? -1) < 100 && (
                <p className="mt-2 text-sm text-black/60">
                  Tilsvarer <strong>{marginSomPaaslag(tilTall(standardMargin) ?? 0)} % påslag</strong> på
                  kostnaden.
                </p>
              )}
            </div>
          </div>

          <Select
            id="standard-fag"
            label="Fag som er valgt fra start"
            value={standardFag}
            onChange={(e) => setStandardFag(e.target.value)}
            options={FAG_OPTIONS}
          />
        </div>

        <div className="border-t border-black/10 pt-6 space-y-6">
          <div className="text-sm font-bold text-black/50 uppercase tracking-wide">Merverdiavgift</div>

          <Checkbox
            id="mva-registrert"
            label="Jeg er mva-registrert"
            checked={mvaRegistrert}
            onChange={(e) => setMvaRegistrert(e.target.checked)}
            hint="Er du registrert i Merverdiavgiftsregisteret, må fakturaene spesifisere grunnlag og mva-beløp, og org.nr vises med MVA-suffiks."
          />

          {mvaRegistrert && (
            <>
              <TallInput
                id="mva-sats"
                label="Mva-sats (%)"
                value={mvaSats}
                onChange={(e) => setMvaSats(e.target.value)}
                hint="25 % er standardsatsen for håndverkertjenester."
              />

              <Checkbox
                id="mva-inkludert"
                label="Beløp jeg oppgir inkluderer mva"
                checked={mvaInkludertStandard}
                onChange={(e) => setMvaInkludertStandard(e.target.checked)}
                hint="Standardvalg for nye fakturaer — du kan overstyre det per faktura. Av: mva legges på toppen (vanlig mot bedrift). På: beløpet er det kunden betaler, og mva bakes ut (vanlig mot privatpersoner)."
              />
            </>
          )}

          <p className="text-sm text-black/50">
            Endrer du satsen senere, påvirker det bare nye fakturaer. Allerede
            opprettede fakturaer beholder satsen de ble laget med.
          </p>
        </div>

        <Button type="submit" fullWidth disabled={lagrerStatus === 'lagrer'}>
          {lagrerStatus === 'lagrer' ? 'Lagrer...' : 'Lagre'}
        </Button>

        {lagrerStatus === 'lagret' && <p className="text-green-700 font-medium">Firmaopplysninger lagret.</p>}
        {lagrerStatus === 'feil' && <p className="text-red-700 font-medium">Klarte ikke å lagre. Prøv igjen.</p>}
      </Card>
    </Section>
  )
}
