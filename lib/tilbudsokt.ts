// Resultatsiden får ikke tilbudet i URL-en — den leser det fra sessionStorage,
// slik at et helt tilbud slipper å ligge i adressefeltet.
//
// Nøkkelen lå som en løs tekststreng fire steder (kalkulator, historikk og
// resultatside). En skrivefeil i ett av dem gir en resultatside som
// bare sier «fant ingen beregning», uten noe spor av hvorfor — så den hører
// hjemme ett sted. Ingen avhengigheter utover typene: brukes kun fra
// klientkomponenter.

import type { TilbudInput, TilbudResult } from '@/lib/ai'

const NOKKEL = 'tilbudsmaskinen:resultat'

export interface OktensTilbud {
  /** Satt for lagrede tilbud, utelatt for en fersk beregning som ikke er lagret. */
  id?: string
  input: TilbudInput
  resultat: TilbudResult
}

export function leggTilbudIOkt(tilbud: OktensTilbud): void {
  sessionStorage.setItem(NOKKEL, JSON.stringify(tilbud))
}

/** Ødelagt innhold i sessionStorage skal ikke gi hvit skjerm. */
export function lesTilbudFraOkt(): OktensTilbud | null {
  try {
    return JSON.parse(sessionStorage.getItem(NOKKEL) ?? 'null')
  } catch {
    return null
  }
}
