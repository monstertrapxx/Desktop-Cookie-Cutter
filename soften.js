// Real cutters are bent from a strip of tin, and tin cannot turn a corner sharper than a small radius:
// convex tips round off a little, and inside corners (the notch of a heart, the crook of an arm) round off more,
// because the strip has thickness. This rounds an outline to those minimum bend radii, in units of the
// cutter's longest side, and hands back an evenly spaced, centred outline whose longest side is exactly 1.
export const BEND = {convex: .016, concave: .024, spacing: .0024, most: 4200}

const resample = (pts, count) => {
  const n = pts.length, cum = [0]
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])) }
  const total = cum[n], out = []
  let j = 0
  for (let k = 0; k < count; k++) {
    const d = total * k / count
    while (cum[j + 1] < d) j++
    const a = pts[j], b = pts[(j + 1) % n], span = cum[j + 1] - cum[j] || 1, f = (d - cum[j]) / span
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])
  }
  return {points: out, length: total}
}

function clean(pts, wind, convex, concave) {
  const n = pts.length
  const gaps = pts.map((a, i) => Math.hypot(pts[(i + 1) % n][0] - a[0], pts[(i + 1) % n][1] - a[1]))
  const mean = gaps.reduce((x, y) => x + y) / n
  if (Math.max(...gaps) > mean * 1.4 || Math.min(...gaps) < mean * .6) return false
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n]
    const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1]
    const turn = Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2) * wind
    if (Math.abs(turn) * (turn > 0 ? convex : concave) / mean > 1.4) return false
  }
  return true
}

export function soften(points, {convex = BEND.convex, concave = BEND.concave} = {}) {
  if (!points || points.length < 8) return points
  const first = resample(points, Math.max(points.length, 400))
  const count = Math.min(BEND.most, Math.max(400, Math.round(first.length / BEND.spacing)))
  let {points: p, length} = resample(points, count)
  const ds = length / count
  let area = 0
  for (let i = 0; i < count; i++) { const a = p[i], b = p[(i + 1) % count]; area += a[0] * b[1] - b[0] * a[1] }
  const wind = area > 0 ? 1 : -1
  // already clean tin (softened before: evenly spaced, nothing too tight): leave it exactly as it is
  if (clean(points, wind, convex, concave)) return points
  // Pull in any corner that turns faster than tin can bend over the real distance between its neighbours.
  const relax = () => {
    for (let round = 0; round < 900; round++) {
      const n = p.length, over = new Float64Array(n)
      let worst = 0
      for (let i = 0; i < n; i++) {
        const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n]
        const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1]
        const turn = Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2) * wind        // + = convex
        const reach = (Math.hypot(x1, y1) + Math.hypot(x2, y2)) / 2 || 1e-9
        over[i] = Math.abs(turn) * (turn > 0 ? convex : concave) / reach
        worst = Math.max(worst, over[i])
      }
      if (worst < 1.03) return
      const next = p.map(q => q.slice())
      for (let i = 0; i < n; i++) {
        if (over[i] < .9) continue
        const a = p[(i + n - 1) % n], c = p[(i + 1) % n]
        const w = Math.min(.5, .2 + (over[i] - .9) * .3)
        next[i][0] += ((a[0] + c[0]) / 2 - p[i][0]) * w
        next[i][1] += ((a[1] + c[1]) / 2 - p[i][1]) * w
      }
      p = next
    }
  }
  relax()
  // the smoothing bunches points up: space them evenly again, give the curve one gentle polish, and check once more
  p = resample(p, count).points
  p = p.map((q, i) => {
    const a = p[(i + count - 1) % count], c = p[(i + 1) % count]
    return [(a[0] + 2 * q[0] + c[0]) / 4, (a[1] + 2 * q[1] + c[1]) / 4]
  })
  relax()
  p = resample(p, count).points
  const xs = p.map(q => q[0]), ys = p.map(q => q[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const scale = Math.max(x1 - x0, y1 - y0) || 1, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  return p.map(([x, y]) => [+((x - cx) / scale).toFixed(5), +((y - cy) / scale).toFixed(5)])
}
