'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import type { OffentligTilbud } from '@/lib/tilbudslenke'
import { angrerettTekst, angreskjema, MAKS_MELDING, visDato } from '@/lib/tilbudslenke'
import { delTilbudstekst, forsteBetaling, trygghet, type Del, type Linje } from '@/lib/tilbudsdeler'
import { formatDato, formatDatoTid, formatKr, formatTall } from '@/lib/format'
import { lastNedTilbudPdf } from '@/lib/lastNedPdf'
import { feiltekst, hent, HentFeil, sendJson } from '@/lib/hent'
import Boligvisning from '@/components/Boligvisning'
import Section from '@/components/ui/Section'
import Card from '@/components/ui/Card'
import Input from '@/components/ui/Input'
import Textarea from '@/components/ui/Textarea'
import Button from '@/components/ui/Button'

type Svar = { ok: true; data: OffentligTilbud } | { ok: false; feil: string }

export default function KundensTilbud() {
  const { token } = useParams<{ token: string }>()
  const [tilbud, setTilbud] = useState<OffentligTilbud | null>(null)
  const [feil, setFeil] = useState<HentFeil | null>(null)
  const meldt = useRef(false)
  const [fargeonske, setFargeonske] = useState<{ tekst: string } | null>(null)

  async function send(body: Record<string, unknown>): Promise<Svar> {
    try {
      return { ok: true, data: await sendJson(`/api/public/tilbud/${token}`, 'POST', body, 'Noe gikk galt. Prøv igjen.') }
    } catch (err) {
      return { ok: false, feil: feiltekst(err) }
    }
  }

  useEffect(() => {
    hent<OffentligTilbud>(`/api/public/tilbud/${token}`, 'Klarte ikke å hente tilbudet. Prøv igjen om litt.')
      .then((data) => {
        setTilbud(data)
        if (!meldt.current) {
          meldt.current = true
          void send({ handling: 'apnet' })
        }
      })
      .catch(setFeil)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  if (!tilbud) {
    return (
      <Section spacing="none" className="py-16 text-center">
        {feil ? (
          <>
            <h1 className="mb-4 text-2xl font-black">
              {feil.status === 404 ? 'Fant ikke tilbudet' : 'Fikk ikke hentet tilbudet'}
            </h1>
            <p className="text-white/70">
              {feil.status === 404 ? 'Det finnes ikke lenger, eller lenken er ikke hel.' : feil.message}
            </p>
          </>
        ) : (
          <p className="text-white/70">Henter tilbudet ...</p>
        )}
      </Section>
    )
  }

  const { innhold: i } = tilbud
  const kanGodta = !tilbud.godtattAt && !tilbud.utlopt
  const { hilsen, innhold, vilkaar } = delTilbudstekst(i.tekst)
  const punkter = trygghet(i.tekst)
  const medMva = i.mva.sats > 0
  const bedrift = i.kundetype === 'bedrift'
  const pdfOverst = bedrift || innhold.length === 0

  return (
    <Section size="md">
      <header className="mb-8">
        {i.firma.logo_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={i.firma.logo_url} alt="" className="mb-4 h-14 object-contain" />
        )}
        <p className="font-bold text-white/70">{i.firma.firmanavn}</p>
        <h1 className="mt-1 text-3xl font-black md:text-5xl">
          Tilbud{i.kundenavn ? ` til ${i.kundenavn}` : ''}
        </h1>
        {i.kundeadresse && <p className="mt-2 text-white/70">{i.kundeadresse}</p>}
        {hilsen.length > 0 && (
          <div className="mt-5 space-y-1 break-words text-lg leading-relaxed">
            {hilsen.map((l, n) => (
              <p key={n}>{l}</p>
            ))}
          </div>
        )}
      </header>

      <div className="space-y-6">
        {tilbud.godtattAt && <Godtatt tilbud={tilbud} send={send} onSvar={setTilbud} />}

        <Card>
          <div className="font-bold text-black/70">{medMva ? 'Fast pris inkl. mva' : 'Fast pris'}</div>
          <div className="text-4xl font-black text-blue md:text-6xl">{formatKr(i.mva.total)}</div>
          <p className={`mt-2 ${bedrift ? 'font-bold' : 'text-sm text-black/60'}`}>
            {medMva
              ? `${formatKr(i.mva.grunnlag)} eks. mva + ${formatTall(i.mva.sats)} % mva`
              : 'Det er ikke lagt til mva.'}
          </p>
          {punkter.length > 0 && (
            <ul className="mt-5 space-y-2 border-t border-black/10 pt-5">
              {punkter.map((p) => (
                <Punkt key={p} tegn="ja">
                  {p}
                </Punkt>
              ))}
            </ul>
          )}
          {!tilbud.godtattAt && (
            <p className="mt-5 text-sm text-black/60">
              {tilbud.utlopt ? 'Tilbudet gikk ut' : 'Prisen gjelder til og med'} {visDato(tilbud.gyldigTil)}.
            </p>
          )}
          {/* En bedrift skal ofte sende tilbudet videre til den som bestemmer. */}
          {pdfOverst && <PdfKnapp tilbud={tilbud} />}
        </Card>

        {i.etasjer.length > 0 && (
          <Card>
            <h2 className="mb-4 text-2xl font-black">Boligen din</h2>
            <Boligvisning etasjer={i.etasjer} onSend={(tekst) => setFargeonske({ tekst })} />
          </Card>
        )}

        {innhold.length > 0 && (
          <Card>
            <h2 className="mb-5 text-2xl font-black">Dette får du</h2>
            <Deler deler={innhold} />
            {vilkaar.length === 0 && !pdfOverst && <PdfKnapp tilbud={tilbud} />}
          </Card>
        )}

        {vilkaar.length > 0 && (
          <Card>
            <h2 className="mb-5 text-2xl font-black">Betaling og vilkår</h2>
            <Deler deler={vilkaar} />
            {!pdfOverst && <PdfKnapp tilbud={tilbud} />}
          </Card>
        )}

        {kanGodta && <Godta tilbud={tilbud} send={send} onSvar={setTilbud} />}
        <Spor firma={i.firma.firmanavn} telefon={i.firma.telefon} send={send} onske={fargeonske} />

        {tilbud.utlopt && !tilbud.godtattAt && (
          <Card>
            <h2 className="mb-2 text-2xl font-black">Tilbudet er utløpt</h2>
            <p>Send en melding over, så kan {i.firma.firmanavn} gi deg et nytt.</p>
          </Card>
        )}

        <footer className="text-sm text-white/70">
          {[
            i.firma.firmanavn,
            i.firma.orgnr && `Org.nr. ${i.firma.orgnr}${medMva ? ' MVA' : ''}`,
            i.firma.adresse,
            i.firma.telefon,
            i.firma.epost,
          ]
            .filter(Boolean)
            .join(' · ')}
        </footer>
      </div>

      {/* Plass til knapperaden, ellers dekker den bunnteksten. */}
      {kanGodta && <div className="h-16" />}
      {kanGodta && (
        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-white/10 bg-darker/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-3xl gap-3">
            <a href="#sporsmal" className="flex-[2] rounded-md bg-white/10 px-3 py-3 text-center font-bold text-white">
              Spør først
            </a>
            <a href="#godta" className="flex-[3] rounded-md bg-gold px-3 py-3 text-center font-bold text-dark">
              Godta tilbudet
            </a>
          </div>
        </div>
      )}
    </Section>
  )
}

function Punkt({ tegn, children }: { tegn: 'ja' | 'nei' | 'punkt'; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className={`w-4 shrink-0 text-center font-bold ${tegn === 'ja' ? 'text-green-700' : 'text-black/50'}`}>
        {tegn === 'ja' ? '✓' : tegn === 'nei' ? '–' : '•'}
      </span>
      <span className="min-w-0">{children}</span>
    </li>
  )
}

/** Hele avtaleteksten, delt opp. Ingenting er skjult: dette er det kunden godtar. */
function Deler({ deler }: { deler: Del[] }) {
  return (
    <div className="space-y-6 break-words leading-relaxed">
      {deler.map((d, n) => (
        <section key={n}>
          {d.tittel && <h3 className="mb-2 text-lg font-bold">{d.tittel}</h3>}
          <ul className="space-y-1.5">
            {d.linjer.map((l, k) => (
              <EnLinje key={k} linje={l} tegn={d.tittel === 'Med i prisen' ? 'ja' : d.tittel === 'Ikke med i prisen' ? 'nei' : 'punkt'} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function EnLinje({ linje: l, tegn }: { linje: Linje; tegn: 'ja' | 'nei' | 'punkt' }) {
  if (l.type === 'tekst') return <li>{l.tekst}</li>
  if (l.type === 'punkt') return <Punkt tegn={tegn}>{l.tekst}</Punkt>
  const viktig = l.navn.startsWith('Samlet')
  return (
    <li className={`flex items-baseline justify-between gap-4 ${l.sum ? '' : 'border-b border-black/10 pb-1.5'} ${viktig ? 'text-lg font-black' : ''}`}>
      <span className="min-w-0">
        {l.navn}
        {l.mengde && <span className="block text-sm text-black/60">{l.mengde}</span>}
      </span>
      <span className="shrink-0 whitespace-nowrap">{l.belop}</span>
    </li>
  )
}

function PdfKnapp({ tilbud }: { tilbud: OffentligTilbud }) {
  const [status, setStatus] = useState<'idle' | 'lager' | 'feil'>('idle')
  return (
    <div className="mt-6 border-t border-black/10 pt-4">
      <Button
        variant="link"
        disabled={status === 'lager'}
        onClick={async () => {
          setStatus('lager')
          try {
            await lastNedTilbudPdf({ ...tilbud.innhold, dato: new Date(tilbud.deltAt) })
            setStatus('idle')
          } catch {
            setStatus('feil')
          }
        }}
      >
        {status === 'lager' ? 'Lager PDF ...' : 'Last ned som PDF'}
      </Button>
      {status === 'feil' && <p className="text-sm font-medium text-red-700">Klarte ikke å lage PDF. Prøv igjen.</p>}
    </div>
  )
}

function Feil({ tekst }: { tekst: string | null }) {
  return (
    <div role="alert">
      {tekst && <p className="font-medium text-red-700">{tekst}</p>}
    </div>
  )
}

type Send = (body: Record<string, unknown>) => Promise<Svar>

function Spor({ firma, telefon, send, onske }: { firma: string; telefon: string | null; send: Send; onske: { tekst: string } | null }) {
  const [type, setType] = useState<'sporsmal' | 'endring'>('sporsmal')
  const [tekst, setTekst] = useState('')
  const [kontakt, setKontakt] = useState('')
  const [status, setStatus] = useState<'idle' | 'sender' | 'sendt'>('idle')
  const [feil, setFeil] = useState<string | null>(null)
  const forrige = useRef('')

  // Fargene fra 3D-visningen legges i skjemaet, saa kunden ser hva som sendes.
  useEffect(() => {
    if (!onske) return
    const gammel = forrige.current
    forrige.current = onske.tekst
    setType('endring')
    setStatus('idle')
    // Nye farger erstatter de gamle. Det kunden har skrevet selv, blir staaende.
    setTekst((t) => (gammel && t.includes(gammel) ? t.replace(gammel, () => onske.tekst) : [t.trim(), onske.tekst].filter(Boolean).join('\n\n')))
    document.getElementById('sporsmal')?.scrollIntoView()
    document.getElementById('kontakt')?.focus({ preventScroll: true })
  }, [onske])

  return (
    <Card id="sporsmal" className="scroll-mt-6">
      <h2 className="mb-2 text-2xl font-black">Lurer du på noe?</h2>
      <p className="mb-4 text-black/70">
        Spør, eller be om en endring. Du binder deg ikke til noe.
        {telefon && (
          <>
            {' '}
            Du kan også ringe{' '}
            <a href={`tel:${telefon.replace(/\s/g, '')}`} className="whitespace-nowrap font-bold text-blue underline">
              {telefon}
            </a>
            .
          </>
        )}
      </p>
      {status === 'sendt' ? (
        <div role="status">
          <p className="font-bold">Meldingen er sendt til {firma}.</p>
          <Button variant="link" onClick={() => setStatus('idle')}>
            Skriv en til
          </Button>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault()
            setStatus('sender')
            const svar = await send({ handling: 'melding', type, tekst, kontakt })
            setFeil(svar.ok ? null : svar.feil)
            setStatus(svar.ok ? 'sendt' : 'idle')
            if (svar.ok) setTekst('')
          }}
        >
          <fieldset className="flex flex-wrap gap-x-6 gap-y-2">
            <legend className="sr-only">Hva gjelder det?</legend>
            {(
              [
                ['sporsmal', 'Jeg har et spørsmål'],
                ['endring', 'Jeg ønsker en endring'],
              ] as const
            ).map(([verdi, navn]) => (
              <label key={verdi} className="flex items-center gap-2 py-1">
                <input type="radio" name="type" className="h-5 w-5" checked={type === verdi} onChange={() => setType(verdi)} />
                {navn}
              </label>
            ))}
          </fieldset>
          <Textarea id="melding" label="Meldingen din" rows={tekst.includes('\n') ? 8 : 4} required maxLength={MAKS_MELDING} value={tekst} onChange={(e) => setTekst(e.target.value)} />
          <Input id="kontakt" label="Telefon eller e-post, så du får svar" type="text" required maxLength={120} value={kontakt} onChange={(e) => setKontakt(e.target.value)} />
          <Feil tekst={feil} />
          <Button type="submit" size="md" variant="secondary" disabled={status === 'sender'}>
            {status === 'sender' ? 'Sender ...' : 'Send melding'}
          </Button>
        </form>
      )}
    </Card>
  )
}

function Avkryssing({ paa, sett, children, required }: { paa: boolean; sett: (v: boolean) => void; children: React.ReactNode; required?: boolean }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={paa} required={required} onChange={(e) => sett(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

function Godta({ tilbud, send, onSvar }: { tilbud: OffentligTilbud; send: Send; onSvar: (t: OffentligTilbud) => void }) {
  const { innhold: i } = tilbud
  const privat = i.kundetype === 'privat'
  const [navn, setNavn] = useState('')
  const [epost, setEpost] = useState('')
  const [lest, setLest] = useState(false)
  const [tidlig, setTidlig] = useState(false)
  const [sender, setSender] = useState(false)
  const [feil, setFeil] = useState<string | null>(null)
  const forste = forsteBetaling(i.tekst)

  return (
    <Card
      as="form"
      id="godta"
      className="scroll-mt-6 space-y-5"
      onSubmit={async (e: React.FormEvent) => {
        e.preventDefault()
        setSender(true)
        const svar = await send({ handling: 'godta', versjon: tilbud.versjon, navn, epost, lestAngrerett: lest, tidligStart: tidlig })
        setSender(false)
        if (!svar.ok) return setFeil(svar.feil)
        onSvar(svar.data)
        window.scrollTo({ top: 0 })
      }}
    >
      <div>
        <h2 className="mb-2 text-2xl font-black">Godta tilbudet</h2>
        <p>
          {i.jobbType}arbeid fra {i.firma.firmanavn}, slik det står over, til fast pris:{' '}
          <strong>
            {formatKr(i.mva.total)}
            {i.mva.sats > 0 ? ' inkl. mva' : ''}
          </strong>
          .
        </p>
      </div>
      <ol className="space-y-2">
        {[
          'Du godtar her og får bekreftelsen på e-post.',
          `${i.firma.firmanavn} tar kontakt og avtaler oppstart med deg.`,
          /går gjennom flatene sammen/.test(i.tekst) ? 'Jobben blir gjort, og dere går gjennom resultatet sammen.' : 'Jobben blir gjort som avtalt.',
        ].map((steg, n) => (
          <li key={n} className="flex items-start gap-3">
            <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-dark text-sm font-bold text-white">
              {n + 1}
            </span>
            <span className="pt-0.5">{steg}</span>
          </li>
        ))}
      </ol>
      <Input id="navn" label="Navnet ditt" type="text" autoComplete="name" required maxLength={100} value={navn} onChange={(e) => setNavn(e.target.value)} />
      <Input id="epost" label="E-post. Bekreftelsen sendes hit" type="email" autoComplete="email" required maxLength={200} value={epost} onChange={(e) => setEpost(e.target.value)} />
      {privat && (
        <>
          <Avkryssing paa={tidlig} sett={setTidlig}>
            Jeg ønsker at arbeidet kan starte med en gang, også før angrefristen på 14 dager er ute (valgfritt).
            <span className="block text-sm text-black/60">
              Går du fra avtalen etterpå, betaler du for det som er gjort. Er hele jobben ferdig, kan du ikke angre.
            </span>
          </Avkryssing>
          {/* Forbrukertilsynet: opplysningene og skjemaet skal staa ved boksen kunden krysser av.
              Flyttes de bort herfra, kan angrefristen bli 12 maaneder lengre. */}
          <div className="text-sm">
            <Avkryssing paa={lest} sett={setLest} required>
              Jeg har sett opplysningene om angrerett og angreskjemaet.
            </Avkryssing>
            <details className="ml-8 mt-1">
              <summary className="cursor-pointer py-1 text-blue underline">Angrerett og angreskjema</summary>
              <div className="mt-2 space-y-4 rounded-md border border-black/10 bg-white p-4">
                <div className="whitespace-pre-line">{angrerettTekst(i.firma)}</div>
                <div>
                  <h3 className="mb-1 font-bold">Angreskjema</h3>
                  <div className="whitespace-pre-line">{angreskjema(i.firma)}</div>
                </div>
              </div>
            </details>
          </div>
        </>
      )}
      <Feil tekst={feil} />
      <Button type="submit" variant="gold" fullWidth disabled={sender}>
        {sender ? 'Sender ...' : 'Bestill med forpliktelse til å betale'}
      </Button>
      {forste && (
        <p className="text-center text-sm text-black/60">Du betaler ingenting nå. Første del er <span className="whitespace-nowrap">{forste}</span> ved avtalt oppstart.</p>
      )}
    </Card>
  )
}

function Godtatt({ tilbud, send, onSvar }: { tilbud: OffentligTilbud; send: Send; onSvar: (t: OffentligTilbud) => void }) {
  const { innhold: i } = tilbud
  const [aapen, setAapen] = useState(false)
  const [navn, setNavn] = useState('')
  const [epost, setEpost] = useState('')
  const [sender, setSender] = useState(false)
  const [feil, setFeil] = useState<string | null>(null)

  if (tilbud.angretAt) {
    return (
      <Card>
        <h2 className="mb-2 text-2xl font-black">Avtalen er angret</h2>
        <p>
          Du gikk fra avtalen {formatDatoTid(tilbud.angretAt)}. {i.firma.firmanavn} har fått beskjed.
        </p>
      </Card>
    )
  }

  return (
    <Card>
      <div role="status">
        <h2 className="mb-2 text-2xl font-black text-green-800">Takk, da er det avtalt</h2>
        <p>
          {tilbud.godtattNavn} godtok tilbudet {formatDato(tilbud.godtattAt!)}. {i.firma.firmanavn} har fått beskjed og
          tar kontakt om oppstart.
        </p>
        <p className="mt-2">
          {tilbud.bekreftelseSendt
            ? 'Bekreftelsen er sendt på e-post. Ta vare på den.'
            : `Vi fikk ikke sendt bekreftelsen på e-post. Ta kontakt med ${i.firma.firmanavn} på ${i.firma.telefon}, så får du den.`}
        </p>
      </div>
      {tilbud.kanAngre && (
        <div className="mt-6 border-t border-black/10 pt-4">
          {!aapen ? (
            <p className="flex flex-wrap items-baseline gap-x-3 text-sm text-black/60">
              Angrefrist til og med {visDato(tilbud.angrefrist!)}.
              <Button variant="link" className="underline" onClick={() => setAapen(true)}>
                Angre avtalen
              </Button>
            </p>
          ) : (
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault()
                setSender(true)
                const svar = await send({ handling: 'angre', navn, epost })
                setSender(false)
                if (svar.ok) onSvar(svar.data)
                else setFeil(svar.feil)
              }}
            >
              <p>
                Du går fra avtalen om {i.jobbType.toLowerCase()}arbeid med {i.firma.firmanavn}, godtatt{' '}
                {formatDato(tilbud.godtattAt!)}.
              </p>
              <Input id="angre-navn" label="Navnet ditt" type="text" required maxLength={100} value={navn} onChange={(e) => setNavn(e.target.value)} />
              <Input id="angre-epost" label="E-post. Kvitteringen sendes hit" type="email" required maxLength={200} value={epost} onChange={(e) => setEpost(e.target.value)} />
              <Feil tekst={feil} />
              <div className="flex flex-wrap gap-3">
                <Button type="submit" size="md" disabled={sender}>
                  {sender ? 'Sender ...' : 'Bekreft bruk av angrerett'}
                </Button>
                <Button variant="secondary" size="md" onClick={() => setAapen(false)}>
                  Avbryt
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Card>
  )
}
