'use client'

import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import Button from '@/components/ui/Button'
import { FARGER, fargenavn, fargePaa, fargeTekst, romVegger, settFarge, type Fargevalg, type Maal } from '@/lib/farger'
import type { VistEtasje } from '@/lib/plan3d'
import { formatTall } from '@/lib/format'

const RAMME = 'h-[88vw] max-h-[520px] min-h-[300px] w-full rounded-md bg-[#dfe5e6]'

// three.js er tung og trengs bare av den som har en plantegning.
const Bolig3D = dynamic(() => import('@/components/Bolig3D'), {
  ssr: false,
  loading: () => <div className={RAMME} />,
})

interface Props {
  etasjer: VistEtasje[]
  /** Kunden kan sende fargene. I haandverkerens forhaandsvisning er det ingen aa sende til. */
  onSend?: (tekst: string) => void
}

/** Etasjevelger, 3D, farger og romliste. Brukt av kunden og i haandverkerens forhaandsvisning. */
export default function Boligvisning({ etasjer, onSend }: Props) {
  const [aktiv, setAktiv] = useState<number | null>(0)
  const [valgt, setValgt] = useState<Maal>({})
  const [farger, setFarger] = useState<Fargevalg>({})
  const veggrad = useRef<HTMLDivElement>(null)

  // Trykker man paa en vegg i 3D, skal knappen dens komme til syne i raden.
  useEffect(() => {
    const rad = veggrad.current
    const knapp = rad?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (rad && knapp) rad.scrollLeft = knapp.offsetLeft - rad.offsetLeft - 60
  }, [valgt])

  if (etasjer.length === 0) return null

  const vises = aktiv === null ? etasjer : [etasjer[Math.min(aktiv, etasjer.length - 1)]]
  const rom = vises.flatMap((e) => e.rom).find((r) => r.id === valgt.rom)
  const vegger = rom?.med ? romVegger(rom.form) : []
  const vegg = vegger.find((v) => v.nr === valgt.vegg)
  const naa = rom ? fargePaa(farger, rom.id, valgt.vegg) : farger['*']
  const uteAntall = vises.flatMap((e) => e.rom).filter((r) => !r.med).length
  const tekst = fargeTekst(etasjer, farger)
  const egen = naa !== undefined && !FARGER.some((f) => f.hex === naa)

  const faner = [...etasjer.map((e, i) => ({ i: i as number | null, navn: e.navn || `Etasje ${i + 1}` })), ...(etasjer.length > 1 ? [{ i: null, navn: 'Hele huset' }] : [])]
  const knapp = (paa: boolean) => `rounded-md border-2 px-3 py-2 font-bold ${paa ? 'border-transparent bg-blue text-white' : 'border-black/15 bg-white text-dark'}`

  return (
    <div className="space-y-4">
      {faner.length > 1 && (
        <div role="group" aria-label="Velg etasje" className="flex flex-wrap gap-2">
          {faner.map((f) => (
            <button
              key={f.navn + f.i}
              type="button"
              aria-pressed={f.i === aktiv}
              onClick={() => {
                setAktiv(f.i)
                setValgt({})
              }}
              className={knapp(f.i === aktiv)}
            >
              {f.navn}
            </button>
          ))}
        </div>
      )}

      <div className="relative">
        <Bolig3D
          etasjer={etasjer}
          etasje={aktiv}
          valgt={valgt}
          farger={farger}
          onVelg={(maal, etasje) => {
            setValgt(maal)
            if (maal.rom) setAktiv(etasje)
          }}
        />
        {rom && (
          <button
            type="button"
            onClick={() => setValgt({})}
            className="absolute left-3 top-3 rounded-md border-2 border-black/15 bg-white px-3 py-2 font-bold text-dark"
          >
            Vis hele etasjen
          </button>
        )}
      </div>

      <section aria-label="Prøv farger" className="space-y-3">
        <h3 className="text-lg font-bold" aria-live="polite">
          {rom ? `${rom.navn || 'Rom'}${vegg ? `, vegg ${vegg.nr}` : ''}` : Object.keys(farger).some((k) => k !== '*') ? 'Farge på resten av boligen' : 'Prøv farger på hele boligen'}
        </h3>
        <p className="text-sm text-black/60">
          {rom ? 'Trykk på en vegg for å male bare den.' : 'Trykk på et rom for å male bare det.'} Dra sidelengs for å snu.
          {uteAntall > 0 && ' Grå rom er ikke med i tilbudet.'}
        </p>
        {rom && !rom.med ? (
          <p className="text-black/70">Dette rommet er ikke med i tilbudet.</p>
        ) : (
          <>
            {rom && (
              <div ref={veggrad} role="group" aria-label="Hva skal males?" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                <button type="button" aria-pressed={!vegg} onClick={() => setValgt({ rom: rom.id })} className={`${knapp(!vegg)} shrink-0`}>
                  Hele rommet
                </button>
                {vegger.map((v) => (
                  <button
                    key={v.nr}
                    type="button"
                    aria-pressed={v.nr === vegg?.nr}
                    onClick={() => setValgt({ rom: rom.id, vegg: v.nr })}
                    className={`${knapp(v.nr === vegg?.nr)} shrink-0`}
                  >
                    Vegg {v.nr} <span className="text-sm font-normal">{formatTall(Math.round(v.lengde * 10) / 10)} m</span>
                  </button>
                ))}
              </div>
            )}
            <div role="group" aria-label="Farge" className="flex flex-wrap gap-2.5">
              {FARGER.map((f) => (
                <button
                  key={f.hex}
                  type="button"
                  aria-label={f.navn}
                  title={f.navn}
                  aria-pressed={naa === f.hex}
                  onClick={() => setFarger(settFarge(farger, valgt, f.hex))}
                  style={{ background: f.hex }}
                  className={`h-11 w-11 rounded-full border-2 border-black/15 ${naa === f.hex ? 'outline outline-[3px] outline-offset-2 outline-blue' : ''}`}
                />
              ))}
              <label
                className={`relative flex h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-black/15 bg-white px-4 font-bold focus-within:outline focus-within:outline-[3px] focus-within:outline-blue ${
                  egen ? 'outline outline-[3px] outline-offset-2 outline-blue' : ''
                }`}
              >
                {egen && <span aria-hidden className="h-6 w-6 rounded-full border border-black/15" style={{ background: naa }} />}
                Egen farge
                <input
                  type="color"
                  value={naa ?? '#d9c8ab'}
                  onChange={(e) => setFarger(settFarge(farger, valgt, e.target.value))}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>
            </div>
            <p className="flex min-h-[1.5rem] flex-wrap items-baseline gap-x-4 text-sm text-black/60">
              {naa ? <span>{fargenavn(naa)}. Farger ser litt annerledes ut på skjerm.</span> : <span>Ingen farge valgt.</span>}
              {tekst && (
                <Button variant="link" onClick={() => setFarger({})}>
                  Fjern alle fargene
                </Button>
              )}
            </p>
          </>
        )}
        {onSend && tekst && (
          <div className="space-y-2">
            <Button size="md" onClick={() => onSend(tekst)}>
              Send fargene som ønske
            </Button>
            <p className="text-sm text-black/60">Prisen endres ikke av seg selv. Du får svar før noe blir avtalt.</p>
          </div>
        )}
      </section>

      <ul className="grid gap-2 border-t border-black/10 pt-4 sm:grid-cols-2">
        {vises.map((e) =>
          e.rom.map((r) => {
            const paa = valgt.rom === r.id
            const brukt = r.med ? [...new Set(romVegger(r.form).flatMap((v) => fargePaa(farger, r.id, v.nr) ?? []))] : []
            return (
              <li key={r.id}>
                <button
                  type="button"
                  aria-pressed={paa}
                  onClick={() => {
                    setAktiv(etasjer.indexOf(e))
                    setValgt(paa ? {} : { rom: r.id })
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-md border-2 px-3 py-2 text-left ${
                    paa ? 'border-blue bg-blue/10' : 'border-black/10 bg-white'
                  } ${r.med ? '' : 'text-black/60'}`}
                >
                  <span>
                    <span className="font-bold">{r.navn || 'Rom'}</span>
                    {r.enhet && <span className="block text-sm text-black/60">{r.enhet}</span>}
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-sm">
                    {brukt.map((hex) => (
                      <span key={hex} aria-hidden className="h-4 w-4 rounded-full border border-black/20" style={{ background: hex }} />
                    ))}
                    <span className="ml-1">{r.med ? `${formatTall(r.areal)} m²` : 'Ikke med'}</span>
                  </span>
                </button>
              </li>
            )
          })
        )}
      </ul>
      <p className="text-sm text-black/60">Visningen er laget fra plantegningen. Møbler, gulv og veggfarger er bare til illustrasjon.</p>
    </div>
  )
}
