// Server-only. Sender én plantegning til OpenAI og faar rommene tilbake.
import { PLAN_PROMPT, PLAN_SKJEMA, filtype, tolkRom, type PlanSvar } from '@/lib/plantegning'

const MODELL = process.env.OPENAI_PLAN_MODELL || 'gpt-6.3-astra'

export async function lesPlantegning(fil: Uint8Array, apiKey: string): Promise<PlanSvar> {
  const type = filtype(fil)
  if (!type) throw new Error('Ukjent filtype')
  const dataUrl = `data:${type};base64,${Buffer.from(fil).toString('base64')}`

  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    // Under rutens maxDuration, saa brukeren faar en melding og ikke et brudd.
    // Tre etasjer i én PDF tok 59 sekunder 2026-12-27.
    signal: AbortSignal.timeout(170_000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: MODELL,
      // Tegningen er av kundens hjem. Den skal ikke bli liggende som et lagret svar.
      store: false,
      reasoning: { effort: 'low' },
      instructions: PLAN_PROMPT,
      input: [
        {
          role: 'user',
          content: [
            type === 'application/pdf'
              ? { type: 'input_file', filename: 'plantegning.pdf', file_data: dataUrl, detail: 'high' }
              : { type: 'input_image', image_url: dataUrl, detail: 'high' },
            { type: 'input_text', text: 'Les av rommene på plantegningen.' },
          ],
        },
      ],
      text: { format: { type: 'json_schema', name: 'plantegning', strict: true, schema: PLAN_SKJEMA } },
    }),
  })
  if (!res.ok) {
    const feil = (await res.json().catch(() => null)) as { error?: { code?: string; type?: string } } | null
    throw new Error(`OpenAI ${res.status} ${feil?.error?.code ?? feil?.error?.type ?? ''}`)
  }

  const data = (await res.json()) as {
    status?: string
    output?: { type: string; content?: { type: string; text?: string }[] }[]
  }
  // Et avkuttet svar ville manglet rom uten at noen saa det.
  if (data.status !== 'completed') throw new Error(`OpenAI-svaret ble ikke ferdig: ${data.status}`)
  const svar = (data.output ?? [])
    .flatMap((o) => o.content ?? [])
    .filter((c) => c.type === 'output_text')
    .map((c) => c.text ?? '')
    .join('')
  return tolkRom(JSON.parse(svar))
}
