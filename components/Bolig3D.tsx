'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { erVaatrom } from '@/lib/mengde'
import { mobler, type Stoff } from '@/components/bolig3d/mobler'
import { fargePaa, romVegger, type Fargevalg, type Maal } from '@/lib/farger'
import { erInni, omkrets, polygonRetning, stablepunkt, storsteFirkant, utvid, type Punkt, type VistEtasje, type VistRom } from '@/lib/plan3d'

// Veggene kappes, ellers skjuler de gulvet i smaa rom.
const HOYDE = 1.15
const TYKKELSE = 0.075
const ETASJEHOYDE = 3.4
const UMALT = '#e2dacb'
const UTE = '#b4b4b1'

type Gulvtype = 'parkett' | 'flis' | 'ute'

const STOFFER: Record<Stoff, THREE.MeshStandardMaterialParameters> = {
  tre: { color: '#b98d5e', roughness: 0.6 },
  hvit: { color: '#fbfbf9', roughness: 0.35 },
  tekstil: { color: '#eeeae2', roughness: 0.95 },
  sofa: { color: '#7d8b86', roughness: 0.95 },
  pute: { color: '#d9b48a', roughness: 0.95 },
  teppe: { color: '#d8d0c3', roughness: 1 },
  sengetoy: { color: '#a9b7bd', roughness: 0.95 },
  mork: { color: '#3a3b3d', roughness: 0.5 },
  gronn: { color: '#6f8f63', roughness: 0.9 },
  glass: { color: '#cfe3e6', roughness: 0.05, transparent: true, opacity: 0.35 },
}

function monster(px: number, meter: number, tegn: (c: CanvasRenderingContext2D, px: number) => void): THREE.CanvasTexture {
  const lerret = document.createElement('canvas')
  lerret.width = lerret.height = px
  tegn(lerret.getContext('2d')!, px)
  const t = new THREE.CanvasTexture(lerret)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1 / meter, 1 / meter)
  t.anisotropy = 8
  return t
}

function parkett(): THREE.CanvasTexture {
  // Samme gulv hver gang siden aapnes.
  let s = 7
  const tilfeldig = () => (s = (s * 16807) % 2147483647) / 2147483647
  return monster(1024, 2.4, (c, px) => {
    const h = px / 12
    for (let y = 0; y < px; y += h) {
      for (let x = -tilfeldig() * 400; x < px; ) {
        const l = 330 + tilfeldig() * 260
        c.fillStyle = `hsl(${31 + tilfeldig() * 4} ${36 + tilfeldig() * 8}% ${62 + tilfeldig() * 8}%)`
        c.fillRect(x, y, l, h)
        for (let k = 0; k < 5; k++) {
          c.fillStyle = `rgba(110,75,40,${0.03 + tilfeldig() * 0.05})`
          c.fillRect(x, y + tilfeldig() * h, l, 1 + tilfeldig() * 2)
        }
        c.fillStyle = 'rgba(90,60,30,.35)'
        c.fillRect(x, y, 1.5, h)
        x += l
      }
      c.fillRect(0, y, px, 1.5)
    }
  })
}

const flis = () =>
  monster(512, 1.2, (c, px) => {
    c.fillStyle = '#aeb4b5'
    c.fillRect(0, 0, px, px)
    const b = px / 4
    for (let i = 0; i < 16; i++) {
      c.fillStyle = `hsl(195 6% ${80 + ((i * 7) % 5)}%)`
      c.fillRect((i % 4) * b + 2, Math.floor(i / 4) * b + 2, b - 4, b - 4)
    }
  })

function skilt(tekst: string): THREE.Sprite {
  const lerret = document.createElement('canvas')
  const c = lerret.getContext('2d')!
  const font = '600 40px system-ui, sans-serif'
  c.font = font
  lerret.width = Math.ceil(c.measureText(tekst).width) + 44
  lerret.height = 64
  c.font = font
  c.fillStyle = 'rgba(255,255,255,0.94)'
  c.beginPath()
  c.roundRect(0, 0, lerret.width, 64, 32)
  c.fill()
  c.fillStyle = '#26272a'
  c.textBaseline = 'middle'
  c.fillText(tekst, 22, 34)
  const bilde = new THREE.CanvasTexture(lerret)
  bilde.colorSpace = THREE.SRGBColorSpace
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: bilde, depthTest: false, toneMapped: false }))
  s.userData.forhold = lerret.width / 64
  return s
}

const omriss = (form: Punkt[]) => form.map(([x, y]) => new THREE.Vector2(x, y))
/** Planen er tegnet flatt. Her legges den ned, med oversiden i hoyden y. */
const legg = (g: THREE.BufferGeometry, y: number) => g.rotateX(Math.PI / 2).translate(0, y, 0)

function ring(form: Punkt[]): THREE.Shape {
  const s = new THREE.Shape(omriss(utvid(form, TYKKELSE)))
  s.holes.push(new THREE.Path(omriss(form)))
  return s
}

/** Ett strekk maling: to trekanter som bare synes fra innsiden av rommet. */
function strekk(form: Punkt[], i: number, ut: number[]) {
  const [p, q] = [form[i], form[(i + 1) % form.length]]
  const [a, b] = polygonRetning(form) > 0 ? [p, q] : [q, p]
  ut.push(a[0], 0, a[1], b[0], 0, b[1], b[0], HOYDE, b[1], a[0], 0, a[1], b[0], HOYDE, b[1], a[0], HOYDE, a[1])
}

function malt(punkter: number[], farger: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(punkter, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(farger, 3))
  g.computeVertexNormals()
  return g
}

/** Et strekk vegg som kan males for seg. Rekkefoelgen er den samme som i geometrien. */
interface Flate {
  rom: VistRom
  vegg: number
  form: Punkt[]
  i: number
  hex: string
}
interface Modell {
  gruppe: THREE.Group
  rom: { rom: VistRom; form: Punkt[] }[]
  flater: Flate[]
  vegger: THREE.Mesh<THREE.BufferGeometry, THREE.Material>
  skilt: THREE.Sprite[]
  midt: Punkt
  radius: number
}

const onsket = (f: Flate, valg: Fargevalg) => (f.rom.med ? fargePaa(valg, f.rom.id, f.vegg) ?? UMALT : UTE)

function byggEtasje(etasje: VistEtasje, nullpunkt: Punkt, stoff: Record<Stoff | Gulvtype | 'kappe' | 'mur' | 'maling', THREE.Material>): Modell {
  const gruppe = new THREE.Group()
  const samling = new Map<THREE.Material, THREE.BufferGeometry[]>()
  const leggTil = (m: THREE.Material, g: THREE.BufferGeometry) => samling.set(m, [...(samling.get(m) ?? []), g.index ? g.toNonIndexed() : g])
  const rom = etasje.rom.map((r) => ({ rom: r, form: r.form.map(([x, y]): Punkt => [x - nullpunkt[0], y - nullpunkt[1]]) }))
  const flater: Flate[] = []
  const punkter: number[] = []
  const skiltene: THREE.Sprite[] = []

  for (const { rom: r, form } of rom) {
    const gulv: Gulvtype = !r.med ? 'ute' : erVaatrom(r.navn) ? 'flis' : 'parkett'
    leggTil(stoff[gulv], legg(new THREE.ShapeGeometry(new THREE.Shape(omriss(form))), 0.006))
    leggTil(stoff.mur, legg(new THREE.ExtrudeGeometry(new THREE.Shape(omriss(utvid(form, TYKKELSE))), { depth: 0.15, bevelEnabled: false }), 0))
    leggTil(stoff.mur, legg(new THREE.ExtrudeGeometry(ring(form), { depth: HOYDE, bevelEnabled: false }), HOYDE))
    leggTil(stoff.kappe, legg(new THREE.ShapeGeometry(ring(form)), HOYDE + 0.004))
    const inne = utvid(form, -0.012)
    for (const v of romVegger(r.form)) {
      for (const i of v.strekk) {
        flater.push({ rom: r, vegg: v.nr, form: inne, i, hex: r.med ? UMALT : UTE })
        strekk(inne, i, punkter)
      }
    }
    if (!r.med) continue
    for (const [s, g] of mobler(r.navn, form)) leggTil(stoff[s], g)
    if (r.navn && r.areal >= 6 && !/trapp/i.test(r.navn)) {
      const s = skilt(r.navn)
      const f = storsteFirkant(form)
      s.position.set(f.x, 1.5, f.y)
      gruppe.add(s)
      skiltene.push(s)
    }
  }
  for (const [m, g] of samling) {
    const mesh = new THREE.Mesh(mergeGeometries(g), m)
    g.forEach((x) => x.dispose())
    // Gulvet ville kastet striper av skygge paa seg selv.
    mesh.castShadow = ![stoff.kappe, stoff.glass, stoff.parkett, stoff.flis, stoff.ute].includes(m)
    mesh.receiveShadow = true
    gruppe.add(mesh)
  }
  const vegger = new THREE.Mesh(malt(punkter, new Array(punkter.length).fill(1)), stoff.maling)
  vegger.receiveShadow = true
  gruppe.add(vegger)
  const o = omkrets(rom.map((r) => r.form))
  return { gruppe, rom, flater, vegger, skilt: skiltene, midt: [o.x, o.y], radius: Math.max(2, Math.hypot(o.b, o.d) / 2) }
}

function fargelegg(m: Modell) {
  const farge = m.vegger.geometry.getAttribute('color')
  const c = new THREE.Color()
  m.flater.forEach((f, n) => {
    c.set(f.hex)
    for (let k = 0; k < 6; k++) farge.setXYZ(n * 6 + k, c.r, c.g, c.b)
  })
  farge.needsUpdate = true
}

export interface Visning {
  /** Hvilken etasje som vises, eller null for hele huset. */
  etasje: number | null
  valgt: Maal
  farger: Fargevalg
}
interface Props extends Visning {
  etasjer: VistEtasje[]
  onVelg: (maal: Maal, etasje: number) => void
}

export default function Bolig3D({ etasjer, etasje, valgt, farger, onVelg }: Props) {
  const ramme = useRef<HTMLDivElement>(null)
  const velg = useRef(onVelg)
  velg.current = onVelg
  const siste = useRef<Visning>({ etasje, valgt, farger })
  siste.current = { etasje, valgt, farger }
  const oppdater = useRef<(() => void) | null>(null)
  const [virker, setVirker] = useState(true)

  useEffect(() => {
    const el = ramme.current
    if (!el || etasjer.length === 0) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      // Uten WebGL er romlisten under fortsatt hele svaret.
      setVirker(false)
      return
    }
    const rolig = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.autoUpdate = false
    // Noytral, saa veggfargen ligner paa fargen kunden trykket paa.
    renderer.toneMapping = THREE.NeutralToneMapping
    // Sveip opp og ned skal rulle siden, ellers setter kunden seg fast i huset.
    renderer.domElement.style.touchAction = 'pan-y'
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const rommet = new RoomEnvironment()
    const lys = pmrem.fromScene(rommet, 0.04)
    rommet.dispose()
    pmrem.dispose()
    scene.environment = lys.texture
    scene.environmentIntensity = 0.55
    const sol = new THREE.DirectionalLight('#fff0d8', 2.5)
    sol.position.set(-9, 17, 7)
    sol.castShadow = true
    sol.shadow.mapSize.set(2048, 2048)
    sol.shadow.radius = 4
    sol.shadow.normalBias = 0.03
    scene.add(sol, sol.target)

    const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p)
    const kart = [parkett(), flis()]
    const maling = std({ vertexColors: true, roughness: 0.85 })
    const stoff = {
      ...(Object.fromEntries(Object.entries(STOFFER).map(([k, p]) => [k, std(p)])) as { [S in Stoff]: THREE.MeshStandardMaterial }),
      parkett: std({ map: kart[0], roughness: 0.55, side: THREE.DoubleSide }),
      flis: std({ map: kart[1], roughness: 0.35, side: THREE.DoubleSide }),
      ute: std({ color: '#a3a3a0', roughness: 1, side: THREE.DoubleSide }),
      kappe: std({ color: '#fbfaf7', roughness: 0.9, side: THREE.DoubleSide }),
      mur: std({ color: '#e9e5dc', roughness: 0.95 }),
      maling,
    }
    const nullpunkt = stablepunkt(etasjer)
    const modeller = etasjer.map((e, i) => byggEtasje(e, nullpunkt[i], stoff))
    for (const m of modeller) scene.add(m.gruppe)
    const storst = Math.max(...modeller.map((m) => m.radius + Math.hypot(...m.midt)))
    Object.assign(sol.shadow.camera, { left: -storst * 1.3, right: storst * 1.3, top: storst * 1.3, bottom: -storst * 1.3, near: 1, far: 60 })

    const bakke = new THREE.Mesh(new THREE.CircleGeometry(80, 32).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.18 }))
    bakke.position.y = -0.16
    bakke.receiveShadow = true
    scene.add(bakke)

    const markering = new THREE.Group()
    const blaa = new THREE.MeshBasicMaterial({ color: '#1d4ed8', toneMapped: false })

    const kamera = new THREE.PerspectiveCamera(30, 1, 0.1, 400)
    kamera.position.set(0.45, 1.3, 1).setLength(60)
    const styring = new OrbitControls(kamera, renderer.domElement)
    styring.enableZoom = false
    styring.enablePan = false
    styring.enableDamping = true
    styring.minPolarAngle = 0.15
    styring.maxPolarAngle = 1.2
    styring.autoRotate = !rolig
    styring.autoRotateSpeed = 0.6

    const maal = new THREE.Vector3()
    let maalRadius = 8
    let radius = 0
    let maalVinkel: number | null = null
    let tegnPaaNytt = true
    // Malingen «rulles» opp over den gamle fargen, og blir saa en del av veggen.
    let rull: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>; modell: Modell; t: number }[] = []
    const ferdig = (r: (typeof rull)[number]) => {
      fargelegg(r.modell)
      r.mesh.removeFromParent()
      r.mesh.geometry.dispose()
    }

    const mal = (valg: Fargevalg, medRull: boolean) => {
      rull.forEach(ferdig)
      rull = []
      for (const m of modeller) {
        const endret = m.flater.filter((f) => f.hex !== onsket(f, valg))
        if (endret.length === 0) continue
        const [punkter, toner, c]: [number[], number[], THREE.Color] = [[], [], new THREE.Color()]
        for (const f of endret) {
          f.hex = onsket(f, valg)
          strekk(utvid(f.form, -0.006), f.i, punkter)
          c.set(f.hex)
          for (let k = 0; k < 6; k++) toner.push(c.r, c.g, c.b)
        }
        if (medRull && m.gruppe.visible) {
          const mesh = new THREE.Mesh(malt(punkter, toner), maling)
          mesh.receiveShadow = true
          mesh.scale.y = 0.001
          m.gruppe.add(mesh)
          rull.push({ mesh, modell: m, t: 0 })
        } else fargelegg(m)
      }
    }

    let forrige: { etasje: number | null; valgt: Maal } | null = null
    const synk = () => {
      const v = siste.current
      const hele = v.etasje === null
      const i = Math.min(v.etasje ?? 0, modeller.length - 1)
      modeller.forEach((m, n) => {
        const vises = hele || n === i
        const y = hele ? n * ETASJEHOYDE : 0
        if (vises && !m.gruppe.visible) m.gruppe.position.y = y + (hele && !rolig ? 3 : 0)
        m.gruppe.visible = vises
        m.gruppe.userData.y = y
        const h = m.radius * 0.062
        for (const s of m.skilt) {
          s.visible = !hele && !v.valgt.rom
          s.scale.set(h * s.userData.forhold, h, 1)
        }
      })
      mal(v.farger, forrige !== null && !rolig)

      const m = modeller[i]
      const valgtRom = hele ? undefined : m.rom.find((r) => r.rom.id === v.valgt.rom)
      markering.children.forEach((x) => (x as THREE.Mesh).geometry.dispose())
      markering.clear()
      m.gruppe.add(markering)
      if (hele) {
        maal.set(0, ((modeller.length - 1) * ETASJEHOYDE) / 2, 0)
        maalRadius = Math.hypot(storst, maal.y) * 1.02
      } else if (!valgtRom) {
        maal.set(m.midt[0], 0.2, m.midt[1])
        maalRadius = m.radius
      } else {
        const o = omkrets([valgtRom.form])
        maal.set(o.x, 0.3, o.y)
        maalRadius = Math.max(2.1, Math.hypot(o.b, o.d) / 2 + 0.5)
        for (const vegg of romVegger(valgtRom.rom.form)) {
          if (v.valgt.vegg && vegg.nr !== v.valgt.vegg) continue
          for (const k of vegg.strekk) {
            const [a, b] = [valgtRom.form[k], valgtRom.form[(k + 1) % valgtRom.form.length]]
            const stang = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(b[0] - a[0], b[1] - a[1]) + 0.08, 0.05, 0.1), blaa)
            stang.position.set((a[0] + b[0]) / 2, HOYDE + 0.03, (a[1] + b[1]) / 2)
            stang.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0])
            markering.add(stang)
          }
          // Snu rommet saa den valgte veggen ses fra innsiden.
          if (v.valgt.vegg && (forrige?.valgt.vegg !== v.valgt.vegg || forrige?.valgt.rom !== v.valgt.rom)) {
            const k = vegg.strekk[0]
            const [a, b] = [valgtRom.form[k], valgtRom.form[(k + 1) % valgtRom.form.length]]
            const s = polygonRetning(valgtRom.form)
            const inn = Math.atan2(-(b[1] - a[1]) * s, (b[0] - a[0]) * s)
            const avvik = Math.atan2(Math.sin(inn - styring.getAzimuthalAngle()), Math.cos(inn - styring.getAzimuthalAngle()))
            // Synes den alt godt, er det bedre aa la kameraet staa.
            if (Math.abs(avvik) > 1) maalVinkel = inn - Math.sign(avvik) * 0.45
          }
        }
      }
      if (v.valgt.rom || Object.keys(v.farger).length > 0) styring.autoRotate = false
      forrige = { etasje: v.etasje, valgt: v.valgt }
      tegnPaaNytt = true
      renderer.shadowMap.needsUpdate = true
    }
    oppdater.current = synk
    synk()

    const tilpass = () => {
      const [b, h] = [el.clientWidth, el.clientHeight]
      if (!b || !h) return
      renderer.setSize(b, h)
      kamera.aspect = b / h
      kamera.updateProjectionMatrix()
      tegnPaaNytt = true
    }
    tilpass()
    const maaler = new ResizeObserver(tilpass)
    maaler.observe(el)

    const arm = new THREE.Vector3()
    const kule = new THREE.Spherical()
    let forrigeTid = 0
    const tegn = (tid: number) => {
      // Paa en treg mobil skal bevegelsen ta like lang tid, bare med faerre bilder.
      const dt = Math.min(0.25, (tid - forrigeTid) / 1000)
      forrigeTid = tid
      const mot = rolig ? 1 : 1 - Math.exp(-6 * dt)
      let beveger = rull.length > 0
      for (const m of modeller) {
        const d = m.gruppe.userData.y - m.gruppe.position.y
        if (!m.gruppe.visible || d === 0) continue
        m.gruppe.position.y = Math.abs(d) < 0.004 ? m.gruppe.userData.y : m.gruppe.position.y + d * mot
        renderer.shadowMap.needsUpdate = beveger = true
      }
      for (const r of rull) {
        r.t = Math.min(1, r.t + dt / 0.9)
        r.mesh.scale.y = Math.max(0.001, 1 - (1 - r.t) ** 3)
        if (r.t === 1) ferdig(r)
      }
      rull = rull.filter((r) => r.t < 1)

      if (radius === 0) {
        radius = maalRadius
        styring.target.copy(maal)
      }
      const vandring = styring.target.distanceTo(maal) + Math.abs(maalRadius - radius)
      if (vandring > 0.002) beveger = true
      arm.subVectors(kamera.position, styring.target)
      styring.target.lerp(maal, mot)
      radius += (maalRadius - radius) * mot
      const v = THREE.MathUtils.degToRad(kamera.fov) / 2
      arm.setLength((radius * 0.98) / Math.sin(Math.min(v, Math.atan(Math.tan(v) * kamera.aspect))))
      if (maalVinkel !== null) {
        kule.setFromVector3(arm)
        const d = Math.atan2(Math.sin(maalVinkel - kule.theta), Math.cos(maalVinkel - kule.theta))
        kule.theta += d * mot
        if (Math.abs(d) < 0.01) maalVinkel = null
        arm.setFromSpherical(kule)
        beveger = true
      }
      kamera.position.addVectors(styring.target, arm)
      // Staar alt stille, tegnes det ikke. Det sparer batteri.
      if (styring.update(dt) || beveger || tegnPaaNytt) renderer.render(scene, kamera)
      tegnPaaNytt = false
    }
    // Staar huset utenfor skjermen, skal det heller ikke bruke batteri.
    const synlig = new IntersectionObserver(([e]) => renderer.setAnimationLoop(e.isIntersecting ? tegn : null))
    synlig.observe(el)

    let ned: { x: number; y: number } | null = null
    const paaNed = (e: PointerEvent) => {
      styring.autoRotate = false
      maalVinkel = null
      ned = { x: e.clientX, y: e.clientY }
    }
    const paaOpp = (e: PointerEvent) => {
      const trykk = ned && Math.hypot(e.clientX - ned.x, e.clientY - ned.y) < 7
      ned = null
      if (!trykk) return
      const boks = renderer.domElement.getBoundingClientRect()
      const straale = new THREE.Raycaster()
      straale.setFromCamera(new THREE.Vector2(((e.clientX - boks.left) / boks.width) * 2 - 1, 1 - ((e.clientY - boks.top) / boks.height) * 2), kamera)
      let best: { d: number; etasje: number; rom: string; vegg?: number } | null = null
      modeller.forEach((m, n) => {
        if (!m.gruppe.visible) return
        const vegg = straale.intersectObject(m.vegger)[0]
        if (vegg && (!best || vegg.distance < best.d)) {
          const f = m.flater[Math.floor((vegg.faceIndex ?? 0) / 2)]
          best = { d: vegg.distance, etasje: n, rom: f.rom.id, vegg: f.vegg }
        }
        const gulv = straale.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -m.gruppe.position.y), new THREE.Vector3())
        const r = gulv && m.rom.find((x) => erInni(x.form, [gulv.x, gulv.z]))
        if (gulv && r) {
          const d = gulv.distanceTo(straale.ray.origin)
          if (!best || d < best.d) best = { d, etasje: n, rom: r.rom.id }
        }
      })
      const treff = best as { etasje: number; rom: string; vegg?: number } | null
      const naa = siste.current
      if (!treff) velg.current({}, naa.etasje ?? 0)
      // Foerste trykk gaar til rommet. Foerst naar det er stort paa skjermen, treffer man en vegg.
      else velg.current({ rom: treff.rom, vegg: naa.valgt.rom === treff.rom ? treff.vegg : undefined }, treff.etasje)
    }
    renderer.domElement.addEventListener('pointerdown', paaNed)
    renderer.domElement.addEventListener('pointerup', paaOpp)

    return () => {
      oppdater.current = null
      renderer.setAnimationLoop(null)
      maaler.disconnect()
      synlig.disconnect()
      styring.dispose()
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose()
        if (o instanceof THREE.Sprite) {
          o.material.map?.dispose()
          o.material.dispose()
        }
      })
      for (const m of [...Object.values(stoff), bakke.material, blaa]) m.dispose()
      for (const k of kart) k.dispose()
      sol.dispose()
      lys.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [etasjer])

  useEffect(() => {
    oppdater.current?.()
  }, [etasje, valgt, farger])

  if (!virker) return null
  return (
    <div
      ref={ramme}
      role="img"
      aria-label="3D-visning av boligen. Rommene står også i listen under."
      className="h-[88vw] max-h-[520px] min-h-[300px] w-full cursor-grab overflow-hidden rounded-md bg-gradient-to-b from-[#dfe5e6] to-[#f3f0ea]"
    />
  )
}
