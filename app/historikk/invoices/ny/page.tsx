'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import type { Kunde } from '@/lib/payments'
import type { LagretTilbud } from '@/lib/historikk'
import { formatKr } from '@/lib/format'
import { beregnMva } from '@/lib/mva'
import { tilTall } from '@/lib/tall'
import { beskrivelseFraTilbud } from '@/lib/fakturagrunnlag'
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
  const [status2, setStatus2] = useState<'idle' | 'oppretter' | 'feil'>('idle')
  const [feilmelding, setFeilmelding] = useState<string | null>(null)

  useEffect(() => {
    if (status !== 'authenticated') return

    // Firmaets mva-oppsett styrer om avkrysningen i det hele tatt vises.
    fetch('/api/firma')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        setMvaSats(Number(data?.mva_sats ?? 0))
        if (data) setMvaStandard(Boolean(data.mva_inkludert_standard))
      })
      .catch(() => setMvaSats(0))

    fetch('/api/customers')
      .then((res) => {
        if (!res.ok) throw new Error('Henting av kunder feilet')
        return res.json()
      })
      .then((data: Kunde[]) => {
        setKunder(data)
        if (data.length > 0) setCustomerId(data[0].id)
      })
      .catch(() => {
        setFeilmelding('Klarte ikke å hente kundene. Last siden på nytt.')
      })

    if (tilbudId) {
      // Hentet tidligere HELE tilbudshistorikken og fant ett element med
      // .find() på klienten — all annen data ble lastet ned til ingen nytte.
      fetch(`/api/tilbud/${tilbudId}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: LagretTilbud | null) => {
          setTilbud(data)
          if (data) setBeskrivelse(beskrivelseFraTilbud(data))
        })
        .catch(() => setTilbud(null))
    }
  }, [status, tilbudId])

  // Tilbudet kunden sa ja til, bestemmer om mva alt ligger i beloepet.
  const tilbudMva = tilbud?.resultat.mva
  const tilbudInkludert = tilbudMva && tilbudMva.sats > 0 ? tilbudMva.total === tilbud?.resultat.pris : null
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
      setFeilmelding('Velg en kunde (eller opprett en først i kunderegisteret).')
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

    setStatus2('oppretter')
    setFeilmelding(null)
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId,
          tilbudId: tilbudId || undefined,
          amount: belop ?? undefined,
          dueDate: dueDate || undefined,
          beskrivelse,
          utfort,
          andelProsent: tilbudId ? andelProsent : undefined,
          // Utelatt naar oppsettet ikke er hentet: da bruker serveren firmaets eget.
          mvaInkludert: mvaValg ?? tilbudInkludert ?? mvaStandard ?? undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Klarte ikke å opprette faktura.')
      router.push(`/historikk/invoices/${data.id}`)
    } catch (err) {
      setFeilmelding(err instanceof Error ? err.message : 'Noe gikk galt.')
      setStatus2('feil')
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
          options={(kunder ?? []).map((k) => ({ value: k.id, label: `${k.navn} (${k.type === 'bedrift' ? 'Bedrift' : 'Privat'})` }))}
        />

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

        <Button type="submit" fullWidth disabled={status2 === 'oppretter' || !kunder || kunder.length === 0}>
          {status2 === 'oppretter' ? 'Oppretter...' : 'Opprett faktura'}
        </Button>
      </Card>
    </Section>
  )
}
