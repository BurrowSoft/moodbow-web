import type { CSSProperties } from "react";

// The gift from the e-mail, drawn so that its lid can go up (globals.css, .gift-box). Closed, it's the e-mail's own
// drawing. A scene of 232 x 132 px, the card's inner width on a 320 px phone: the box in the middle, 132 px wide.
export type Box = "closed" | "opening" | "open";

const PAW = (
  <>
    <ellipse cx="4.6" cy="11" rx="2.2" ry="2.8" transform="rotate(-20 4.6 11)" />
    <ellipse cx="9" cy="6.2" rx="2.3" ry="3.1" />
    <ellipse cx="15" cy="6.2" rx="2.3" ry="3.1" />
    <ellipse cx="19.4" cy="11" rx="2.2" ry="2.8" transform="rotate(20 19.4 11)" />
    <path d="M12 11.4c-3 0-6 3.3-6 6.2 0 1.9 1.4 2.9 3 2.9 1.2 0 2-.5 3-.5s1.8.5 3 .5c1.6 0 3-1 3-2.9 0-2.9-3-6.2-6-6.2z" />
  </>
);
const STAR = <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8-6.1-3.4-6.1 3.4 1.4-6.8-5.1-4.7 6.9-.8z" />;

// Seven small things, by their middle: paw prints and stars around the box.
const OUT = [
  { paw: true, x: 12, y: 94, size: 18, turn: -20 },
  { paw: false, x: 34, y: 62, size: 15, turn: -8 },
  { paw: true, x: 14, y: 30, size: 21, turn: -14 },
  { paw: false, x: 52, y: 4, size: 17, turn: 10 },
  { paw: true, x: 178, y: 0, size: 19, turn: 14 },
  { paw: false, x: 200, y: 26, size: 16, turn: -6 },
  { paw: true, x: 223, y: 2, size: 18, turn: 22 },
];
// Where they come from: the open box.
const MOUTH = { x: 116, y: 60 };

export function GiftBox({ box, bo }: { box: Box; bo: boolean }) {
  return (
    <div className="gift-box flex justify-center" data-testid="gift-box" data-box={box} aria-hidden="true">
      <div className="relative h-[132px] w-[232px] flex-none">
        <svg width="232" height="132" viewBox="0 0 232 132" className="block overflow-visible">
          {OUT.map(({ paw, x, y, size, turn }) => (
            <g key={`${x}-${y}`} transform={`translate(${x - size / 2} ${y - size / 2})`}>
              <g className="gift-out" style={{ "--from-x": `${MOUTH.x - x}px`, "--from-y": `${MOUTH.y - y}px` } as CSSProperties}>
                <g transform={`scale(${size / 24}) rotate(${turn} 12 12)`} fill={paw ? "var(--accent)" : "#F0AE33"}>
                  {paw ? PAW : STAR}
                </g>
              </g>
            </g>
          ))}
          <g transform="translate(50 0) scale(1.73684)">
            <rect x="11" y="33" width="54" height="37" rx="6" fill="#A8456A" />
            <rect x="11" y="33" width="54" height="7" fill="#8C3556" />
            <rect x="32" y="33" width="12" height="37" fill="#FFC857" />
            <g className="gift-lid">
              <rect x="6" y="21" width="64" height="16" rx="5" fill="#C65C84" />
              <rect x="32" y="21" width="12" height="16" fill="#FFC857" />
              <path d="M38 21C28 22 17 19 18 11.500C19 5 28 5 32 10C35 13.500 37 17 38 21z" fill="#FFD983" />
              <path d="M38 21C48 22 59 19 58 11.500C57 5 48 5 44 10C41 13.500 39 17 38 21z" fill="#FFD983" />
              <circle cx="38" cy="20" r="5" fill="#F0AE33" />
            </g>
          </g>
        </svg>
        {/* Bo, beside the box: there from the tap on, so the picture has loaded when it comes up. */}
        {bo && (
          // eslint-disable-next-line @next/next/no-img-element -- the e-mail's own picture, one small file
          <img src="/email/2027/bo.png" alt="" width={88} height={89} className="gift-bo absolute bottom-0 left-[144px] sm:left-[172px]" />
        )}
      </div>
    </div>
  );
}
