// Real cutters have no razor-sharp corners: the tin is bent round a small radius at every point and notch.
// This rounds every corner of an outline (convex or concave) with a gentle Gaussian along its length, then puts the
// outline back to the standard size (centred, longest side exactly 1). Points must be evenly spaced.
export function soften(points, sigma = .014) {
  const n = points.length
  let perimeter = 0
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n]
    perimeter += Math.hypot(b[0] - a[0], b[1] - a[1])
  }
  const s = sigma * n / perimeter                 // sigma in points
  if (!(s > .4)) return points
  const reach = Math.ceil(3 * s)
  const kernel = []
  let total = 0
  for (let k = -reach; k <= reach; k++) { const w = Math.exp(-k * k / (2 * s * s)); kernel.push(w); total += w }
  const out = points.map((_, i) => {
    let x = 0, y = 0
    for (let k = -reach; k <= reach; k++) {
      const p = points[(i + k + n * 4) % n]
      x += p[0] * kernel[k + reach]; y += p[1] * kernel[k + reach]
    }
    return [x / total, y / total]
  })
  const xs = out.map(p => p[0]), ys = out.map(p => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const scale = Math.max(x1 - x0, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  return out.map(([x, y]) => [+((x - cx) / scale).toFixed(5), +((y - cy) / scale).toFixed(5)])
}
