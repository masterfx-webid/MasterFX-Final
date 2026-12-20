import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

export function getMfxSvgString({
  width = 512,
  height = 512,
  bg = '#f6f2e9',
  rx = 0,
  showBg = true,
  scale = 1.0,
  dx = 0,
  dy = 0,
} = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${width}" height="${height}">
  ${showBg ? `<rect width="512" height="512" ${rx > 0 ? `rx="${rx}"` : ''} fill="${bg}"/>` : ''}

  <g id="mfx-brand" transform="translate(${dx}, ${dy}) scale(${scale})">
    <!-- 1. M Left Vertical Stem -->
    <rect x="76" y="166" width="43" height="180" fill="#0a0a0a" />

    <!-- 2. M Center V Shape (sharp inner crotch, apex at 314) -->
    <path d="
      M 118 166
      L 174 232
      L 230 166
      L 230 248
      L 174 314
      L 118 248
      Z" fill="#0a0a0a" />

    <!-- 3. F Vertical Stem (Upper section) -->
    <rect x="229" y="166" width="43" height="69" fill="#0a0a0a" />

    <!-- 4. F Top Horizontal Bar (Slanted right edge parallel to X diagonal) -->
    <polygon points="229,166 378,166 352,208 229,208" fill="#0a0a0a" />

    <!-- 5. F Vertical Stem (Lower section with 45° angled cut) -->
    <polygon points="229,277 272,277 272,304 229,346" fill="#0a0a0a" />

    <!-- 6. F Middle Orange Arrow Bar -->
    <polygon points="229,234 302,234 322,256 302,278 229,278" fill="#eb440f" />

    <!-- 7. Letter X (Solid Vermilion Orange #eb440f) -->
    <polygon points="
      388,166
      436,166
      387,256
      436,346
      388,346
      357,301
      326,346
      278,346
    " fill="#eb440f" />
  </g>
</svg>`;
}

async function generateAllAssets() {
  const publicDir = path.resolve('public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  // 1. Standard SVG Icon & Favicon with warm light background #f6f2e9
  const standardSvg = getMfxSvgString({ width: 512, height: 512, bg: '#f6f2e9', rx: 0, showBg: true });
  fs.writeFileSync(path.join(publicDir, 'icon.svg'), standardSvg);
  fs.writeFileSync(path.join(publicDir, 'favicon.svg'), standardSvg);

  // 2. Maskable SVG Icon (Safe zone for Android adaptive icons - scaled to 78% with warm light background #f6f2e9)
  const maskableSvg = getMfxSvgString({
    width: 512,
    height: 512,
    bg: '#f6f2e9',
    rx: 0,
    showBg: true,
    scale: 0.78,
    dx: 56.32,
    dy: 56.32,
  });
  fs.writeFileSync(path.join(publicDir, 'pwa-maskable.svg'), maskableSvg);

  // 3. Apple Touch Icon (180x180 PNG)
  await sharp(Buffer.from(standardSvg))
    .resize(180, 180)
    .png()
    .toFile(path.join(publicDir, 'apple-touch-icon.png'));

  // 4. PWA 192x192 PNG
  await sharp(Buffer.from(standardSvg))
    .resize(192, 192)
    .png()
    .toFile(path.join(publicDir, 'pwa-192x192.png'));

  // 5. PWA 512x512 PNG
  await sharp(Buffer.from(standardSvg))
    .resize(512, 512)
    .png()
    .toFile(path.join(publicDir, 'pwa-512x512.png'));

  // 6. PWA Maskable 512x512 PNG
  await sharp(Buffer.from(maskableSvg))
    .resize(512, 512)
    .png()
    .toFile(path.join(publicDir, 'pwa-maskable-512x512.png'));

  // 7. Favicon 32x32 PNG
  await sharp(Buffer.from(standardSvg))
    .resize(32, 32)
    .png()
    .toFile(path.join(publicDir, 'favicon-32x32.png'));

  // 8. Favicon 16x16 PNG
  await sharp(Buffer.from(standardSvg))
    .resize(16, 16)
    .png()
    .toFile(path.join(publicDir, 'favicon-16x16.png'));

  // 9. Favicon ICO (32x32 PNG buffer)
  const ico32Buffer = await sharp(Buffer.from(standardSvg))
    .resize(32, 32)
    .png()
    .toBuffer();
  fs.writeFileSync(path.join(publicDir, 'favicon.ico'), ico32Buffer);

  console.log('Successfully generated all 100% exact MFX logo icon and favicon assets!');
}

generateAllAssets().catch((err) => {
  console.error('Error generating assets:', err);
  process.exit(1);
});
