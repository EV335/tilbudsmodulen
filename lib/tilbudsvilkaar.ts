import { formatKr } from '@/lib/format'

// Betalingsplanen maleren selv brukte i tilbudet sitt fra oktober 2026.
// Siste del er resten, så delene alltid summerer seg til totalen på øret.
export function betalingsplan(total: number): [number, number, number] {
  const ore = Math.round(total * 100)
  const forste = Math.round(ore * 0.3)
  const andre = Math.round(ore * 0.4)
  return [forste / 100, andre / 100, (ore - forste - andre) / 100]
}

const erVaatrom = (navn: string) => /(^|[^a-zæøå])(bad|baderom|wc|toalett|dusj|vask|vaskerom|våtrom)([^a-zæøå]|$)/i.test(navn)

/**
 * Vilkårene under prisen, etter malerens eget tilbud. De ligger i den
 * redigerbare teksten, så alt kan endres før tilbudet sendes.
 */
export function malerVilkaar(total: number, operasjonIder: string[], fristDager = 14, romnavn: string[] = []): string {
  const har = (id: string) => operasjonIder.includes(id)
  // Det som er priset, kan ikke samtidig stå som «ikke med».
  const ikkeMed = [
    !har('maler_listverk') && 'lister',
    !har('maler_dor') && 'dører',
    !har('maler_vindu') && 'vinduer',
    'gulv',
    // Er badet et av rommene i prisen, kan det ikke ogsaa staa som ikke med.
    !romnavn.some(erVaatrom) && 'våtrom',
  ].filter(Boolean)
  const [forste, andre, siste] = betalingsplan(total)

  return `Med i prisen:
- Alle materialer til arbeidet over
- Kontroll av underlaget før oppstart
- Normal tildekking, og opprydding etter eget arbeid

Ikke med i prisen:
- Rom og flater som ikke er nevnt over
- Maling av ${ikkeMed.join(', ')} og innredning
- Skjulte skader, fukt og løse plater
- Spesialfarger og ekstra fargeskift
- Demontering av innredning og arbeid fra andre fag

Prisen forutsetter:
- Underlaget er fast, tørt og klart ved oppstart, og rommene er ryddet
- Farger og glans er avklart før bestilling
- Resultatet vurderes i normalt romlys og fra normal avstand

Betaling:
- 30 % ved avtalt oppstart: ${formatKr(forste)}
- 40 % når sparkling og sliping er ferdig: ${formatKr(andre)}
- 30 % når jobben er ferdig: ${formatKr(siste)}
- Betalingsfrist er ${fristDager} dager fra fakturadato

Endringer:
Ekstraarbeid utføres bare når pris er avtalt skriftlig på SMS eller e-post først.

Når jobben er ferdig:
Vi går gjennom flatene sammen. Mangler meldes skriftlig så snart som mulig. Dette
begrenser ikke rettighetene du har etter loven.`
}
