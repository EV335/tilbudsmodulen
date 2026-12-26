// Kan en ekte kunde betale med kort? I Stripes testmodus blir ekte kort avvist,
// så da skal verken faktura, e-post eller betalingsside by på det.
// Avhengighetsfri: brukes både på serveren og i nettleseren.
export function kortbetalingAktiv(): boolean {
  if (process.env.NODE_ENV === 'development') return true
  return (process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '').startsWith('pk_live_')
}
