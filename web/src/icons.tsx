const icons = {
  home: 'M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM16 8l-2 6-6 2 2-6z',
  bookmark: 'M6 4h12v16l-6-4-6 4z',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2zM16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  plus: 'M12 5v14M5 12h14',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM14.5 14.5 21 21',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  back: 'M20 12H5m6-6-6 6 6 6',
  chevron: 'm9 18 6-6-6-6',
  down: 'm6 9 6 6 6-6',
  pin: 'M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0zM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  wallet: 'M20 8H5a2 2 0 0 1 0-4h12v4m-14-2v12a2 2 0 0 0 2 2h15V8m0 4h-5a2 2 0 0 0 0 4h5',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM12 6v6l4 2',
  coffee: 'M3 8h14v4a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zm14 1h2a2 2 0 1 1 0 4h-2M2 21h18M7 3v2m5-2v2',
  filter: 'M3 6h5m4 0h9M3 12h9m4 0h5M3 18h3m4 0h11M8 4v4m8 2v4M6 16v4',
  heart: 'M20.8 5.6a5 5 0 0 0-7.1 0L12 7.3l-1.7-1.7a5 5 0 0 0-7.1 7.1l1.7 1.7L12 21l7.1-6.6 1.7-1.7a5 5 0 0 0 0-7.1z',
  check: 'm7 12 3 3 6-6m6 3a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
  link: 'm10 13 4-4m-6 7-2 2a3.5 3.5 0 0 1-5-5l5-5a3.5 3.5 0 0 1 5 0m5 0 2-2a3.5 3.5 0 0 1 5 5l-5 5a3.5 3.5 0 0 1-5 0',
  external: 'M13 4h7v7m0-7-9 9m7 0v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6',
  more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  close: 'm6 6 12 12M18 6 6 18',
  star: 'm12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9z',
  plan: 'M5 4h14v16H5zM9 9h6m-6 4h6m-6 4h3',
  culture: 'M3 9 12 4l9 5zm2 11h14M7 10v7m5-7v7m5-7v7',
}

export type IconName = keyof typeof icons

export function Icon({ name, filled = false }: { name: IconName; filled?: boolean }) {
  return <svg className="icon" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
    strokeWidth={name === 'more' ? 2.8 : 1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icons[name]} />
  </svg>
}
