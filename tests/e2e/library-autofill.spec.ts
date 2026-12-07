import { expect, test } from '@playwright/test'
import type {} from '../browser/harness'

test('autofill shows each page while the next request is pending', async ({ page }, testInfo) => {
  await page.goto('/?scenario=autofill&layout=masonry')
  const cards = page.locator('.masonry-item')
  await expect(page.getByText('Loading media…')).toBeVisible()

  for (const [request, count] of [[1, 4], [2, 8]] as const) {
    await page.waitForFunction((expected) => window.__requests === expected, request)
    await page.evaluate(() => window.__resolvePage!())
    await expect(cards).toHaveCount(count)
    await expect(cards.first()).toBeVisible()
    await expect(page.getByText('Loading more…')).toBeAttached()
    expect(await page.evaluate(() => window.__vibe.getState().autofill.status)).toBe('filling')
  }
  const positions = () => cards.evaluateAll((elements) => elements.slice(0, 8)
    .map((element) => (element as HTMLElement).style.transform))
  const before = await positions()
  await page.screenshot({ path: testInfo.outputPath('autofill-second-page.png') })

  await page.waitForFunction(() => window.__requests === 3)
  await page.evaluate(() => window.__resolvePage!())
  await expect(cards).toHaveCount(12)
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true')
  expect(await positions()).toEqual(before)
  expect(await page.evaluate(() => window.__requests)).toBe(3)
})
