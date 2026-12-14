import { describe, expect, it } from "vitest";
import { iosFrom } from "@/lib/ios";

const iphone = (os: string, tail: string) =>
  `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${tail}`;
const SAFARI = "Version/16.4 Mobile/15E148 Safari/604.1";
const ipad = (version: string) =>
  `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Safari/605.1.15`;

describe("iosFrom", () => {
  it("knows an iPhone in Safari and other browsers", () => {
    expect(iosFrom(iphone("16_4", SAFARI), 5)).toEqual({ push: true, inApp: false });
    expect(iosFrom(iphone("18_6", "Version/26.0 Mobile/15E148 Safari/604.1"), 5)).toEqual({ push: true, inApp: false });
    expect(iosFrom(iphone("17_5", "CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1"), 5)).toEqual({ push: true, inApp: false });
  });

  it("has push from iOS 16.4", () => {
    expect(iosFrom(iphone("16_3_1", SAFARI), 5)?.push).toBe(false);
    expect(iosFrom(iphone("15_8", SAFARI), 5)?.push).toBe(false);
    expect(iosFrom(iphone("16_10", SAFARI), 5)?.push).toBe(true);
    expect(iosFrom(iphone("17_0", SAFARI), 5)?.push).toBe(true);
    expect(iosFrom("Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) Version/12.1 Mobile/15E148 Safari/604.1", 5)?.push).toBe(false);
    // An unknown version counts as new.
    expect(iosFrom("Mozilla/5.0 (iPhone) Safari/604.1", 5)?.push).toBe(true);
  });

  it("tells an iPad that says it is a Mac from a Mac", () => {
    expect(iosFrom(ipad("17.4"), 5)).toEqual({ push: true, inApp: false });
    expect(iosFrom(ipad("16.3"), 5)?.push).toBe(false);
    expect(iosFrom(ipad("17.4"), 0)).toBeNull();
  });

  it("knows a page opened inside another app", () => {
    expect(iosFrom(iphone("17_5", "Mobile/15E148 [FBAN/MessengerForiOS;FBAV/460.0]"), 5)?.inApp).toBe(true);
    expect(iosFrom(iphone("17_5", "Mobile/15E148 Instagram 330.0"), 5)?.inApp).toBe(true);
    expect(iosFrom(iphone("17_5", "Mobile/15E148"), 5)?.inApp).toBe(true);
  });

  it("leaves other devices alone", () => {
    expect(iosFrom("Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/126.0 Mobile Safari/537.36", 5)).toBeNull();
    expect(iosFrom("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0 Safari/537.36", 10)).toBeNull();
  });
});
