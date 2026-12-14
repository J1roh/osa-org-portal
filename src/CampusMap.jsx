import { useEffect, useRef } from 'react'
import 'maplibre-gl/dist/maplibre-gl.css'
import gsap from 'gsap'

// 3D buildings of USTP CDO (OpenFreeMap, no API key), recolored to the OSA navy.
export const USTP = [124.6563, 8.4855]
const NAVY = '#1A1851', BLOCK = '#24235f', LINE = '#2f2d78'

function recolor(map) {
  for (const l of map.getStyle().layers) {
    const id = l.id
    if (l.type === 'symbol' || l.type === 'raster') map.setLayoutProperty(id, 'visibility', 'none')
    else if (l.type === 'background') map.setPaintProperty(id, 'background-color', NAVY)
    else if (l.paint?.['fill-pattern']) map.setLayoutProperty(id, 'visibility', 'none')
    else if (l.type === 'fill') { map.setPaintProperty(id, 'fill-color', id.startsWith('water') ? '#14133f' : NAVY); map.setPaintProperty(id, 'fill-outline-color', NAVY) }
    else if (l.type === 'line') { map.setPaintProperty(id, 'line-color', LINE); if (l.paint?.['line-dasharray']) map.setLayoutProperty(id, 'visibility', 'none') }
    else if (l.type === 'fill-extrusion') {
      map.setPaintProperty(id, 'fill-extrusion-color', BLOCK)
      map.setPaintProperty(id, 'fill-extrusion-opacity', 0.95)
    }
  }
}


// One config for every CampusMap (landing hero and sign-in), so both run at the same speed and frame rate.
export const MAP_CONFIG = {
  fps: 24, // viewport render rate (map, vehicles, camera). Low on purpose: sells the miniature / tilt-shift look
  carSpeed: 8, // cruising speed, metres per second (time-based, so the same at any frame rate)
  camEase: 180, // ms for the camera to catch up with the mouse
}

const M = 1 / 111320 // one metre in degrees (close enough this near the equator)
const GAP = 4 // metres of clear road a vehicle keeps in front of it
const LANE = 1.8 // metres right of the road centre line, so opposite directions never share space

// Vehicles loop along road lines in view. They keep their distance: each one slows for anything in its lane ahead
// and stops 1 m short of it. A vehicle stuck for 5 s (a rare face-off at a junction) respawns on a free spot.
function makeCars(map) {
  const seen = new Set()
  const lines = map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' })
    .filter((f) => ['primary', 'secondary', 'tertiary', 'minor', 'trunk'].includes(f.properties.class))
    .flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []))
    .filter((l) => { const k = JSON.stringify([l[0], l.at(-1)]); return l.length > 1 && !seen.has(k) && seen.add(k) }) // tiles repeat the same road
  const cars = []
  for (let i = 0; i < Math.min(60, lines.length * 2); i++) {
    const line = i % 2 ? [...lines[i % lines.length]].reverse() : lines[i % lines.length]
    const seg = line.slice(1).map((p, j) => Math.hypot(p[0] - line[j][0], p[1] - line[j][1]))
    const len = seg.reduce((x, y) => x + y, 0)
    const bus = i % 5 === 0
    const c = { line, seg, len, t: 0, v: MAP_CONFIG.carSpeed, stuck: 0, bus, L: bus ? 6.5 : 3, W: bus ? 1.6 : 1.3, c: i % 3 ? '#FCB316' : '#0d0c2e' }
    if (len > 0 && respawn(c, cars)) cars.push(c)
  }
  return cars
}

// Centre (metres), heading and size of a vehicle at its current t, shifted into the right-hand lane.
// Over the first TURN metres of a segment the heading blends in from the previous one, so at a corner
// the vehicle turns smoothly instead of its lane offset jumping sideways into a neighbour.
const TURN = 4 * M
function place(c, t = c.t) {
  let d = t * c.len, j = 0
  while (j < c.seg.length - 1 && d > c.seg[j]) d -= c.seg[j++]
  const [a, b] = [c.line[j], c.line[j + 1]], n = c.seg[j] || 1, k = d / n
  let ux = (b[0] - a[0]) / n, uy = (b[1] - a[1]) / n
  if (j > 0 && d < TURN) {
    const w = d / TURN, pa = c.line[j - 1], pn = c.seg[j - 1] || 1
    const vx = ux * w + ((a[0] - pa[0]) / pn) * (1 - w), vy = uy * w + ((a[1] - pa[1]) / pn) * (1 - w), h = Math.hypot(vx, vy) || 1
    ux = vx / h; uy = vy / h
  }
  return { x: (a[0] + (b[0] - a[0]) * k) / M + uy * LANE, y: (a[1] + (b[1] - a[1]) * k) / M - ux * LANE, ux, uy, L: c.L, W: c.W }
}

// Do two vehicle rectangles overlap? (separating axis test)
export function hits(p, q) {
  const dx = q.x - p.x, dy = q.y - p.y
  return [[p.ux, p.uy], [-p.uy, p.ux], [q.ux, q.uy], [-q.uy, q.ux]].every(([ax, ay]) => {
    const r = (s) => s.L * Math.abs(s.ux * ax + s.uy * ay) + s.W * Math.abs(-s.uy * ax + s.ux * ay)
    return Math.abs(dx * ax + dy * ay) < r(p) + r(q)
  })
}

// Is spot t on c's road clear of every other vehicle, with GAP of room?
const room = (p) => ({ ...p, L: p.L + GAP / 2, W: p.W + 0.3 })
const free = (c, t, others) => { const p = room(place(c, t)); return others.every((o) => o === c || !hits(p, room(place(o)))) }

// Put a vehicle at a random free spot on its road. False if none found.
function respawn(c, others) {
  for (let n = 0; n < 20; n++) { const t = Math.random(); if (free(c, t, others)) { c.t = t; c.stuck = 0; return true } }
  return false
}

export function stepCars(cars, dt) {
  const P = cars.map((c) => place(c))
  cars.forEach((c, i) => {
    const p = P[i]
    let room = Infinity // metres of free road ahead in this vehicle's lane
    P.forEach((q, j) => {
      if (j === i) return
      const dx = q.x - p.x, dy = q.y - p.y
      const ahead = dx * p.ux + dy * p.uy, side = Math.abs(-dx * p.uy + dy * p.ux)
      // q's half size measured along this vehicle's heading and across it (q may be turned, e.g. crossing a junction)
      const along = q.L * Math.abs(q.ux * p.ux + q.uy * p.uy) + q.W * Math.abs(q.uy * p.ux - q.ux * p.uy)
      const across = q.L * Math.abs(q.uy * p.ux - q.ux * p.uy) + q.W * Math.abs(q.ux * p.ux + q.uy * p.uy)
      if (side > p.W + across + 0.4 || ahead < -0.5 || (ahead <= 0.5 && j > i)) return // beside or behind; side by side: lower index goes first
      room = Math.min(room, ahead - p.L - along)
    })
    const want = MAP_CONFIG.carSpeed * Math.min(1, Math.max(0, (room - 1) / GAP)) // full speed with GAP clear, stop 1 m short
    c.v = Math.min(want, c.v + (MAP_CONFIG.carSpeed - c.v) * Math.min(1, dt * 2)) // ease back up, brake at once
    c.stuck = c.v < 0.05 ? c.stuck + dt : 0
    if (c.stuck > 5) return respawn(c, cars)
    const t = c.t + (c.v * dt * M) / c.len
    if (t < 1) c.t = t
    else if (free(c, 0, cars)) c.t = 0 // end of the road: loop to its start only if that spot is free
    else c.v = 0 // else wait there (and respawn if stuck)
  })
}

// Each vehicle is a rotated rectangle (car 6x2.6 m, bus 13x3.2 m) that MapLibre extrudes into a box.
// A second, slightly offset copy on the ground acts as its shadow.
function carsGeo(cars, shadow) {
  return {
    type: 'FeatureCollection',
    features: cars.map((c) => {
      const p = place(c), x = p.x + (shadow ? 1.2 : 0), y = p.y - (shadow ? 1.2 : 0)
      const pt = (s, t) => [(x + p.ux * p.L * s - p.uy * p.W * t) * M, (y + p.uy * p.L * s + p.ux * p.W * t) * M]
      return { type: 'Feature', properties: { c: c.c, h: c.bus ? 4 : 2.4 }, geometry: { type: 'Polygon', coordinates: [[pt(1, 1), pt(1, -1), pt(-1, -1), pt(-1, 1), pt(1, 1)]] } }
    }),
  }
}

// Tilt-shift: blur grows toward the top and bottom edges, the middle band stays sharp.
// Landing hero and sign-in both get it from here, so the look matches.
function EdgeBlur({ side, blurs, className }) {
  const mask = (i) => `linear-gradient(${side === 'top' ? 'to top' : 'to bottom'}, transparent ${i * 22}%, black ${i * 22 + 30}%)`
  return (
    <div className={`pointer-events-none absolute inset-x-0 ${side === 'top' ? 'top-0' : 'bottom-0'} ${className}`}>
      {blurs.map((px, i) => <div key={px} className="absolute inset-0" style={{ backdropFilter: `blur(${px}px)`, WebkitBackdropFilter: `blur(${px}px)`, maskImage: mask(i), WebkitMaskImage: mask(i) }} />)}
    </div>
  )
}

// Map credits (OpenFreeMap / OpenStreetMap) start folded into the small "i" button; the license needs them reachable, so never remove them
export const foldCredits = (map) => map.once('load', () => map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))

export default function CampusMap({ className, pin = true }) {
  const box = useRef(null)
  useEffect(() => {
    let map, frame, onMove, gone = false
    import('maplibre-gl').then((m) => {
      const maplibre = m.default ?? m
      maplibre.setWorkerUrl('/maplibre-gl-worker.mjs') // copied to public/ by postinstall; Vite's dev server breaks it otherwise
      if (gone) return
      // The map's box is hidden on small screens (sign-in side panel): a 0×0 map throws on every frame, so skip it
      if (!box.current?.clientWidth) return
      map = new maplibre.Map({
        container: box.current, style: 'https://tiles.openfreemap.org/styles/liberty',
        center: USTP, zoom: 17.3, pitch: 55, bearing: -20, maxPitch: 75, interactive: false,
        attributionControl: { compact: true },
      })
      foldCredits(map)
      map.on('style.load', () => recolor(map))
      if (pin) {
        const el = document.createElement('div')
        el.innerHTML = '<div style="background:#F7F6F2;color:#1A1851;padding:8px 12px;border-radius:6px;font:600 13px Inter,sans-serif;white-space:nowrap"><div style="font:11px JetBrains Mono,monospace;color:#6b6a85">8.4855° N, 124.6563° E</div>USTP Cagayan de Oro</div><svg width="28" height="36" viewBox="0 0 28 36" style="display:block;margin:6px auto 0"><path d="M14 35C14 35 27 21 27 13A13 13 0 0 0 1 13C1 21 14 35 14 35Z" fill="#FCB316"/><circle cx="14" cy="13" r="5" fill="#1A1851"/></svg>'
        new maplibre.Marker({ element: el, anchor: 'bottom', subpixelPositioning: true }) // no pixel snapping, so it doesn't jitter while the camera moves
        .setLngLat(USTP).addTo(map)
      }
      // Camera follows the mouse a little (no auto orbit), and small cars drive the roads.
      const motionOk = !matchMedia('(prefers-reduced-motion: reduce)').matches
      // mouse x turns the camera, mouse y tilts it up and down; the camera lerps toward that aim
      // MapLibre caps pitch at 60 by default; maxPitch 75 above gives room both ways around 55.
      // Mouse y is measured against the map box itself (not the window), so scroll and hero height don't skew it.
      const aim = { bearing: -20, pitch: 55 }, cam = { ...aim }
      onMove = (e) => {
        const r = box.current.getBoundingClientRect()
        const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
        aim.bearing = -20 + (e.clientX / innerWidth - 0.5) * 10
        aim.pitch = 55 - (y - 0.5) * 10 // top of hero tilts toward the horizon, bottom looks down
      }
      let last = performance.now()
      if (motionOk) addEventListener('mousemove', onMove)
      let cars = []
      map.once('idle', () => {
        cars = makeCars(map)
        if (import.meta.env.DEV) (window.__campusCars ??= []).push(() => cars.map((c) => place(c))) // dev only: lets a check count overlaps
        map.addSource('cars', { type: 'geojson', data: carsGeo(cars) })
        map.addSource('car-shadows', { type: 'geojson', data: carsGeo(cars, true) })
        map.addLayer({ id: 'car-shadows', type: 'fill', source: 'car-shadows', paint: { 'fill-color': '#0a0926', 'fill-opacity': 0.55 } })
        map.addLayer({ id: 'cars', type: 'fill-extrusion', source: 'cars', paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 1 } })
        if (motionOk) frame = requestAnimationFrame(tick)
      })
      // 0 at page top, 1 once the hero has scrolled out; drives the zoom-out
      const scrollOut = () => { const r = box.current.getBoundingClientRect(); return Math.min(Math.max(-r.top / r.height, 0), 1) }
      const tick = (now) => {
        frame = requestAnimationFrame(tick)
        if (now - last < 1000 / MAP_CONFIG.fps - 2) return // viewport renders at MAP_CONFIG.fps; the page UI keeps the browser's rate
        const dt = Math.min(now - last, 100) // ms; capped so a hidden tab doesn't jump on return
        const k = 1 - Math.exp(-dt / MAP_CONFIG.camEase) // same smoothness at any frame rate
        last = now
        cam.bearing += (aim.bearing - cam.bearing) * k
        cam.pitch += (aim.pitch - cam.pitch) * k
        const zoom = 17.3 - scrollOut() * 2
        // slow up-and-down drift on top of the mouse
        map.jumpTo({ bearing: cam.bearing, pitch: cam.pitch + Math.sin(now / 1600) * 1.5, zoom: zoom + Math.sin(now / 2300) * 0.06 })
        stepCars(cars, dt / 1000)
        map.getSource('cars')?.setData(carsGeo(cars))
        map.getSource('car-shadows')?.setData(carsGeo(cars, true))
      }
    })
    return () => { gone = true; cancelAnimationFrame(frame); removeEventListener('mousemove', onMove); map?.remove() }
  }, [pin])
  return (
    <div className={className} aria-hidden>
      <div ref={box} className="size-full" />
      <EdgeBlur side="top" blurs={[1, 2, 4]} className="h-[25%]" />
      <EdgeBlur side="bottom" blurs={[2, 4, 8, 16]} className="h-[45%]" />
    </div>
  )
}

// Quinn line grid over the map: thin gold lines with rounded corners that draw in once.
// Shared by every page with the campus map (landing hero, sign in, 404).
const LINES = ['M200 84 V150 a40 40 0 0 0 40 40 H380 a40 40 0 0 1 40 40 V730',
  'M640 -10 V60 a40 40 0 0 0 40 40 H900 a40 40 0 0 1 40 40 V330 a40 40 0 0 0 40 40 H1450',
  'M-10 430 H230 a40 40 0 0 1 40 40 V730',
  'M1180 730 V560 a40 40 0 0 1 40 -40 H1450',
  'M1450 455 H1080 a40 40 0 0 0 -40 40 V730']
// edge: start the first line at the top edge, for pages without the landing header box it otherwise meets.
export function MapLines({ edge, ...props }) {
  const svg = useRef(null)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t = gsap.from(svg.current.children, { strokeDashoffset: 2400, duration: 2.2, ease: 'power2.inOut', stagger: 0.15 })
    return () => t.revert()
  }, [])
  return (
    <svg ref={svg} {...props} className="pointer-events-none absolute inset-0 size-full" preserveAspectRatio="xMidYMid slice" viewBox="0 0 1440 720" fill="none" stroke="#FCB316" strokeOpacity=".5" strokeWidth="1.2">
      {LINES.map((d, i) => <path key={d} d={edge && !i ? d.replace('M200 84', 'M200 -10') : d} strokeDasharray="2400" />)}
    </svg>
  )
}
