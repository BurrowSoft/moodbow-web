// @vitest-environment node
import { describe, expect, it } from "vitest";
import conditions from "../../content/conditions.json";
import { liveStores, openAppFallback, openAppIntent, PLAY_URL } from "./stores";

describe("openAppIntent (decision 216, app PR C's moodbow://app/me/backup)", () => {
  it("the prod app on Production, the staging app elsewhere; the fallback encoded", () => {
    expect(openAppIntent(true, PLAY_URL)).toBe(
      "intent://app/me/backup#Intent;scheme=moodbow;package=com.burrowsoft.moodbow;S.browser_fallback_url=https%3A%2F%2Fplay.google.com%2Fstore%2Fapps%2Fdetails%3Fid%3Dcom.burrowsoft.moodbow;end",
    );
    const page = "https://www.moodbow.com/th/email-confirmed?result=email_changed&app=missing";
    expect(openAppIntent(false, page)).toContain("package=com.burrowsoft.moodbow.staging;");
    expect(decodeURIComponent(openAppIntent(false, page).match(/S\.browser_fallback_url=([^;]+)/)![1])).toBe(page);
  });

  it("the fallback: this page without the button while Play isn't public; Play once play-live is met", () => {
    expect(openAppFallback(false, "https://www.moodbow.com/email-confirmed")).toBe("https://www.moodbow.com/email-confirmed?result=email_changed&app=missing");
    expect(openAppFallback(true, "https://www.moodbow.com/email-confirmed")).toBe(PLAY_URL);
  });
});

describe("liveStores (decision 185)", () => {
  it("Google Play by its condition, and no other store, whatever is met", () => {
    expect(liveStores(() => false)).toEqual({ play: false });
    expect(liveStores((id) => id === "play-live")).toEqual({ play: true });
    expect(liveStores(() => true)).toEqual({ play: true });
  });

  it("the Play link is the listing, and its condition exists", () => {
    expect(PLAY_URL).toBe("https://play.google.com/store/apps/details?id=com.burrowsoft.moodbow");
    expect(conditions).toHaveProperty("play-live");
  });
});
