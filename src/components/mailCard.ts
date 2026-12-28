// The looks the two e-mail pages share (plans: card 440 wide at most, 28 inside, corners 24; heading 30/36, text 18/27,
// button 54 high). Text sizes in rem, so they follow the reader's text size; the rest in px. The short centered texts and
// the button's words are balanced, as every heading is: no word stands alone on the last line.
export const MAIL_CARD = "rounded-[24px] border border-border bg-surface p-[28px] text-center [overflow-wrap:anywhere]";
// At large text it grows only with the card's width, not at all on the narrowest phone, so that "Geschenk" or
// "berlangganan" stays one word.
export const MAIL_HEADING = "[font-size:min(1.875rem,clamp(30px,9vw,48px))] font-semibold leading-[1.2] text-text outline-none";
export const MAIL_TEXT = "text-balance text-[1.125rem] leading-[1.6875rem] text-text";
export const MAIL_NOTE = "text-balance text-[1.125rem] leading-[1.6875rem] text-muted";
export const MAIL_BUTTON_BOX = "flex min-h-[54px] w-full items-center justify-center text-balance rounded-[27px] px-[20px] py-[12px] text-center text-[1.125rem] font-semibold leading-[1.5rem]";
export const MAIL_BUTTON = `${MAIL_BUTTON_BOX} bg-accent text-on-accent hover:bg-accent-hover aria-disabled:cursor-default aria-disabled:opacity-60`;
