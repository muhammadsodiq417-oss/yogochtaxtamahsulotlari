const P: Record<string, string> = {
  home: 'M3 11l9-7 9 7M5 10v10h14V10',
  truck: 'M2 6h12v10H2zM14 9h4l4 4v3h-8M6.5 19.5a1.5 1.5 0 1 0 0-.01M17.5 19.5a1.5 1.5 0 1 0 0-.01',
  saw: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  stock: 'M3 9l9-5 9 5v11H3zM8 20v-6h8v6',
  sale: 'M4 5h2l2 11h10l2-8H7M9 20.5a1 1 0 1 0 0-.01M17 20.5a1 1 0 1 0 0-.01',
  back: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-4',
  people: 'M9 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M2 21v-1a7 7 0 0 1 14 0v1M17 4.5a3.5 3.5 0 0 1 0 7M22 21v-1a6 6 0 0 0-4-5.6',
  debt: 'M3 6h18v12H3zM3 10h18M7 15h4',
  supply: 'M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6',
  cost: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  staff: 'M9 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M2 21v-1a6 6 0 0 1 12 0v1M16 11l2 2 4-4',
  report: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6',
  gear: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  journal: 'M4 4h16v16H4zM8 8h8M8 12h8M8 16h5',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M20 6L9 17l-5-5',
  chevL: 'M15 5l-7 7 7 7',
  chevR: 'M9 5l7 7-7 7',
  chevD: 'M5 9l7 7 7-7',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  phone: 'M7 2h10v20H7zM11 18h2',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  eyeOff: 'M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17.4 17.4 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  upload: 'M12 21V9M7 14l5-5 5 5M4 3h16',
  print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z',
  share: 'M12 3v12M7.5 7.5L12 3l4.5 4.5M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7',
  cash: 'M2 6h20v12H2zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M6 12h.01M18 12h.01',
  ret: 'M3 7h13a5 5 0 0 1 0 10H7M7 3L3 7l4 4',
  log: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8',
  out: 'M4 20h16M6 16h12l-1-4H7zM9 12V8h6v4',
  cloud: 'M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18z',
  cloudOff: 'M3 3l18 18M7 18a5 5 0 0 1-1-9.9M10 6.3A6 6 0 0 1 19.5 10a4 4 0 0 1 1.6 6.8',
  calendar: 'M4 5h16v16H4zM4 10h16M9 3v4M15 3v4',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2',
  user: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M4 21v-1a8 8 0 0 1 16 0v1',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  menu: 'M4 6h16M4 12h16M4 18h16',
  filter: 'M3 5h18l-7 8v6l-4 2v-8z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  box: 'M3 7.5l9-4.5 9 4.5v9L12 21l-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9',
  speaker: 'M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  image: 'M3 5h18v14H3zM8 10a1.5 1.5 0 1 0 0-.01M21 15l-5-5-11 9',
  star: 'M12 3l2.7 5.6 6.3.9-4.5 4.4 1 6.1L12 17l-5.5 3 1-6.1L3 9.5l6.3-.9z',
  tree: 'M12 2l6 8h-3l4 6H5l4-6H6zM12 16v6',
  plank: 'M2 8h20v8H2zM5 11h6M13 13h6M7 14h3',
  ruler: 'M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2',
  layers: 'M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5',
  tag: 'M3 3h8l10 10-8 8L3 11zM7.5 7.5h.01',
  restart: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5',
  warn: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  flask: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7.5 15h9'
};

export function Icon({ name, size = 22, stroke = 2, class: cls, style }: { name: keyof typeof P | string; size?: number; stroke?: number; class?: string; style?: any }) {
  return (
    <svg class={cls} style={style} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={stroke} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={P[name] || P.more} />
    </svg>
  );
}

/** Arra pichog‘i (aylanuvchi) */
export function Blade({ size = 34, spin = true, color = 'var(--blue)' }: { size?: number; spin?: boolean; color?: string }) {
  const pts: string[] = [];
  for (let i = 0; i < 24; i++) { const a = (i * Math.PI) / 12, r = i % 2 ? 8.6 : 11.5; pts.push(`${(Math.cos(a) * r).toFixed(2)},${(Math.sin(a) * r).toFixed(2)}`); }
  return (
    <svg class={spin ? 'blade' : ''} width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true">
      <polygon points={pts.join(' ')} fill={color} />
      <circle r="3" fill="var(--surface)" />
    </svg>
  );
}
