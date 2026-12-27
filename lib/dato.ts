// Datoer uten klokkeslett. Alltid norsk dato, som YYYY-MM-DD, saa de kan
// sammenlignes som tekst. Serveren hos Vercel gaar paa UTC, og like etter
// midnatt er det en annen dag der enn her.

export function norskDato(tid: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(tid)
}

export function plussDager(dato: string, dager: number): string {
  const d = new Date(`${dato}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dager)
  return d.toISOString().slice(0, 10)
}

/** En dato som finnes, skrevet som YYYY-MM-DD. 30. februar er ingen dato. */
export function erDato(verdi: unknown): verdi is string {
  if (typeof verdi !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(verdi)) return false
  const tid = new Date(`${verdi}T12:00:00Z`)
  return !Number.isNaN(tid.getTime()) && tid.toISOString().slice(0, 10) === verdi
}
