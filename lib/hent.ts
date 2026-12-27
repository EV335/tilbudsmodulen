// Kall fra nettleseren til appens egne API-er.
//
// Hver side gjorde dette selv, og leste svaret som JSON uansett. Svarte Vercel
// med en feilside, eller var nettet nede, fikk brukeren «Unexpected token <»
// eller «Failed to fetch» midt i et norsk skjema.

export class HentFeil extends Error {
  constructor(
    melding: string,
    /** 0 når serveren aldri svarte. */
    readonly status: number
  ) {
    super(melding)
  }
}

/** Kaster alltid HentFeil, med en setning som kan vises. `reserve` brukes når serveren ikke sier hvorfor. */
export async function hent<T>(url: string, reserve: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, { cache: 'no-store', ...init })
  } catch {
    throw new HentFeil('Fikk ikke kontakt. Sjekk nettet og prøv igjen.', 0)
  }
  const data = await res.json().catch(() => undefined)
  if (res.status === 401) throw new HentFeil('Du er logget ut. Logg inn på nytt.', 401)
  if (!res.ok || data === undefined) throw new HentFeil(data?.error || reserve, res.status)
  return data as T
}

export function sendJson<T>(
  url: string,
  metode: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  kropp: unknown,
  reserve: string
): Promise<T> {
  return hent<T>(url, reserve, {
    method: metode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(kropp),
  })
}

/** Teksten til skjermen. Alt annet enn HentFeil er en programfeil, og den er på engelsk. */
export function feiltekst(err: unknown): string {
  return err instanceof HentFeil ? err.message : 'Noe gikk galt. Prøv igjen.'
}
