import { lowerBound } from '../core/series.js';
import { h } from './dom.js';

// Drawn close to its displayed size, so labels stay readable on a phone instead of shrinking.
const chartWidth = () => Math.max(300, Math.min(1040, document.documentElement.clientWidth - 66));
const MARGIN = { top: 12, right: 16, bottom: 28, left: 64 };

function svg(tag, attributes = {}, text) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  if (text !== undefined) element.textContent = text;
  return element;
}

function niceStep(span, count) {
  const raw = span / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((factor) => factor * power).find((step) => step >= raw);
}

/** Ticks on month or year starts, for a day-number axis. */
export function dateTicks(from, to) {
  const months = (to - from) / 30.4;
  const most = Math.max(3, Math.floor(chartWidth() / 110));
  const every = [1, 3, 6, 12, 24].find((step) => months / step <= most) ?? 36;
  const start = new Date(from * 86400000);
  const ticks = [];
  for (let month = 0; ; month++) {
    const value = Date.UTC(start.getUTCFullYear(), month, 1);
    const day = value / 86400000;
    if (day > to) return ticks;
    if (day < from || month % every) continue;
    const label = every >= 12 ? { year: 'numeric' } : { month: 'short', year: '2-digit' };
    ticks.push([day, new Intl.DateTimeFormat('en-AU', { ...label, timeZone: 'UTC' }).format(value)]);
  }
}

/**
 * Single-series line chart with a hover readout.
 * points: [{day, value}] ascending, where a null value breaks the line; bands: [{from, to}].
 * From the day `estimateFrom`, the line is dashed.
 */
export function lineChart({ points, bands = [], estimateFrom = Infinity, ticks, formatValue, formatX, label, height = 300 }) {
  const width = chartWidth();
  const known = points.filter((point) => point.value !== null);
  if (known.length < 2) return h('p', { className: 'muted' }, 'Not enough data to draw a chart.');
  const minX = points[0].day;
  const maxX = points.at(-1).day;
  const top = Math.max(...known.map((point) => point.value));
  const bottom = Math.min(...known.map((point) => point.value));
  const step = niceStep((top - bottom) || Math.abs(top) || 1, 4);
  const minY = Math.floor(bottom / step) * step;
  const maxY = Math.max(Math.ceil(top / step) * step, minY + step);
  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = height - MARGIN.top - MARGIN.bottom;
  const x = (day) => MARGIN.left + ((day - minX) / (maxX - minX)) * plotWidth;
  const y = (value) => MARGIN.top + (1 - (value - minY) / (maxY - minY)) * plotHeight;

  const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label });
  for (const band of bands) {
    const from = Math.max(band.from, minX);
    const to = Math.min(band.to + 1, maxX);
    if (to <= from) continue;
    root.append(svg('rect', { class: 'band', x: x(from), y: MARGIN.top, width: Math.max(2, x(to) - x(from)), height: plotHeight }));
  }
  for (let i = 0; minY + i * step <= maxY + step / 2; i++) {
    const value = minY + i * step;
    root.append(svg('line', { class: 'grid', x1: MARGIN.left, x2: width - MARGIN.right, y1: y(value), y2: y(value) }));
    root.append(svg('text', { x: MARGIN.left - 8, y: y(value) + 4, 'text-anchor': 'end' }, formatValue(value)));
  }
  for (const [day, text] of ticks) {
    root.append(svg('text', { x: x(day), y: height - 8, 'text-anchor': 'middle' }, text));
  }
  function drawLine(part, className) {
    let path = '';
    let drawing = false;
    for (const point of part) {
      if (point.value === null) { drawing = false; continue; }
      path += `${drawing ? 'L' : 'M'}${x(point.day).toFixed(1)} ${y(point.value).toFixed(1)}`;
      drawing = true;
    }
    root.append(svg('path', { class: className, d: path }));
  }
  drawLine(points.filter((point) => point.day <= estimateFrom), 'line');
  if (estimateFrom < maxX) drawLine(points.filter((point) => point.day >= estimateFrom), 'line estimate');

  const cross = svg('line', { class: 'cross', y1: MARGIN.top, y2: MARGIN.top + plotHeight, visibility: 'hidden' });
  const dot = svg('circle', { class: 'dot', r: 5, visibility: 'hidden' });
  root.append(cross, dot);
  const tip = h('div', { className: 'tip', hidden: true });
  const holder = h('div', { className: 'chart' }, root, tip);

  function hide() {
    tip.hidden = true;
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
  }
  root.addEventListener('pointermove', (event) => {
    const box = root.getBoundingClientRect();
    const day = minX + ((((event.clientX - box.left) / box.width) * width - MARGIN.left) / plotWidth) * (maxX - minX);
    const after = Math.min(lowerBound(known, day), known.length - 1);
    const before = Math.max(after - 1, 0);
    const point = Math.abs(known[before].day - day) < Math.abs(known[after].day - day) ? known[before] : known[after];
    const px = x(point.day);
    cross.setAttribute('x1', px);
    cross.setAttribute('x2', px);
    dot.setAttribute('cx', px);
    dot.setAttribute('cy', y(point.value));
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('visibility', 'visible');
    tip.textContent = `${formatX(point.day)}: ${formatValue(point.value)}`;
    tip.hidden = false;
    // Positioned through the CSSOM, which the content security policy allows; style attributes are not.
    const left = (px / width) * box.width;
    tip.style.left = `${left > box.width / 2 ? left - tip.offsetWidth - 10 : left + 10}px`;
  });
  root.addEventListener('pointerleave', hide);
  return holder;
}
