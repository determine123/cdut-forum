// 成理校内论坛 · 统一线性 SVG 图标库（1.8px 线宽，适配浅/深色与高分屏）

const SVG_NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  feed: [
    ['path', { d: 'M4 6h16M4 12h10M4 18h14' }],
    ['circle', { cx: '18', cy: '12', r: '2' }],
  ],
  grid: [
    ['rect', { x: '3', y: '3', width: '7', height: '7', rx: '1.5' }],
    ['rect', { x: '14', y: '3', width: '7', height: '7', rx: '1.5' }],
    ['rect', { x: '3', y: '14', width: '7', height: '7', rx: '1.5' }],
    ['rect', { x: '14', y: '14', width: '7', height: '7', rx: '1.5' }],
  ],
  star: [
    ['path', { d: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3z' }],
  ],
  starFill: [
    ['path', { d: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3z', fill: 'currentColor' }],
  ],
  book: [
    ['path', { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5v-16z' }],
    ['path', { d: 'M8 7h8M8 11h6' }],
  ],
  tools: [
    ['rect', { x: '3', y: '4', width: '18', height: '16', rx: '2' }],
    ['path', { d: 'M3 10h18M9 4v16' }],
  ],
  bell: [
    ['path', { d: 'M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4s2-1.5 2-6.5' }],
    ['path', { d: 'M10 19a2 2 0 0 0 4 0' }],
  ],
  user: [
    ['circle', { cx: '12', cy: '8', r: '4' }],
    ['path', { d: 'M5 20a7 7 0 0 1 14 0' }],
  ],
  plus: [
    ['path', { d: 'M12 5v14M5 12h14' }],
  ],
  search: [
    ['circle', { cx: '11', cy: '11', r: '7' }],
    ['path', { d: 'M20 20l-3.5-3.5' }],
  ],
  refresh: [
    ['path', { d: 'M20 11a8 8 0 1 0 2 5.3' }],
    ['path', { d: 'M20 4v7h-7' }],
  ],
  sun: [
    ['circle', { cx: '12', cy: '12', r: '4' }],
    ['path', { d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' }],
  ],
  moon: [
    ['path', { d: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z' }],
  ],
  back: [
    ['path', { d: 'M15 18l-6-6 6-6' }],
  ],
  close: [
    ['path', { d: 'M6 6l12 12M18 6l-12 12' }],
  ],
  heart: [
    ['path', { d: 'M12 20s-7-4.5-8.8-8.6A5 5 0 0 1 12 6.6a5 5 0 0 1 8.8 4.8C19 15.5 12 20 12 20z' }],
  ],
  heartFill: [
    ['path', { d: 'M12 20s-7-4.5-8.8-8.6A5 5 0 0 1 12 6.6a5 5 0 0 1 8.8 4.8C19 15.5 12 20 12 20z', fill: 'currentColor' }],
  ],
  reply: [
    ['path', { d: 'M21 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z' }],
  ],
  eye: [
    ['path', { d: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z' }],
    ['circle', { cx: '12', cy: '12', r: '2.5' }],
  ],
  bookmark: [
    ['path', { d: 'M6 4h12v17l-6-4-6 4V4z' }],
  ],
  bookmarkFill: [
    ['path', { d: 'M6 4h12v17l-6-4-6 4V4z', fill: 'currentColor' }],
  ],
  share: [
    ['path', { d: 'M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7' }],
    ['path', { d: 'M16 6l-4-4-4 4M12 2v13' }],
  ],
  flag: [
    ['path', { d: 'M5 3v18M5 4h11l-2 4 2 4H5' }],
  ],
  shield: [
    ['path', { d: 'M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z' }],
  ],
  external: [
    ['path', { d: 'M14 4h6v6M10 14L20 4M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5' }],
  ],
  copy: [
    ['rect', { x: '9', y: '9', width: '11', height: '11', rx: '2' }],
    ['path', { d: 'M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1' }],
  ],
  check: [
    ['path', { d: 'M5 12l5 5L20 7' }],
  ],
};

export function icon(name, size = 18) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.85');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('svg-ico');

  const shapes = PATHS[name] || PATHS.feed;
  for (const [tag, attrs] of shapes) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    svg.appendChild(el);
  }
  return svg;
}

const AVATAR_PALETTES = [
  ['#0E6F6B', '#E3F4F2'],
  ['#B42318', '#FDECEC'],
  ['#1F6B4A', '#E5F5ED'],
  ['#2563EB', '#E8F0FE'],
  ['#7C3AED', '#F2ECFE'],
  ['#C2590D', '#FEF1E6'],
  ['#0F766E', '#E4F5F3'],
];

export function makeAvatar(name, size = 28) {
  const text = String(name || '匿').trim();
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  const [fg, bg] = AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
  const el = document.createElement('span');
  el.className = 'user-avatar';
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.fontSize = `${Math.round(size * 0.46)}px`;
  el.style.setProperty('--av-fg', fg);
  el.style.setProperty('--av-bg', bg);
  el.textContent = text.slice(0, 1);
  el.setAttribute('aria-hidden', 'true');
  return el;
}
