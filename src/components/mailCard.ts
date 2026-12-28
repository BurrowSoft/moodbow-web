// The looks the two e-mail pages share (plans: card 440 wide at most, 28 inside, corners 24; heading 30/36, text 18/27,
// button 54 high). Text sizes in rem, so they follow the reader's text size; the rest in px.
export const MAIL_CARD = "rounded-[24px] border border-border bg-surface p-[28px] text-center [overflow-wrap:anywhere]";
export const MAIL_HEADING = "text-[1.875rem] font-semibold leading-[2.25rem] text-text outline-none";
export const MAIL_TEXT = "text-[1.125rem] leading-[1.6875rem] text-text";
export const MAIL_NOTE = "text-[1.125rem] leading-[1.6875rem] text-muted";
export const MAIL_BUTTON_BOX = "flex min-h-[54px] w-full items-center justify-center rounded-[27px] px-[20px] py-[12px] text-center text-[1.125rem] font-semibold leading-[1.5rem]";
export const MAIL_BUTTON = `${MAIL_BUTTON_BOX} bg-accent text-on-accent hover:bg-accent-hover aria-disabled:cursor-default aria-disabled:opacity-60`;
