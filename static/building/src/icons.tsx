// A small hand-drawn icon set: 24 px grid, 2 px stroke, round ends, drawn in the text colour.
// Icons are decoration only (aria-hidden): the word or the number next to them carries the meaning.

const PATHS = {
  camera: <><path d="M4 8h3.2l1.8-2.5h6L16.8 8H20v11H4z" /><circle cx="12" cy="13.2" r="3.4" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  crew: <><circle cx="9" cy="8.5" r="3" /><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0" /><circle cx="17" cy="9.5" r="2.4" /><path d="M15.8 14.3A4.5 4.5 0 0 1 21 18.8" /></>,
  ruler: <><rect x="2.5" y="8" width="19" height="8" rx="1.5" /><path d="M6.5 8v3M10 8v4.5M13.5 8v3M17 8v4.5" /></>,
  scale: <><path d="M12 4v15.5M7.5 19.5h9M5 7.5h14" /><path d="M5 7.5l-2.6 5.5a2.6 2.6 0 0 0 5.2 0z" /><path d="M19 7.5l-2.6 5.5a2.6 2.6 0 0 0 5.2 0z" /></>,
  warning: <><path d="M12 3.8L2.8 19.8h18.4z" /><path d="M12 10v4.4M12 17.1v.2" /></>,
  chat: <><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17A2.5 2.5 0 0 1 4 14.5z" /><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" /></>,
  pin: <><path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.4" /></>,
  eyeOff: <><path d="M3 12s3.4-6 9-6 9 6 9 6-3.4 6-9 6-9-6-9-6z" /><circle cx="12" cy="12" r="2.4" /><path d="M4.5 4.5l15 15" /></>,
  repeat: <><path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4" /><path d="M4.2 3.8v4.4h4.4" /></>,
  tag: <><path d="M3.5 12.5V4.5h8l9 9-8 8z" /><circle cx="8" cy="9" r="1.5" /></>,
  wrench: <path d="M14.8 3.6a5 5 0 0 0-4.4 7.1l-6.3 6.4a1.9 1.9 0 0 0 2.7 2.7l6.4-6.3a5 5 0 0 0 7.1-4.4l-2.9 1.6-2.4-.6-.6-2.4z" />,
  x: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.2" /></>,
  doc: <><path d="M6.5 3.5h7l4 4v13h-11z" /><path d="M13.5 3.5v4h4M9.5 12.5h5M9.5 16h5" /></>,
  pen: <><path d="M4 20l1-4.2L16.2 4.6a1.9 1.9 0 0 1 2.7 0l.5.5a1.9 1.9 0 0 1 0 2.7L8.2 19z" /><path d="M14 6.8l3.2 3.2" /></>,
  home: <><path d="M3.5 11.5L12 4l8.5 7.5" /><path d="M6 9.8V20h12V9.8" /><path d="M10 20v-5.5h4V20" /></>,
  spark: <path d="M12 3.5l1.9 5.1a2.5 2.5 0 0 0 1.5 1.5l5.1 1.9-5.1 1.9a2.5 2.5 0 0 0-1.5 1.5L12 20.5l-1.9-5.1a2.5 2.5 0 0 0-1.5-1.5L3.5 12l5.1-1.9a2.5 2.5 0 0 0 1.5-1.5z" />,
  chevron: <path d="M9.5 6l6 6-6 6" />,
  cube: <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9" /></>,
  key: <><circle cx="7.5" cy="16.5" r="4.5" /><path d="M10.7 13.3L20 4M16.5 7.5l3 3M13.5 10.5l2.5 2.5" /></>,
  sliders: <><path d="M4 7.5h8M18 7.5h2M4 16.5h2M12 16.5h8" /><circle cx="15" cy="7.5" r="2.5" /><circle cx="9" cy="16.5" r="2.5" /></>,
  plus: <path d="M12 5.5v13M5.5 12h13" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={`hl-ic${className ? ` ${className}` : ''}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}
