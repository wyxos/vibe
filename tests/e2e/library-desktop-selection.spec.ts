import { expect, test, type Page } from '@playwright/test'
import type {} from '../browser/harness'

async function open(page: Page) {
  await page.goto('/?scenario=selection&desktopSelection&chrome&implicitSelection')
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true')
  return (id: number) => page.locator(`.masonry-item[data-post-id="${id}"]`)
}

const selected = (page: Page) => page.evaluate(() => window.__vibe.getSelection().selectedIds)

test('modified media clicks toggle and extend ranges from a fixed anchor without opening a reel', async ({ page }) => {
  const card = await open(page)
  await card(1).locator('.media-card-media').click({ modifiers: ['Control'] })
  await card(3).locator('.media-card-media').click({ modifiers: ['Meta'] })
  expect(await selected(page)).toEqual([1, 3])
  await card(3).getByRole('checkbox').click({ modifiers: ['Control'] })
  expect(await selected(page)).toEqual([1])
  await card(3).getByRole('checkbox').click({ modifiers: ['Shift'] })
  expect(await selected(page)).toEqual([1, 2, 3])
  await expect(card(3).getByRole('checkbox')).toBeChecked()
  await card(2).getByRole('checkbox').click({ modifiers: ['Shift'] })
  expect(await selected(page)).toEqual([1, 2])
  await expect(card(2).getByRole('checkbox')).toBeChecked()
  await expect(page.locator('.vibe-reel-overlay')).toHaveCount(0)
})

test('Shift replaces, Control+Shift adds, and card actions remain independent', async ({ page }) => {
  const card = await open(page)
  await card(1).locator('.media-card-media').click({ modifiers: ['Control'] })
  await card(4).getByRole('checkbox').click()
  await card(3).locator('.media-card-media').click({ modifiers: ['Control', 'Shift'] })
  expect(await selected(page)).toEqual([1, 4, 3])
  await card(2).locator('.media-card-media').click({ modifiers: ['Shift'] })
  expect(await selected(page)).toEqual([2, 3, 4])
  await card(1).getByRole('button', { name: 'Like', exact: true }).click({ modifiers: ['Control'] })
  expect(await selected(page)).toEqual([2, 3, 4])
})
