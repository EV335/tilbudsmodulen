'use client'

import { useState } from 'react'
import { KILDE_TEKST, MAKS_FIL_BYTE, forhandsvalgt, tilRom, type PlanRom, type PlanSvar } from '@/lib/plantegning'
import type { Rom } from '@/lib/mengde'
import type { PlanFlate } from '@/lib/plan3d'
import { tilTall } from '@/lib/tall'
import { formatTall } from '@/lib/format'
import Input from '@/components/ui/Input'
import TallInput from '@/components/ui/TallInput'
import Button from '@/components/ui/Button'

const MAKS_FILER = 6
const MAKS_PIKSLER = 3000

/** Mobilbilder er ofte over grensen. PDF-er sendes som de er. */
async function klargjor(fil: File): Promise<Blob> {
  if (!fil.type.startsWith('image/') || fil.size <= MAKS_FIL_BYTE / 2) return fil
  const bilde = await createImageBitmap(fil)
  const skala = Math.min(1, MAKS_PIKSLER / Math.max(bilde.width, bilde.height))
  const lerret = document.createElement('canvas')
  lerret.width = Math.round(bilde.width * skala)
  lerret.height = Math.round(bilde.height * skala)
  lerret.getContext('2d')!.drawImage(bilde, 0, 0, lerret.width, lerret.height)
  bilde.close()
  return new Promise((ok, feil) =>
    lerret.toBlob((b) => (b ? ok(b) : feil(new Error('Klarte ikke å lese bildet.'))), 'image/jpeg', 0.88)
  )
}

async function les(fil: File): Promise<PlanSvar> {
  const innhold = await klargjor(fil).catch(() => {
    throw new Error('klarte ikke å åpne bildet. Bruk JPG, PNG eller PDF.')
  })
  if (innhold.size > MAKS_FIL_BYTE) {
    throw new Error('filen er over 4 MB. Ta et skjermbilde av plantegningen og last opp det.')
  }
  const res = await fetch('/api/plantegning', {
    method: 'POST',
    headers: { 'Content-Type': innhold.type || 'application/octet-stream' },
    body: innhold,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error || 'klarte ikke å lese tegningen. Prøv igjen.')
  return data as PlanSvar
}

/** Et rom med filen det kom fra. Mangler etasjen paa tegningen, navngis den per side. */
type FilRom = PlanRom & { fil: number }

export default function Plantegning({ onLeggTil }: { onLeggTil: (rom: Rom[], plan: PlanFlate[]) => void }) {
  const [laster, setLaster] = useState(false)
  const [feil, setFeil] = useState<string[]>([])
  const [merknader, setMerknader] = useState<string[]>([])
  const [rom, setRom] = useState<FilRom[]>([])
  const [filnavn, setFilnavn] = useState<string[]>([])
  const [etasjer, setEtasjer] = useState<Record<string, string>>({})
  const [valgt, setValgt] = useState<boolean[]>([])
  const [hoyde, setHoyde] = useState('')
  const [lagtTil, setLagtTil] = useState(0)

  async function velgFiler(filer: File[]) {
    if (filer.length === 0) return
    setLaster(true)
    setLagtTil(0)
    const svar = await Promise.allSettled(filer.slice(0, MAKS_FILER).map(les))
    const nyeFeil = svar.flatMap((s, i) => (s.status === 'rejected' ? [`${filer[i].name}: ${s.reason?.message}`] : []))
    if (filer.length > MAKS_FILER) nyeFeil.push(`Bare de ${MAKS_FILER} første filene ble lest.`)
    const lest = svar.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []))
    const nyeRom = svar.flatMap((s, fil) =>
      s.status === 'fulfilled' ? s.value.rom.map((r) => ({ ...r, fil })) : []
    )
    if (lest.length > 0 && nyeRom.length === 0) nyeFeil.push('Fant ingen rom. Er dette en plantegning?')
    setFeil(nyeFeil)
    setMerknader(lest.flatMap((s) => s.merknader))
    setRom(nyeRom)
    setFilnavn(filer.map((f) => f.name))
    setEtasjer({})
    setValgt(forhandsvalgt(nyeRom))
    setLaster(false)
  }

  // En side uten etasje heter «Tegning 2» til haandverkeren gir den navn. Uten det
  // ville «Leilighet 1» fra tre etasjer blitt én gruppe, ogsaa i én PDF.
  const arkFor = (r: FilRom) => `${r.fil}-${r.side}`
  const ark = [...new Map(rom.map((r) => [arkFor(r), r])).values()].sort((a, b) => a.fil - b.fil || a.side - b.side)
  const arkNr = new Map(ark.map((r, i) => [arkFor(r), i + 1]))
  const etasjeFor = (r: FilRom) => r.etasje || etasjer[arkFor(r)]?.trim() || `Tegning ${arkNr.get(arkFor(r))}`
  const arkUtenEtasje = ark.filter((a) => rom.some((r) => arkFor(r) === arkFor(a) && !r.etasje))

  const grupper = new Map<string, number[]>()
  rom.forEach((r, i) => {
    const navn = `${etasjeFor(r)}${r.enhet ? `, ${r.enhet}` : ''}${r.utgave === 'ny' ? ' (ny plan)' : r.utgave === 'eksisterende' ? ' (dagens plan)' : ''}`
    grupper.set(navn, [...(grupper.get(navn) ?? []), i])
  })
  const antall = valgt.filter(Boolean).length
  const utenHoyde = rom.filter((r, i) => valgt[i] && !r.hoyde).length
  const hoydeTall = tilTall(hoyde)
  const hoydeOk = hoydeTall !== null && hoydeTall >= 1.5 && hoydeTall <= 10

  function sett(indekser: number[], paa: boolean) {
    setValgt((f) => f.map((v, i) => (indekser.includes(i) ? paa : v)))
  }

  function leggTil() {
    // Rommene som ikke er valgt, blir med i formen. Kunden ser dem som «ikke med».
    const opplasting = crypto.randomUUID().slice(0, 8)
    const id = (i: number) => `${opplasting}-${i}`
    const plan = rom.flatMap((r, i): PlanFlate[] =>
      r.form
        ? [{
            id: id(i),
            gruppe: [opplasting, r.fil, r.side, etasjeFor(r)].join('|'),
            etasje: etasjeFor(r),
            enhet: r.enhet,
            navn: r.navn,
            form: r.form,
            hoyde: r.hoyde,
          }]
        : []
    )
    const valgte = rom.flatMap((r, i) =>
      valgt[i]
        ? [{ ...tilRom({ ...r, etasje: etasjeFor(r) }, hoydeOk ? hoydeTall! : undefined), planId: r.form ? id(i) : undefined }]
        : []
    )
    onLeggTil(valgte, plan)
    setLagtTil(antall)
    setRom([])
    setValgt([])
    setMerknader([])
  }

  return (
    <div className="rounded-md border-2 border-dashed border-blue/30 bg-blue/5 p-4 space-y-4">
      <div>
        <label htmlFor="plantegning" className="block font-bold">
          Har du plantegning?
        </label>
        <p id="plantegning-hjelp" className="text-sm text-slate-600 mb-3">
          Last opp PDF eller bilde, så fyller appen inn rommene. Du sjekker dem før de brukes. Filen sendes til OpenAI
          for å bli lest, og lagres ikke i appen.
        </p>
        <input
          id="plantegning"
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          multiple
          disabled={laster}
          aria-describedby="plantegning-hjelp"
          onChange={(e) => {
            const filer = Array.from(e.target.files ?? [])
            e.target.value = ''
            void velgFiler(filer)
          }}
          className="block w-full text-sm file:mr-4 file:rounded-md file:border-0 file:bg-blue file:px-4 file:py-3 file:font-bold file:text-white"
        />
      </div>

      <div aria-live="polite" className="space-y-2">
        {laster && <p className="font-medium">Leser tegningen. Det kan ta et par minutter når filen har flere etasjer.</p>}
        {lagtTil > 0 && (
          <p className="font-medium">
            {lagtTil} rom er lagt til under. Sjekk målene før du sender tilbudet.
          </p>
        )}
        {feil.map((f) => (
          <p key={f} className="text-sm font-medium text-red-700">
            {f}
          </p>
        ))}
      </div>

      {rom.length > 0 && !laster && (
        <div className="space-y-4">
          {merknader.length > 0 && (
            <ul className="text-sm text-amber-800 bg-amber-50 border-2 border-amber-300 rounded-md px-4 py-3 space-y-1">
              {merknader.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
          {arkUtenEtasje.map((a) => (
            <Input
              key={arkFor(a)}
              id={`plan-etasje-${arkFor(a)}`}
              label={`Hvilken etasje viser tegning ${arkNr.get(arkFor(a))}? (${filnavn[a.fil]}${
                ark.filter((b) => b.fil === a.fil).length > 1 ? `, side ${a.side}` : ''
              })`}
              type="text"
              value={etasjer[arkFor(a)] ?? ''}
              onChange={(e) => setEtasjer((f) => ({ ...f, [arkFor(a)]: e.target.value.slice(0, 40) }))}
              placeholder="f.eks. 1. etasje"
            />
          ))}
          {[...grupper].map(([navn, indekser]) => {
            const alle = indekser.every((i) => valgt[i])
            return (
              <fieldset key={navn} className="rounded-md border-2 border-slate-200 bg-white p-4">
                <legend className="px-1 font-bold">{navn}</legend>
                <Button variant="link" onClick={() => sett(indekser, !alle)}>
                  {alle ? 'Fjern alle' : 'Velg alle'}
                </Button>
                {indekser.map((i) => {
                  const r = rom[i]
                  return (
                    <label key={i} className="flex items-start gap-3 py-2">
                      <input
                        type="checkbox"
                        className="mt-1 h-5 w-5 shrink-0"
                        checked={valgt[i]}
                        onChange={(e) => sett([i], e.target.checked)}
                      />
                      <span className="min-w-0">
                        <span className="font-medium">{r.navn || 'Rom uten navn'}</span>{' '}
                        {formatTall(Math.round(r.lengde * r.bredde * 10) / 10)} m² ({formatTall(r.lengde)} × {formatTall(r.bredde)} m), {r.dorer} dør{r.dorer === 1 ? '' : 'er'},{' '}
                        {r.vinduer} vindu{r.vinduer === 1 ? '' : 'er'}
                        {r.hoyde ? `, takhøyde ${formatTall(r.hoyde)} m` : ''}
                        <span className={`block text-sm ${r.kilde === 'maal' && !r.varsel ? 'text-slate-600' : 'font-bold text-amber-800'}`}>
                          {KILDE_TEKST[r.kilde]}
                          {r.varsel ? `. ${r.varsel}` : ''}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </fieldset>
            )
          })}
          {utenHoyde > 0 && (
            <TallInput
              id="plan-hoyde"
              label={`Takhøyde for ${utenHoyde} rom der den ikke står på tegningen (m)`}
              value={hoyde}
              onChange={(e) => setHoyde(e.target.value)}
              placeholder="2,4"
            />
          )}
          <Button size="md" disabled={antall === 0 || (utenHoyde > 0 && !hoydeOk)} onClick={leggTil}>
            Legg til {antall} rom
          </Button>
        </div>
      )}
    </div>
  )
}
