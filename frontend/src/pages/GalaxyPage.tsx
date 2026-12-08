import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import {
  AlertCircle,
  FileText,
  Loader2,
  MessageSquare,
  Orbit,
  Radar,
  RotateCcw,
  ScanSearch,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react'

import SourceLens, { type LensTarget } from '../components/viewer/SourceLens'
import {
  getGalaxy,
  probeGalaxy,
  type Galaxy,
  type GalaxyPoint,
  type ProbeResult,
} from '../services/galaxyService'
import { getErrorMessage } from '../utils/apiError'

interface GalaxyPageProps {
  workspaceId: string
  onAskDocument: (document: { id: string; filename: string }) => void
  onGoToDocuments: () => void
}

type ColorMode = 'topic' | 'document'

const RADIUS = 2.2
const PALETTE = ['#a78bfa', '#22d3ee', '#f472b6', '#34d399', '#fbbf24', '#60a5fa', '#fb7185', '#c084fc', '#2dd4bf', '#f97316']
const color = (i: number) => PALETTE[i % PALETTE.length]

interface Engine {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  points: THREE.Points
  nebulae: THREE.Sprite[]
  highlight: THREE.Points
  beams: LineSegments2
  beamMaterial: LineMaterial
  queryStar: THREE.Sprite
  selection: THREE.Sprite
  fly: { fromT: THREE.Vector3; toT: THREE.Vector3; fromP: THREE.Vector3; toP: THREE.Vector3; start: number } | null
  pausedUntil: number
  disposables: { dispose: () => void }[]
}

function glowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.9)')
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.28)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(canvas)
}

const toWorld = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x * RADIUS, p.y * RADIUS, p.z * RADIUS)

export default function GalaxyPage({ workspaceId, onAskDocument, onGoToDocuments }: GalaxyPageProps) {
  const [galaxy, setGalaxy] = useState<Galaxy | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [colorMode, setColorMode] = useState<ColorMode>('topic')
  const [hovered, setHovered] = useState<{ index: number; x: number; y: number } | null>(null)
  const [selected, setSelected] = useState<GalaxyPoint | null>(null)
  const [query, setQuery] = useState('')
  const [probing, setProbing] = useState(false)
  const [probe, setProbe] = useState<ProbeResult | null>(null)
  const [lensTarget, setLensTarget] = useState<LensTarget | null>(null)

  const mountRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<Engine | null>(null)
  const labelRefs = useRef<(HTMLDivElement | null)[]>([])
  const probeActive = useRef(false)

  // ---------- data ----------

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setProbe(null)
    setSelected(null)
    try {
      setGalaxy(await getGalaxy(workspaceId))
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the Knowledge Galaxy.'))
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => {
    void load()
  }, [load])

  const indexById = useMemo(() => {
    const map = new Map<string, number>()
    galaxy?.points.forEach((p, i) => map.set(p.id, i))
    return map
  }, [galaxy])

  const documentsById = useMemo(() => {
    const map = new Map<string, Galaxy['documents'][number]>()
    galaxy?.documents.forEach((d) => map.set(d.document_id, d))
    return map
  }, [galaxy])

  const clusterLabel = (id: number) => galaxy?.clusters.find((c) => c.id === id)?.label ?? `Topic ${id + 1}`

  // ---------- camera fly-to ----------

  const flyTo = useCallback((target: THREE.Vector3, distance = 1.9) => {
    const engine = engineRef.current
    if (!engine) return
    const { camera, controls } = engine
    const direction = camera.position.clone().sub(controls.target).normalize()
    engine.fly = {
      fromT: controls.target.clone(),
      toT: target.clone(),
      fromP: camera.position.clone(),
      toP: target.clone().add(direction.multiplyScalar(distance)),
      start: performance.now(),
    }
    engine.pausedUntil = performance.now() + 6000
  }, [])

  // ---------- build the scene ----------

  useEffect(() => {
    const mount = mountRef.current
    if (!galaxy || galaxy.points.length === 0 || !mount) return

    const width = mount.clientWidth || 800
    const height = mount.clientHeight || 600
    const texture = glowTexture()

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(width, height)
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.fog = new THREE.FogExp2(0x05060b, 0.06)

    const camera = new THREE.PerspectiveCamera(55, width / height, 0.01, 200)
    camera.position.set(0.3, 0.9, 4.0)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.autoRotate = true
    controls.autoRotateSpeed = 0.45
    controls.minDistance = 0.5
    controls.maxDistance = 12

    const disposables: { dispose: () => void }[] = [texture, controls]

    // Distant starfield
    const starCount = 1800
    const starPositions = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount; i += 1) {
      const r = 14 + Math.random() * 26
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      starPositions.set([r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta)], i * 3)
    }
    const starGeometry = new THREE.BufferGeometry()
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3))
    const starMaterial = new THREE.PointsMaterial({
      size: 0.09, map: texture, color: 0x9aa3c7, transparent: true, opacity: 0.55,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    })
    scene.add(new THREE.Points(starGeometry, starMaterial))
    disposables.push(starGeometry, starMaterial)

    // Orbit grid
    const grid = new THREE.PolarGridHelper(RADIUS * 1.35, 16, 6, 96, 0x6d5bd0, 0x2b2f4a)
    const gridMaterial = grid.material as THREE.LineBasicMaterial
    gridMaterial.transparent = true
    gridMaterial.opacity = 0.18
    grid.position.y = -RADIUS * 0.95
    scene.add(grid)
    disposables.push(grid.geometry, gridMaterial)

    // Passages (stars)
    const n = galaxy.points.length
    const positions = new Float32Array(n * 3)
    galaxy.points.forEach((p, i) => positions.set([p.x * RADIUS, p.y * RADIUS, p.z * RADIUS], i * 3))
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    const material = new THREE.PointsMaterial({
      size: 0.17, map: texture, vertexColors: true, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    })
    const points = new THREE.Points(geometry, material)
    scene.add(points)
    disposables.push(geometry, material)

    // Topic nebulae
    const nebulae = galaxy.clusters.map((c) => {
      const spriteMaterial = new THREE.SpriteMaterial({
        map: texture, color: new THREE.Color(color(c.id)), transparent: true,
        opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending,
      })
      const sprite = new THREE.Sprite(spriteMaterial)
      sprite.position.copy(toWorld(c))
      sprite.scale.setScalar(0.7 + Math.sqrt(c.size) * 0.22)
      scene.add(sprite)
      disposables.push(spriteMaterial)
      return sprite
    })

    // Probe visuals
    const highlightGeometry = new THREE.BufferGeometry()
    highlightGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3))
    const highlightMaterial = new THREE.PointsMaterial({
      size: 0.3, map: texture, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })
    const highlight = new THREE.Points(highlightGeometry, highlightMaterial)
    scene.add(highlight)

    // Light beams: fat lines measured in screen pixels (plain WebGL lines are 1px).
    const beamGeometry = new LineSegmentsGeometry()
    const beamMaterial = new LineMaterial({
      linewidth: 2.6, vertexColors: true, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, worldUnits: false,
    })
    beamMaterial.resolution.set(width, height)
    const beams = new LineSegments2(beamGeometry, beamMaterial)
    beams.visible = false
    scene.add(beams)

    const queryMaterial = new THREE.SpriteMaterial({
      map: texture, color: 0x67e8f9, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })
    const queryStar = new THREE.Sprite(queryMaterial)
    queryStar.visible = false
    scene.add(queryStar)

    const selectionMaterial = new THREE.SpriteMaterial({
      map: texture, color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending,
    })
    const selection = new THREE.Sprite(selectionMaterial)
    selection.visible = false
    scene.add(selection)

    disposables.push(highlightGeometry, highlightMaterial, beamGeometry, beamMaterial, queryMaterial, selectionMaterial)

    const engine: Engine = {
      renderer, scene, camera, controls, points, nebulae, highlight, beams, beamMaterial, queryStar, selection,
      fly: null, pausedUntil: 0, disposables,
    }
    engineRef.current = engine

    // Hover + click
    const raycaster = new THREE.Raycaster()
    raycaster.params.Points = { threshold: 0.06 }
    const pointer = new THREE.Vector2()
    let downAt: { x: number; y: number } | null = null
    let hoverIndex: number | null = null

    const pick = (event: PointerEvent): number | null => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
      raycaster.setFromCamera(pointer, camera)
      const hit = raycaster.intersectObject(points)[0]
      return hit?.index ?? null
    }

    const onMove = (event: PointerEvent) => {
      const index = pick(event)
      const rect = renderer.domElement.getBoundingClientRect()
      hoverIndex = index
      renderer.domElement.style.cursor = index !== null ? 'pointer' : 'grab'
      setHovered(index !== null ? { index, x: event.clientX - rect.left, y: event.clientY - rect.top } : null)
    }
    const onDown = (event: PointerEvent) => {
      downAt = { x: event.clientX, y: event.clientY }
    }
    const onUp = (event: PointerEvent) => {
      if (!downAt) return
      const moved = Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y)
      downAt = null
      if (moved > 5) return
      const index = pick(event)
      if (index !== null) {
        setSelected(galaxy.points[index])
        flyTo(toWorld(galaxy.points[index]), 1.4)
      }
    }
    const onLeave = () => {
      hoverIndex = null
      setHovered(null)
    }

    renderer.domElement.addEventListener('pointermove', onMove)
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)
    renderer.domElement.addEventListener('pointerleave', onLeave)

    // Resize
    const observer = new ResizeObserver(() => {
      const w = mount.clientWidth
      const h = mount.clientHeight
      if (!w || !h) return
      renderer.setSize(w, h)
      beamMaterial.resolution.set(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    })
    observer.observe(mount)

    // Animation loop
    const clock = new THREE.Clock()
    const projected = new THREE.Vector3()
    const ease = (t: number) => 1 - Math.pow(1 - t, 3)
    let frame = 0

    const tick = () => {
      const t = clock.getElapsedTime()
      const now = performance.now()

      if (engine.fly) {
        const progress = Math.min((now - engine.fly.start) / 1400, 1)
        const k = ease(progress)
        controls.target.lerpVectors(engine.fly.fromT, engine.fly.toT, k)
        camera.position.lerpVectors(engine.fly.fromP, engine.fly.toP, k)
        if (progress >= 1) engine.fly = null
      }

      controls.autoRotate = hoverIndex === null && !probeActive.current && now > engine.pausedUntil
      controls.update()

      if (queryStar.visible) {
        queryStar.scale.setScalar(0.3 * (1 + 0.2 * Math.sin(t * 4)))
        beamMaterial.opacity = 0.55 + 0.3 * Math.sin(t * 3)
        highlightMaterial.size = 0.26 + 0.05 * Math.sin(t * 3 + 1)
      }
      if (selection.visible) selection.scale.setScalar(0.34 * (1 + 0.12 * Math.sin(t * 5)))
      nebulae.forEach((s, i) => {
        ;(s.material as THREE.SpriteMaterial).opacity = 0.17 + 0.05 * Math.sin(t * 0.8 + i)
      })

      renderer.render(scene, camera)

      // Topic labels follow their nebula on screen.
      const w = renderer.domElement.clientWidth
      const h = renderer.domElement.clientHeight
      galaxy.clusters.forEach((c, i) => {
        const el = labelRefs.current[i]
        if (!el) return
        projected.copy(toWorld(c)).project(camera)
        const visible = projected.z < 1 && Math.abs(projected.x) < 1.1 && Math.abs(projected.y) < 1.1
        el.style.opacity = visible ? '1' : '0'
        el.style.transform = `translate(-50%, -50%) translate(${(projected.x * 0.5 + 0.5) * w}px, ${(-projected.y * 0.5 + 0.5) * h}px)`
      })

      frame = requestAnimationFrame(tick)
    }
    tick()

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      renderer.domElement.removeEventListener('pointermove', onMove)
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      renderer.domElement.removeEventListener('pointerleave', onLeave)
      disposables.forEach((d) => d.dispose())
      renderer.dispose()
      renderer.domElement.remove()
      engineRef.current = null
    }
  }, [galaxy, flyTo])

  // ---------- colours ----------

  useEffect(() => {
    const engine = engineRef.current
    if (!engine || !galaxy) return
    const attribute = engine.points.geometry.getAttribute('color') as THREE.BufferAttribute
    const c = new THREE.Color()
    galaxy.points.forEach((p, i) => {
      const index = colorMode === 'topic' ? p.cluster : documentsById.get(p.document_id)?.color ?? 0
      c.set(color(index))
      attribute.setXYZ(i, c.r, c.g, c.b)
    })
    attribute.needsUpdate = true
    engine.nebulae.forEach((s) => (s.visible = colorMode === 'topic'))
  }, [colorMode, galaxy, documentsById])

  // ---------- probe visuals ----------

  useEffect(() => {
    const engine = engineRef.current
    if (!engine || !galaxy) return
    probeActive.current = probe !== null

    if (!probe) {
      engine.queryStar.visible = false
      engine.beams.visible = false
      engine.highlight.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3))
      return
    }

    const origin = toWorld(probe)
    engine.queryStar.position.copy(origin)
    engine.queryStar.visible = true

    const matches = probe.matches.map((m) => galaxy.points[indexById.get(m.id) ?? -1]).filter(Boolean)
    const linePositions = new Float32Array(matches.length * 6)
    const lineColors = new Float32Array(matches.length * 6)
    const highlightPositions = new Float32Array(matches.length * 3)
    const cyan = new THREE.Color('#67e8f9')
    const violet = new THREE.Color('#c4b5fd')

    matches.forEach((p, i) => {
      const target = toWorld(p)
      linePositions.set([origin.x, origin.y, origin.z, target.x, target.y, target.z], i * 6)
      lineColors.set([cyan.r, cyan.g, cyan.b, violet.r, violet.g, violet.b], i * 6)
      highlightPositions.set([target.x, target.y, target.z], i * 3)
    })

    engine.beams.geometry.setPositions(linePositions)
    engine.beams.geometry.setColors(lineColors)
    engine.beams.computeLineDistances()
    engine.beams.visible = matches.length > 0
    engine.highlight.geometry.setAttribute('position', new THREE.BufferAttribute(highlightPositions, 3))
    flyTo(origin, 2.4)
  }, [probe, galaxy, indexById, flyTo])

  // ---------- selection marker ----------

  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    if (selected) {
      engine.selection.position.copy(toWorld(selected))
      engine.selection.visible = true
    } else {
      engine.selection.visible = false
    }
  }, [selected])

  // ---------- actions ----------

  const runProbe = async (event?: FormEvent) => {
    event?.preventDefault()
    const text = query.trim()
    if (!text || probing) return
    setProbing(true)
    setError('')
    setSelected(null)
    try {
      setProbe(await probeGalaxy(workspaceId, text))
    } catch (err) {
      setError(getErrorMessage(err, 'Probe failed.'))
    } finally {
      setProbing(false)
    }
  }

  const clearProbe = () => {
    setProbe(null)
    setQuery('')
  }

  const resetView = () => {
    setSelected(null)
    setProbe(null)
    flyTo(new THREE.Vector3(0, 0, 0), 4.1)
  }

  const openLens = (p: GalaxyPoint) => {
    const doc = documentsById.get(p.document_id)
    if (!doc) return
    setLensTarget({ documentId: doc.document_id, filename: doc.filename, fileType: doc.file_type, chunkId: p.id, pageNumber: p.page })
  }

  const matches = useMemo(
    () =>
      probe && galaxy
        ? probe.matches
            .map((m) => ({ ...m, point: galaxy.points[indexById.get(m.id) ?? -1] }))
            .filter((m) => m.point)
        : [],
    [probe, galaxy, indexById]
  )

  const hoveredPoint = hovered && galaxy ? galaxy.points[hovered.index] : null
  const stats = galaxy?.stats
  const variance = stats?.variance ? Math.round(stats.variance.reduce((a, b) => a + b, 0) * 100) : null

  // ---------- render ----------

  if (loading) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4">
        <div className="animate-pulse-glow flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-violet-600 to-cyan-500">
          <Orbit size={30} className="animate-spin text-white [animation-duration:4s]" />
        </div>
        <p className="shimmer-text text-sm font-medium">Mapping your knowledge into 3-D space…</p>
      </div>
    )
  }

  if (!galaxy || galaxy.points.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center">
        {error ? (
          <p className="flex items-center gap-2 text-sm text-red-300"><AlertCircle size={16} /> {error}</p>
        ) : (
          <>
            <Orbit size={40} className="text-gray-600" />
            <p className="mt-4 text-lg font-semibold text-white">Your galaxy is empty</p>
            <p className="mt-1 text-sm text-gray-500">Upload documents and every passage will become a star.</p>
            <button type="button" onClick={onGoToDocuments} className="mt-5 flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-5 py-2.5 text-sm font-semibold text-white">
              <UploadCloud size={16} /> Upload documents
            </button>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-[radial-gradient(ellipse_at_center,rgb(76_29_149/0.25),transparent_70%)]">
      <div ref={mountRef} className="absolute inset-0" />

      {/* Topic labels */}
      <div className="pointer-events-none absolute inset-0">
        {galaxy.clusters.map((c, i) => (
          <div
            key={c.id}
            ref={(el) => {
              labelRefs.current[i] = el
            }}
            className={`absolute left-0 top-0 whitespace-nowrap rounded-full border px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-wider backdrop-blur-md transition-opacity duration-300 ${
              colorMode === 'topic' ? '' : 'hidden'
            }`}
            style={{ borderColor: `${color(c.id)}55`, color: color(c.id), background: 'rgb(5 6 11 / 0.55)' }}
          >
            {c.label}
          </div>
        ))}
      </div>

      {/* HUD */}
      <div className="pointer-events-none absolute left-5 top-5 max-w-sm">
        <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.25em] text-cyan-300">
          <Orbit size={13} /> Knowledge Galaxy
        </p>
        <h1 className="mt-1 text-2xl font-bold text-white">
          Your documents in <span className="text-gradient">meaning space</span>
        </h1>
        <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[10px] text-gray-300">
          <span className="glass rounded-full px-2.5 py-1">{stats?.points} passages</span>
          <span className="glass rounded-full px-2.5 py-1">{stats?.documents} documents</span>
          <span className="glass rounded-full px-2.5 py-1">{stats?.clusters} topics</span>
          <span className="glass rounded-full px-2.5 py-1">
            {stats?.dimensions}-D → 3-D{variance != null ? ` · ${variance}% variance` : ''}
          </span>
        </div>
      </div>

      {/* Probe */}
      <form
        onSubmit={(e) => void runProbe(e)}
        className="glass-strong absolute right-5 top-5 z-20 flex w-[min(420px,calc(100%-2.5rem))] items-center gap-2 rounded-2xl p-1.5 pl-4 shadow-2xl shadow-black/50"
      >
        <Radar size={17} className={`shrink-0 ${probing ? 'animate-spin text-cyan-300' : 'text-cyan-400'}`} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={500}
          placeholder="Ask the galaxy… watch your question find its stars"
          className="min-w-0 flex-1 bg-transparent py-2 text-sm text-white outline-none placeholder:text-gray-500"
        />
        {probe && (
          <button type="button" onClick={clearProbe} aria-label="Clear" className="rounded-lg p-2 text-gray-400 hover:bg-white/10 hover:text-white">
            <X size={15} />
          </button>
        )}
        <button
          type="submit"
          disabled={!query.trim() || probing}
          className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-cyan-900/40 transition hover:brightness-110 disabled:opacity-40"
        >
          {probing ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
          Probe
        </button>
      </form>

      {error && (
        <div className="absolute right-5 top-[76px] z-20 max-w-[420px] rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Hover tooltip */}
      {hoveredPoint && hovered && !selected && (
        <div
          className="glass-strong pointer-events-none absolute z-10 w-72 rounded-xl p-3 shadow-2xl"
          style={{ left: Math.min(hovered.x + 16, (mountRef.current?.clientWidth ?? 800) - 300), top: hovered.y + 16 }}
        >
          <p className="flex items-center gap-1.5 truncate text-xs font-semibold text-white">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color(colorMode === 'topic' ? hoveredPoint.cluster : documentsById.get(hoveredPoint.document_id)?.color ?? 0) }} />
            {documentsById.get(hoveredPoint.document_id)?.filename}
            {hoveredPoint.page != null && <span className="font-normal text-gray-500">· p.{hoveredPoint.page}</span>}
          </p>
          <p className="mt-1.5 line-clamp-3 text-[11px] leading-4 text-gray-400">{hoveredPoint.snippet}</p>
          <p className="mt-1.5 font-mono text-[10px] text-violet-300">{clusterLabel(hoveredPoint.cluster)} · click to inspect</p>
        </div>
      )}

      {/* Right panel: probe results or selected passage */}
      {(selected || probe) && (
        <aside className="animate-slide-in glass-strong absolute bottom-5 right-5 top-[84px] z-10 flex w-[420px] max-w-[calc(100%-2.5rem)] flex-col rounded-2xl shadow-2xl shadow-black/60">
          {selected ? (
            <>
              <div className="flex items-start gap-2 border-b border-white/[0.06] p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-violet-300">Passage</p>
                  <p className="mt-1 truncate text-sm font-semibold text-white">{documentsById.get(selected.document_id)?.filename}</p>
                  <p className="text-xs text-gray-500">
                    {selected.page != null ? `Page ${selected.page} · ` : ''}chunk {selected.chunk_index + 1}
                  </p>
                </div>
                <button type="button" onClick={() => setSelected(null)} aria-label="Close" className="rounded-lg p-1.5 text-gray-400 hover:bg-white/10 hover:text-white">
                  <X size={16} />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                <span className="inline-flex rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider" style={{ borderColor: `${color(selected.cluster)}55`, color: color(selected.cluster) }}>
                  {clusterLabel(selected.cluster)}
                </span>
                <p className="mt-3 text-sm leading-6 text-gray-300">{selected.snippet}…</p>
              </div>
              <div className="space-y-2 border-t border-white/[0.06] p-4">
                <button type="button" onClick={() => openLens(selected)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 py-2.5 text-sm font-semibold text-white hover:brightness-110">
                  <ScanSearch size={15} /> Open in Source Lens
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const doc = documentsById.get(selected.document_id)
                    if (doc) onAskDocument({ id: doc.document_id, filename: doc.filename })
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 py-2.5 text-sm text-gray-200 hover:bg-white/[0.06]"
                >
                  <MessageSquare size={15} /> Ask AI about this document
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-start gap-2 border-b border-white/[0.06] p-4">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-300">
                    <Radar size={12} /> Probe result
                  </p>
                  <p className="mt-1 text-sm font-semibold text-white">Nearest {matches.length} stars</p>
                  <p className="text-xs text-gray-500">Ranked by cosine similarity in 384-D space</p>
                </div>
                <button type="button" onClick={clearProbe} aria-label="Close" className="rounded-lg p-1.5 text-gray-400 hover:bg-white/10 hover:text-white">
                  <X size={16} />
                </button>
              </div>
              <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
                {matches.map((m, i) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(m.point)
                        flyTo(toWorld(m.point), 1.4)
                      }}
                      className="w-full rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-left transition hover:border-cyan-400/30 hover:bg-cyan-500/[0.05]"
                    >
                      <div className="flex items-center gap-2">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-cyan-500/20 font-mono text-[10px] text-cyan-200">{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate text-xs font-medium text-gray-200">{documentsById.get(m.point.document_id)?.filename}</span>
                        <span className="font-mono text-[10px] text-cyan-300">{m.similarity.toFixed(2)}</span>
                      </div>
                      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                        <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400" style={{ width: `${Math.max(0, Math.min(1, m.similarity)) * 100}%` }} />
                      </div>
                      <p className="mt-2 line-clamp-2 text-[11px] leading-4 text-gray-500">{m.point.snippet}</p>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      )}

      {/* Legend */}
      <div className="glass-strong absolute bottom-5 left-5 w-64 max-w-[calc(100%-2.5rem)] rounded-2xl p-3 shadow-2xl shadow-black/50 max-lg:hidden">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-white/[0.03] p-0.5">
          {(['topic', 'document'] as ColorMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setColorMode(mode)}
              className={`rounded-md py-1.5 text-xs font-medium capitalize transition ${colorMode === mode ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-gray-300'}`}
            >
              By {mode}
            </button>
          ))}
        </div>
        <ul className="mt-2 max-h-44 space-y-0.5 overflow-y-auto">
          {colorMode === 'topic'
            ? galaxy.clusters.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => flyTo(toWorld(c), 1.8)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-gray-300 hover:bg-white/[0.05]">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full shadow-[0_0_8px_currentColor]" style={{ background: color(c.id), color: color(c.id) }} />
                    <span className="min-w-0 flex-1 truncate">{c.label}</span>
                    <span className="font-mono text-[10px] text-gray-500">{c.size}</span>
                  </button>
                </li>
              ))
            : galaxy.documents.map((d) => (
                <li key={d.document_id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-gray-300">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full shadow-[0_0_8px_currentColor]" style={{ background: color(d.color), color: color(d.color) }} />
                  <FileText size={11} className="shrink-0 text-gray-500" />
                  <span className="min-w-0 flex-1 truncate">{d.filename}</span>
                  <span className="font-mono text-[10px] text-gray-500">{d.points}</span>
                </li>
              ))}
        </ul>
      </div>

      {/* Controls hint */}
      <div hidden={!!(selected || probe)} className="pointer-events-auto absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-3 max-lg:hidden">
        <p className="font-mono text-[10px] text-gray-500">drag to orbit · scroll to zoom · click a star</p>
        <button type="button" onClick={resetView} className="glass flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] text-gray-300 hover:bg-white/[0.07]">
          <RotateCcw size={12} /> Reset view
        </button>
      </div>

      <SourceLens target={lensTarget} onClose={() => setLensTarget(null)} />
    </div>
  )
}
