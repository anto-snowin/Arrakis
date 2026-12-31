import { Html, Line, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { OrbitControls as Controls } from 'three-stdlib'
import { AGENTS, seeded } from '../../shared/town'
import { PLACE_IDS, PLACES, type PlaceId } from '../places'
import { useTown } from '../store'
import { Agent } from './agents'
import { BUILDINGS } from './buildings'
import { Box, C, Dome, Drum, INK, ink } from './sketch'

/** Buildings on the ring turn to face the square. */
const facing = ([x, z]: [number, number]) => (Math.hypot(x, z) < 1 ? 0 : Math.atan2(-x, -z + 7))

function Place({ id }: { id: PlaceId }) {
  const { at, name, label } = PLACES[id]
  const lit = useTown(s => s.lit === id)
  const chosen = useTown(s => s.panel?.kind === 'place' && s.panel.id === id)
  const set = useTown(s => s.set)
  const Building = BUILDINGS[id]
  const open = () => set({ panel: { kind: 'place', id } })
  return (
    <group position={[at[0], 0, at[1]]}>
      <group rotation={[0, id === 'steps' ? 0 : facing(at), 0]}
        onClick={e => { e.stopPropagation(); open() }}
        onPointerOver={e => { e.stopPropagation(); document.body.style.cursor = 'pointer' }}
        onPointerOut={() => { document.body.style.cursor = '' }}>
        <Building />
      </group>
      <Html position={[0, label, 0]} center zIndexRange={[15, 5]} style={{ pointerEvents: 'none' }}>
        <button className="sign" data-lit={lit || undefined} data-on={chosen || undefined} onClick={open}>{name}</button>
      </Html>
    </group>
  )
}

function Palm({ at, h = 3.2, lean = 0.12 }: { at: [number, number]; h?: number; lean?: number }) {
  const leaf = useMemo(() => {
    const s = new THREE.Shape()
    s.moveTo(0, 0); s.quadraticCurveTo(0.8, 0.42, 1.75, 0); s.quadraticCurveTo(0.8, -0.42, 0, 0)
    const g = new THREE.ShapeGeometry(s, 8).rotateX(-Math.PI / 2)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) p.setY(i, 0.35 * p.getX(i) - 0.42 * p.getX(i) ** 2 - Math.abs(p.getZ(i)) * 0.5)
    g.computeVertexNormals()
    return g
  }, [])
  return (
    <group position={[at[0], 0, at[1]]} rotation={[0, at[0], lean]}>
      {[0, 1, 2, 3].map(i => <Drum key={i} r={0.2 - i * 0.025} top={0.24 - i * 0.025} h={h / 4} sides={8} color={C.wood} at={[0, (h / 4) * i, 0]} />)}
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} geometry={leaf} material={ink(i % 2 ? C.leaf : '#2f7a45', true)} position={[0, h, 0]} rotation={[0, (i * Math.PI) / 4, 0]} castShadow />
      ))}
    </group>
  )
}

/** Rolling sand behind the town, each crest drawn with one pen line. */
function Dunes() {
  const ridges = useMemo(() => Array.from({ length: 5 }, (_, layer) => {
    const random = seeded(`dune${layer}`)
    const [a, b, c] = [random() * 6, random() * 6, random() * 6]
    const radius = 34 + layer * 13
    const height = (t: number) => 1.2 + layer * 0.75 + Math.sin(t * 5 + a) * (0.9 + layer * 0.3) + Math.sin(t * 11 + b) * 0.45 + Math.max(0, Math.sin(t * 3 + c)) * 1.5
    const n = 160
    const crest: [number, number, number][] = []
    const position: number[] = [], index: number[] = []
    for (let i = 0; i <= n; i++) {
      const t = Math.PI * (0.85 + (1.3 * i) / n) // centred on the back of the town
      const [x, z, y] = [Math.cos(t) * radius, Math.sin(t) * radius, Math.max(0.3, height(t))]
      crest.push([x, y, z])
      position.push(x, y, z, x * 0.8, -0.5, z * 0.8)
      if (i < n) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    g.setIndex(index)
    return { g, crest, color: ['#eaa853', '#f0b767', '#f4c57f', '#f6d29b', '#f5dcb5'][layer] }
  }), [])
  return <>{ridges.map((r, i) => (
    <group key={i}>
      <mesh geometry={r.g}><meshBasicMaterial color={r.color} side={THREE.DoubleSide} /></mesh>
      <Line points={r.crest} color={INK} lineWidth={1.5 - i * 0.2} transparent opacity={0.9 - i * 0.16} />
    </group>
  ))}</>
}

function Ground() {
  const marks = useMemo(() => {
    const random = seeded('ground')
    const points: [number, number, number][] = []
    for (let i = 0; i < 230; i++) {
      const [angle, r] = [random() * Math.PI * 2, 5 + random() * 24]
      const [x, z, w] = [Math.cos(angle) * r, Math.sin(angle) * r, 0.2 + random() * 0.7]
      points.push([x - w, 0.02, z], [x, 0.02, z - 0.07], [x, 0.02, z - 0.07], [x + w, 0.02, z + 0.02])
    }
    return points
  }, [])
  const stones = useMemo(() => {
    const random = seeded('stones')
    return Array.from({ length: 26 }, (_, i) => {
      const angle = (i / 26) * Math.PI * 2
      return { x: Math.cos(angle) * (8.3 + random() * 0.3), z: Math.sin(angle) * (8.3 + random() * 0.3), w: 1.1 + random() * 0.6, a: -angle + Math.PI / 2 }
    })
  }, [])
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={ink(C.sand)}><circleGeometry args={[95, 64]} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} receiveShadow material={ink('#f8d391')}><circleGeometry args={[8.2, 48]} /></mesh>
      {stones.map((s, i) => <Box key={i} size={[s.w, 0.1, 0.42]} color={i % 3 ? C.plaster : C.sandDeep} at={[s.x, 0, s.z]} turn={[0, s.a, 0]} shadow={false} />)}
      <Line points={marks} segments color={INK} lineWidth={1.1} transparent opacity={0.4} raycast={() => null} />
    </group>
  )
}

function Clutter() {
  return (
    <group>
      <Palm at={[-10.6, -8.2]} h={4} /><Palm at={[-3.7, -15.4]} h={4.6} lean={-0.1} /><Palm at={[11.6, -8.8]} h={3.6} lean={-0.14} />
      <Palm at={[4, -15.6]} h={4.2} /><Palm at={[15.6, -1.2]} h={3.4} /><Palm at={[-15.6, 0.6]} h={4.1} lean={-0.12} />
      <Palm at={[-11.4, 9.6]} h={3} />
      {([[-9.8, 2.2, C.clay], [-13.4, 6.4, C.teal], [10.9, 4.6, C.clay], [-3.9, -8.8, C.madder], [9.9, -8.4, C.cobalt]] as const).map(([x, z, color], i) => (
        <group key={i} position={[x, 0, z]}>
          <Drum r={0.26} top={0.42} h={0.5} color={color} /><Drum r={0.42} top={0.2} h={0.34} color={color} at={[0, 0.5, 0]} />
        </group>
      ))}
      {/* houses that are only houses */}
      <Box size={[3, 2.2, 2.6]} color={C.plaster} at={[-14.4, 0, -11.4]} turn={[0, 0.5, 0]} /><Dome r={1.1} color={C.clay} at={[-14.4, 2.2, -11.4]} />
      <Box size={[2.8, 3.1, 2.8]} color={C.clay} at={[14.6, 0, -11.2]} turn={[0, -0.4, 0]} /><Box size={[1.5, 1.2, 1.5]} color={C.plaster} at={[14.6, 3.1, -11.2]} turn={[0, -0.4, 0]} />
      <Box size={[2.6, 1.8, 2.4]} color={C.plaster} at={[-9.4, 0, -17]} /><Dome r={1} color={C.teal} at={[-9.4, 1.8, -17]} />
      <Box size={[3, 2.5, 2.4]} color={C.plaster} at={[9.4, 0, -17.4]} />
      <Drum r={0.9} top={0.6} h={6.4} sides={4} color={C.sandDeep} at={[-21.5, 0, -9]} turn={[0, 0.8, 0]} />
      <Drum r={0.9} top={0.6} h={5.4} sides={4} color={C.plaster} at={[18.6, 0, -17.6]} turn={[0, 0.8, 0]} />
    </group>
  )
}

const REST = new THREE.Vector3(0, 2.4, -2)
/** Pixels of the window covered by cards, so the town is centred in what is left. */
function covered(width: number, height: number, panelOpen: boolean) {
  if (width <= 700) return { x: 0, y: height * 0.17 }
  if (width <= 1000) return { x: -170, y: 0 }
  return { x: panelOpen ? 27 : -184, y: 0 }
}

function Camera() {
  const controls = useRef<Controls>(null)
  const panel = useTown(s => s.panel)
  const { camera, size } = useThree()
  const aim = useMemo(() => new THREE.Vector3(), [])
  const shift = useRef<{ x: number; y: number } | null>(null)
  const free = (size.width > 700 ? size.width - 368 : size.width) / (size.width > 700 ? size.height : size.height * 0.55)
  const far = Math.round(Math.min(1.7, Math.max(0.94, 1.36 / free)) * 20) / 20

  useEffect(() => {
    camera.position.set(0, 2.4 + 11.5 * far, -2 + 35 * far)
    controls.current?.target.copy(REST)
    controls.current?.update()
  }, [camera, far])
  useFrame((_, frame) => {
    if (!controls.current) return
    if (panel?.kind === 'place') aim.set(PLACES[panel.id].at[0] * 0.35, REST.y, REST.z + PLACES[panel.id].at[1] * 0.2)
    else aim.copy(REST)
    const before = controls.current.target.clone()
    controls.current.target.lerp(aim, Math.min(1, frame * 3))
    camera.position.add(controls.current.target.clone().sub(before))
    controls.current.update()

    const goal = covered(size.width, size.height, panel !== null)
    const at = shift.current ??= { ...goal }
    at.x += (goal.x - at.x) * Math.min(1, frame * 5)
    at.y += (goal.y - at.y) * Math.min(1, frame * 5)
    ;(camera as THREE.PerspectiveCamera).setViewOffset(size.width, size.height, at.x, at.y, size.width, size.height)
  })
  return (
    <OrbitControls ref={controls} enablePan={false} minDistance={16} maxDistance={70}
      minPolarAngle={0.55} maxPolarAngle={1.42} minAzimuthAngle={-1.1} maxAzimuthAngle={1.1} />
  )
}

export default function Town() {
  return (
    <Canvas shadows="percentage" dpr={[1, 2]} flat camera={{ fov: 36, near: 1, far: 260 }} gl={{ antialias: true }}>
      <fog attach="fog" args={['#f3dcb4', 62, 190]} />
      <ambientLight intensity={1.35} />
      <directionalLight position={[-13, 21, 13]} intensity={2.6} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0006} shadow-normalBias={0.04}>
        <orthographicCamera attach="shadow-camera" args={[-24, 24, 24, -24, 1, 70]} />
      </directionalLight>
      <mesh position={[16, 13.5, -110]}><circleGeometry args={[5.5, 40]} /><meshBasicMaterial color="#fff6d8" fog={false} /></mesh>
      <Dunes /><Ground /><Clutter />
      {PLACE_IDS.map(id => <Place key={id} id={id} />)}
      {AGENTS.map(id => <Agent key={id} id={id} />)}
      <Camera />
    </Canvas>
  )
}
