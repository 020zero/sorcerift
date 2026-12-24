// Real independent fingers for the existing floating movement stick and Jump.
export async function floatingTouchDriver(page) {
  const cdp = await page.context().newCDPSession(page);
  let moving = 0,
    anchor = null;
  const point = async (selector) => {
    const b = await page.locator(selector).boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const finger = () => ({ id: 1, x: anchor.x + moving * 36, y: anchor.y });
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  return {
    async move(direction) {
      if (direction === moving) return;
      if (!direction) {
        moving = 0;
        anchor = null;
        await send('touchEnd', []);
        return;
      }
      if (!moving) {
        anchor = await point('.move-stick');
        await send('touchStart', [{ id: 1, ...anchor }]);
      }
      moving = direction;
      await send('touchMove', [finger()]);
    },
    async jump() {
      const p = await point('.touch-jump'),
        held = moving;
      await send('touchStart', [...(moving ? [finger()] : []), { id: 4, ...p }]);
      await page.waitForTimeout(35);
      await send('touchEnd', []);
      moving = 0;
      anchor = null;
      if (held) await this.move(held);
    },
  };
}
