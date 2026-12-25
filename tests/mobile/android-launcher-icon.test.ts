import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import appConfig from '../../apps/mobile/app.json';

it('keeps the full Finapp mark inside the Android adaptive icon mask in both modes', async () => {
  const { foregroundImage, monochromeImage } = appConfig.expo.android.adaptiveIcon;
  const asset = (path: string) =>
    fileURLToPath(new URL(`../../apps/mobile/${path}`, import.meta.url));
  const [foreground, monochrome] = await Promise.all(
    [foregroundImage, monochromeImage].map((path) =>
      sharp(asset(path))
        .ensureAlpha()
        .extractChannel('alpha')
        .raw()
        .toBuffer({ resolveWithObject: true }),
    ),
  );
  const { width, height } = foreground.info;
  expect(width).toBe(height);
  expect(monochrome.info).toMatchObject({ width, height });
  expect(monochrome.data.equals(foreground.data)).toBe(true);

  // A 108 dp layer includes the mask's motion area. The central 66 dp is safe even when clipped.
  const safeRadius = (width * 33) / 108;
  const center = width / 2;
  let farthest = 0;
  for (let index = 0; index < foreground.data.length; index++) {
    if (!foreground.data[index]) continue;
    const x = (index % width) + 0.5 - center;
    const y = Math.floor(index / width) + 0.5 - center;
    farthest = Math.max(farthest, x * x + y * y);
  }
  expect(farthest).toBeGreaterThan((width / 4) ** 2);
  expect(farthest).toBeLessThanOrEqual(safeRadius ** 2);
});
