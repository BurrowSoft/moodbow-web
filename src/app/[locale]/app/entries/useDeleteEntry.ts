"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { entryGone } from "@/lib/journal/entryGone";
import { keepHelpCard } from "@/lib/safety/helpCardShown";
import { useAnnounce, useFocusTitleAfterLeaving } from "../Announcer";
import { deleteEntry, type DeleteState } from "./actions";

export const isRedirect = (e: unknown) => typeof (e as { digest?: unknown })?.digest === "string" && (e as { digest: string }).digest.startsWith("NEXT_REDIRECT");

// A delete's redirect back where the entry was opened from: it's gone (the
// app says "Entry deleted"). Not one to sign in (the session ended, nothing
// was deleted). The digest is "NEXT_REDIRECT;<type>;<url>;<status>;".
function deletedRedirect(e: unknown): boolean {
  if (!isRedirect(e)) return false;
  const url = (e as { digest: string }).digest.split(";")[2] ?? "";
  return !new URL(url, "https://moodbow.invalid").pathname.endsWith("/sign-in");
}

// An entry's Delete, for its page and its editor. A plain call, not useActionState: with that, React held every page change
// until Delete had answered, so a tab or a link tapped meanwhile did nothing. deleting: a second press does nothing, and the
// editor's Save waits; it stays on when the entry is gone, since the page goes too. failed: the page's own error line.
// The redirect isn't thrown on: Next follows it by itself, unless they've gone somewhere else meanwhile (UX, 25 Dec).
// then: what the caller does when the entry is gone, or when Delete failed; it runs after they've left the page, too. Neither
// when the session ended.
export function useDeleteEntry() {
  const t = useTranslations("entry");
  const router = useRouter();
  const announce = useAnnounce();
  const focusTitleAfterLeaving = useFocusTitleAfterLeaving();
  const [state, setState] = useState<"idle" | "deleting" | "failed">("idle");
  const remove = async (id: string, from: string, then?: { gone: () => void; failed: () => void }) => {
    if (state === "deleting") return;
    setState("deleting");
    const page = window.location.pathname;
    const form = new FormData();
    form.set("id", id);
    form.set("from", from);
    // offline or the request failed: nothing was deleted
    let next: DeleteState = { status: "error" };
    try {
      next = await deleteEntry({ status: "idle" }, form);
    } catch (e) {
      keepHelpCard(e);
      if (isRedirect(e)) {
        // The session ended: the page goes to sign-in.
        if (!deletedRedirect(e)) return;
        next = { status: "deleted" };
        if (window.location.pathname === page) focusTitleAfterLeaving?.();
      }
    }
    if (next.status === "error") {
      then?.failed();
      setState("failed");
      return;
    }
    then?.gone();
    if (next.status !== "deleted") return setState("idle");
    announce?.(t("entryDeletedAnnounce"));
    entryGone(router);
  };
  return { remove, deleting: state === "deleting", failed: state === "failed" };
}
