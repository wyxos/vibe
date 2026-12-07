import {
  collectFrontendAutofill,
  frontendAutofillRequestLimit,
  type FrontendAutofillPage,
} from './autofill'
import { startBackendAutofill } from './backendAutofill'
import type { VibeRuntimeState } from './runtime'
import type {
  CreateVibeOptions,
  VibePageLoader,
} from '../types'

interface InitialAutofillContext {
  cycleId: string
  isCurrent: () => boolean
  loadPage: VibePageLoader
  onPage: (page: FrontendAutofillPage) => void
  options: CreateVibeOptions
  signal: AbortSignal
  state: VibeRuntimeState
}

export async function autofillInitialPage({
  cycleId,
  isCurrent,
  loadPage,
  onPage,
  options,
  signal,
  state,
}: InitialAutofillContext): Promise<void> {
  const autofill = options.autofill
  if (!autofill) return

  const received = state.items.length
  Object.assign(state.autofill, {
    missing: Math.max(0, autofill.pageSize - received),
    received,
    requests: 1,
  })
  if (received >= autofill.pageSize) {
    state.autofill.status = 'complete'
    return
  }

  if (autofill.strategy === 'backend') {
    await startBackendAutofill(autofill, state, {
      cycleId,
      feedKey: autofill.feedKey,
      items: [...state.items],
      missing: autofill.pageSize - received,
      next: state.next,
      pageSize: autofill.pageSize,
      received,
      signal,
      total: state.total,
    }, isCurrent)
    return
  }

  if (!options.loadPage || state.next === null) {
    state.autofill.status = 'exhausted'
    return
  }

  const status = await collectFrontendAutofill({
    existingItems: state.items,
    initialCursor: state.next,
    loadPage,
    maximumRequests: frontendAutofillRequestLimit(autofill, false),
    onDelayChange: (delay) => {
      if (isCurrent()) Object.assign(state.autofill, delay)
    },
    onPage: (page) => {
      if (isCurrent()) onPage(page)
    },
    options: autofill,
    receivedOffset: received,
    requestOffset: 1,
    shouldPause: () => state.loadMoreLocked,
    signal,
  })
  if (isCurrent()) state.autofill.status = status
}
