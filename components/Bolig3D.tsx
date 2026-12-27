'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Punkt, VistRom } from '@/lib/plan3d'

const VEGG = 0xf3ede0
const VEGG_UTE = 0x8b8b88
const GULV = 0xc99a62
const GULV_UTE = 0x6f6f6d
const VALGT = 0x2f6bff
const TOPP = 0x2c2c30
const TYKKELSE = 0.09
// Veggene kappes, ellers skjuler de gulvet i smaa rom.
const KAPPET = 0.5

function flate(punkter: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(punkter, 3))
  g.computeVertexNormals()
  return g
}

/**
 * Veggene er ensidige og vender inn i rommet. Sett utenfra er de naermeste
 * dermed gjennomsiktige, og man ser rett inn, som i et dukkehus.
 */
function vegger(form: Punkt[], h: number): { inn: THREE.BufferGeometry; topp: THREE.BufferGeometry } {
  let areal = 0
  form.forEach(([x, y], i) => {
    const [x2, y2] = form[(i + 1) % form.length]
    areal += x * y2 - x2 * y
  })
  const inn: number[] = []
  const topp: number[] = []
  form.forEach((p, i) => {
    const q = form[(i + 1) % form.length]
    const [a, b] = areal > 0 ? [p, q] : [q, p]
    const lengde = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (lengde < 0.01) return
    inn.push(a[0], 0, a[1], b[0], 0, b[1], b[0], h, b[1])
    inn.push(a[0], 0, a[1], b[0], h, b[1], a[0], h, a[1])
    // Mørk kant paa toppen, saa planløsningen leses godt ovenfra.
    const dx = ((b[0] - a[0]) / lengde) * TYKKELSE
    const dy = ((b[1] - a[1]) / lengde) * TYKKELSE
    const [ax, ay, bx, by] = [a[0] - dx, a[1] - dy, b[0] + dx, b[1] + dy]
    topp.push(ax, h, ay, bx, h, by, bx + dy, h, by - dx)
    topp.push(ax, h, ay, bx + dy, h, by - dx, ax + dy, h, ay - dx)
  })
  return { inn: flate(inn), topp: flate(topp) }
}

function skilt(tekst: string): THREE.Sprite {
  const lerret = document.createElement('canvas')
  const c = lerret.getContext('2d')!
  const font = '600 44px system-ui, sans-serif'
  c.font = font
  lerret.width = Math.ceil(c.measureText(tekst).width) + 44
  lerret.height = 72
  c.font = font
  c.fillStyle = 'rgba(16,16,18,0.82)'
  c.beginPath()
  c.roundRect(0, 0, lerret.width, lerret.height, 20)
  c.fill()
  c.fillStyle = '#fff'
  c.textBaseline = 'middle'
  c.fillText(tekst, 22, 38)
  const bilde = new THREE.CanvasTexture(lerret)
  bilde.colorSpace = THREE.SRGBColorSpace
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: bilde, depthTest: false }))
  s.userData.forhold = lerret.width / lerret.height
  return s
}

/** Et punkt som ligger inne i rommet, ogsaa naar det er L-formet. */
function midtI(form: Punkt[]): Punkt {
  const ys = form.map((p) => p[1])
  const [min, maks] = [Math.min(...ys), Math.max(...ys)]
  let best: { p: Punkt; b: number } = { p: form[0], b: 0 }
  for (const andel of [0.5, 0.35, 0.65, 0.2, 0.8]) {
    const y = min + (maks - min) * andel
    const x = form
      .flatMap(([x1, y1], i) => {
        const [x2, y2] = form[(i + 1) % form.length]
        return y1 > y !== y2 > y ? [x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)] : []
      })
      .sort((a, b) => a - b)
    for (let i = 0; i + 1 < x.length; i += 2) {
      if (x[i + 1] - x[i] > best.b * 1.15) best = { p: [(x[i] + x[i + 1]) / 2, y], b: x[i + 1] - x[i] }
    }
  }
  return best.p
}

interface Props {
  rom: VistRom[]
  valgt: string | null
  onVelg: (id: string | null) => void
}

export default function Bolig3D({ rom, valgt, onVelg }: Props) {
  const ramme = useRef<HTMLDivElement>(null)
  const velg = useRef(onVelg)
  velg.current = onVelg
  const gulv = useRef(new Map<string, THREE.MeshStandardMaterial>())
  const [virker, setVirker] = useState(true)

  useEffect(() => {
    const el = ramme.current
    if (!el || rom.length === 0) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      // Uten WebGL er romlisten under fortsatt hele svaret.
      setVirker(false)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const hus = new THREE.Group()
    scene.add(hus)
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb9a88c, 2.1))
    const sol = new THREE.DirectionalLight(0xfff4e0, 1.9)
    sol.position.set(6, 14, 4)
    scene.add(sol)

    const alle = rom.flatMap((r) => r.form)
    const xs = alle.map((p) => p[0])
    const ys = alle.map((p) => p[1])
    const midt: Punkt = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
    const radius = Math.max(2, Math.hypot(Math.max(...xs) - midt[0], Math.max(...ys) - midt[1]))

    const materialer = gulv.current
    const treffbare: THREE.Object3D[] = []
    const topp = new THREE.MeshStandardMaterial({ color: TOPP, side: THREE.DoubleSide, roughness: 1 })
    for (const r of rom) {
      const form = r.form.map(([x, y]): Punkt => [x - midt[0], y - midt[1]])
      const gulvMat = new THREE.MeshStandardMaterial({ color: r.med ? GULV : GULV_UTE, side: THREE.DoubleSide, roughness: 0.85 })
      const gulvGeo = new THREE.ShapeGeometry(new THREE.Shape(form.map(([x, y]) => new THREE.Vector2(x, y))))
      gulvGeo.rotateX(Math.PI / 2)
      const g = new THREE.Mesh(gulvGeo, gulvMat)
      const v = vegger(form, (r.hoyde ?? 2.4) * KAPPET)
      const vegg = new THREE.Mesh(v.inn, new THREE.MeshStandardMaterial({ color: r.med ? VEGG : VEGG_UTE, roughness: 0.95 }))
      g.userData.id = vegg.userData.id = r.id
      hus.add(g, vegg, new THREE.Mesh(v.topp, topp))
      treffbare.push(g, vegg)
      materialer.set(r.id, gulvMat)
      if (r.navn && r.med) {
        const s = skilt(r.navn)
        const [x, y] = midtI(form)
        const h = radius * 0.075
        s.scale.set(h * s.userData.forhold, h, 1)
        s.position.set(x, 0.5, y)
        hus.add(s)
      }
    }

    const kamera = new THREE.PerspectiveCamera(38, 1, 0.1, 500)
    const styring = new OrbitControls(kamera, renderer.domElement)
    styring.enableZoom = false
    styring.enablePan = false
    styring.enableDamping = true
    styring.minPolarAngle = 0.15
    styring.maxPolarAngle = 1.25
    styring.autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    styring.autoRotateSpeed = 0.7
    // Sveip opp og ned skal rulle siden, ellers setter kunden seg fast i huset.
    renderer.domElement.style.touchAction = 'pan-y'
    kamera.position.set(0.45, 1.35, 1)

    const tilpass = () => {
      const b = el.clientWidth
      const h = el.clientHeight
      if (!b || !h) return
      renderer.setSize(b, h)
      kamera.aspect = b / h
      kamera.updateProjectionMatrix()
      const synsvinkel = THREE.MathUtils.degToRad(kamera.fov) / 2
      const smalest = Math.min(synsvinkel, Math.atan(Math.tan(synsvinkel) * kamera.aspect))
      kamera.position.setLength((radius * 0.98) / Math.sin(smalest))
    }
    tilpass()
    const maaler = new ResizeObserver(tilpass)
    maaler.observe(el)

    const tegn = () => {
      styring.update()
      renderer.render(scene, kamera)
    }
    // Staar huset utenfor skjermen, skal det ikke bruke batteri.
    const synlig = new IntersectionObserver(([e]) => renderer.setAnimationLoop(e.isIntersecting ? tegn : null))
    synlig.observe(el)

    let ned: { x: number; y: number } | null = null
    const paaNed = (e: PointerEvent) => {
      styring.autoRotate = false
      ned = { x: e.clientX, y: e.clientY }
    }
    const paaOpp = (e: PointerEvent) => {
      const trykk = ned && Math.hypot(e.clientX - ned.x, e.clientY - ned.y) < 7
      ned = null
      if (!trykk) return
      const boks = renderer.domElement.getBoundingClientRect()
      const straale = new THREE.Raycaster()
      straale.setFromCamera(
        new THREE.Vector2(((e.clientX - boks.left) / boks.width) * 2 - 1, -((e.clientY - boks.top) / boks.height) * 2 + 1),
        kamera
      )
      velg.current(straale.intersectObjects(treffbare)[0]?.object.userData.id ?? null)
    }
    renderer.domElement.addEventListener('pointerdown', paaNed)
    renderer.domElement.addEventListener('pointerup', paaOpp)

    return () => {
      renderer.setAnimationLoop(null)
      maaler.disconnect()
      synlig.disconnect()
      styring.dispose()
      hus.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
          o.geometry.dispose()
          if (o instanceof THREE.Sprite) o.material.map?.dispose()
          o.material.dispose()
        }
      })
      materialer.clear()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [rom])

  useEffect(() => {
    for (const r of rom) gulv.current.get(r.id)?.color.set(r.id === valgt ? VALGT : r.med ? GULV : GULV_UTE)
  }, [rom, valgt])

  if (!virker) return null
  return (
    <div
      ref={ramme}
      role="img"
      aria-label="3D-visning av boligen. Rommene står også i listen under."
      className="h-[62vw] max-h-[480px] min-h-[300px] w-full cursor-grab overflow-hidden rounded-md bg-gradient-to-b from-[#dfe6ea] to-[#f4f4f2]"
    />
  )
}
