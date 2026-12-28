// Linien- und Flächendiagramm als SVG, mit Fadenkreuz und Tastaturbedienung.
import { locale } from './i18n.js';
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
const compact = v => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 2 }).format(v);
const dt = d => new Date(d + 'T12:00:00').toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });

function ticks(lo, hi) {
  const raw = (hi - lo) / 4 || 1, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  const out = []; for (let v = Math.floor(lo / step) * step; ; v += step) { out.push(v); if (v >= hi - step * 1e-9) break; }
  return out;
}

// series: [{ name, color, v: [Zahl je Datum] }]
export function chart(el, { dates, series, stacked = false, format, label }) {
  el.replaceChildren(); el.classList.add('chart');
  const W = Math.max(300, el.clientWidth), H = 280, L = 58, R = 16, T = 12, B = 28;
  const layers = [];
  if (stacked) { // Guthaben über, Schulden unter der Nulllinie
    const up = dates.map(() => 0), down = dates.map(() => 0);
    for (const s of series) layers.push({ ...s, band: s.v.map((v, i) => { const a = v < 0 ? down : up; const y0 = a[i]; a[i] += v; return [y0, a[i]]; }) });
  }
  const all = stacked ? layers.flatMap(l => l.band.flat()) : series.flatMap(s => s.v);
  let lo = Math.min(...all), hi = Math.max(...all);
  if (stacked) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (lo === hi) { const pad = Math.abs(lo) * 0.05 || 1; lo -= pad; hi += pad; }
  const tk = ticks(lo, hi); lo = tk[0]; hi = tk.at(-1);
  const t = dates.map(d => Date.parse(d)), t0 = t[0], t1 = t.at(-1);
  const x = i => t1 === t0 ? (L + W - R) / 2 : L + (t[i] - t0) / (t1 - t0) * (W - L - R);
  const y = v => T + (hi - v) / (hi - lo) * (H - T - B);

  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img', tabindex: 0, 'aria-label': label });
  for (const v of tk) {
    s.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v === 0 ? 'axis zero' : 'axis' }));
    s.append(svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, compact(v)));
  }
  const nT = t1 === t0 ? 1 : Math.min(5, Math.floor(W / 130));
  for (let k = 0; k < nT; k++) {
    const f = nT === 1 ? 0 : k / (nT - 1), px = nT === 1 ? (t1 === t0 ? x(0) : L) : L + f * (W - L - R);
    s.append(svg('text', { x: px, y: H - 8, 'text-anchor': nT === 1 ? 'middle' : k === 0 ? 'start' : k === nT - 1 ? 'end' : 'middle' }, dt(new Date(t0 + f * (t1 - t0)).toISOString().slice(0, 10))));
  }
  if (stacked) {
    for (const l of layers) {
      if (dates.length === 1) { const [a, b] = l.band[0]; s.append(svg('rect', { x: x(0) - 12, width: 24, y: Math.min(y(a), y(b)), height: Math.abs(y(a) - y(b)), fill: l.color, class: 'band' })); continue; }
      const top = l.band.map((b, i) => `${x(i)},${y(b[1])}`), bot = l.band.map((b, i) => `${x(i)},${y(b[0])}`).reverse();
      s.append(svg('path', { d: `M${top.join('L')}L${bot.join('L')}Z`, fill: l.color, class: 'band' }));
    }
  } else for (const l of series) {
    s.append(svg('path', { d: 'M' + l.v.map((v, i) => `${x(i)},${y(v)}`).join('L'), stroke: l.color, class: 'line' }));
    s.append(svg('circle', { cx: x(dates.length - 1), cy: y(l.v.at(-1)), r: 4.5, fill: l.color, class: 'dot' }));
  }
  const cross = svg('line', { y1: T, y2: H - B, class: 'cross', visibility: 'hidden' }); s.append(cross);
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true;
  let cur = dates.length - 1;
  const show = i => {
    cur = i; cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    tip.replaceChildren(); const h = document.createElement('strong'); h.textContent = dt(dates[i]); tip.append(h);
    for (const l of series) {
      const r = document.createElement('div'), sw = document.createElement('i'), nm = document.createElement('span'), b = document.createElement('b');
      sw.style.background = l.color; nm.textContent = l.name; b.textContent = format(l.v[i]); r.append(sw, nm, b); tip.append(r);
    }
    tip.hidden = false;
    const px = x(i) / W * el.clientWidth; // Tooltip bleibt innerhalb des Diagramms
    tip.style.left = Math.max(0, px > el.clientWidth / 2 ? px - tip.offsetWidth - 12 : px + 12) + 'px';
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
  s.addEventListener('pointermove', e => {
    const r = s.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
    show(dates.reduce((best, _, i) => Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best, 0));
  });
  s.addEventListener('pointerleave', hide); s.addEventListener('blur', hide); s.addEventListener('focus', () => show(cur));
  s.addEventListener('keydown', e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); show(Math.min(dates.length - 1, Math.max(0, cur + k))); } });
  el.append(s, tip);
}
