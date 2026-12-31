import { Line, Outlines } from '@react-three/drei'
import { useMemo, type ReactNode } from 'react'
import * as THREE from 'three'
import { seeded } from '../../shared/town'

export const INK = '#221c3f'
export const C = {
  sand: '#efb866', sandDeep: '#dd9445', plaster: '#fff1d6', clay: '#e27a4a', madder: '#c8324a',
  cobalt: '#2a5bd0', teal: '#1f9a94', saffron: '#ffc93c', leaf: '#3f8f4f', dark: '#2f2752', wood: '#a35f34',
}
type V3 = [number, number, number]

/** Flat colour with pen hatching wherever the light does not reach, cast shadows included. */
const materials = new Map<string, THREE.Material>()
export function ink(color: string, doubleSided = false) {
  const key = color + doubleSided
  const known = materials.get(key)
  if (known) return known
  const m = new THREE.MeshLambertMaterial({ color, side: doubleSided ? THREE.DoubleSide : THREE.FrontSide })
  m.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vInkPos;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 inkPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          inkPos = instanceMatrix * inkPos;
        #endif
        vInkPos = (modelMatrix * inkPos).xyz;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vInkPos;')
      .replace('#include <opaque_fragment>', `
        vec3 base = diffuseColor.rgb;
        float lit = dot(outgoingLight, vec3(0.333)) / max(dot(base, vec3(0.333)), 0.001);
        float shade = 1.0 - smoothstep(0.62, 0.78, lit);
        float wobble = sin(vInkPos.x * 1.9 + vInkPos.z * 1.3) * 0.12 + sin(vInkPos.y * 2.7) * 0.06;
        float s = (vInkPos.x + vInkPos.y * 1.15 - vInkPos.z * 0.55 + wobble) * 4.6;
        float d = abs(fract(s) - 0.5);
        float aa = fwidth(s);
        float stroke = (1.0 - smoothstep(0.09 - aa, 0.09 + aa, d)) * (1.0 - smoothstep(0.35, 0.8, aa));
        vec3 shadowTone = base * vec3(0.76, 0.70, 0.84);
        outgoingLight = mix(base, shadowTone, shade);
        outgoingLight = mix(outgoingLight, vec3(0.018, 0.012, 0.05), stroke * shade * 0.55);
        #include <opaque_fragment>`)
  }
  materials.set(key, m)
  return m
}

/** Edges drawn twice, slightly off and overshooting, the way a pen goes round a box. */
function penStrokes(geometry: THREE.BufferGeometry, seed: string, slack: number) {
  const random = seeded(seed)
  const off = () => (random() - 0.5) * slack
  const p = new THREE.EdgesGeometry(geometry, 28).attributes.position
  const points: V3[] = []
  const [a, b] = [new THREE.Vector3(), new THREE.Vector3()]
  for (let i = 0; i < p.count; i += 2) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1)
    const over = Math.min(0.05, a.distanceTo(b) * 0.04)
    const dir = b.clone().sub(a).normalize().multiplyScalar(over)
    for (let pass = 0; pass < 2; pass++) {
      const from: V3 = [a.x - dir.x + off(), a.y - dir.y + off(), a.z - dir.z + off()]
      const mid: V3 = [(a.x + b.x) / 2 + off(), (a.y + b.y) / 2 + off(), (a.z + b.z) / 2 + off()]
      const to: V3 = [b.x + dir.x + off(), b.y + dir.y + off(), b.z + dir.z + off()]
      points.push(from, mid, mid, to)
    }
  }
  return points
}

interface PartProps {
  at?: V3; turn?: V3; color: string; children?: ReactNode; shadow?: boolean
}
interface ShapeProps extends PartProps { geometry: THREE.BufferGeometry; round?: boolean; seed: string }
function Shape({ geometry, at = [0, 0, 0], turn = [0, 0, 0], color, round, seed, shadow = true, children }: ShapeProps) {
  const strokes = useMemo(() => penStrokes(geometry, seed, 0.035), [geometry, seed])
  return (
    <group position={at} rotation={turn}>
      <mesh geometry={geometry} material={ink(color)} castShadow={shadow} receiveShadow>
        {round && <Outlines thickness={0.035} color={INK} />}
      </mesh>
      {strokes.length > 0 && <Line points={strokes} segments color={INK} lineWidth={1.3} raycast={() => null} />}
      {children}
    </group>
  )
}

export function Box({ size, ...p }: PartProps & { size: V3 }) {
  const [w, h, d] = size
  const geometry = useMemo(() => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), [w, h, d])
  return <Shape geometry={geometry} seed={`b${w}${h}${d}${p.at}`} {...p} />
}
/** Tapered cylinder standing on its base. Few sides read as faceted, many as round. */
export function Drum({ r, top = r, h, sides = 20, ...p }: PartProps & { r: number; top?: number; h: number; sides?: number }) {
  const geometry = useMemo(() => new THREE.CylinderGeometry(top, r, h, sides).translate(0, h / 2, 0), [r, top, h, sides])
  return <Shape geometry={geometry} round={sides > 12} seed={`d${r}${h}${p.at}`} {...p} />
}
export function Dome({ r, squash = 1, ...p }: PartProps & { r: number; squash?: number }) {
  const geometry = useMemo(() => new THREE.SphereGeometry(r, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, squash, 1), [r, squash])
  return <Shape geometry={geometry} round seed={`o${r}${p.at}`} {...p} />
}

/** An arch-topped opening, as a thin dark slab. */
export function Arch({ w, h, color = C.dark, depth = 0.12, ...p }: Omit<PartProps, 'color'> & { w: number; h: number; color?: string; depth?: number }) {
  const geometry = useMemo(() => {
    const s = new THREE.Shape()
    s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h - w / 2)
    s.absarc(0, h - w / 2, w / 2, Math.PI, 0, true)
    s.lineTo(w / 2, 0); s.closePath()
    return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 })
  }, [w, h, depth])
  return <Shape geometry={geometry} seed={`a${w}${h}${p.at}`} color={color} shadow={false} {...p} />
}

/** Striped cloth stretched from a wall to two poles. */
export function Awning({ w, d, drop = 0.6, colors, at = [0, 0, 0] }: { w: number; d: number; drop?: number; colors: [string, string]; at?: V3 }) {
  const n = Math.max(3, Math.round(w / 0.55))
  const strips = useMemo(() => Array.from({ length: n }, (_, i) => {
    const [x0, x1] = [-w / 2 + (w * i) / n, -w / 2 + (w * (i + 1)) / n]
    const g = new THREE.BufferGeometry()
    const sag = -drop * 0.72
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      x0, 0, 0, x1, 0, 0, x0, sag, d / 2, x1, sag, d / 2, x0, -drop, d, x1, -drop, d,
      x0, -drop - 0.24, d + 0.03, x1, -drop - 0.24, d + 0.03,
    ], 3))
    g.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5, 4, 6, 5, 5, 6, 7])
    g.computeVertexNormals()
    return g
  }), [w, d, drop, n])
  return (
    <group position={at}>
      {strips.map((g, i) => <mesh key={i} geometry={g} material={ink(colors[i % 2], true)} castShadow />)}
      <Line points={[[-w / 2, -drop, d], [w / 2, -drop, d]]} color={INK} lineWidth={1.6} raycast={() => null} />
      <Line points={[[-w / 2, 0, 0], [-w / 2, -drop * 0.72, d / 2], [-w / 2, -drop, d], [-w / 2, -drop - 0.24, d]]} color={INK} lineWidth={1.6} raycast={() => null} />
      <Line points={[[w / 2, 0, 0], [w / 2, -drop * 0.72, d / 2], [w / 2, -drop, d], [w / 2, -drop - 0.24, d]]} color={INK} lineWidth={1.6} raycast={() => null} />
      {[-1, 1].map(s => <Drum key={s} r={0.06} h={at[1] - drop} sides={6} color={C.wood} at={[s * (w / 2 - 0.08), -at[1], d - 0.06]} />)}
    </group>
  )
}
