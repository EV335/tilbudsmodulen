'use client'

import { useEffect, useState } from 'react'
import { lenkeStatus, visDato, type Kundetype, type LenkeInfo } from '@/lib/tilbudslenke'
import { formatDatoTid, formatKr } from '@/lib/format'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'

export const TONE = {
  god: 'bg-green-100 text-green-900',
  obs: 'bg-amber-100 text-amber-900',
  noytral: 'bg-black/5 text-dark',
}

interface Props {
  tilbudId?: string
  /** Lagrer tilbudet slik det staar paa skjermen, og gir id-en. */
  lagre: () => Promise<string>
  /** Teksten er endret etter siste lagring, saa kunden ser en eldre versjon. */
  endret: boolean
  onGodtatt: () => void
}

/** Lager lenken kunden faar, og viser hva kunden har svart. */
export default function DelTilbud({ tilbudId, lagre, endret, onGodtatt }: Props) {
  const [lenke, setLenke] = useState<LenkeInfo | null>(null)
  const [kundetype, setKundetype] = useState<Kundetype>('privat')
  const [jobber, setJobber] = useState(false)
  const [kopiert, setKopiert] = useState(false)
  const [feil, setFeil] = useState<string | null>(null)

  function motta(l: LenkeInfo | null) {
    setLenke(l)
    if (l) setKundetype(l.kundetype)
    if (l?.godtattAt) onGodtatt()
  }

  useEffect(() => {
    if (!tilbudId) return
    fetch(`/api/tilbud/${tilbudId}/lenke`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(motta)
      .catch(() => setFeil('Klarte ikke å hente status på lenken. Last siden på nytt.'))
    // Hentes ved aapning. Etter deling kommer svaret fra selve delingen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function kall(method: 'POST' | 'DELETE') {
    setJobber(true)
    setFeil(null)
    setKopiert(false)
    try {
      const id = method === 'POST' ? await lagre() : lenke!.tilbudId
      const res = await fetch(`/api/tilbud/${id}/lenke`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: JSON.stringify({ kundetype }) } : {}),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      motta(data)
    } catch (e) {
      setFeil(e instanceof Error ? e.message : 'Noe gikk galt. Prøv igjen.')
    }
    setJobber(false)
  }

  async function del() {
    try {
      await navigator.share({ title: 'Tilbud', text: 'Her er tilbudet ditt:', url: lenke!.url })
    } catch {
      // Brukeren lukket delemenyen.
    }
  }

  async function kopier() {
    try {
      await navigator.clipboard.writeText(lenke!.url)
      setKopiert(true)
    } catch {
      setFeil('Klarte ikke å kopiere. Merk lenken og kopier den selv.')
    }
  }

  const status = lenke && lenkeStatus(lenke)
  const aktiv = lenke && !lenke.trukketAt
  const laast = Boolean(lenke?.godtattAt)

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-black">Send til kunden</h2>
        {status && <span className={`rounded-full px-3 py-1 text-sm font-bold ${TONE[status.tone]}`}>{status.tekst}</span>}
      </div>

      {!laast && (
        <>
          <p className="text-black/70">
            Kunden får en lenke, ser tilbudet på mobilen og kan spørre, be om endringer eller godta.
          </p>
          <fieldset className="flex flex-wrap gap-x-6 gap-y-2">
            <legend className="mb-1 text-sm font-bold">Hvem er kunden?</legend>
            {(
              [
                ['privat', 'Privatperson (får angrerett)'],
                ['bedrift', 'Bedrift'],
              ] as const
            ).map(([verdi, navn]) => (
              <label key={verdi} className="flex items-center gap-2 py-1">
                <input type="radio" name="kundetype" className="h-5 w-5" checked={kundetype === verdi} onChange={() => setKundetype(verdi)} />
                {navn}
              </label>
            ))}
          </fieldset>
        </>
      )}

      {aktiv && !laast && (endret || lenke.kundetype !== kundetype) && (
        <p className="rounded-md border-2 border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
          Kunden ser fortsatt den forrige versjonen. Oppdater lenken for å vise endringene.
        </p>
      )}

      {aktiv && (
        <div className="space-y-3">
          <div className="select-all break-all rounded-md border-2 border-black/10 bg-white px-4 py-3">{lenke.url}</div>
          <div className="flex flex-wrap items-center gap-3">
            {!laast && typeof navigator !== 'undefined' && 'share' in navigator && (
              <Button variant="gold" size="md" onClick={del}>
                Del lenken
              </Button>
            )}
            <Button variant={laast ? 'secondary' : 'primary'} size="md" onClick={kopier}>
              {kopiert ? 'Kopiert' : 'Kopier lenken'}
            </Button>
            <a href={lenke.url} target="_blank" rel="noreferrer" className="text-sm font-medium text-blue hover:underline">
              Se den som kunden
            </a>
          </div>
        </div>
      )}

      {lenke && <Svar lenke={lenke} />}

      <div role="alert">{feil && <p className="font-medium text-red-700">{feil}</p>}</div>

      {!laast && (
        <div className="flex flex-wrap items-center gap-4">
          <Button variant={aktiv ? 'secondary' : 'gold'} size="md" disabled={jobber} onClick={() => kall('POST')}>
            {jobber ? 'Vent litt ...' : aktiv ? 'Oppdater lenken' : 'Lag lenke til kunden'}
          </Button>
          {aktiv && (
            <Button variant="link" disabled={jobber} onClick={() => kall('DELETE')}>
              Trekk tilbake
            </Button>
          )}
        </div>
      )}
    </Card>
  )
}

function Svar({ lenke: l }: { lenke: LenkeInfo }) {
  return (
    <div className="space-y-3">
      {l.godtattAt && (
        <div className="rounded-md border-2 border-green-300 bg-green-50 px-4 py-3">
          <p className="font-bold">
            {l.godtattNavn} godtok {formatKr(l.total)} den {formatDatoTid(l.godtattAt)}.
          </p>
          <p>E-post: {l.godtattEpost}</p>
          {l.angrefrist && !l.angretAt && (
            <p>
              {l.tidligStart
                ? 'Kunden har bedt om at du kan starte før angrefristen er ute.'
                : `Ikke start før etter ${visDato(l.angrefrist)}. Kunden har ikke bedt om tidlig oppstart.`}
            </p>
          )}
          {l.angretAt && <p className="font-bold text-red-700">Kunden angret {formatDatoTid(l.angretAt)}.</p>}
          {!l.bekreftelseSendt && (
            <p className="font-bold text-red-700">Bekreftelsen kom ikke frem på e-post. Send kunden tilbudet og angreskjemaet selv.</p>
          )}
        </div>
      )}
      {!l.godtattAt && !l.trukketAt && (
        <p className="text-sm text-black/60">
          {l.apnetAt ? `Åpnet første gang ${formatDatoTid(l.apnetAt)}. ` : ''}Kunden kan godta til og med {visDato(l.gyldigTil)}.
        </p>
      )}
      {l.meldinger.map((m) => (
        <div key={m.tid} className="rounded-md border-2 border-black/10 bg-white px-4 py-3">
          <p className="text-sm font-bold text-black/60">
            {m.type === 'endring' ? 'Ønsker endring' : 'Spørsmål'} · {formatDatoTid(m.tid)}
          </p>
          <p className="whitespace-pre-line break-words">{m.tekst}</p>
          {m.kontakt && <p className="mt-1 text-sm">Svar til: {m.kontakt}</p>}
        </div>
      ))}
    </div>
  )
}
