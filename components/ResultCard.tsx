'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { TilbudInput, TilbudResult } from '@/lib/ai'
import { formatKr, formatTall } from '@/lib/format'
import { omfangTekst } from '@/lib/priser'
import { visPlan } from '@/lib/plan3d'
import { lastNedTilbudPdf } from '@/lib/lastNedPdf'
import { leggTilbudIOkt } from '@/lib/tilbudsokt'
import { feiltekst, sendJson } from '@/lib/hent'
import { useFirma } from '@/components/FirmaProvider'
import Boligvisning from '@/components/Boligvisning'
import DelTilbud from '@/components/DelTilbud'
import Card from '@/components/ui/Card'
import Textarea from '@/components/ui/Textarea'
import Button from '@/components/ui/Button'

interface ResultCardProps {
  resultat: TilbudResult
  input: TilbudInput
  tilbudId?: string
}

export default function ResultCard({ resultat, input, tilbudId }: ResultCardProps) {
  const firma = useFirma()
  const [tilbudstekst, setTilbudstekst] = useState(resultat.tilbudstekst)
  const [lagretStatus, setLagretStatus] = useState<'idle' | 'lagrer' | 'lagret'>('idle')
  const [lagrefeil, setLagrefeil] = useState<string | null>(null)
  const [aktivId, setAktivId] = useState<string | undefined>(tilbudId)
  const [endret, setEndret] = useState(false)
  const [laast, setLaast] = useState(false)
  const etasjer = useMemo(() => visPlan(input.plan, input.rom), [input])
  const [pdfStatus, setPdfStatus] = useState<'idle' | 'lager' | 'feil'>('idle')

  // «Lagre» og «Lag lenke» kan trykkes rett etter hverandre. Uten dette ble det
  // to tilbud i lista.
  const paagaar = useRef<Promise<string> | null>(null)
  function lagre(): Promise<string> {
    paagaar.current ??= lagreNaa().finally(() => (paagaar.current = null))
    return paagaar.current
  }

  async function lagreNaa(): Promise<string> {
    setLagretStatus('lagrer')
    try {
      const nytt = { ...resultat, tilbudstekst }
      const lagret = await sendJson<{ id: string }>(
        aktivId ? `/api/tilbud/${aktivId}` : '/api/tilbud',
        aktivId ? 'PATCH' : 'POST',
        { input, resultat: nytt },
        'Kunne ikke lagre. Prøv igjen.'
      )
      setLagrefeil(null)
      setAktivId(lagret.id)
      // Uten id-en i økten ga en oppfrisking av siden et nytt tilbud, og en ny lenke.
      leggTilbudIOkt({ id: lagret.id, input, resultat: nytt })
      setLagretStatus('lagret')
      setEndret(false)
      return lagret.id
    } catch (err) {
      setLagretStatus('idle')
      setLagrefeil(feiltekst(err))
      throw err
    }
  }

  async function handleLastNedPdf() {
    setPdfStatus('lager')
    try {
      await lastNedTilbudPdf({
        tekst: tilbudstekst,
        pris: resultat.pris,
        mva: resultat.mva,
        jobbType: input.jobbType,
        kundenavn: input.kundenavn,
        kundeadresse: input.kundeadresse,
        dato: new Date(),
        firma,
      })
      setPdfStatus('idle')
    } catch {
      setPdfStatus('feil')
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="text-sm font-bold text-black/50 uppercase tracking-wide mb-1">
          {resultat.mva?.sats ? 'Totalpris inkl. mva' : 'Totalpris'}
        </div>
        <div className="text-5xl md:text-6xl font-black text-blue">
          {formatKr(resultat.mva?.total ?? resultat.pris)}
        </div>
        {resultat.mva && resultat.mva.sats > 0 && (
          <div className="text-sm text-black/50 mt-2">
            {formatKr(resultat.mva.grunnlag)} + {formatTall(resultat.mva.sats)} % mva ({formatKr(resultat.mva.mva)})
          </div>
        )}
        {resultat.mva?.sats === 0 && (
          <div className="mt-3 text-sm text-amber-800 bg-amber-50 border border-amber-300 rounded px-3 py-2">
            Det er ikke lagt til mva. Er firmaet mva-registrert, slå det på under{' '}
            <Link href="/innstillinger/firma" className="underline font-medium">
              Mitt firma
            </Link>{' '}
            og beregn på nytt.
          </div>
        )}
        <div className="text-sm text-black/50 mt-2">
          {input.jobbType} · {omfangTekst(input.jobbType, input.linjer, input.romstorrelseM2)}
          {input.kundenavn ? ` · ${input.kundenavn}` : ''}
          {resultat.kilde === 'lokalt-estimat' && ' · Fast innledning uten AI'}
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card padding="md">
          <div className="text-sm font-bold text-black/50 uppercase tracking-wide mb-1">Tidsbruk</div>
          <div className="text-3xl font-black">{formatTall(resultat.tidsbrukTimer)} t</div>
        </Card>
        <Card padding="md">
          <div className="text-sm font-bold text-black/50 uppercase tracking-wide mb-1">Materialkostnad</div>
          <div className="text-3xl font-black">{formatKr(resultat.materialkostTotal)}</div>
        </Card>
        <Card padding="md">
          <div className="text-sm font-bold text-black/50 uppercase tracking-wide mb-1">Margin</div>
          <div className="text-3xl font-black text-gold">{formatTall(resultat.marginProsent)} %</div>
          <div className="text-sm text-black/50 mt-1">{formatKr(resultat.marginKr)}</div>
        </Card>
      </div>

      {resultat.linjer && resultat.linjer.length > 0 && (
        <Card>
          <div className="text-sm font-bold text-black/50 uppercase tracking-wide mb-3">Regnestykket</div>
          <div className="space-y-3">
            {resultat.linjer.map((l, i) => (
              <div key={`${l.operasjonId}-${i}`} className="pb-3 border-b border-black/10 last:border-0 last:pb-0">
                <div className="flex justify-between gap-4 font-bold">
                  <span>
                    {l.navn} — {formatTall(l.antall)} {l.enhetstekst}
                  </span>
                  <span className="shrink-0">{formatKr(l.prisKr)}</span>
                </div>
                <div className="text-sm text-black/50 mt-1">
                  {l.fastpris
                    ? `Fast pris: ${formatKr(l.prisPerEnhet)} per ${l.enhetstekstEntall}. Anslått ${formatTall(l.timer)} t arbeid (${formatKr(l.arbeidKr)}) og materialer (${formatKr(l.materialKr)}).`
                    : `${formatTall(l.timer)} t arbeid (${formatKr(l.arbeidKr)}) + materialer (${formatKr(l.materialKr)}) = ${formatKr(l.prisPerEnhet)} per ${l.enhetstekstEntall}`}
                </div>
                {l.advarsel && (
                  <div className="mt-2 text-sm text-amber-800 bg-amber-50 border border-amber-300 rounded px-3 py-2">
                    {l.advarsel}
                  </div>
                )}
              </div>
            ))}
            <div className="pt-2 text-sm text-black/50">
              Arbeid {formatKr(resultat.arbeidKr ?? 0)} + materialer {formatKr(resultat.materialkostTotal)} + margin{' '}
              {formatKr(resultat.marginKr)} = <strong className="text-black">{formatKr(resultat.pris)}</strong>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <div className="text-sm font-bold text-black/50 uppercase tracking-wide mb-2">Materialforbruk</div>
        <p className="text-base leading-relaxed">{resultat.materialforbruk}</p>
      </Card>

      <Card>
        <div className="text-sm font-bold text-black/50 uppercase tracking-wide mb-2">Risikoanalyse</div>
        <p className="text-base leading-relaxed">{resultat.risikoanalyse}</p>
      </Card>

      {etasjer.length > 0 && (
        <Card>
          <h2 className="mb-4 text-2xl font-black">Slik ser kunden boligen</h2>
          <Boligvisning etasjer={etasjer} />
        </Card>
      )}

      <Card className="space-y-4">
        <label htmlFor="tilbudstekst" className="block text-2xl font-black">
          Tilbudsteksten
        </label>
        <p className="text-black/70">Les gjennom og rett det du vil. Dette er avtalen kunden godtar.</p>
        <Textarea
          id="tilbudstekst"
          value={tilbudstekst}
          readOnly={laast || lagretStatus === 'lagrer'}
          onChange={(e) => {
            setTilbudstekst(e.target.value)
            setEndret(true)
            // Ellers sto det «Lagret» om tekst som ikke var lagret.
            setLagretStatus('idle')
          }}
          rows={24}
          className="font-sans leading-relaxed"
        />
        <div className="flex flex-wrap items-center gap-4">
          {!laast && (
            <Button variant="secondary" size="md" onClick={() => lagre().catch(() => {})} disabled={lagretStatus === 'lagrer'}>
              {lagretStatus === 'lagrer' ? 'Lagrer ...' : lagretStatus === 'lagret' ? 'Lagret' : 'Lagre uten å sende'}
            </Button>
          )}
          <Button variant="link" onClick={handleLastNedPdf} disabled={pdfStatus === 'lager'}>
            {pdfStatus === 'lager' ? 'Lager PDF ...' : 'Last ned PDF'}
          </Button>
          <span role="alert" className="text-sm font-medium text-red-700">
            {lagrefeil}{lagrefeil && ' '}
            {pdfStatus === 'feil' && 'Klarte ikke å lage PDF. Prøv igjen.'}
          </span>
        </div>
      </Card>

      <DelTilbud tilbudId={tilbudId} lagre={lagre} endret={endret} onGodtatt={() => setLaast(true)} />
    </div>
  )
}
