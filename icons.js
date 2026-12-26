// Icons from Lucide (lucide.dev), ISC licence.
import { h } from 'preact'

const icon =
  (paths) =>
  ({ size = 24 }) =>
    h(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 2,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
      },
      paths.map((d) => h('path', { d })),
    )

export const ArrowUpRight = icon(['M7 7h10v10', 'M7 17 17 7'])
export const Check = icon(['M20 6 9 17l-5-5'])
export const ChevronDown = icon(['m6 9 6 6 6-6'])
export const X = icon(['M18 6 6 18', 'm6 6 12 12'])
