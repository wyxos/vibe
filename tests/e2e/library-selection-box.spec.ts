import { expect, test, type Page } from '@playwright/test'
import type {} from '../browser/harness'

const selected = (page: Page) => page.evaluate(() => window.__vibe.getSelection().selectedIds)

async function open(page: Page, enabled = true) {
  await page.goto('/?scenario=selection&implicitSelection&hideSelectionToolbar&clearBackground&' + (enabled ? 'desktopSelection' : ''))
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true')
  const first = page.locator('.masonry-item[data-post-id="1"]')
  await expect(first).toBeVisible()
  const rect = await first.boundingBox()
  const x = Math.round(rect!.x + rect!.width + 3)
  const y = Math.round(rect!.y + 20)
  await page.mouse.move(x, y)
  return { x, y }
}

test('reverse drag previews intersections and commits once released, then a gap click clears', async ({ page }) => {
  const { x, y } = await open(page)
  await page.mouse.down()
  await page.mouse.move(x - 60, y + 50, { steps: 4 })
  await expect(page.locator('[data-box-hit]')).toHaveAttribute('data-post-id', '1')
  expect(await selected(page)).toEqual([])
  await page.mouse.up()
  await expect(page.locator('.vibe-selection-box')).toHaveCount(0)
  expect(await selected(page)).toEqual([1])
  await page.mouse.click(x, y)
  expect(await selected(page)).toEqual([])
})

test('Ctrl drag preserves earlier items and Escape cancels without clearing', async ({ page }) => {
  const { x, y } = await open(page)
  await page.evaluate(() => window.__vibe.setSelection([120]))
  await page.keyboard.down('Control')
  await page.mouse.down()
  await page.mouse.move(x + 60, y + 50)
  await page.mouse.up()
  await page.keyboard.up('Control')
  expect(await selected(page)).toEqual([120, 2])
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 50, y + 50)
  await expect(page.locator('.vibe-selection-box')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.locator('.vibe-selection-box')).toHaveCount(0)
  expect(await selected(page)).toEqual([120, 2])
})

test('selection box is opt-in', async ({ page }) => {
  const { x, y } = await open(page, false)
  await page.mouse.down()
  await page.mouse.move(x + 80, y + 80)
  await expect(page.locator('.vibe-selection-box')).toHaveCount(0)
  await page.mouse.up()
  expect(await selected(page)).toEqual([])
})
