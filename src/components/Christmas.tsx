// The Christmas look's drawings (when and where it shows: lib/christmas.ts). All decoration: hidden from screen readers, no
// taps, no layout. The lights and the hat are those of the app's Christmas icon and store banner; the yellow is a lamp's,
// not the mood colour (valueColours.ts).

const LIGHTS = ["#D93D4A", "#3BA36B", "#6FA8E0", "#F2B632"];
const WIRE = "#6E6585";

/** A string of small lights along the top edge of its (positioned) parent: 22 px high, over the padding there. */
export function LightString() {
  return (
    <svg aria-hidden="true" data-testid="christmas-lights" className="pointer-events-none absolute inset-x-0 top-0 h-[22px] w-full print:hidden">
      <defs>
        <pattern id="christmas-lights" width="176" height="22" patternUnits="userSpaceOnUse">
          <path d="M0 2 Q44 13 88 2 Q132 13 176 2" fill="none" stroke={WIRE} strokeWidth="1.2" />
          {LIGHTS.map((colour, i) => (
            <g key={colour} transform={`translate(${22 + i * 44} 6)`} fill={colour}>
              <circle cy="6" r="8" opacity="0.2" />
              <rect x="-1.5" y="-0.5" width="3" height="3" fill={WIRE} />
              <ellipse cy="6" rx="2.8" ry="4" />
            </g>
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="22" fill="url(#christmas-lights)" />
    </svg>
  );
}

// The string on the home page's moodbow (MoodbowArc: centre 150, 150, outer edge 144): it hangs in eight loops.
const LOOPS = 8;
const at = (degrees: number, r: number) => {
  const a = (degrees * Math.PI) / 180;
  return `${(150 - r * Math.cos(a)).toFixed(1)} ${(150 - r * Math.sin(a)).toFixed(1)}`;
};
const loop = (i: number) => 5 + (i * 170) / LOOPS;

export function ArcLights() {
  return (
    <svg aria-hidden="true" data-testid="christmas-arc-lights" viewBox="0 0 300 152" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible print:hidden">
      <path
        d={`M${at(loop(0), 143)}${Array.from({ length: LOOPS }, (_, i) => ` Q${at(loop(i + 0.5), 130)} ${at(loop(i + 1), 143)}`).join("")}`}
        fill="none"
        stroke="#4A4257"
        strokeWidth="1"
      />
      {Array.from({ length: LOOPS }, (_, i) => (
        <g key={i} transform={`translate(${at(loop(i + 0.5), 138)}) rotate(${(loop(i + 0.5) - 90).toFixed(1)})`} fill={LIGHTS[i % LIGHTS.length]}>
          <circle cy="5.5" r="7" opacity="0.28" />
          <rect x="-1.5" y="-0.5" width="3" height="3" fill="#4A4257" />
          <ellipse cy="5.5" rx="2.7" ry="3.8" stroke="#FFFFFF" strokeWidth="0.5" />
        </g>
      ))}
    </svg>
  );
}

// x in % of the width, y in px. Beside the logo on phones, and beside the text column (600 px) on wider screens.
const FLAKES: { x: number; y: number; size: number; at?: string }[] = [
  { x: 5, y: 46, size: 15 },
  { x: 15, y: 104, size: 11 },
  { x: 27, y: 30, size: 12 },
  { x: 71, y: 52, size: 11 },
  { x: 84, y: 28, size: 13 },
  { x: 94, y: 92, size: 16 },
  { x: 3, y: 230, size: 16, at: "hidden md:block" },
  { x: 7, y: 370, size: 12, at: "hidden md:block" },
  { x: 2.5, y: 510, size: 14, at: "hidden md:block" },
  { x: 95, y: 220, size: 12, at: "hidden md:block" },
  { x: 92, y: 350, size: 16, at: "hidden md:block" },
  { x: 96, y: 490, size: 13, at: "hidden md:block" },
  { x: 13, y: 180, size: 13, at: "hidden lg:block" },
  { x: 14, y: 440, size: 15, at: "hidden lg:block" },
  { x: 85, y: 170, size: 15, at: "hidden lg:block" },
  { x: 86, y: 430, size: 12, at: "hidden lg:block" },
];

/** A few thin snowflakes behind the first screen. They drift in once, for under 5 seconds, then rest (globals.css): movement that
 * went on would need a pause button (WCAG 2.2.2). With reduced motion they are simply there. */
export function Snowflakes() {
  return (
    <div aria-hidden="true" data-testid="christmas-snow" className="christmas-snow pointer-events-none absolute inset-x-0 top-0 -z-10 h-[560px] overflow-hidden print:hidden">
      {FLAKES.map(({ x, y, size, at }, i) => (
        <svg
          key={i}
          viewBox="-7 -7 14 14"
          width={size}
          height={size}
          className={`christmas-flake absolute ${at ?? ""}`}
          style={{ left: `${x}%`, top: y, animationDelay: `${(i % 4) * 0.1}s` }}
        >
          <path d="M0 -6V6M-5.2 -3L5.2 3M-5.2 3L5.2 -3" fill="none" stroke="currentColor" strokeWidth="0.9" strokeLinecap="round" />
        </svg>
      ))}
    </div>
  );
}

/** The app icon's Santa hat, in the icon's own units: its brim is 20 wide, centred on x 42.5, its top at y 33.2. On the light ground the white trim gets a darker edge (globals.css, .christmas-trim). */
function Hat() {
  return (
    <>
      <path d="M34.5 35.5 C37 27 44 22.5 51 21.5 C55 21 58 22.5 59.5 25 C56 24.6 53.5 26 52 29 L50.5 35.5 Z" fill="#D93D4A" />
      <rect x="32.5" y="33.2" width="20" height="5.2" rx="2.6" className="christmas-trim" fill="#FFFFFF" stroke="#EADFD6" strokeWidth="0.4" />
      <circle cx="60" cy="25.6" r="2.9" className="christmas-trim" fill="#FFFFFF" stroke="#EADFD6" strokeWidth="0.4" />
    </>
  );
}

/** The hat on the logo's m, where the app's Christmas icon has it: laid over the stacked logo (462 x 340) by its positioned parent. */
export function LogoHat() {
  return (
    <svg aria-hidden="true" data-testid="christmas-logo-hat" viewBox="0 0 462 340" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible print:hidden">
      <g transform="translate(85.4 20) scale(5.3926) translate(-27 -36.643)">
        <Hat />
      </g>
    </svg>
  );
}

/** The hat on Bo's head, in Bo's drawing (BoFigure: 200 x 220): inside his breathing group, so it moves with him. */
export function BoHat() {
  return (
    <g data-testid="christmas-bo-hat" transform="translate(100 62) scale(4.6) translate(-42.5 -33.2)">
      <Hat />
    </g>
  );
}
