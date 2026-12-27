import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { MAKS_FIL_BYTE, filtype } from '@/lib/plantegning'
import { lesPlantegning } from '@/lib/plantegningAi'

export const maxDuration = 180

// Filen kommer som raa bytes i kroppen og lagres ikke hos oss.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Lesing av plantegninger er ikke slått på ennå. Skriv inn rommene selv.' },
      { status: 503 }
    )
  }
  if (Number(req.headers.get('content-length') ?? 0) > MAKS_FIL_BYTE) {
    return NextResponse.json({ error: 'Filen er for stor. Grensen er 4 MB.' }, { status: 413 })
  }

  try {
    const fil = new Uint8Array(await req.arrayBuffer())
    if (fil.length > MAKS_FIL_BYTE) {
      return NextResponse.json({ error: 'Filen er for stor. Grensen er 4 MB.' }, { status: 413 })
    }
    if (!filtype(fil)) {
      return NextResponse.json({ error: 'Filen må være PDF, JPG, PNG eller WEBP.' }, { status: 415 })
    }
    return NextResponse.json(await lesPlantegning(fil, apiKey))
  } catch (err) {
    console.error('Feil i /api/plantegning:', err instanceof Error ? err.message : err)
    const forSent = err instanceof Error && err.name === 'TimeoutError'
    return NextResponse.json(
      {
        error: forSent
          ? 'Tegningen tok for lang tid å lese. Prøv én etasje om gangen.'
          : 'Klarte ikke å lese tegningen. Prøv igjen, eller skriv inn rommene selv.',
      },
      { status: 502 }
    )
  }
}
