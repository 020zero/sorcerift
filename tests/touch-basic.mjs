// Real touch replacement for the removed mobile basic button. One gesture,
// one committed cast; no game-state writes and no bypass of cast intervals.
export async function fireOnce(p, { angle, tapMs = 0 } = {}) {
  const page = p.context ? p : p.page(),
    cdp = await page.context().newCDPSession(page),
    s = await p.locator('.game-host').evaluate((e) => ({ ...e.dataset })),
    before = Number(s.shots),
    a = angle ?? Number(s.aimAngle),
    b = await p.locator('.aim-stick').boundingBox(),
    pt = {
      id: 17,
      x: b.x + b.width / 2 + Math.cos(a) * b.width * 0.32,
      y: b.y + b.height / 2 + Math.sin(a) * b.height * 0.32,
    };
  const fired = () =>
    p.waitForFunction(
      (n) => Number(document.querySelector('.game-host').dataset.shots) > n,
      before,
      { timeout: 10000 },
    );
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ id: 17, x: b.x + b.width / 2, y: b.y + b.height / 2 }],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt] });
  try {
    if (tapMs) await page.waitForTimeout(tapMs);
    else await fired();
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  if (tapMs) await fired();
}
