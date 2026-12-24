import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const b = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  }),
  p = await b.newPage({ viewport: { width: 844, height: 390 } });
try {
  await p.route(/\/assets\/Arena-[^/]+\.js$/, async (r) => {
    const response = await r.fetch();
    await r.fulfill({
      response,
      body: (await response.text()).replace(
        /super\(["']arena["']\)/,
        (m) => m + ';window.__mistScene=this',
      ),
    });
  });
  await p.goto('http://127.0.0.1:8796/');
  await p.getByRole('button', { name: 'Practice', exact: true }).click();
  await p.getByRole('button', { name: 'START PRACTICE', exact: true }).click();
  await p.waitForTimeout(1200);
  const data = await p.evaluate(() => {
    const c = window.__mistScene.textures.get('living:mist:v3').getSourceImage(),
      pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let peak = 0,
      count = 0;
    for (let i = 3; i < pixels.length; i += 4) {
      peak = Math.max(peak, pixels[i]);
      if (pixels[i] > 20) count++;
    }
    return {
      image: c.toDataURL(),
      peak,
      coverage: count / (c.width * c.height),
      metrics: window.__mistScene.environment.livingMetrics,
    };
  });
  writeFileSync(
    '../../work/living-fix/mist-texture.png',
    Buffer.from(data.image.split(',')[1], 'base64'),
  );
  delete data.image;
  writeFileSync('../../work/living-fix/mist-inspection.json', JSON.stringify(data, null, 2));
  console.log(data);
} finally {
  await b.close();
}
