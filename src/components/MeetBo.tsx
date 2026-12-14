import { STEP_HEX } from "@/lib/journal/valueColours";

// Meet Bo on the home page (UX, 14 Dec: for the ad traffic that lands there), shown with Moodbow 2.0's
// line under the store badges (app-bo-two and ai-live). Bo is drawn from plans/bo2-design/Bo.dc.html (the
// Drop, sha 6462ce4d) as inline SVG; globals.css (.meet-bo) runs its idle loop and the 15 s mood cycle with
// CSS only, and only with no reduced-motion preference. The attributes below are Bo on Good, which is
// what reduced motion keeps. Mood colours are the one palette (STEP_HEX, as the app's moodColors).
// The other 14 pets are small still faces (public/pets/*.svg, made from the same design files): the
// pictures are decorative and the names are text. Pet names are proper names, the same in every language.

// Mood slots in the cycle's order, each with its STEP_HEX step: Good, Okay, Bad, Awful, Great.
const SLOTS = [4, 3, 2, 1, 5] as const;

export const PLUS_PETS = ["Mochi", "Fen", "Miso", "Tama", "Kuma", "Biscuit", "Momo", "Pico", "Truffle", "Sage", "Pip", "Sprout", "Lumi", "Arco"] as const;

export function MeetBo({ title, body, alt }: { title: string; body: string; alt: string }) {
  return (
    <section aria-labelledby="home-meet-bo-title" className="mb-10 flex w-full max-w-[37.5rem] flex-col items-center text-center sm:mb-14" data-testid="home-meet-bo">
      <BoFigure alt={alt} className="h-auto w-[140px] sm:w-[160px]" />
      <h2 id="home-meet-bo-title" className="mt-4 leading-[1.333] [font-size:min(1.5rem,max(11vw,35px))] font-medium tracking-tight">
        {title}
      </h2>
      <p className="mt-3 max-w-[30rem] [font-size:min(0.9375rem,max(9.375vw,30px))] leading-relaxed text-muted">{body}</p>
      <ul className="mt-6 flex flex-wrap justify-center gap-x-3 gap-y-4" data-testid="home-meet-bo-pets">
        {PLUS_PETS.map((name) => (
          <li key={name} className="flex min-w-[3.5rem] flex-col items-center gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG; next/image adds nothing here */}
            <img src={`/pets/${name.toLowerCase()}.svg`} alt="" width={44} height={44} loading="lazy" decoding="async" className="h-[44px] w-[44px]" />
            <span translate="no" className="leading-[1.333] [font-size:min(0.75rem,max(7.5vw,24px))] text-muted">
              {name}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// opacity on Good: on for Good's own layers, off for the rest.
const onGood = (slot: number) => (slot === 0 ? 1 : 0);

export function BoFigure({ alt, className }: { alt: string; className?: string }) {
  return (
    <svg viewBox="0 0 200 220" width={160} height={176} role="img" aria-label={alt} className={`meet-bo overflow-visible ${className ?? ""}`} data-testid="meet-bo-figure">
      <defs>
        <radialGradient id="meetbo-body" cx="0.36" cy="0.28" r="0.85">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.42" stopColor="#E6DAF8" />
          <stop offset="1" stopColor="#A68AD6" />
        </radialGradient>
        <filter id="meetbo-glow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="16" />
        </filter>
      </defs>
      {/* The glow in the mood's colour: one ellipse per mood, crossfading. */}
      <g filter="url(#meetbo-glow)" opacity={0.5}>
        {SLOTS.map((step, slot) => (
          <ellipse key={step} className={`mb-s${slot}`} cx="100" cy="124" rx="80" ry="80" fill={STEP_HEX[step - 1]} opacity={onGood(slot)} data-mood-step={step} />
        ))}
      </g>
      <ellipse className="mb-shadow" cx="100" cy="209" rx="56" ry="6" fill="#2A1F3D" opacity={0.14} />
      <g className="mb-squash">
        <g className="mb-sway">
          <g className="mb-breathe">
            <ellipse cx="80" cy="201" rx="15" ry="7" fill="#B49CE0" />
            <ellipse cx="120" cy="201" rx="15" ry="7" fill="#B49CE0" />
            <g className="mb-not-great" opacity={1}>
              <g className="mb-arm-l">
                <ellipse cx="44" cy="152" rx="10" ry="17" fill="#C3AEEA" transform="translate(-6 0) rotate(24 44 152)" />
              </g>
              <g className="mb-arm-r">
                <ellipse cx="156" cy="152" rx="10" ry="17" fill="#C3AEEA" transform="translate(6 0) rotate(-24 156 152)" />
              </g>
            </g>
            <g className="mb-s4" opacity={0}>
              <g className="mb-cheer-l">
                <ellipse cx="38" cy="102" rx="10" ry="18" fill="#C3AEEA" transform="translate(-8 0) rotate(-32 38 102)" />
              </g>
              <g className="mb-cheer-r">
                <ellipse cx="162" cy="102" rx="10" ry="18" fill="#C3AEEA" transform="translate(8 0) rotate(32 162 102)" />
              </g>
            </g>
            <path d="M100 30 C110 30 116 36 123 45 C140 67 166 98 166 138 C166 180 138 202 100 202 C62 202 34 180 34 138 C34 98 60 67 77 45 C84 36 90 30 100 30 Z" fill="url(#meetbo-body)" />
            <ellipse cx="82" cy="72" rx="15" ry="9" fill="#FFFFFF" opacity={0.6} transform="rotate(-32 82 72)" />
            <circle cx="95" cy="56" r="3.2" fill="#FFFFFF" opacity={0.7} />
            <g className="mb-cheek" opacity={0.65}>
              <ellipse cx="67" cy="137" rx="10" ry="6" fill="#F59AB0" />
              <ellipse cx="133" cy="137" rx="10" ry="6" fill="#F59AB0" />
            </g>
            <g className="mb-not-great" opacity={1}>
              <g className="mb-eye-y">
                <g className="mb-blink">
                  <g className="mb-glance">
                    <circle cx="78" cy="114" r="11.5" fill="#2A1F3D" />
                    <circle cx="122" cy="114" r="11.5" fill="#2A1F3D" />
                    <circle cx="81.5" cy="109.5" r="3.8" fill="#FFFFFF" />
                    <circle cx="125.5" cy="109.5" r="3.8" fill="#FFFFFF" />
                    <circle cx="74.5" cy="118.5" r="1.7" fill="#FFFFFF" opacity={0.85} />
                    <circle cx="118.5" cy="118.5" r="1.7" fill="#FFFFFF" opacity={0.85} />
                  </g>
                </g>
              </g>
            </g>
            <g className="mb-s4" opacity={0} fill="none" stroke="#2A1F3D" strokeWidth="5" strokeLinecap="round">
              <path d="M67 117 Q78 103 89 117" />
              <path d="M111 117 Q122 103 133 117" />
            </g>
            <g className="mb-low" opacity={0} fill="none" stroke="#2A1F3D" strokeWidth="4" strokeLinecap="round">
              <path d="M66 99 Q76 96 87 91" />
              <path d="M113 91 Q124 96 134 99" />
            </g>
            <g className="mb-s4" opacity={0}>
              <path d="M84 135 Q100 160 116 135 Q100 140 84 135 Z" fill="#2A1F3D" />
              <path d="M93 145 Q100 140 107 145 Q100 149 93 145 Z" fill="#F27E97" />
            </g>
            <path className="mb-s0" opacity={1} d="M88 138 Q100 150 112 138" fill="none" stroke="#2A1F3D" strokeWidth="4.5" strokeLinecap="round" />
            <path className="mb-s1" opacity={0} d="M91 143 Q100 145 109 142" fill="none" stroke="#2A1F3D" strokeWidth="4.5" strokeLinecap="round" />
            <path className="mb-s2" opacity={0} d="M90 148 Q100 139 110 148" fill="none" stroke="#2A1F3D" strokeWidth="4.5" strokeLinecap="round" />
            <path className="mb-s3" opacity={0} d="M86 151 Q100 136 114 151" fill="none" stroke="#2A1F3D" strokeWidth="4.5" strokeLinecap="round" />
            <g className="mb-s3" opacity={0} fill="#8FC3F0">
              <path className="mb-tear" d="M72 126 C68 132 68 136 72 136 C76 136 76 132 72 126 Z" />
              <path className="mb-tear mb-tear-late" d="M128 126 C124 132 124 136 128 136 C132 136 132 132 128 126 Z" />
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
