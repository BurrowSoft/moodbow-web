// @vitest-environment node
import { describe, expect, it } from "vitest";
import { GET } from "./route";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const PLAY = "https://play.google.com/store/apps/details?id=com.burrowsoft.moodbow";
const go = (query: string, ua = ANDROID) => {
  const res = GET(new Request(`https://www.moodbow.com/api/get${query}`, { headers: { "user-agent": ua } }));
  return { status: res.status, to: res.headers.get("location"), cache: res.headers.get("cache-control") };
};

describe("/api/get, the video smart link", () => {
  it("Android: Play in the video's language, with the label as the install referrer", () => {
    expect(go("?c=en-portrait")).toEqual({ status: 302, to: `${PLAY}&hl=en&referrer=utm_source%3Dyoutube%26utm_campaign%3Den-portrait`, cache: "no-store" });
    expect(go("?c=pt-BR-wide").to).toBe(`${PLAY}&hl=pt-BR&referrer=utm_source%3Dyoutube%26utm_campaign%3Dpt-BR-wide`);
    expect(go("?c=th-wide&s=instagram").to).toBe(`${PLAY}&hl=th&referrer=utm_source%3Dinstagram%26utm_campaign%3Dth-wide`);
  });

  it("iPhone and iPad: the home page in the label's language, with the label as the visit's campaign", () => {
    expect(go("?c=en-portrait", IPHONE)).toEqual({ status: 302, to: "/en?utm_source=youtube&utm_campaign=en-portrait", cache: "no-store" });
    expect(go("?c=pt-BR-wide&s=instagram", IPHONE).to).toBe("/pt-br?utm_source=instagram&utm_campaign=pt-BR-wide");
    expect(go("?c=de", IPHONE).to).toBe("/de?utm_source=youtube&utm_campaign=de");
    expect(go("?c=pilot-1", IPHONE).to).toBe("/?utm_source=youtube&utm_campaign=pilot-1");
    expect(go("", IPHONE.replace("iPhone; CPU iPhone", "iPad; CPU")).to).toBe("/");
    // A label that isn't one is dropped, never echoed.
    expect(go("?c=a%20b%26x%3Dy", IPHONE).to).toBe("/");
    expect(go("?c=en-wide&s=bad%20source", IPHONE).to).toBe("/en?utm_source=youtube&utm_campaign=en-wide");
  });

  it("no label, or a label that isn't one: the plain listing, nothing echoed", () => {
    expect(go("").to).toBe(PLAY);
    expect(go("?c=a%20b%26x%3Dy").to).toBe(PLAY);
    expect(go(`?c=${"x".repeat(65)}`).to).toBe(PLAY);
    expect(go("?c=en-wide&s=bad%20source").to).toBe(`${PLAY}&hl=en&referrer=utm_source%3Dyoutube%26utm_campaign%3Den-wide`);
  });

  it("an unknown language prefix keeps the label but adds no hl", () => {
    expect(go("?c=pilot-1").to).toBe(`${PLAY}&referrer=utm_source%3Dyoutube%26utm_campaign%3Dpilot-1`);
  });
});
