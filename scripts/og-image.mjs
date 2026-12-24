// Draws the pictures shown when a page is shared. Run: node scripts/og-image.mjs
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const PICTURES = [
  { file: "og-image.png", title: "Lars Moelleken", subtitle: "Senior PHP Developer &amp; Software Architect", details: "PHP 8 · PHPStan max · Legacy Modernization · Agent Engineering", address: "voku.github.io/Lars_Moelleken_CV" },
  { file: "og-check-de.png", title: "CV-Check", subtitle: "Versteckten Text in Lebensläufen finden", details: "PDF und HTML · kostenlos · die Datei bleibt auf Ihrem Gerät", address: "voku.github.io/Lars_Moelleken_CV/check" },
  { file: "og-check-en.png", title: "CV Check", subtitle: "Find hidden text in CVs and résumés", details: "PDF and HTML · free · the file stays on your device", address: "voku.github.io/Lars_Moelleken_CV/en/check" },
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const { file, title, subtitle, details, address } of PICTURES) {
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; width: 1200px; height: 630px; box-sizing: border-box; padding: 84px 88px; background: #0f172a; color: #f8fafc;
    font-family: Inter, "Liberation Sans", Arial, sans-serif; display: flex; flex-direction: column; justify-content: space-between; }
  h1 { margin: 0; font-size: 96px; line-height: 1.05; letter-spacing: -2px; }
  h2 { margin: 24px 0 0; font-size: 42px; font-weight: 500; color: #38bdf8; }
  p { margin: 0; font-size: 32px; color: #cbd5e1; }
  p + p { margin-top: 20px; color: #94a3b8; font-size: 28px; }
</style>
<div><h1>${title}</h1><h2>${subtitle}</h2></div>
<div><p>${details}</p><p>${address}</p></div>`);
  await page.screenshot({ path: fileURLToPath(new URL(`../public/${file}`, import.meta.url)) });
}
await browser.close();
