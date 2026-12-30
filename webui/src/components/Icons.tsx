'use client';
import React from 'react';

export type IconName =
  | 'power' | 'shield' | 'globe' | 'bolt' | 'zap' | 'layers' | 'list' | 'grid'
  | 'apps' | 'tools' | 'refresh' | 'chevronR' | 'chevronD' | 'close' | 'check'
  | 'download' | 'upload' | 'link' | 'plus' | 'minus' | 'search' | 'trash'
  | 'edit' | 'panel' | 'terminal' | 'file' | 'restore' | 'cpu' | 'wifi'
  | 'lock' | 'unlock' | 'moon' | 'sun' | 'palette' | 'info' | 'alert'
  | 'settings' | 'play' | 'stop' | 'copy' | 'external' | 'activity' | 'clock'
  | 'cloud' | 'filter' | 'sort' | 'send' | 'sparkle' | 'more';

const PATHS: Record<IconName, React.ReactNode> = {
  power: <path d="M12 3v8.5M6.3 6.5a7.5 7.5 0 1 0 11.4 0" />,
  shield: <path d="M12 3l7.5 3v5.5c0 4.8-3.2 8-7.5 9.5-4.3-1.5-7.5-4.7-7.5-9.5V6L12 3z" />,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.4 3.5 5.3 3.5 8.5s-1 6.1-3.5 8.5c-2.5-2.4-3.5-5.3-3.5-8.5s1-6.1 3.5-8.5z" /></>,
  bolt: <path d="M13.5 2.5L4.5 13.5H11l-1.5 8 9-11H12l1.5-8z" />,
  zap: <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />,
  layers: <><path d="M12 3l9 4.8-9 4.7-9-4.7L12 3z" /><path d="M3 12.5l9 4.7 9-4.7M3 16.5l9 4.7 9-4.7" /></>,
  list: <path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20M4 6.5h.01M4 12h.01M4 17.5h.01" />,
  grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></>,
  apps: <><rect x="4" y="4" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="2" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="2" /><circle cx="16.75" cy="16.75" r="3.25" /></>,
  tools: <path d="M14.7 6.3a4.5 4.5 0 0 0-5.6 5.6L3 18l3 3 6.1-6.1a4.5 4.5 0 0 0 5.6-5.6l-3 3-2.5-2.5 2.5-3.5z" />,
  refresh: <path d="M20 11a8 8 0 0 0-14.9-3M4 5v4h4M4 13a8 8 0 0 0 14.9 3M20 19v-4h-4" />,
  chevronR: <path d="M9.5 5.5L16 12l-6.5 6.5" />,
  chevronD: <path d="M5.5 9.5L12 16l6.5-6.5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  download: <path d="M12 4v11m-4-4l4 4 4-4M5 20h14" />,
  upload: <path d="M12 15V4m-4 4l4-4 4 4M5 20h14" />,
  link: <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  search: <><circle cx="11" cy="11" r="6.8" /><path d="M16 16l4.5 4.5" /></>,
  trash: <path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5" />,
  edit: <path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4" />,
  panel: <><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M3 9h18M8 9v11" /></>,
  terminal: <path d="M5 7l5 5-5 5M12.5 17H19" />,
  file: <path d="M6 3.5h8l4 4V20.5H6V3.5zM14 3.5V8h4M9 12h6M9 15.5h4" />,
  restore: <path d="M4 10a8 8 0 1 1 2 6.5M4 4v6h6" />,
  cpu: <><rect x="6.5" y="6.5" width="11" height="11" rx="2.5" /><path d="M9.5 2v4M14.5 2v4M9.5 18v4M14.5 18v4M2 9.5h4M2 14.5h4M18 9.5h4M18 14.5h4" /></>,
  wifi: <path d="M3 9a14 14 0 0 1 18 0M6.5 12.8a8.5 8.5 0 0 1 11 0M9.8 16.3a3.5 3.5 0 0 1 4.4 0M12 20h.01" />,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" /></>,
  unlock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V7a4 4 0 0 1 7.7-1.5" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3L7 7M17 17l1.7 1.7M5.3 18.7L7 17M17 7l1.7-1.7" /></>,
  palette: <path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2-.9 2-1.8 0-.7-.4-1.2-.4-1.9 0-1 .8-1.8 2-1.8h1.4a3.5 3.5 0 0 0 3.5-3.6c0-4.4-3.8-7.9-8.5-7.9z" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.5h.01" /></>,
  alert: <path d="M12 3.5L2.5 20h19L12 3.5zM12 9.5v4.5M12 17.2h.01" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1-2.1 2.1-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.6V20h-3v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.8.3l-.1.1-2.1-2.1.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.6-1H3v-3h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1 2.1-2.1.1.1a1.7 1.7 0 0 0 1.8.3 1.7 1.7 0 0 0 1-1.6V3h3v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.8-.3l.1-.1 2.1 2.1-.1.1a1.7 1.7 0 0 0-.3 1.8 1.7 1.7 0 0 0 1.6 1h.1v3h-.1a1.7 1.7 0 0 0-1.6 1z" /></>,
  play: <path d="M8 5l11 7-11 7V5z" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M15 9V6a2.5 2.5 0 0 0-2.5-2.5H6A2.5 2.5 0 0 0 3.5 6v6.5A2.5 2.5 0 0 0 6 15h3" /></>,
  external: <path d="M14 4h6v6M20 4l-9 9M19 14v5.5A1.5 1.5 0 0 1 17.5 21H5.5A1.5 1.5 0 0 1 4 19.5v-12A1.5 1.5 0 0 1 5.5 6H11" />,
  activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5.5l3.5 2" /></>,
  cloud: <path d="M7 18.5h10.5a4.5 4.5 0 0 0 .5-9 6 6 0 0 0-11.5 1A4 4 0 0 0 7 18.5z" />,
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  sort: <path d="M7 5v14M4 8l3-3 3 3M17 19V5m-3 11l3 3 3-3" />,
  send: <path d="M21 3L3 10.5l7 2.5 2.5 7L21 3zM10 13l5-5" />,
  sparkle: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" />,
};

export const Icon: React.FC<{ name: IconName; size?: number; stroke?: number; className?: string; onClick?: () => void }> = ({
  name, size = 20, stroke = 1.9, className, onClick,
}) => (
  <svg
    className={className}
    onClick={onClick}
    style={onClick ? { cursor: 'pointer' } : undefined}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={stroke}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {PATHS[name] || PATHS.grid}
  </svg>
);
