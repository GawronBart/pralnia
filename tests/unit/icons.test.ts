import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The icons come from `npm run icons` (scripts/generate-icons.mjs).
function png(file: string) {
  const data = readFileSync(file);
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20), colourType: data[25] };
}

describe("notification icons", () => {
  it("the status bar badge has transparency (Android draws only its alpha), in two sizes", () => {
    // Colour type 6 = RGBA; an opaque image shows as a white square.
    expect(png("public/icons/badge-96.png")).toEqual({ width: 96, height: 96, colourType: 6 });
    expect(png("public/icons/badge-72.png")).toEqual({ width: 72, height: 72, colourType: 6 });
  });

  it("the app and notification icons have the sizes the manifest names", () => {
    expect(png("public/icons/icon-192.png")).toMatchObject({ width: 192, height: 192 });
    expect(png("public/icons/icon-512.png")).toMatchObject({ width: 512, height: 512 });
    expect(png("public/icons/icon-maskable-512.png")).toMatchObject({ width: 512, height: 512 });
    expect(png("public/icons/apple-touch-icon.png")).toMatchObject({ width: 180, height: 180 });
  });
});
