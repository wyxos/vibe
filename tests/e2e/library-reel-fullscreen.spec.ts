import { expect, test, type Page } from '@playwright/test'
import type {} from '../browser/harness'

const header = (page: Page) => page.locator('.reel-shell > .media-card-header')
const footer = (page: Page) => page.locator('.reel-shell > .media-card-footer')
const viewport = (page: Page) => page.locator('.reel-viewport')
const setFullscreen = async (page: Page, name: 'Enter fullscreen' | 'Exit fullscreen') => {
  await page.getByRole('button', { name: /^(Video|Image) options$/ }).click()
  await page.getByRole('button', { name, exact: true }).click()
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(name === 'Enter fullscreen')
}

for (const phone of [false, true]) {
  test.describe(phone ? 'phone fullscreen' : 'desktop fullscreen', () => {
    test.use({ viewport: { width: phone ? 390 : 1440, height: 844 }, hasTouch: phone, isMobile: phone })

    test('header and footer leave with the controls over media that does not move', async ({ page }) => {
      await page.goto('/?scenario=video&layout=reel&chrome')
      const video = page.locator('.reel-item').first().locator('video')
      await video.evaluate(async (element: HTMLVideoElement) => { element.muted = true; await element.play() })
      await page.clock.install()
      await setFullscreen(page, 'Enter fullscreen')
      const shell = (await page.locator('.reel-shell').boundingBox())!
      const media = (await viewport(page).boundingBox())!
      expect(media.height).toBe(shell.height)
      await expect(header(page)).toBeVisible()
      const footerBox = (await footer(page).boundingBox())!
      expect(Math.round(footerBox.y + footerBox.height)).toBe(Math.round(shell.y + shell.height))
      const controls = (await page.locator('.reel-media-controls-host').boundingBox())!
      expect(Math.round(controls.y + controls.height)).toBe(Math.round(footerBox.y))

      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.clock.runFor(5400)
      await expect(header(page)).toBeHidden()
      await expect(footer(page)).toBeHidden()
      await expect(footer(page)).toHaveAttribute('inert', '')
      expect(await viewport(page).boundingBox()).toEqual(media)

      await page.evaluate(() => window.__vibe.nextReelPost())
      await page.clock.runFor(1000)
      await expect(header(page)).toBeHidden()

      const active = page.locator(`[data-post-id="${await page.locator('.reel-feed').getAttribute('data-active-post-id')}"] video`)
      const paused = await active.evaluate((element: HTMLVideoElement) => element.paused)
      if (phone) { await active.tap(); await page.clock.runFor(400) } else await page.mouse.move(300, 300)
      await expect(header(page)).toBeVisible()
      await expect(footer(page)).toBeVisible()
      expect(await active.evaluate((element: HTMLVideoElement) => element.paused)).toBe(paused)
    })

    test('media that a consumer restarts at its end does not bring the regions back', async ({ page }) => {
      await page.goto('/?scenario=video&layout=reel&chrome')
      const video = page.locator('.reel-item').first().locator('video')
      await video.evaluate(async (element: HTMLVideoElement) => {
        element.muted = true
        document.addEventListener('ended', () => queueMicrotask(() => {
          element.dataset.restarts = String(Number(element.dataset.restarts ?? 0) + 1)
          element.currentTime = 0
          void element.play()
        }), true)
        await element.play()
      })
      await page.clock.install()
      await setFullscreen(page, 'Enter fullscreen')
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.clock.runFor(5400)
      await expect(header(page)).toBeHidden()
      await page.evaluate(() => {
        const controls = document.querySelector('.media-controls')!
        new MutationObserver(() => { if (!controls.hasAttribute('inert')) document.body.dataset.revealed = '' })
          .observe(controls, { attributes: true })
      })
      await video.evaluate((element: HTMLVideoElement) => {
        element.loop = false
        element.currentTime = element.duration - 0.1
      })
      await expect(video).toHaveAttribute('data-restarts', /./)
      await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(false)
      await expect(header(page)).toBeHidden()
      expect(await page.evaluate(() => 'revealed' in document.body.dataset)).toBe(false)
    })

    test('a pressed footer button does not keep the regions, but keyboard focus does', async ({ page }) => {
      await page.goto('/?scenario=mixed&layout=reel&chrome')
      await page.clock.install()
      await setFullscreen(page, 'Enter fullscreen')
      const like = footer(page).getByRole('button', { name: 'Like' })
      await (phone ? like.tap() : like.click())
      await expect(like).toHaveAttribute('aria-pressed', 'true')
      await page.clock.runFor(5400)
      await expect(footer(page)).toBeHidden()
      await expect(page.locator('.reel-feed')).toBeFocused()

      await page.keyboard.press('Tab')
      await expect(footer(page)).toBeVisible()
      await like.focus()
      await page.clock.runFor(6000)
      await expect(footer(page)).toBeVisible()
    })

    test('paused media and normal full view keep the regions', async ({ page }) => {
      await page.goto('/?scenario=video&layout=reel&chrome')
      const before = (await viewport(page).boundingBox())!
      await page.clock.install()
      await setFullscreen(page, 'Enter fullscreen')
      await page.evaluate(() => document.querySelector('video')!.pause())
      await page.clock.runFor(6000)
      await expect(header(page)).toBeVisible()
      await setFullscreen(page, 'Exit fullscreen')
      await page.evaluate(() => { const video = document.querySelector('video')!; video.muted = true; return video.play() })
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.clock.runFor(6000)
      await expect(page.locator('.media-controls')).toHaveClass(/idle-hidden/)
      await expect(header(page)).toBeVisible()
      expect((await viewport(page).boundingBox())!.height).toBe(before.height)
    })
  })
}
