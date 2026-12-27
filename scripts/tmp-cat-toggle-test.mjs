export default async function run(page, ui) {
  const out = { clicks: [] };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('https://tablecraft.datawyntechnologies.com/r/fast-food', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000); // let splash/modals settle

  const toggle = page.locator('[data-cat-toggle]');
  const panel = page.locator('[data-cat-panel]');
  out.toggleCount = await toggle.count();

  // helper: read open state via aria-expanded + panel presence
  const state = async () => ({
    expanded: await toggle.getAttribute('aria-expanded'),
    panel: await panel.count(),
  });

  for (let i = 0; i < 6; i++) {
    // dismiss any modal overlay that may cover the button
    const overlay = page.locator('[class*="fixed inset-0"]').first();
    if (await overlay.count()) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
    const box = await toggle.boundingBox();
    out.clicks.push({ i, box });
    if (!box) { out.clicks[out.clicks.length-1].err = 'no bounding box'; break; }
    // click center of the button
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(700);
    out.clicks[out.clicks.length-1].after = await state();
  }

  // also test clicking the chevron (arrow) area specifically and the text area
  const box = await toggle.boundingBox();
  if (box) {
    await page.mouse.click(box.x + box.width / 2, box.y + 15); // arrow zone
    await page.waitForTimeout(600);
    out.arrowClick = await state();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 15); // text zone
    await page.waitForTimeout(600);
    out.textClick = await state();
  }
  return out;
}
