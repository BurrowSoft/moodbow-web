// An import can end after they've left Me. If a note it wrote, or may have written, matched, the quiet line with its help
// button waits for Me's Import section (UX, 25 Dec: these are older notes, not how they feel now, so no card over the page
// they're on). It goes straight there if they're already back. Handed over once, to the person who imported, in this tab's
// memory only: a reload forgets it.
type Section = { uid: string; show: () => void };
let waiting: string | null = null;
let section: Section | null = null;

export function keepImportHelp(uid: string): void {
  if (section?.uid === uid) section.show();
  else waiting = uid;
}

// The Import section on screen: shows the line now if one waits, or when one comes. Returns how it stops.
export function onImportHelp(uid: string, show: () => void): () => void {
  const mine = { uid, show };
  section = mine;
  if (waiting === uid) show();
  // Shown, or someone else's, who has signed out: gone either way.
  waiting = null;
  return () => {
    if (section === mine) section = null;
  };
}
