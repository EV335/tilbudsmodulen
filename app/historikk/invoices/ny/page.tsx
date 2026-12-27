'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import type { Faktura, Kunde } from '@/lib/payments'
import type { Firma } from '@/components/FirmaProvider'
import type { LagretTilbud } from '@/lib/historikk'
import { formatKr } from '@/lib/format'
import { beregnMva } from '@/lib/mva'
import { tilTall } from '@/lib/tall'
import { beskrivelseFraTilbud, mvaInkludertITilbud } from '@/lib/fakturagrunnlag'
import { feiltekst, hent, sendJson } from '@/lib/hent'
import Textarea from '@/components/ui/Textarea'
import Section from '@/components/ui/Section'
import Card from '@/components/ui/Card'
import Select from '@/components/ui/Select'
import Input from '@/components/ui/Input'
import TallInput from '@/components/ui/TallInput'
import Button from '@/components/ui/Button'
import Checkbox from '@/components/ui/Checkbox'

// useSearchParams() krever en Suspense-grense for at Next.js skal kunne
// prerendere ruten (ellers feiler `next build` med
// "useSearchParams() should be wrapped in a suspense boundary").
export default function NyFakturaPage() {
  return (
    <Suspense
      fallback={
        <Section spacing="none" className="py-16 text-center">
          <p className="text-white/50">Laster...</p>
        </Section>
      }
    >
      <NyFakturaInnhold />
    </Suspense>
  )
}

function NyFakturaInnhold() {
  const { status } = useSession()
  const router = useRouter()
  const searchParams = useSearchParams()
  const tilbudId = searchParams.get('tilbudId')

  const [kunder, setKunder] = useState<Kunde[] | null>(null)
  const [tilbud, setTilbud] = useState<LagretTilbud | null>(null)
  const [customerId, setCustomerId] = useState('')
  const [manueltBelop, setManueltBelop] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [beskrivelse, setBeskrivelse] = useState('')
  const [utfort, setUtfort] = useState('')
  const [andel, setAndel] = useState('100')
  const [mvaSats, setMvaSats] = useState(0)
  // null = ikke valgt. Da foelger fakturaen tilbudet, eller firmaets standard.
  const [mvaValg, setMvaValg] = useState<boolean | null>(null)
  const [mvaStandard, setMvaStandard] = useState<boolean | null>(null)
  const [oppretter, setOppretter] = useState(false)
  const [feilmelding, setFeilmelding] = useState<string | null>(null)

  useEffect(() => {
    if (status !== 'authenticated') return

    // Firmaets mva-oppsett styrer om avkrysningen i det hele tatt vises.
    hent<Firma | null>('/api/firma', '')
      .then((data) => {
        setMvaSats(Number(data?.mva_sats ?? 0))
        if (data) setMvaStandard(Boolean(data.mva_inkludert_standard))
      })
      .catch(() => {})

    Promise.all([
      hent<Kunde[]>('/api/customers', 'Klarte ikke å hente kundene. Last siden på nytt.'),
      tilbudId ? hent<LagretTilbud>(`/api/tilbud/${tilbudId}`, 'Klarte ikke å hente tilbudet. Last siden på nytt.') : null,
    ])
      .then(([alle, fra]) => {
        setKunder(alle)
        setTilbud(fra)
        if (fra) setBeskrivelse(beskrivelseFraTilbud(fra))
        // Bare når det ikke er tvil. Her sto alltid den nyeste kunden valgt, og
        // en faktura til feil person var ett tastetrykk unna.
        const navn = fra?.input.kundenavn?.trim().toLowerCase()
        const treff = navn ? alle.filter((k) => k.navn.trim().toLowerCase() === navn) : []
        if (treff.length === 1) setCustomerId(treff[0].id)
        else if (alle.length === 1 && !navn) setCustomerId(alle[0].id)
      })
      .catch((err) => setFeilmelding(feiltekst(err)))
  }, [status, tilbudId])

  // Tilbudet kunden sa ja til, bestemmer om mva alt ligger i beloepet.
  const tilbudMva = tilbud?.resultat.mva
  const tilbudInkludert = tilbud ? mvaInkludertITilbud(tilbud.resultat) : null
  const mvaInkludert = mvaValg ?? tilbudInkludert ?? mvaStandard ?? false
  const andelProsent = tilTall(andel)
  const delbetaling = Boolean(tilbudId) && andelProsent !== 100
  const grunnbelop = tilbudId
    ? tilbud && andelProsent
      ? Math.round(tilbud.resultat.pris * andelProsent) / 100
      : undefined
    : tilTall(manueltBelop)
  const kundenBetaler = grunnbelop && grunnbelop > 0 ? beregnMva(grunnbelop, mvaSats, mvaInkludert).total : null
  const avvikerFraTilbud = Boolean(!delbetaling && tilbudMva && kundenBetaler !== null && kundenBetaler !== tilbudMva.total)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!customerId) {
      setFeilmelding('Velg hvilken kunde fakturaen skal til.')
      return
    }

    // Beloepet vaktes her og ikke av nettleseren. Feltet hadde min="1", men
    // det var HTML-validering som fulgte type="number" — og den er borte naa
    // som feltet tar imot norsk komma (se lib/tall.ts). Serveren avviser
    // fortsatt tullbeloep, men en 400 er darligere enn a si fra med en gang.
    const belop = tilbudId ? undefined : tilTall(manueltBelop)
    if (belop !== undefined && (belop === null || belop <= 0)) {
      setFeilmelding('Skriv inn et beløp større enn null.')
      return
    }

    if (tilbudId && (andelProsent === null || andelProsent <= 0 || andelProsent > 100)) {
      setFeilmelding('Andelen må være mellom 0 og 100 prosent.')
      return
    }

    setOppretter(true)
    setFeilmelding(null)
    try {
      const faktura = await sendJson<Faktura>(
        '/api/invoices',
        'POST',
        {
          customerId,
          tilbudId: tilbudId || undefined,
          amount: belop ?? undefined,
          dueDate: dueDate || undefined,
          beskrivelse,
          utfort,
          andelProsent: tilbudId ? andelProsent : undefined,
          // Utelatt når brukeren ikke har valgt selv: da bruker serveren
          // tilbudet, eller firmaets standard. Samme rekkefølge som over.
          mvaInkludert: mvaValg ?? undefined,
        },
        'Klarte ikke å opprette fakturaen.'
      )
      router.push(`/historikk/invoices/${faktura.id}`)
    } catch (err) {
      setFeilmelding(feiltekst(err))
      setOppretter(false)
    }
  }

  if (status === 'loading') {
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
        <p className="text-white/70 mb-8">Fakturering krever innlogging.</p>
        <Button href="/logg-inn" size="md">
          Logg inn
        </Button>
      </Section>
    )
  }

  return (
    <Section size="sm" spacing="roomy">
      <h1 className="text-3xl md:text-4xl font-black mb-2">Ny faktura</h1>
      <p className="text-white/70 mb-8">
        {tilbudId ? 'Oppretter faktura fra et lagret tilbud.' : 'Opprett en fristående faktura.'}
      </p>

      {kunder && kunder.length === 0 && (
        <Card padding="md" className="mb-6">
          <p className="text-black/70 mb-4">Du har ingen kunder registrert ennå.</p>
          <Button href="/kunder" size="md">
            Legg til kunde
          </Button>
        </Card>
      )}

      <Card as="form" onSubmit={handleSubmit} className="space-y-6">
        {tilbud && (
          <div className="bg-black/5 rounded-md p-4">
            <div className="text-sm font-bold text-black/50 uppercase tracking-wide mb-1">Fra tilbud</div>
            <div className="font-medium">
              {tilbud.input.jobbType} · {formatKr(tilbudMva?.total ?? tilbud.resultat.pris)}
              {tilbudMva && tilbudMva.sats > 0 ? ' inkl. mva' : ''}
            </div>
          </div>
        )}

        <Select
          id="kunde"
          label="Kunde"
          value={customerId}
          onChange={(e) => setCustomerId(e.target.value)}
          options={[
            { value: '', label: 'Velg kunde' },
            ...(kunder ?? []).map((k) => ({ value: k.id, label: `${k.navn} (${k.type === 'bedrift' ? 'Bedrift' : 'Privat'})` })),
          ]}
        />

        {tilbud?.input.kundenavn && !customerId && kunder && kunder.length > 0 && (
          <p className="text-sm text-black/70">
            Tilbudet gjelder {tilbud.input.kundenavn}. Står ikke kunden i lista?{' '}
            <Link href="/kunder" className="font-medium underline">
              Legg til kunden først
            </Link>
            .
          </p>
        )}

        {!tilbudId && (
          <TallInput
            id="belop"
            label="Beløp (kr)"
            required
            value={manueltBelop}
            onChange={(e) => setManueltBelop(e.target.value)}
            placeholder="f.eks. 5000"
          />
        )}

        {tilbudId && (
          <TallInput
            id="andel"
            label="Hvor mye av tilbudet faktureres nå? (%)"
            required
            value={andel}
            onChange={(e) => setAndel(e.target.value)}
            hint="100 for hele jobben. Følger du betalingsplanen: 30 ved oppstart, 40 etter sparkling, 30 til slutt."
          />
        )}

        <Textarea
          id="beskrivelse"
          label="Hva gjelder fakturaen?"
          required
          maxLength={2000}
          rows={6}
          value={beskrivelse}
          onChange={(e) => setBeskrivelse(e.target.value)}
          placeholder={'F.eks. Maling av stue, to strøk\nSted: Storgata 1, 0155 Oslo'}
        />

        <Input
          id="utfort"
          label="Når utføres eller ble arbeidet utført?"
          type="text"
          required
          maxLength={100}
          value={utfort}
          onChange={(e) => setUtfort(e.target.value)}
          placeholder="f.eks. 5.-9. januar 2027"
        />

        <Input
          id="forfallsdato"
          label="Forfallsdato (valgfritt)"
          type="date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
        />

        {mvaSats > 0 && (
          <Checkbox
            id="mva-inkludert"
            label={tilbudId ? `${formatKr(grunnbelop ?? 0)} er allerede inkludert ${mvaSats} % mva` : `Beløpet over inkluderer ${mvaSats} % mva`}
            checked={mvaInkludert}
            onChange={(e) => setMvaValg(e.target.checked)}
            hint={
              mvaInkludert
                ? 'Kunden betaler beløpet som står. Mva bakes ut og spesifiseres på fakturaen.'
                : `Mva legges på toppen — kunden betaler beløpet pluss ${mvaSats} %.`
            }
          />
        )}

        {mvaStandard !== null && kundenBetaler !== null && (
          <p className="font-bold">
            Kunden skal betale: {formatKr(kundenBetaler)}
            {mvaSats > 0 ? ' inkl. mva' : ''}
          </p>
        )}

        {mvaStandard !== null && avvikerFraTilbud && tilbudMva && (
          <p className="text-sm text-amber-800 bg-amber-50 border-2 border-amber-300 rounded-md px-4 py-3 font-medium">
            Tilbudet kunden fikk, var på {formatKr(tilbudMva.total)}. Sjekk mva-valget før du oppretter fakturaen.
          </p>
        )}

        {feilmelding && (
          <div className="text-red-700 bg-red-100 border-2 border-red-300 rounded-md px-4 py-3 font-medium">
            {feilmelding}
          </div>
        )}

        <Button type="submit" fullWidth disabled={oppretter || !kunder || kunder.length === 0}>
          {oppretter ? 'Oppretter...' : 'Opprett faktura'}
        </Button>
      </Card>
    </Section>
  )
}
