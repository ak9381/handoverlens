// SmartSnagFix's own icon set, drawn like marks on a drawing: a 20 px grid, a 1.5 px technical-pen line with square
// ends and mitred corners, straight lines and 45 degree angles first, curves only where the object is round (clock,
// lens, pin head, rings). Solid fills only for the status rings and a few marks. Drawn at 16 and 20 px; the status
// rings also at 10 px. The stroke does not scale (styles.css sets vector-effect), so every size keeps the same pen.
// Icons are decoration only (aria-hidden): the word or the number next to them carries the meaning.

const F = { fill: 'currentColor' } as const;

const PATHS = {
  camera: <><path d="M2.5 6.5H6L7.5 4h5L14 6.5h3.5V16h-15z" /><circle cx="10" cy="11" r="3" /><path d="M14.5 9h1" /></>,
  lock: <><path d="M6.5 9V5.5L8 4h4l1.5 1.5V9" /><path d="M4 9h12v8.5H4z" /><path d="M10 12v2.5" /></>,
  check: <path d="M4 10.5l4 4 8-9" />,
  clock: <><circle cx="10" cy="10" r="7.25" /><path d="M10 5.5V10h3.5" /></>,
  crew: <><circle cx="7.5" cy="6.5" r="2.5" /><path d="M2.5 17v-3l2-2h6l2 2v3" /><circle cx="14" cy="7" r="2" /><path d="M14.5 12h1l2 2v3" /></>,
  ruler: <><path d="M2 7h16v6H2z" /><path d="M5 7v2.5M8 7v3.5M11 7v2.5M14 7v3.5" /></>,
  scale: <><path d="M10 3.5v13M6 16.5h8M3.5 6h13" /><path d="M1.5 11l2-5 2 5zM14.5 11l2-5 2 5z" /></>,
  warning: <><path d="M10 2.5l8.5 14.5h-17z" /><path d="M10 8v3.5M10 13.5v1" /></>,
  chat: <><path d="M2.5 3.5h15v10H8l-3.5 3v-3h-2z" /><path d="M6 7.5h8M6 10h5" /></>,
  pin: <><path d="M10 18.5l-4.6-7.9a5.5 5.5 0 1 1 9.2 0z" /><circle cx="10" cy="7.5" r="2" /></>,
  eyeOff: <><path d="M1.5 10l4-4.5h9l4 4.5-4 4.5h-9z" /><circle cx="10" cy="10" r="2.25" /><path d="M3 17L17 3" /></>,
  repeat: <><path d="M4.5 9.5V4.5h11v11H8" /><path d="M10.5 13l-2.5 2.5 2.5 2.5" /></>,
  tag: <><path d="M2.5 2.5H10l7.5 7.5-7.5 7.5-7.5-7.5z" /><path d="M5.5 5.5h2v2h-2z" {...F} /></>,
  wrench: <path d="M2.5 16l6.8-6.8-.8-3 3.2-3.2 2.5.3L12 5.5 14.5 8l2.2-2.2.3 2.5-3.2 3.2-3-.8L4 17.5z" />,
  x: <path d="M4.5 4.5l11 11M15.5 4.5l-11 11" />,
  play: <path d="M6.5 4l9.5 6-9.5 6z" {...F} />,
  search: <><circle cx="8.5" cy="8.5" r="5.25" /><path d="M12.5 12.5l5 5" /></>,
  info: <><circle cx="10" cy="10" r="7.25" /><path d="M8.5 9H10v4.5M8 13.5h4M10 6v1" /></>,
  doc: <><path d="M4.5 2.5H12L15.5 6v11.5h-11z" /><path d="M12 2.5V6h3.5M7 10h6M7 13h6" /></>,
  pen: <><path d="M3 17l.8-3.5 9.7-9.7 2.7 2.7-9.7 9.7z" /><path d="M11.5 5.8l2.7 2.7" /></>,
  home: <><path d="M2.5 9.5L10 3l7.5 6.5" /><path d="M4.5 8v9h11V8" /><path d="M8.5 17v-5h3v5" /></>,
  chevron: <path d="M7.5 4.5L13 10l-5.5 5.5" />,
  cube: <><path d="M10 2.5l7 3.75v7.5L10 17.5l-7-3.75v-7.5z" /><path d="M3 6.25L10 10l7-3.75M10 10v7.5" /></>,
  key: <><circle cx="6.5" cy="13.5" r="3.5" /><path d="M9 11l8-8M14 6l2 2M11.5 8.5l1.5 1.5" /></>,
  sliders: <><path d="M2.5 6h15M2.5 14h15" /><path d="M10.5 4h3v4h-3zM5.5 12h3v4h-3z" {...F} /></>,
  plus: <path d="M10 4v12M4 10h12" />,
  list: <><path d="M7 5.5h10.5M7 10h10.5M7 14.5h10.5" /><path d="M2.5 4.5h2v2h-2zM2.5 9h2v2h-2zM2.5 13.5h2v2h-2z" {...F} /></>,
  /* The status rings: hollow (open), half (being fixed), full (ready to sign). */
  ringOpen: <circle cx="10" cy="10" r="6.5" />,
  ringHalf: <><circle cx="10" cy="10" r="6.5" /><path d="M10 3.5a6.5 6.5 0 0 0 0 13z" {...F} /></>,
  ringFull: <circle cx="10" cy="10" r="6.5" {...F} />,
  /* A flat rule: "no defect", nothing to show. */
  dash: <path d="M5 10h10" />,
  caretDown: <path d="M5.5 8h9L10 13z" {...F} />,
  download: <><path d="M10 3v9.5M6 9l4 4 4-4" /><path d="M3.5 14.5V17h13v-2.5" /></>,
  witness: <><path d="M1.5 10l4-5h9l4 5-4 5h-9z" /><path d="M6.5 8l1.5 4.5 2-3 2 3L13.5 8" /></>,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={`hl-ic${className ? ` ${className}` : ''}`} width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="square" strokeLinejoin="miter" strokeMiterlimit={4} aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}
