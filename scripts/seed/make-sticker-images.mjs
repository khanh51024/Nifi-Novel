import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const directory = new URL("../../supabase/seed/storage/stickers/ban-doc/", import.meta.url);
const stickers = [
  { color: "#3553a5", digit: "M54 49 L64 39 V89 M51 89 H77" },
  { color: "#127167", digit: "M48 46 Q64 31 78 47 Q85 57 70 69 L48 89 H81" },
  { color: "#92375c", digit: "M49 44 Q77 31 79 51 Q79 62 64 64 Q84 65 80 79 Q76 97 48 86" },
  { color: "#94471f", digit: "M73 89 V39 L45 73 H84" },
];

await mkdir(directory, { recursive: true });
await Promise.all(stickers.map(async ({ color, digit }, index) => {
  const svg = `<svg width="128" height="128" viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg">
    <rect x="4" y="4" width="120" height="120" rx="24" fill="${color}"/>
    <path d="${digit}" fill="none" stroke="white" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  const output = new URL(`${index + 1}.webp`, directory);
  await sharp(Buffer.from(svg)).webp({ lossless: true }).toFile(fileURLToPath(output));
}));
