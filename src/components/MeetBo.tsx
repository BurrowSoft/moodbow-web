import { MeetBoFigure } from "./MeetBoFigure";

// Meet Bo on the home page (UX, 14 Dec: for the ad traffic that lands there), shown with Moodbow 2.0's
// line under Google Play's badge (play-live, app-bo-two and ai-live), and not on an iPhone or iPad. Bo is
// drawn from plans/bo2-design/Bo.dc.html (the
// Drop, sha 6462ce4d) as inline SVG; globals.css (.meet-bo) runs its idle loop and the 15 s mood cycle with
// CSS only, and only with no reduced-motion preference. The attributes below are Bo on Good, which is
// what reduced motion and the pause button (MeetBoFigure, WCAG 2.2.2) keep. Mood colours are the one palette (STEP_HEX, as the app's moodColors).
// The other 14 pets are small, still and whole (public/pets/*.svg, made from the same design files, each
// fitted to its own drawing, UX 14 Dec): the pictures are decorative and the names are text. Pet names are proper names, the same in every language.

export const PLUS_PETS = ["Mochi", "Fen", "Miso", "Tama", "Kuma", "Biscuit", "Momo", "Pico", "Truffle", "Sage", "Pip", "Sprout", "Lumi", "Arco"] as const;
// Moodbow 2.2's 12 new pets (UX, 21 Dec; plans/new-pets-2.2), after the 14 in the picker's order: made the
// same way from each pet's Good drawing, still, with glow off (Wisp's and Tsuki's halos too). Names
// approved by the owner, 21 Dec; the file is the name in lower case. Juni, the mango tree (22 Dec,
// plans/kiri-pet-2.2-spec.md), sits right after Rosie, as in the app; its file is the sketch's try A on Good.
export const NEW_PETS = ["Yuzu", "Wisp", "Sunny", "Tsuki", "Hazel", "Otto", "Kiki", "Rosie", "Juni", "Suki", "Mango", "Hachi"] as const;

// hat: the Christmas look (lib/christmas.ts). more: 2.2's pets too (app-two-two), with the body to match.
type MeetBoProps = { title: string; body: string; alt: string; pause: string; play: string; hat?: boolean; more?: boolean };

export function MeetBo({ title, body, alt, pause, play, hat, more = false }: MeetBoProps) {
  const pets: readonly string[] = more ? [...PLUS_PETS, ...NEW_PETS] : PLUS_PETS;
  return (
    <section aria-labelledby="home-meet-bo-title" className="mb-10 flex w-full max-w-[37.5rem] flex-col items-center text-center sm:mb-14" data-testid="home-meet-bo">
      <MeetBoFigure alt={alt} pauseLabel={pause} playLabel={play} hat={hat} />
      <h2 id="home-meet-bo-title" className="mt-4 leading-[1.333] [font-size:min(1.5rem,max(11vw,35px))] font-medium tracking-tight">
        {title}
      </h2>
      <p className="mt-3 max-w-[30rem] [font-size:min(0.9375rem,max(9.375vw,30px))] leading-relaxed text-muted">{body}</p>
      <ul className="mt-6 flex flex-wrap justify-center gap-x-3 gap-y-4" data-testid="home-meet-bo-pets">
        {pets.map((name) => (
          <li key={name} className="flex min-w-[4rem] flex-col items-center gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG; next/image adds nothing here */}
            <img src={`/pets/${name.toLowerCase()}.svg`} alt="" width={56} height={56} loading="lazy" decoding="async" className="h-[56px] w-[56px]" />
            <span translate="no" className="leading-[1.333] [font-size:min(0.75rem,max(7.5vw,24px))] text-muted">
              {name}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
