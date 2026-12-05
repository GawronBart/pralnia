// Renders the app's icons from SVG with the Playwright Chromium already
// installed for tests: `npm run icons`. The washing machine is the one from the
// laundry plan in /zapisy (src/app/zapisy/laundry-plan.tsx, WasherIcon).
//   * icon-*.png, apple-touch-icon.png: the app and its notifications (colour);
//   * badge-*.png: the small icon in Android's status bar, white on transparent
//     (Android uses only the alpha channel, so an opaque image shows as a square);
//   * src/app/favicon.ico: the browser tab (a 32 px PNG inside an ICO);
//   * docs/wyglad/po/ikony-{jasny,ciemny}.png: a preview of all of them.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const PETROL = "#1f4e5f";
const PAPER = "#f5f2ec";
const P2 = "#00695c";
const P2_SOFT = "#dcefeb";

// The machine on a 40 x 48 grid (as WasherIcon), in colour.
const washer = `
  <rect x="1" y="1" width="38" height="46" rx="3.5" fill="${PAPER}"/>
  <rect x="5" y="5" width="30" height="7" rx="1.5" fill="${PETROL}"/>
  <rect x="8" y="7" width="8" height="3" rx="1" fill="${PAPER}"/>
  <circle cx="26" cy="8.5" r="1.4" fill="${PAPER}"/>
  <circle cx="30.5" cy="8.5" r="1.4" fill="${PAPER}"/>
  <circle cx="20" cy="30" r="11.5" fill="${P2_SOFT}" stroke="${PETROL}" stroke-width="3"/>
  <path d="M12.5 30 q3.75 -4 7.5 0 t7.5 0" fill="none" stroke="${P2}" stroke-width="2.5" stroke-linecap="round"/>`;

// The same machine as a white silhouette: panel, drum and wave cut out.
const silhouette = `
  <mask id="cut">
    <rect x="1" y="1" width="38" height="46" rx="3.5" fill="#fff"/>
    <rect x="5" y="5" width="30" height="7" rx="1.5" fill="#000"/>
    <rect x="8" y="7" width="8" height="3" rx="1" fill="#fff"/>
    <circle cx="26" cy="8.5" r="1.4" fill="#fff"/>
    <circle cx="30.5" cy="8.5" r="1.4" fill="#fff"/>
    <circle cx="20" cy="30" r="11.5" fill="none" stroke="#000" stroke-width="3.5"/>
    <path d="M12.5 30 q3.75 -4 7.5 0 t7.5 0" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round"/>
  </mask>
  <rect width="40" height="48" fill="#fff" mask="url(#cut)"/>`;

/** A square view centred on the machine (20, 24), `side` grid units wide. */
const view = (side) => `${20 - side / 2} ${24 - side / 2} ${side} ${side}`;

/** The machine on the petrol square; more `side` means more margin. */
const colourIcon = (side, rounded = false) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view(side)}">
  <rect x="${20 - side / 2}" y="${24 - side / 2}" width="${side}" height="${side}" ${rounded ? `rx="${side / 6}"` : ""} fill="${PETROL}"/>
  ${washer}
</svg>`;

const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view(52)}">${silhouette}</svg>`;

const targets = [
  { file: "public/icons/icon-192.png", size: 192, svg: colourIcon(64) },
  { file: "public/icons/icon-512.png", size: 512, svg: colourIcon(64) },
  // Maskable: everything inside the central 80 % circle.
  { file: "public/icons/icon-maskable-512.png", size: 512, svg: colourIcon(84) },
  { file: "public/icons/apple-touch-icon.png", size: 180, svg: colourIcon(68) },
  { file: "public/icons/badge-96.png", size: 96, svg: badge, transparent: true },
  { file: "public/icons/badge-72.png", size: 72, svg: badge, transparent: true },
  { file: "public/icons/icon-32.png", size: 32, svg: colourIcon(56, true), transparent: true },
];

/** An ICO file holding one PNG (all current browsers read PNG inside ICO). */
function ico(png, size) {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(1, 4); // one image
  header.writeUInt8(size, 6);
  header.writeUInt8(size, 7);
  header.writeUInt16LE(1, 10); // colour planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18); // offset of the image
  return Buffer.concat([header, png]);
}

mkdirSync("public/icons", { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
const pngs = {};
for (const t of targets) {
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${t.svg.replace("<svg ", `<svg width="${t.size}" height="${t.size}" `)}</body></html>`,
  );
  pngs[t.file] = await page.screenshot({ path: t.file, omitBackground: !!t.transparent });
  console.log(t.file);
}
writeFileSync("src/app/favicon.ico", ico(pngs["public/icons/icon-32.png"], 32));
console.log("src/app/favicon.ico");

// Preview at phone width: the icons on light and dark, the status bar badge
// enlarged on a checkerboard (transparent parts show the pattern), and a
// notification as Android draws it.
const dataUrl = (file) => `data:image/png;base64,${pngs[file].toString("base64")}`;
mkdirSync("docs/wyglad/po", { recursive: true });
for (const [name, bg, fg, bar] of [
  ["jasny", PAPER, "#1c2321", "#e7e2d8"],
  ["ciemny", "#131715", "#e8ebe9", "#2a312d"],
]) {
  await page.setViewportSize({ width: 375, height: 520 });
  await page.setContent(`
<html><body style="margin:0;padding:16px;background:${bg};color:${fg};font:14px/1.4 system-ui,sans-serif">
  <p style="margin:0 0 8px;font-weight:600">Ikona aplikacji i powiadomienia</p>
  <div style="display:flex;gap:16px;align-items:end">
    <img src="${dataUrl("public/icons/icon-192.png")}" width="96" height="96" style="border-radius:22px">
    <img src="${dataUrl("public/icons/icon-maskable-512.png")}" width="72" height="72" style="border-radius:50%">
    <img src="${dataUrl("public/icons/apple-touch-icon.png")}" width="60" height="60" style="border-radius:14px">
    <img src="${dataUrl("public/icons/icon-32.png")}" width="32" height="32">
  </div>
  <p style="margin:16px 0 8px;font-weight:600">Badge (pasek stanu, 96 i 72 px)</p>
  <div style="display:flex;gap:16px;align-items:end">
    ${["public/icons/badge-96.png", "public/icons/badge-72.png"]
      .map(
        (f) => `<div style="padding:8px;background:repeating-conic-gradient(#888 0 25%,#666 0 50%) 0 0/16px 16px">
          <img src="${dataUrl(f)}" width="${f.includes("96") ? 96 : 72}" height="${f.includes("96") ? 96 : 72}" style="display:block"></div>`,
      )
      .join("")}
    <div style="padding:6px 10px;background:#000;border-radius:6px;display:flex;gap:6px;align-items:center;color:#fff">
      <img src="${dataUrl("public/icons/badge-96.png")}" width="18" height="18"><span>15:42</span>
    </div>
  </div>
  <p style="margin:16px 0 8px;font-weight:600">Powiadomienie</p>
  <div style="background:${bar};border-radius:16px;padding:12px;display:flex;gap:12px">
    <img src="${dataUrl("public/icons/icon-192.png")}" width="40" height="40" style="border-radius:50%">
    <div><div style="display:flex;gap:6px;align-items:center;font-size:12px;opacity:.8">
      <img src="${dataUrl("public/icons/badge-96.png")}" width="14" height="14" style="${name === "jasny" ? "filter:invert(1)" : ""}">Pralnia DS3</div>
      <div style="font-weight:600">Pranie już wywieszone?</div>
      <div>Pralka 3, termin skończył się o 16:00. Kliknij „Wywieszam pranie”.</div>
      <div style="margin-top:6px;font-weight:600">Wywieszam pranie</div></div>
  </div>
</body></html>`);
  await page.screenshot({ path: `docs/wyglad/po/ikony-${name}.png` });
  console.log(`docs/wyglad/po/ikony-${name}.png`);
}
await browser.close();
