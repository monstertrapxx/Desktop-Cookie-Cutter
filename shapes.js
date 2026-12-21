import {soften} from './soften.js'

// Cutter outlines. Every shape is one closed path; outline() turns it into 800 points,
// centred on the bounding box and scaled so the longest side is exactly 1.
const radial = (count, radius) => Array.from({length: count}, (_, i) => {
  const a = i * 2 * Math.PI / count, r = radius(i, a)
  return (i ? 'L' : 'M') + (90 + r * Math.sin(a)).toFixed(2) + ' ' + (90 - r * Math.cos(a)).toFixed(2)
}).join(' ') + 'Z'


const star = (tips, inner, outer) => radial(tips * 2, i => (i % 2 ? inner : outer) * 88)

const paths = {
  circle: 'M90 16 C131 16 164 49 164 90 C164 131 131 164 90 164 C49 164 16 131 16 90 C16 49 49 16 90 16 Z',
  square: 'M20 20 H160 V160 H20 Z',
  star: star(5, .46, 1),
  heart: 'M90 157 C75 143 24 108 23 67 C22 30 68 25 90 57 C112 25 158 30 157 67 C156 108 105 143 90 157 Z'
}

// Just the four basic shapes; anything else comes from the designer (upload a PNG).
const library = [['circle', 'Circle', 'Basic'], ['square', 'Square', 'Basic'], ['star', 'Star', 'Basic'], ['heart', 'Heart', 'Basic']]

const SAMPLES = 800

export function outline(d) {
  if (!/^M[^Mm]+[Zz]$/i.test(d.trim()) || d.length > 50000) throw Error('Needs one closed path')
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  p.setAttribute('d', d)
  const length = p.getTotalLength()
  const pts = Array.from({length: SAMPLES}, (_, i) => p.getPointAtLength(length * i / SAMPLES))
  const bounds = ['x', 'y'].map(k => { const a = pts.map(v => v[k]); return [Math.min(...a), Math.max(...a)] })
  const size = Math.max(...bounds.map(([a, b]) => b - a))
  if (!size || length > size * 30) throw Error('Outline is too complicated')
  return pts.map(v => ['x', 'y'].map((k, i) => (v[k] - (bounds[i][0] + bounds[i][1]) / 2) / size))
}

export const collection = library.map(([id, name, category]) => ({id, name, category, points: soften(outline(paths[id]))}))
