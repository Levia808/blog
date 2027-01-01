// Ratios are shared by the thumbnail, overlay and pointer/handle snapping.
const divide = (count) => Array.from({ length: count - 1 }, (_, i) => (i + 1) / count)
const phi = (Math.sqrt(5) - 1) / 2
const square = (name, stops) => ({ name, x: stops, y: stops })
export const guidePresets = [
  square('中心线', divide(2)),
  square('三分线', divide(3)),
  square('黄金分割', [1 - phi, phi]),
  ...[4, 6, 8].map((n) => square(n + ' × ' + n, divide(n))),
  ...[4, 6, 12].map((n) => ({ name: n + ' 栏', x: divide(n), y: [] })),
  ...[3, 4, 6].map((n) => ({ name: n + ' 行', x: [], y: divide(n) })),
]

export function guidePositions({ selected, lines }, axis) {
  const values = guidePresets.filter((p) => selected.includes(p.name)).flatMap((p) => p[axis])
  for (const line of lines) if (line.axis === axis) values.push(line.p)
  return [...new Set(values)]
}
