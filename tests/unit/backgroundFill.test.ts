import { flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

import { createVibeBackgroundFill, type VibeCursor } from '@/index'

interface Page {
  ids: (string | number)[]
  next: VibeCursor
}

function pendingPage() {
  let resolve!: (page: Page) => void
  const page = new Promise<Page>(accept => { resolve = accept })
  return { page, resolve, controller: new AbortController() }
}

const defaults = {
  delayStepMs: 0,
  next: 'after:A',
  targetItems: 2,
  describePage: (page: Page) => page,
}

describe('background fill', () => {
  it('continues opaque cursors across empty and duplicate pages until the item target is met', async () => {
    const loadPage = vi.fn()
      .mockResolvedValueOnce({ ids: [], next: 'opaque:5/2==' })
      .mockResolvedValueOnce({ ids: [1, 2, 2], next: 'opaque:next' })
      .mockResolvedValueOnce({ ids: [2, 3], next: 'more' })
    const fill = createVibeBackgroundFill<Page>({
      ...defaults, existingIds: [1], received: 1, targetItems: 3, completedRequests: 4, loadPage,
    })
    await fill.start()
    expect(loadPage.mock.calls.map(([request]) => request.cursor))
      .toEqual(['after:A', 'opaque:5/2==', 'opaque:next'])
    expect(fill.getState()).toMatchObject({
      status: 'complete', received: 3, completedRequests: 7, next: 'more',
    })
  })

  it('adopts an in-flight first page without refetching it and reports exhaustion', async () => {
    const pending = pendingPage()
    const loadPage = vi.fn()
    const fill = createVibeBackgroundFill<Page>({ ...defaults, next: null, pending, loadPage })
    const run = fill.start()
    pending.resolve({ ids: [1], next: null })
    await run
    expect(loadPage).not.toHaveBeenCalled()
    expect(fill.getState()).toMatchObject({
      status: 'exhausted', completedRequests: 1, received: 1, next: null,
    })
  })

  it('cancels the adopted request and ignores a late result', async () => {
    const pending = pendingPage()
    const loadPage = vi.fn()
    const fill = createVibeBackgroundFill<Page>({ ...defaults, pending, loadPage })
    const run = fill.start()
    const stopped = fill.cancel()
    expect(pending.controller.signal.aborted).toBe(true)
    pending.resolve({ ids: [1], next: 'after:B' })
    await Promise.all([run, stopped])
    expect(loadPage).not.toHaveBeenCalled()
    expect(fill.getState()).toMatchObject({ status: 'cancelled', received: 0, completedRequests: 0 })
  })

  it('pauses at the current page boundary and resumes from the next cursor', async () => {
    const first = pendingPage()
    const loadPage = vi.fn()
      .mockReturnValueOnce(first.page)
      .mockResolvedValueOnce({ ids: [2], next: 3 })
    const fill = createVibeBackgroundFill<Page>({ ...defaults, loadPage })
    const run = fill.start()
    await flushPromises()
    expect(loadPage).toHaveBeenCalledOnce()
    fill.pause()
    first.resolve({ ids: [1], next: 2 })
    await flushPromises()
    expect(loadPage).toHaveBeenCalledOnce()
    expect(fill.getState()).toMatchObject({ status: 'paused', received: 1, next: 2 })
    await fill.resume()
    await run
    expect(loadPage.mock.calls.map(([request]) => request.cursor)).toEqual(['after:A', 2])
    expect(fill.getState()).toMatchObject({ status: 'complete', received: 2 })
  })

  it('retries only the failed cursor and retains already accepted results', async () => {
    const loadPage = vi.fn()
      .mockResolvedValueOnce({ ids: [1], next: 'after:B' })
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce({ ids: [2], next: 'after:C' })
    const fill = createVibeBackgroundFill<Page>({ ...defaults, loadPage })
    await fill.start()
    expect(fill.getState()).toMatchObject({
      status: 'error', received: 1, completedRequests: 1, next: 'after:B',
    })
    await fill.retry()
    expect(loadPage.mock.calls.map(([request]) => request.cursor))
      .toEqual(['after:A', 'after:B', 'after:B'])
    expect(fill.getState()).toMatchObject({ status: 'complete', received: 2, completedRequests: 2 })
  })

  it('stops before requesting a cursor a second time in the same run', async () => {
    const loadPage = vi.fn()
      .mockResolvedValueOnce({ ids: [], next: 'after:B' })
      .mockResolvedValueOnce({ ids: [], next: 'after:A' })
    const fill = createVibeBackgroundFill<Page>({ ...defaults, loadPage })
    await fill.start()
    expect(loadPage).toHaveBeenCalledTimes(2)
    expect(fill.getState().status).toBe('error')
  })

  it.each(['ready', 'release'] as const)('holds the next request until the returning view calls %s', async action => {
    const pending = pendingPage()
    const loadPage = vi.fn().mockResolvedValueOnce({ ids: [2], next: 'after:C' })
    const fill = createVibeBackgroundFill<Page>({ ...defaults, pending, loadPage })
    const run = fill.start()
    const show = vi.fn()
    const view = fill.attach(show)
    pending.resolve({ ids: [1], next: 'after:B' })
    await view.settled
    await flushPromises()
    expect(fill.getState().received).toBe(1)
    expect(loadPage).not.toHaveBeenCalled()
    show.mockClear()
    view[action]()
    await run
    expect(loadPage).toHaveBeenCalledOnce()
    expect(loadPage.mock.calls[0][0].cursor).toBe('after:B')
    if (action === 'ready') {
      expect(show.mock.calls.flatMap(([, page]) => page?.ids ?? [])).toEqual([2])
    } else {
      expect(show).not.toHaveBeenCalled()
    }
    expect(fill.getState().status).toBe('complete')
  })
})
