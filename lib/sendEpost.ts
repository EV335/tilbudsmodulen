// Server-only. All e-post appen selv skriver gaar gjennom denne. Innloggingen
// har sin egen (lib/auth.ts), fordi NextAuth eier den.
import nodemailer from 'nodemailer'

/** Kaster aldri. Det e-posten handler om har alt skjedd, og svaret skal staa. */
export async function sendEpost(o: {
  til: string
  emne: string
  tekst: string
  svarTil?: string | null
  vedlegg?: { filename: string; content: Buffer; contentType: string }[]
}): Promise<boolean> {
  try {
    await nodemailer
      .createTransport({
        host: process.env.EMAIL_SERVER_HOST,
        port: Number(process.env.EMAIL_SERVER_PORT ?? 587),
        auth: { user: process.env.EMAIL_SERVER_USER, pass: process.env.EMAIL_SERVER_PASSWORD },
        connectionTimeout: 10_000,
        socketTimeout: 15_000,
      })
      .sendMail({
        from: process.env.EMAIL_FROM,
        to: o.til,
        subject: o.emne,
        text: o.tekst,
        attachments: o.vedlegg,
        ...(o.svarTil ? { replyTo: o.svarTil } : {}),
      })
    return true
  } catch (err) {
    console.error('Klarte ikke å sende e-post:', err instanceof Error ? err.message : err)
    return false
  }
}
