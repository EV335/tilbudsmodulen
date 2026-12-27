import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { storsteFirkant, type Punkt } from '@/lib/plan3d'

export type Stoff = 'tre' | 'hvit' | 'tekstil' | 'sofa' | 'pute' | 'teppe' | 'sengetoy' | 'mork' | 'gronn' | 'glass'
export type Del = [Stoff, THREE.BufferGeometry]

const boks = (stoff: Stoff, b: number, h: number, d: number, x: number, y: number, z: number, r = 0.03): Del => [
  stoff,
  new RoundedBoxGeometry(b, h, d, 1, Math.min(r, b / 2.1, h / 2.1, d / 2.1)).translate(x, y + h / 2, z),
]
const sylinder = (stoff: Stoff, topp: number, bunn: number, h: number, x: number, y: number, z: number): Del => [
  stoff,
  new THREE.CylinderGeometry(topp, bunn, h, 16).translate(x, y + h / 2, z),
]

function seng(L: number, B: number): Del[] {
  const dobbel = B > 2.5 && L > 2.7
  const b = dobbel ? 1.6 : 0.9
  const z = dobbel ? 0 : -B / 2 + b / 2 + 0.05
  const x = -L / 2
  const deler = [
    boks('tre', 0.08, 0.95, b + 0.1, x + 0.05, 0, z),
    boks('tre', 2, 0.28, b, x + 1.1, 0.02, z),
    boks('tekstil', 1.95, 0.2, b - 0.04, x + 1.1, 0.28, z, 0.08),
    boks('sengetoy', 1.3, 0.1, b + 0.04, x + 1.42, 0.42, z, 0.05),
    ...(dobbel ? [-0.4, 0.4] : [0]).map((s) => boks('hvit', 0.4, 0.13, 0.62, x + 0.38, 0.46, z + s, 0.06)),
  ]
  if (dobbel) {
    deler.push(boks('teppe', 2, 0.02, 2.2, x + 1.5, 0, 0, 0.01))
    if (B / 2 > b / 2 + 0.5) {
      for (const s of [-1, 1]) {
        const nz = s * (b / 2 + 0.27)
        deler.push(boks('tre', 0.4, 0.45, 0.4, x + 0.25, 0, nz), sylinder('hvit', 0.07, 0.12, 0.2, x + 0.25, 0.5, nz))
      }
    }
  }
  if (L > 3.4) deler.push(boks('hvit', 0.5, 1.1, Math.min(1.6, B - 0.4), L / 2 - 0.28, 0, 0))
  return deler
}

function kjokken(L: number, B: number): Del[] {
  const k = Math.min(B - 0.2, 3)
  const x = -L / 2 + 0.33
  const deler = [
    boks('hvit', 0.6, 0.86, k, x, 0, 0, 0.02),
    boks('tre', 0.64, 0.04, k + 0.03, x, 0.86, 0, 0.01),
    boks('mork', 0.42, 0.012, 0.5, x, 0.9, k * 0.22, 0.005),
    boks('mork', 0.34, 0.012, 0.5, x, 0.9, -k * 0.22, 0.005),
  ]
  if (L <= 4.6) return deler
  const bord = -L / 2 + 2
  deler.push(boks('tre', 0.85, 0.05, 1.4, bord, 0.7, 0, 0.02), sylinder('mork', 0.05, 0.22, 0.7, bord, 0, 0), sylinder('gronn', 0.09, 0.06, 0.16, bord, 0.75, 0))
  for (const sx of [-1, 1]) {
    for (const sz of [-0.38, 0.38]) {
      deler.push(
        boks('pute', 0.4, 0.07, 0.4, bord + sx * 0.62, 0.42, sz),
        boks('pute', 0.05, 0.42, 0.4, bord + sx * 0.82, 0.45, sz),
        sylinder('mork', 0.03, 0.12, 0.42, bord + sx * 0.62, 0, sz)
      )
    }
  }
  return deler
}

function sofa(L: number, B: number): Del[] {
  const b = Math.min(2.2, B - 0.6)
  const x = L / 2
  const deler = [
    boks('teppe', 2.1, 0.02, Math.min(2.6, B - 0.3), x - 1.6, 0, 0, 0.01),
    boks('sofa', 0.9, 0.4, b, x - 0.55, 0.05, 0, 0.1),
    boks('sofa', 0.25, 0.78, b, x - 0.2, 0.05, 0, 0.1),
    ...[-1, 1].map((s) => boks('sofa', 0.9, 0.55, 0.2, x - 0.55, 0.05, (s * b) / 2, 0.08)),
    boks('pute', 0.16, 0.36, 0.42, x - 0.4, 0.45, b * 0.28, 0.07),
    boks('hvit', 0.16, 0.36, 0.42, x - 0.4, 0.45, -b * 0.28, 0.07),
    sylinder('tre', 0.42, 0.42, 0.05, x - 1.65, 0.34, 0),
    sylinder('mork', 0.05, 0.2, 0.34, x - 1.65, 0, 0),
  ]
  if (B > 3) {
    const z = -B / 2 + 0.35
    deler.push(sylinder('hvit', 0.17, 0.13, 0.34, x - 0.35, 0, z), ['gronn', new THREE.IcosahedronGeometry(0.34, 1).translate(x - 0.35, 0.66, z)])
  }
  return deler
}

function bad(L: number, B: number, dusj: boolean): Del[] {
  const z = -B / 2
  const deler = [boks('hvit', 0.18, 0.75, 0.42, -L / 2 + 0.12, 0, z + 0.36), boks('hvit', 0.5, 0.4, 0.38, -L / 2 + 0.42, 0, z + 0.36, 0.14)]
  if (L > 1.4) deler.push(boks('tre', 0.42, 0.5, 0.5, L * 0.02 + 0.1, 0.25, z + 0.26, 0.02), boks('hvit', 0.46, 0.09, 0.54, L * 0.02 + 0.1, 0.75, z + 0.27))
  if (dusj && L > 1.9 && B > 1.2) {
    const [x, y] = [L / 2 - 0.45, B / 2 - 0.45]
    deler.push(boks('hvit', 0.85, 0.05, 0.85, x, 0, y, 0.02), boks('glass', 0.02, 1.05, 0.85, x - 0.43, 0.03, y, 0.005), boks('glass', 0.85, 1.05, 0.02, x, 0.03, y - 0.43, 0.005))
  }
  return deler
}

function trapp(L: number, B: number): Del[] {
  const trinn = 9
  const b = Math.min(1, B - 0.1)
  const d = Math.min(0.27, (L - 0.3) / trinn)
  return Array.from({ length: trinn }, (_, i) => boks('tre', d, 0.12 * (i + 1), b, -L / 2 + 0.15 + d * (i + 0.5), 0, -B / 2 + b / 2 + 0.02, 0.01))
}

export const erVaatrom = (navn: string) => /^(bad|wc|vask|dusj|toalett)/i.test(navn)

/**
 * Moebler ut fra romnavnet. Bare pynt: tegningen sier ikke hvor noe staar, og
 * de er med for at rommet skal kjennes igjen. L gaar langs den lengste veggen.
 */
export function mobler(navn: string, form: Punkt[]): Del[] {
  const f = storsteFirkant(form)
  const L = Math.max(f.b, f.d) - 0.1
  const B = Math.min(f.b, f.d) - 0.1
  const deler: Del[] = []
  if (/sov/i.test(navn)) {
    if (L > 2.3 && B > 1.7) deler.push(...seng(L, B))
  } else if (/stue|kjøkken/i.test(navn)) {
    if (/kjøkken/i.test(navn) && L > 2.4 && B > 1.6) deler.push(...kjokken(L, B))
    if (/stue/i.test(navn) && L > 3.4 && B > 2.4) deler.push(...sofa(L, B))
  } else if (erVaatrom(navn)) {
    if (L > 1 && B > 0.7) deler.push(...bad(L, B, /^(bad|dusj)/i.test(navn)))
  } else if (/trapp/i.test(navn)) {
    if (L > 1.6 && B > 0.8) deler.push(...trapp(L, B))
  } else if (/gard|skap|bod/i.test(navn) && L > 1) {
    deler.push(boks('hvit', L - 0.1, 1.05, Math.min(0.5, B * 0.5), 0, 0, -B / 2 + 0.27, 0.02))
  }
  for (const [, g] of deler) {
    if (f.d > f.b) g.rotateY(Math.PI / 2)
    g.translate(f.x, 0.012, f.y)
  }
  return deler
}
