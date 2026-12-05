import { describe, expect, it } from "vitest";
import { isCurrentKey, urlBase64ToUint8Array } from "@/lib/push-key";
import { pushFailureDetail } from "@shared/reminders";

describe("urlBase64ToUint8Array", () => {
  it("decodes URL-safe base64 without padding", () => {
    expect([...urlBase64ToUint8Array("AQID_-8")]).toEqual([1, 2, 3, 255, 239]);
  });
});

describe("isCurrentKey", () => {
  const current = new Uint8Array([4, 1, 2, 3]);

  it("accepts the same key", () => {
    expect(isCurrentKey(new Uint8Array([4, 1, 2, 3]).buffer, current)).toBe(true);
  });

  it("spots a subscription made with another key", () => {
    expect(isCurrentKey(new Uint8Array([4, 1, 2, 9]).buffer, current)).toBe(false);
    expect(isCurrentKey(new Uint8Array([4, 1, 2]).buffer, current)).toBe(false);
  });

  it("leaves alone a browser that does not report the key", () => {
    expect(isCurrentKey(null, current)).toBe(true);
    expect(isCurrentKey(undefined, current)).toBe(true);
  });
});

describe("pushFailureDetail", () => {
  it("keeps the status and the start of the push service's answer", () => {
    expect(
      pushFailureDetail(
        403,
        "the VAPID credentials in the authorization header do not correspond to the credentials used to create the subscriptions.\n",
      ),
    ).toBe(
      "HTTP 403: the VAPID credentials in the authorization header do not correspond to the credentials used to create the subscriptions.",
    );
  });

  it("shortens long answers and copes with an empty one", () => {
    expect(pushFailureDetail(500, "x".repeat(1000))).toBe(`HTTP 500: ${"x".repeat(200)}`);
    expect(pushFailureDetail(410, "  ")).toBe("HTTP 410");
  });
});
