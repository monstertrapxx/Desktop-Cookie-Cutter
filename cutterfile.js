// The .cutter file: one plain-text (JSON) file that holds one cutter, a pack (folder) of cutters, or your whole collection.
// People swap these to share cutters. Everything read from a file is checked here, because a file can come from anyone.
//
//   { "format": "desktop-cookie-cutter", "version": 1, "name": "My pack", "app": "2.2.0", "created": "...",
//     "cutters": [ {"key": "…", "name": "Heart", "pts": [x, y, x, y, …]} ],              // loose cutters
//     "folders": [ {"name": "Animals", "cutters": [ … ]} ] }                           // packs
//
// `key` is an id that travels with a cutter, so importing the same pack twice does not make copies.
export const FORMAT = 'desktop-cookie-cutter'
export const VERSION = 1
export const LIMITS = {file: 20e6, cutters: 500, folders: 100, points: 6000, minPoints: 16, name: 28, coordinate: 1e4}

export const cleanName = (value, fallback = 'Cutter') => {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.name).trim()
  return text || fallback
}
export const makeKey = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => b.toString(16).padStart(2, '0')).join('')
const cleanKey = value => /^[A-Za-z0-9_-]{6,40}$/.test(String(value ?? '')) ? String(value) : makeKey()
export const fileName = (name, fallback = 'cutters') => String(name ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60) || fallback

// An outline: a list of [x, y] pairs in any scale. Returns it centred, with its longest side exactly 1.
export function normalise(raw) {
  let pairs
  if (Array.isArray(raw) && raw.length && typeof raw[0] === 'number') {
    if (raw.length % 2) throw Error('a cutter has an odd number of coordinates')
    pairs = Array.from({length: raw.length / 2}, (_, i) => [raw[2 * i], raw[2 * i + 1]])
  } else if (Array.isArray(raw)) pairs = raw
  else throw Error('a cutter has no outline')
  if (pairs.length < LIMITS.minPoints || pairs.length > LIMITS.points) throw Error('a cutter outline is the wrong size')
  const lim = LIMITS.coordinate
  for (const p of pairs) if (!Array.isArray(p) || p.length !== 2 || !(Math.abs(p[0]) <= lim) || !(Math.abs(p[1]) <= lim) || typeof p[0] !== 'number' || typeof p[1] !== 'number') throw Error('a cutter outline has a bad point')
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]
  for (const p of pairs) for (let k = 0; k < 2; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]) }
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1])
  if (!(size > 1e-9)) throw Error('a cutter outline is flat')
  let length = 0
  pairs.forEach((p, i) => { const q = pairs[(i + 1) % pairs.length]; length += Math.hypot(q[0] - p[0], q[1] - p[1]) })
  if (length > size * 30) throw Error('a cutter outline is too complicated')
  const cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2
  return pairs.map(p => [(p[0] - cx) / size, (p[1] - cy) / size])
}

const round = v => Math.round(v * 1e4) / 1e4
const wire = c => ({key: c.key, name: c.name, pts: c.points.flatMap(([x, y]) => [round(x), round(y)])})

// What gets written. `cutters` are loose ones; `folders` is [{name, cutters}].
export function build({name = 'Cutters', cutters = [], folders = [], app = ''} = {}) {
  return {format: FORMAT, version: VERSION, name: cleanName(name, 'Cutters'), app, created: new Date().toISOString(),
    cutters: cutters.map(wire), folders: folders.map(f => ({name: cleanName(f.name, 'Pack'), cutters: f.cutters.map(wire)}))}
}
export const stringify = file => JSON.stringify(file)

// Reads a file's text. Throws a message the person can read. Bad cutters are skipped and counted, not fatal.
export function parse(text) {
  if (typeof text !== 'string' || text.length > LIMITS.file) throw Error('That file is too big')
  let data
  try { data = JSON.parse(text) } catch { throw Error('That is not a cutter file') }
  if (!data || typeof data !== 'object' || data.format !== FORMAT) throw Error('That is not a Desktop Cookie Cutter file')
  if (!(data.version >= 1)) throw Error('That cutter file is damaged')
  if (data.version > VERSION) throw Error('That file was made by a newer Desktop Cookie Cutter. Update the app, then try again.')
  let skipped = 0, total = 0
  const take = c => {
    if (++total > LIMITS.cutters) throw Error('That file has too many cutters')
    try {
      if (!c || typeof c !== 'object') throw Error('bad')
      return {key: cleanKey(c.key), name: cleanName(c.name), points: normalise(c.pts ?? c.points)}
    } catch (e) { skipped++; return null }
  }
  const list = v => Array.isArray(v) ? v : []
  const cutters = list(data.cutters).map(take).filter(Boolean)
  const rawFolders = list(data.folders)
  if (rawFolders.length > LIMITS.folders) throw Error('That file has too many folders')
  const folders = rawFolders.filter(f => f && typeof f === 'object').map(f => ({name: cleanName(f.name, 'Pack'), cutters: list(f.cutters).map(take).filter(Boolean)}))
  if (!cutters.length && !folders.some(f => f.cutters.length)) throw Error(skipped ? 'None of the cutters in that file could be read' : 'That file has no cutters in it')
  return {name: cleanName(data.name, 'Cutters'), cutters, folders, skipped}
}
