import {soften} from './soften.js'

// Cutter outlines. Every shape is one closed path; outline() turns it into 800 points,
// centred on the bounding box and scaled so the longest side is exactly 1.
const radial = (count, radius) => Array.from({length: count}, (_, i) => {
  const a = i * 2 * Math.PI / count, r = radius(i, a)
  return (i ? 'L' : 'M') + (90 + r * Math.sin(a)).toFixed(2) + ' ' + (90 - r * Math.cos(a)).toFixed(2)
}).join(' ') + 'Z'


// Six arms. `half` is one side of an arm in local coordinates (x across, y out from the centre), walked from the
// tip down to the valley between two arms; the other side is its mirror image. Bold, tin-friendly proportions:
// every gap is wide enough for a bent strip of metal to follow.
const snowflake = half => {
  const pts = []
  const mirrored = half.slice(1).reverse().map(([x, y]) => [-x, y])
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3, c = Math.cos(a), s = Math.sin(a)
    for (const [x, y] of [...mirrored, ...half]) pts.push([90 + x * c + y * s, 90 - (y * c - x * s)])
  }
  return 'M' + pts.map(([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1)).join(' L') + 'Z'
}

const star = (tips, inner, outer) => radial(tips * 2, i => (i % 2 ? inner : outer) * 88)

const paths = {
  gingerbread: 'M90 6 C112 6 129 22 129 43 C129 57 123 67 114 71 C111 72 113 76 121 75 C134 73 148 66 160 64 C172 63 178 73 175 83 C172 93 163 95 153 93 C139 91 126 94 121 98 C117 101 116 105 117 109 C118 117 119 125 121 132 C124 142 130 156 135 168 C140 181 133 194 120 194 C108 194 103 186 101 177 C98 168 94 158 90 152 C86 158 82 168 79 177 C77 186 72 194 60 194 C47 194 40 181 45 168 C50 156 56 142 59 132 C61 125 62 117 63 109 C64 105 63 101 59 98 C54 94 41 91 27 93 C17 95 8 93 5 83 C2 73 8 63 20 64 C32 66 46 73 59 75 C67 76 69 72 66 71 C57 67 51 57 51 43 C51 22 68 6 90 6Z',
  bear: 'M90 12 C78 12 70 20 68 31 C64 20 52 16 43 23 C33 31 36 44 46 51 C40 58 35 68 35 80 L20 86 C8 91 8 102 14 111 C20 120 31 120 42 116 L51 111 L58 139 C51 146 48 156 53 165 C59 175 74 174 81 165 L90 151 L99 165 C106 174 121 175 127 165 C132 156 129 146 122 139 L129 111 L138 116 C149 120 160 120 166 111 C172 102 172 91 160 86 L145 80 C145 68 140 58 134 51 C144 44 147 31 137 23 C128 16 116 20 112 31 C110 20 102 12 90 12 Z',
  angel: 'M90 16 C104 16 114 28 114 42 C114 53 107 61 98 66 C111 67 121 62 131 54 C145 42 157 38 163 45 C169 52 159 61 151 66 C159 72 163 83 157 92 C151 101 138 97 128 90 L119 85 C119 103 131 119 141 134 C147 143 143 157 136 166 C127 176 110 175 101 169 L90 158 L79 169 C70 175 53 176 44 166 C37 157 33 143 39 134 C49 119 61 103 61 85 L52 90 C42 97 29 101 23 92 C17 83 21 72 29 66 C21 61 11 52 17 45 C23 38 35 42 49 54 C59 62 69 67 82 66 C73 61 66 53 66 42 C66 28 76 16 90 16 Z',
  heart: 'M90 157 C75 143 24 108 23 67 C22 30 68 25 90 57 C112 25 158 30 157 67 C156 108 105 143 90 157 Z',
  star: star(5, .46, 1),
  flower: radial(360, (_, a) => 83 - 17 * Math.cos(6 * a)),
  cloud: 'M45 136 C23 136 14 120 17 103 C19 87 31 77 47 77 C51 52 72 39 93 47 C105 25 139 29 144 57 C165 57 175 73 171 91 C187 101 180 134 155 136 Z',
  circle: 'M90 16 C131 16 164 49 164 90 C164 131 131 164 90 164 C49 164 16 131 16 90 C16 49 49 16 90 16 Z',
  moon: 'M128 24 C108 12 81 13 59 26 C23 47 11 91 31 126 C50 160 93 173 129 151 C106 153 82 140 69 119 C50 89 59 49 88 31 C100 24 114 21 128 24 Z',
  butterfly: 'M50 32 C16 -12 -18 -9 10 43 Q12 47 19 51 C-12 91 29 110 50 73 C71 110 112 91 81 51 Q88 47 90 43 C118 -9 84 -12 50 32Z',
  tree: 'M50 0 L81 33 H69 L92 60 H76 L100 87 H61 V100 H39 V87 H0 L24 60 H8 L31 33 H19Z',
  snowflake: snowflake([[0, 88], [4.6, 81], [5.6, 76], [5.6, 65], [19, 76], [5.6, 53], [5.6, 42], [17, 52], [5.6, 33], [5.6, 27], [11.5, 17]]),
  diamond: 'M90 12 L159 90 L90 168 L21 90 Z',
  speech: 'M32 27 Q32 17 43 17 L137 17 Q148 17 148 28 L148 112 Q148 123 137 123 L91 123 L54 159 L59 123 L43 123 Q32 123 32 112 Z'
}

const library = [
  ['gingerbread', 'Gingerbread', 'Basic'], ['bear', 'Teddy bear', 'Basic'], ['angel', 'Angel', 'Basic'],
  ['heart', 'Heart', 'Basic'], ['star', 'Star', 'Basic'], ['flower', 'Flower', 'Basic'], ['cloud', 'Cloud', 'Basic'],
  ['circle', 'Circle', 'Basic'], ['moon', 'Crescent moon', 'Basic'], ['butterfly', 'Butterfly', 'Basic'],
  ['diamond', 'Diamond', 'Basic'], ['speech', 'Speech bubble', 'Basic'],
  ['tree', 'Christmas tree', 'Seasonal'], ['snowflake', 'Snowflake', 'Seasonal']
]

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
