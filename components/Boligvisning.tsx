'use client'

import dynamic from 'next/dynamic'
import { useState } from 'react'
import type { VistEtasje } from '@/lib/plan3d'
import { formatTall } from '@/lib/format'

// three.js er tung og trengs bare av den som har en plantegning.
const Bolig3D = dynamic(() => import('@/components/Bolig3D'), {
  ssr: false,
  loading: () => <div className="h-[62vw] max-h-[480px] min-h-[300px] w-full rounded-md bg-[#dfe6ea]" />,
})

/** Etasjevelger, 3D og romliste. Brukt av kunden og i haandverkerens forhaandsvisning. */
export default function Boligvisning({ etasjer }: { etasjer: VistEtasje[] }) {
  const [aktiv, setAktiv] = useState(0)
  const [valgt, setValgt] = useState<string | null>(null)
  const etasje = etasjer[Math.min(aktiv, etasjer.length - 1)]
  if (!etasje) return null
  const uteAntall = etasje.rom.filter((r) => !r.med).length

  return (
    <div className="space-y-4">
      {etasjer.length > 1 && (
        <div role="group" aria-label="Velg etasje" className="flex flex-wrap gap-2">
          {etasjer.map((e, i) => (
            <button
              key={e.gruppe}
              type="button"
              aria-pressed={i === aktiv}
              onClick={() => {
                setAktiv(i)
                setValgt(null)
              }}
              className={`rounded-md border-2 px-4 py-2 font-bold ${
                i === aktiv ? 'border-transparent bg-blue text-white' : 'border-black/15 bg-white text-dark'
              }`}
            >
              {e.navn || `Etasje ${i + 1}`}
            </button>
          ))}
        </div>
      )}
      <Bolig3D rom={etasje.rom} valgt={valgt} onVelg={setValgt} />
      <p className="text-sm text-black/60">
        Dra sidelengs for å snu boligen. Trykk på et rom. Visningen er forenklet og laget fra plantegningen
        {uteAntall > 0 ? '. Grå rom er ikke med i tilbudet' : ''}.
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {etasje.rom.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              aria-pressed={valgt === r.id}
              onClick={() => setValgt(valgt === r.id ? null : r.id)}
              className={`flex w-full items-baseline justify-between gap-3 rounded-md border-2 px-3 py-2 text-left ${
                valgt === r.id ? 'border-blue bg-blue/10' : 'border-black/10 bg-white'
              } ${r.med ? '' : 'text-black/60'}`}
            >
              <span>
                <span className="font-bold">{r.navn || 'Rom'}</span>
                {r.enhet && <span className="block text-sm text-black/60">{r.enhet}</span>}
              </span>
              <span className="shrink-0 text-sm">
                {r.med ? `${formatTall(r.areal)} m²` : 'Ikke med'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
