import {soften} from './soften.js'

// Turns a black/white mask (1 = inside the shape) into a cutter outline.
// A cookie cutter only has an outside edge, so holes are filled and stray specks are dropped.
// Pure functions on plain arrays: no DOM, so they can be tested in Node.

const at = (mask, w, h, x, y) => x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x] : 0

// Keep the biggest connected piece (8-way) and/or fill every hole inside it.
export function cleanMask(mask, w, h, {fill = true, largest = true} = {}) {
  let out = Uint8Array.from(mask, v => v ? 1 : 0)
  if (largest) {
    const label = new Int32Array(w * h), sizes = [0]
    const stack = []
    for (let start = 0; start < w * h; start++) {
      if (!out[start] || label[start]) continue
      const id = sizes.length
      let count = 0
      label[start] = id; stack.push(start)
      while (stack.length) {
        const p = stack.pop(), x = p % w, y = (p - x) / w
        count++
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const q = ny * w + nx
          if (out[q] && !label[q]) { label[q] = id; stack.push(q) }
        }
      }
      sizes.push(count)
    }
    let best = 0
    for (let i = 1; i < sizes.length; i++) if (sizes[i] > (sizes[best] || 0)) best = i
    out = Uint8Array.from(label, l => l && l === best ? 1 : 0)
  }
  if (fill) {
    // anything the outside can't reach is inside
    const outside = new Uint8Array(w * h), stack = []
    const push = (x, y) => { const p = y * w + x; if (!out[p] && !outside[p]) { outside[p] = 1; stack.push(p) } }
    for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1) }
    for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y) }
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p - x) / w
      if (x > 0) push(x - 1, y)
      if (x < w - 1) push(x + 1, y)
      if (y > 0) push(x, y - 1)
      if (y < h - 1) push(x, y + 1)
    }
    for (let i = 0; i < out.length; i++) if (!outside[i]) out[i] = 1
  }
  return out
}

// Moves the edge of a mask outwards (r > 0) or inwards (r < 0) by about r pixels, round rather than square.
export function grow(mask, w, h, r) {
  if (!r) return mask
  const want = r > 0 ? 1 : 0, far = 1e9, d = new Float32Array(w * h)
  for (let i = 0; i < d.length; i++) d[i] = (mask[i] ? 1 : 0) === want ? 0 : far
  const D = 1, DD = Math.SQRT2
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {                      // forward pass
    const i = y * w + x; let v = d[i]
    if (x > 0) v = Math.min(v, d[i - 1] + D)
    if (y > 0) { v = Math.min(v, d[i - w] + D); if (x > 0) v = Math.min(v, d[i - w - 1] + DD); if (x < w - 1) v = Math.min(v, d[i - w + 1] + DD) }
    d[i] = v
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {            // backward pass
    const i = y * w + x; let v = d[i]
    if (x < w - 1) v = Math.min(v, d[i + 1] + D)
    if (y < h - 1) { v = Math.min(v, d[i + w] + D); if (x < w - 1) v = Math.min(v, d[i + w + 1] + DD); if (x > 0) v = Math.min(v, d[i + w - 1] + DD) }
    d[i] = v
  }
  const out = new Uint8Array(w * h), reach = Math.abs(r)
  for (let i = 0; i < out.length; i++) out[i] = want ? (d[i] <= reach ? 1 : 0) : (d[i] <= reach ? 0 : 1)
  return out
}

// Walk the outer edge of the (single, hole-free) shape along pixel borders. Returns corner points, clockwise on screen.
export function boundary(mask, w, h) {
  let sx = -1, sy = -1
  for (let i = 0; i < w * h && sx < 0; i++) if (mask[i]) { sx = i % w; sy = (i - sx) / w }
  if (sx < 0) return []
  const pts = []
  // start at the top-left corner of the first filled pixel, as if we had just come up its left side
  let x = sx, y = sy, hx = 0, hy = -1
  const limit = 4 * (w + 1) * (h + 1)
  for (let steps = 0; steps < limit; steps++) {
    const lx = hy, ly = -hx, rx = -hy, ry = hx           // left and right of the heading (screen coordinates)
    const ahead = (ox, oy) => at(mask, w, h, Math.floor(x + .5 * (hx + ox)), Math.floor(y + .5 * (hy + oy)))
    let nx = hx, ny = hy
    if (ahead(lx, ly)) { nx = lx; ny = ly } else if (!ahead(rx, ry)) { nx = rx; ny = ry }
    if (steps > 0 && x === sx && y === sy) break
    if (nx !== hx || ny !== hy) pts.push([x, y])
    hx = nx; hy = ny
    x += hx; y += hy
  }
  return pts
}

export function resample(poly, n) {
  const m = poly.length, cum = [0]
  for (let i = 0; i < m; i++) {
    const a = poly[i], b = poly[(i + 1) % m]
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]))
  }
  const total = cum[m], out = []
  let j = 0
  for (let k = 0; k < n; k++) {
    const d = total * k / n
    while (cum[j + 1] < d) j++
    const a = poly[j], b = poly[(j + 1) % m], span = cum[j + 1] - cum[j] || 1, t = (d - cum[j]) / span
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }
  return out
}

// [1 2 1] / 4 around the loop, `passes` times. Rounds corners and irons out the pixel staircase.
export function smooth(pts, passes) {
  let cur = pts
  for (let p = 0; p < passes; p++) {
    const n = cur.length
    cur = cur.map((_, i) => {
      const a = cur[(i + n - 1) % n], b = cur[i], c = cur[(i + 1) % n]
      return [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4]
    })
  }
  return cur
}

export function perimeter(pts) {
  let sum = 0
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; sum += Math.hypot(q[0] - p[0], q[1] - p[1]) })
  return sum
}

// mask -> {points, center, scale, busy}. `points` are centred on the bounding box and scaled so the
// longest side is 1 (the same convention as the built-in cutters). `center`/`scale` map them back to mask pixels.
export function trace(mask, w, h, {smoothing = .25, samples = 800, fill = true, largest = true} = {}) {
  const clean = cleanMask(mask, w, h, {fill, largest})
  const poly = boundary(clean, w, h)
  if (poly.length < 4) throw Error('Nothing to cut out. Try a different detection mode.')
  let pts = resample(poly, 1600)
  pts = smooth(pts, Math.round(3 + smoothing * 70))
  pts = resample(pts, samples)
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const scale = Math.max(x1 - x0, y1 - y0), center = [(x0 + x1) / 2, (y0 + y1) / 2]
  if (!scale) throw Error('Nothing to cut out.')
  const points = soften(pts.map(([x, y]) => [+((x - center[0]) / scale).toFixed(5), +((y - center[1]) / scale).toFixed(5)]))
  // the same limit the built-in outlines obey: much more than this folds the metal over itself
  return {points, center, scale, busy: perimeter(points) > 30}
}
