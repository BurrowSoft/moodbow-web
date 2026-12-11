import { describe, expect, it } from "vitest";
import { deviceFrom } from "./DeviceOnly";

describe("deviceFrom", () => {
  it("iPhone, iPad and iPod are ios", () => {
    expect(deviceFrom("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15")).toBe("ios");
    expect(deviceFrom("Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X)")).toBe("ios");
    expect(deviceFrom("Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X)")).toBe("ios");
  });

  it("an iPad that reports as a Mac with touch is ios; a plain Mac is other", () => {
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
    expect(deviceFrom(mac, true)).toBe("ios");
    expect(deviceFrom(mac)).toBe("other");
  });

  it("Android phones are android", () => {
    expect(deviceFrom("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36")).toBe("android");
  });

  it("a computer is other", () => {
    expect(deviceFrom("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36")).toBe("other");
  });
});
