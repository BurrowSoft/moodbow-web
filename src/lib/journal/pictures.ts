import type { SupabaseClient } from "@supabase/supabase-js";

// Pictures for moments (035; spec "Pictures for moments" and "Pictures 035: build rulings"):
// up to 9 on an entry, added only while it's a moment and only with Plus; viewing, export and
// deleting always work. Files live in the private entry-pictures bucket; the browser only ever gets
// signed URLs of at most 5 minutes, made on the server per view, rendered with a plain <img>
// (never next/image's optimizer, which would cache the photos on Vercel).

export const PICTURES = {
  perEntry: 9,
  // What this browser makes of a picture. Bigger ones (up to 2,048 px) come from a page that was open
  // before, and stay as they are where they're stored.
  fullSide: 1600,
  sideMax: 2048,
  thumbSide: 400,
  // The first quality that brings the full picture under fullAim; the last one whatever it weighs.
  qualities: [0.8, 0.7, 0.6, 0.5],
  fullAim: 500 * 1024,
  // The bucket's limit is 3 MB a file; the encoder aims under it, and the two files together stay
  // under the platform's request limit.
  fileMax: 3 * 1024 * 1024,
  signedSeconds: 300,
  // The Timeline's row under an entry, and how many the export asks for at a time: few enough to be
  // fetched before their links end.
  inTimeline: 4,
  exportBatch: 25,
  bucket: "entry-pictures",
} as const;

export type EntryPicture = { id: string; width: number; height: number; created_at: string; full: string; thumb: string };

type Row = { id: string; entry_id: string; path: string; thumb_path: string; width: number; height: number; created_at: string };

// The server gives at most 1,000 rows to one read: one page after the other, in an order without ties.
const PAGE = 1000;
async function readRows<T>(supabase: SupabaseClient, columns: string, entryIds: string[]): Promise<T[] | null> {
  const rows: T[] = [];
  for (let at = 0; ; at += PAGE) {
    const { data, error } = await supabase.from("entry_pictures").select(columns).in("entry_id", entryIds).order("created_at").order("id").range(at, at + PAGE - 1);
    if (error || !Array.isArray(data)) return null;
    rows.push(...(data as unknown as T[]));
    if (data.length < PAGE) return rows;
  }
}

async function sign(supabase: SupabaseClient, paths: string[]): Promise<Map<string, string> | null> {
  const signed = await supabase.storage.from(PICTURES.bucket).createSignedUrls(paths, PICTURES.signedSeconds);
  if (signed.error || !signed.data) return null;
  return new Map(signed.data.filter((s) => s.path && s.signedUrl).map((s) => [s.path as string, s.signedUrl as string]));
}

// The pictures of these entries (the person's own, confirmed: RLS), each with short-lived signed
// URLs for the full picture and its thumbnail. null when they can't be read: the caller shows the
// entry without them, never someone else's and never a guess.
export async function readEntryPictures(supabase: SupabaseClient, entryIds: string[]): Promise<Map<string, EntryPicture[]> | null> {
  const out = new Map<string, EntryPicture[]>();
  if (entryIds.length === 0) return out;
  const rows = await readRows<Row>(supabase, "id, entry_id, path, thumb_path, width, height, created_at", entryIds);
  if (!rows || rows.length === 0) return rows && out;
  const url = await sign(supabase, rows.flatMap((r) => [r.path, r.thumb_path]));
  if (!url) return null;
  for (const r of rows) {
    const thumb = url.get(r.thumb_path);
    const full = url.get(r.path);
    if (!thumb || !full) continue;
    const list = out.get(r.entry_id) ?? [];
    list.push({ id: r.id, width: r.width, height: r.height, created_at: r.created_at, full, thumb });
    out.set(r.entry_id, list);
  }
  return out;
}

// For the Timeline: how many pictures each of these entries has, and the thumbnails of the first
// ones. Only those are signed. null as above.
export type EntryThumbs = { thumbs: string[]; count: number };
export async function readEntryThumbs(supabase: SupabaseClient, entryIds: string[]): Promise<Map<string, EntryThumbs> | null> {
  const out = new Map<string, EntryThumbs>();
  if (entryIds.length === 0) return out;
  const rows = await readRows<{ entry_id: string; thumb_path: string }>(supabase, "entry_id, thumb_path", entryIds);
  if (!rows || rows.length === 0) return rows && out;
  const paths = new Map<string, string[]>();
  for (const r of rows) paths.set(r.entry_id, [...(paths.get(r.entry_id) ?? []), r.thumb_path]);
  const url = await sign(supabase, [...paths.values()].flatMap((p) => p.slice(0, PICTURES.inTimeline)));
  if (!url) return null;
  for (const [id, all] of paths) {
    const thumbs = all.slice(0, PICTURES.inTimeline).flatMap((p) => url.get(p) ?? []);
    if (thumbs.length > 0) out.set(id, { thumbs, count: all.length });
  }
  return out;
}

// For the calendar: which of these entries have any. null as above.
export async function readEntriesWithPictures(supabase: SupabaseClient, entryIds: string[]): Promise<Set<string> | null> {
  if (entryIds.length === 0) return new Set();
  const rows = await readRows<{ entry_id: string }>(supabase, "entry_id", entryIds);
  return rows && new Set(rows.map((r) => r.entry_id));
}

// A JPEG carrying any metadata segment before its image data: APP1-APP15 (EXIF and XMP in APP1,
// IPTC in APP13, maker data elsewhere) or a comment (COM). The browser's canvas re-encode writes
// APP0 (JFIF) and, in Chromium, APP2 "ICC_PROFILE": the browser's own sRGB colour profile for the
// canvas, never the photo's (checked on a real Chromium canvas: E0 JFIF, E2 ICC_PROFILE, then the
// tables). So an APP2 that is exactly an ICC profile segment passes; anything else means the file
// didn't come through the re-encode, and the server refuses it (the Reviewer, #322). The marker
// segments are walked, not scanned for bytes; a file that can't be walked to its first scan (SOS)
// counts as carrying metadata.
const ICC = [0x49, 0x43, 0x43, 0x5f, 0x50, 0x52, 0x4f, 0x46, 0x49, 0x4c, 0x45, 0x00]; // "ICC_PROFILE\0"
const isIccSegment = (bytes: Uint8Array, at: number, length: number) => length >= 2 + ICC.length && ICC.every((c, k) => bytes[at + 4 + k] === c);
// An APP0 kept only when it is JFIF: a JFXX APP0 can carry a whole thumbnail JPEG (the Reviewer).
const JFIF = [0x4a, 0x46, 0x49, 0x46, 0x00]; // "JFIF\0"
const isJfifSegment = (bytes: Uint8Array, at: number, length: number) => length >= 2 + JFIF.length && JFIF.every((c, k) => bytes[at + 4 + k] === c);
export function hasMetadata(bytes: Uint8Array): boolean {
  // Anything the strip would take out (before, between or after the scans), or a file it refuses.
  const stripped = stripMetadata(bytes);
  return stripped === null || stripped.length !== bytes.length;
}
export const isJpeg = (bytes: Uint8Array) => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

// The size a picture is drawn at: its longest side at most `side`, never enlarged.
export function fitWithin(w: number, h: number, side: number): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

// The same file without its metadata (the Reviewer, #322: a server-side strip, so a browser whose
// canvas adds its own Exif, as Safari's CoreGraphics may, is never locked out). The whole file is
// walked: before and between scans, SOI, an APP0 that is exactly JFIF, an APP2 that is exactly an ICC profile and every table
// or frame segment (DQT, DHT, DRI, SOF, SOS...) are kept, and every other APP1-APP15 (EXIF, XMP,
// IPTC, MPF...) and COM is dropped; each scan's entropy data is copied as it is (FF 00 stuffing and
// RST0-7 belong to it) up to the next real marker; EOI is kept and is the end, so anything after it (a
// motion photo's MP4, a second JPEG with its own EXIF) is dropped. A file without an EOI, or one that
// can't be walked, gives null (it isn't stored).
export function stripMetadata(bytes: Uint8Array): Uint8Array | null {
  if (!isJpeg(bytes)) return null;
  const keep: Uint8Array[] = [bytes.subarray(0, 2)];
  let i = 2;
  let inScan = false;
  while (i < bytes.length) {
    if (inScan) {
      // Entropy data: up to an FF that starts a real marker (not 00 stuffing, an RSTn, or a fill FF).
      const start = i;
      while (i + 1 < bytes.length) {
        const next = bytes[i + 1];
        if (bytes[i] === 0xff && next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) break;
        i++;
      }
      if (i + 1 >= bytes.length) return null;
      keep.push(bytes.subarray(start, i));
      inScan = false;
      continue;
    }
    if (bytes[i] !== 0xff || i + 1 >= bytes.length) return null;
    let m = bytes[i + 1];
    while (m === 0xff && i + 2 < bytes.length) {
      i++;
      m = bytes[i + 1];
    }
    if (m === 0xd9) {
      keep.push(bytes.subarray(i, i + 2));
      const out = new Uint8Array(keep.reduce((n, k) => n + k.length, 0));
      let at = 0;
      for (const k of keep) {
        out.set(k, at);
        at += k.length;
      }
      return out;
    }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      keep.push(bytes.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 3 >= bytes.length) return null;
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (length < 2 || i + 2 + length > bytes.length) return null;
    const metadata =
      (m === 0xe0 && !isJfifSegment(bytes, i, length)) || (m >= 0xe1 && m <= 0xef && !(m === 0xe2 && isIccSegment(bytes, i, length))) || m === 0xfe;
    if (!metadata) keep.push(bytes.subarray(i, i + 2 + length));
    i += 2 + length;
    if (m === 0xda) inScan = true;
  }
  return null;
}
