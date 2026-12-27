// Server-only. Samme SMTP-oppsett som innlogging og faktura.
import nodemailer from 'nodemailer'

/** Kaster aldri. Kunden har alt svart naar e-posten sendes, og svaret skal staa. */
export async function sendEpost(o: {
  til: string
  emne: string
  tekst: string
  svarTil?: string | null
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
        ...(o.svarTil ? { replyTo: o.svarTil } : {}),
      })
    return true
  } catch (err) {
    console.error('Klarte ikke å sende e-post:', err instanceof Error ? err.message : err)
    return false
  }
}
