// All artwork is generated SVG: waving flags and player faces.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A flag on a pole. Colour comes from CSS: `color` is the cloth, --pole is the pole. */
export function flag(cls = '', wave = true) {
  const a = 'M16 12C32 2 44 22 60 13S82 8 90 12L86 58C76 53 68 63 56 60S32 50 16 59Z';
  const b = 'M16 12C30 20 46 4 62 12S80 20 91 10L88 56C78 63 66 52 54 57S30 66 16 59Z';
  const anim = wave && !calm ? `<animate attributeName="d" dur="1.7s" repeatCount="indefinite" calcMode="spline" keyTimes="0;.5;1" keySplines=".4 0 .6 1;.4 0 .6 1" values="${a};${b};${a}"/>` : '';
  return `<svg class="flag ${cls}" viewBox="0 0 96 100" aria-hidden="true"><path fill="currentColor" d="${a}">${anim}</path><rect x="8" y="5" width="8" height="93" rx="4" fill="var(--pole,#1d0a10)"/></svg>`;
}
export const mark = v => flag(v === 'r' ? 'is-red' : 'is-green', false);

const COLORS = ['#FFC93C', '#4C8DFF', '#FF8A3D', '#B79BFF', '#FFFFFF', '#5FD6D0', '#FFB08A', '#D8E04A'];
const SHAPES = [
  '<circle cx="50" cy="50" r="46"/>',
  '<rect x="6" y="6" width="88" height="88" rx="30"/>',
  '<path d="M50 4c10 0 14 8 22 10s16 2 20 11-2 16-2 25 6 16 2 25-12 9-20 11-12 10-22 10-14-8-22-10-16-2-20-11 2-16 2-25-6-16-2-25 12-9 20-11S40 4 50 4Z"/>',
  '<path d="M50 4c25 0 42 17 42 42v42c0 8-8 8-12 2s-10-6-14 0-12 6-16 0-12-6-16 0-10 6-14 0-12 6-12-2V46C8 21 25 4 50 4Z"/>',
  '<path d="M50 6c8 0 13 5 18 14l24 44c8 16 0 30-17 30H25C8 94 0 80 8 64l24-44C37 11 42 6 50 6Z"/>',
  '<path d="M30 8h40c7 0 11 3 14 8l11 26c2 5 2 11 0 16L84 84c-3 5-7 8-14 8H30c-7 0-11-3-14-8L5 58c-2-5-2-11 0-16l11-26c3-5 7-8 14-8Z"/>',
];
const I = '#1d0a10', st = `fill="none" stroke="${I}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"`;
const EYES = [
  `<circle cx="35" cy="46" r="6" fill="${I}"/><circle cx="65" cy="46" r="6" fill="${I}"/>`,
  `<circle cx="35" cy="45" r="11" fill="#fff" stroke="${I}" stroke-width="4"/><circle cx="65" cy="45" r="11" fill="#fff" stroke="${I}" stroke-width="4"/><circle cx="39" cy="45" r="5" fill="${I}"/><circle cx="69" cy="45" r="5" fill="${I}"/>`,
  `<path d="M26 46h17M57 46h17" ${st}/><circle cx="37" cy="51" r="5" fill="${I}"/><circle cx="68" cy="51" r="5" fill="${I}"/>`,
  `<path d="M26 48q9-11 18 0M56 48q9-11 18 0" ${st}/>`,
  `<path d="M25 35l17 6M75 35l-17 6" ${st}/><circle cx="36" cy="50" r="5.5" fill="${I}"/><circle cx="64" cy="50" r="5.5" fill="${I}"/>`,
  `<path d="M22 40h56v6q0 12-12 12t-14-13h-4q-2 13-14 13T22 46Z" fill="${I}"/>`,
  `<circle cx="50" cy="44" r="15" fill="#fff" stroke="${I}" stroke-width="4"/><circle cx="53" cy="45" r="7" fill="${I}"/>`,
];
const MOUTHS = [
  `<path d="M36 67q14 13 28 0" ${st}/>`,
  `<path d="M38 71h24" ${st}/>`,
  `<path d="M34 65h32q-2 17-16 17T34 65Z" fill="${I}"/><path d="M42 78q8-6 16 0-8 6-16 0Z" fill="#FF5C6E"/>`,
  `<path d="M38 74q12-12 24 0" ${st}/>`,
  `<path d="M38 72q14 3 24-7" ${st}/>`,
  `<ellipse cx="50" cy="73" rx="7" ry="8" fill="${I}"/>`,
  `<path d="M33 70q4-6 8 0t9 0 9 0 8 0" ${st}/>`,
];
const PARTS = [SHAPES, COLORS, EYES, MOUTHS];
export const randomFace = () => PARTS.map(p => Math.floor(Math.random() * p.length)).join('-');
export function face(a, cls = '') {
  const n = String(a).split('-'), [sh, co, ey, mo] = PARTS.map((p, i) => p[(parseInt(n[i], 10) || 0) % p.length] ?? p[0]);
  return `<svg class="face ${cls}" viewBox="0 0 100 100" aria-hidden="true"><g fill="${co}">${sh}</g>${ey}${mo}</svg>`;
}
