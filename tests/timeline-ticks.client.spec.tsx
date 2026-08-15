// @vitest-environment jsdom
/**
 * The timeline strip component: rendering from the projection value and the
 * window merge, hover previews, in-window jumps, and the out-of-window
 * loadOlder chase. Props are fed directly per the component-spec convention.
 */
import { fireEvent } from '@testing-library/react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { TimelineTicks, MAX_LOAD_ROUNDS, MAX_TICKS, fmtTime } from '../src/client/TimelineTicks.tsx'
import css from '../src/client/TimelineTicks.module.css'

const SID = 's1' as SessionId
/** A timestamp whose local HH:MM:SS is 01:02:03 in every time zone. */
const LOCAL_010203 = new Date(2020, 0, 1, 1, 2, 3).getTime()

const ROW = css.row as string
const TICK = css.tick as string
const TIP = css.tip as string
const TIP_TIME = css.tipTime as string
const TIP_TEXT = css.tipText as string
const STRIP = css.strip as string
const HIT = css.hit as string

function chatNode(key: string, kind: string, seq: number, time: number, text: string, visible = true) {
  return {
    key, kind, id: key, target: 'chat', anchorSeq: seq,
    visibility: visible ? 'visible' : 'hidden',
    location: { kind: 'session' },
    data: { kind, seq, time, content: [{ type: 'text', text }] },
  } as never
}

function makeChat(nodes: ReturnType<typeof chatNode>[]) {
  const byKey = new Map<string, unknown>(nodes.map(n => [(n as unknown as { key: string }).key, n]))
  return {
    order: nodes.map(n => (n as unknown as { key: string }).key),
    nodes: {
      get(key: string) { return byKey.get(key) },
      values: () => nodes,
    },
    locations: { getTurn: () => [], getStep: () => [] },
    timeline: { turnOrder: [], turns: new Map() },
    legacy: { nodes: [], turnTimings: new Map(), turnEnds: new Map(), partial: null, runningCalls: [] },
  } as never
}

function makeSnapshot(chat: unknown = makeChat([]), hasMore = false) {
  return {
    sessionId: SID, chat, nodes: [], turnTimings: new Map(), turnEnds: new Map(), partial: null,
    runningCalls: [], pending: [], queue: [], running: false, subagent: null, composerPhase: 'active',
    removed: false, openState: 'open', openError: null, hasMore, loadingOlder: false,
    promptError: null, blank: false, lastAgentError: null,
  } as never
}

interface FaceKit {
  face: unknown
  setSnapshot: (next: unknown) => void
  loadOlder: ReturnType<typeof vi.fn>
}

function makeFace(snapshot: unknown, loadOlderImpl?: () => Promise<void>): FaceKit {
  const listeners = new Set<() => void>()
  let current = snapshot
  const loadOlder = vi.fn<() => Promise<void>>(loadOlderImpl ?? (() => Promise.resolve()))
  const face = {
    sessionId: SID,
    projections: { faceOf: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }) },
    getSnapshot: () => current,
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } },
    loadOlder,
    prompt: vi.fn(), readAttachment: vi.fn(), updateQueue: vi.fn(), cancel: vi.fn(),
    rename: vi.fn(), command: vi.fn(),
  }
  return {
    face,
    loadOlder,
    setSnapshot: (next) => { current = next; for (const fn of [...listeners]) fn() },
  }
}

function listState(current: SessionId | undefined, projection?: unknown) {
  return {
    ids: current === undefined ? [] : [current],
    byId: current === undefined ? {} : {
      [current]: {
        id: current, displayTitle: 't', running: false, blank: false, updatedAt: 0,
        ...(projection === undefined ? {} : { projectionValues: { 'user-message-timeline': projection } }),
      },
    },
    current,
    phase: 'ready',
    subagentsByParent: {},
    jobsBySession: {},
    currentAddress: undefined,
  }
}

const rect = (top: number, left: number, right: number, bottom: number) => ({
  top, left, right, bottom, width: right - left, height: bottom - top, x: left, y: top,
  toJSON: () => ({}),
}) as DOMRect

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  readonly observe = vi.fn()
  readonly disconnect = vi.fn()
  constructor(readonly callback: () => void) {
    FakeResizeObserver.instances.push(this)
  }
}

let root: Root | null = null
let container: HTMLDivElement

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  FakeResizeObserver.instances = []
  ;(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver
  document.body.innerHTML = ''
  container = document.createElement('div')
  document.body.appendChild(container)
  const scroll = document.createElement('div')
  scroll.setAttribute('data-conversation-scroll', '')
  const overlay = document.createElement('div')
  overlay.setAttribute('data-shell-overlay', '')
  const composer = document.createElement('div')
  composer.setAttribute('data-composer-seat', '')
  document.body.append(scroll, overlay, composer)
  vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue(rect(60, 100, 400, 700))
  vi.spyOn(overlay, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 800, 800))
  vi.spyOn(composer, 'getBoundingClientRect').mockReturnValue(rect(700, 0, 400, 720))
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root?.unmount() })
  vi.restoreAllMocks()
  document.body.innerHTML = ''
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false
})

function render(list: unknown, kit: FaceKit, resolveSession: (id: SessionId) => unknown = () => kit.face) {
  const useSessions = (sel: (s: unknown) => unknown) => sel(list)
  act(() => {
    root?.render(
      <TimelineTicks
        useSessions={useSessions as never}
        useWorkspaces={(() => ({})) as never}
        resolveSession={resolveSession as never}
      />,
    )
  })
}

function rowEls(): Element[] {
  return [...container.querySelectorAll(`.${ROW}`)]
}

function tickStyle(row: Element): string {
  return row.querySelector(`.${TICK}`)?.getAttribute('style') ?? ''
}

describe('TimelineTicks', () => {
  it('renders nothing without a current session', () => {
    const kit = makeFace(makeSnapshot())
    render(listState(undefined), kit)
    expect(container.querySelector(`.${STRIP}`)).toBeNull()
  })

  it('renders nothing with an empty projection and empty window', () => {
    const kit = makeFace(makeSnapshot())
    render(listState(SID), kit)
    expect(container.querySelector(`.${STRIP}`)).toBeNull()
  })

  it('renders projection-only history ticks with base glass styling', () => {
    const projection = {
      entries: [
        { seq: 1, time: LOCAL_010203, text: 'old' },
        { seq: 2, time: 2000, text: 'newer' },
      ],
    }
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    const rows = rowEls()
    expect(rows).toHaveLength(2)
    expect(tickStyle(rows[0]!)).toContain('width: 18px')
    expect(tickStyle(rows[0]!)).toContain('rgba(50, 50, 50, 0.55)')
    expect(tickStyle(rows[1]!)).toContain('width: 18px')
  })

  it('prefers window entries for matching seqs and excludes steering', () => {
    const chat = makeChat([
      chatNode('k-user-3', 'user', 3, 3000, 'window third'),
      chatNode('k-steer-4', 'steering', 4, 4000, 'steer'),
    ])
    const kit = makeFace(makeSnapshot(chat))
    const projection = {
      entries: [
        { seq: 1, time: 1000, text: 'old' },
        { seq: 3, time: 3000, text: 'host third' },
        { seq: 4, time: 4000, text: 'steer host' },
      ],
    }
    render(listState(SID, projection), kit)
    expect(rowEls()).toHaveLength(2)
  })

  it('caps the merged list at MAX_TICKS sorted by seq', () => {
    const projection = {
      entries: Array.from({ length: MAX_TICKS + 5 }, (_, i) => ({ seq: i + 1, time: (i + 1) * 1000, text: `m${i + 1}` })),
    }
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    expect(rowEls()).toHaveLength(MAX_TICKS)
  })

  it('shows a tooltip on hover and hides it on leave', () => {
    const projection = { entries: [{ seq: 1, time: LOCAL_010203, text: 'hover me' }] }
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    expect(container.querySelector(`.${TIP}`)).toBeNull()
    fireEvent.mouseEnter(rowEls()[0]!)
    const tip = container.querySelector(`.${TIP}`)
    expect(tip).not.toBeNull()
    expect(tip?.querySelector(`.${TIP_TIME}`)?.textContent).toBe('01:02:03')
    expect(tip?.querySelector(`.${TIP_TEXT}`)?.textContent).toBe('hover me')
    fireEvent.mouseLeave(container.querySelector(`.${STRIP}`)!)
    expect(container.querySelector(`.${TIP}`)).toBeNull()
  })

  it('bulges hovered and neighbouring tick widths by the Gaussian weight', () => {
    const projection = {
      entries: [
        { seq: 1, time: 1000, text: 'a' },
        { seq: 2, time: 2000, text: 'b' },
        { seq: 3, time: 3000, text: 'c' },
        { seq: 4, time: 4000, text: 'd' },
        { seq: 5, time: 5000, text: 'e' },
      ],
    }
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    fireEvent.mouseEnter(rowEls()[2]!)
    const widths = rowEls().map(tickStyle)
    expect(widths[2]).toContain('width: 42px')
    expect(widths[2]).toContain('rgb(54, 17, 21)')
    expect(widths[1]).toContain('width: 35px')
    expect(widths[0]).toContain('width: 24px')
  })

  it('jumps to an in-window message and clears the highlight on animationend', () => {
    const chat = makeChat([chatNode('k-user-1', 'user', 1, 1000, 'in window')])
    const kit = makeFace(makeSnapshot(chat))
    const scrollIntoView = vi.fn()
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scrollIntoView, writable: true, configurable: true })
    render(listState(SID, { entries: [{ seq: 1, time: 1000, text: 'in window' }] }), kit)
    const other = document.createElement('div')
    other.setAttribute('data-chat-anchor-key', 'k-other')
    document.body.appendChild(other)
    const target = document.createElement('div')
    target.setAttribute('data-chat-anchor-key', 'k-user-1')
    document.body.appendChild(target)
    fireEvent.click(rowEls()[0]!)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
    expect(target.classList.contains(HIT)).toBe(true)
    expect(other.classList.contains(HIT)).toBe(false)
    act(() => { target.dispatchEvent(new Event('animationend')) })
    expect(target.classList.contains(HIT)).toBe(false)
  })

  it('loads older history for an out-of-window tick and jumps when it lands', async () => {
    const kit = makeFace(makeSnapshot(makeChat([chatNode('k-user-1', 'user', 1, 1000, 'first')]), true))
    const projection = {
      entries: [
        { seq: 1, time: 1000, text: 'first' },
        { seq: 9, time: 9000, text: 'old target' },
      ],
    }
    const scrollIntoView = vi.fn()
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scrollIntoView, writable: true, configurable: true })
    render(listState(SID, projection), kit)
    const target = document.createElement('div')
    target.setAttribute('data-chat-anchor-key', 'k-user-9')
    document.body.appendChild(target)

    const land: () => Promise<void> = () => {
      kit.setSnapshot(makeSnapshot(makeChat([
        chatNode('k-user-9', 'user', 9, 9000, 'old target'),
        chatNode('k-user-1', 'user', 1, 1000, 'first'),
      ]), false))
      return Promise.resolve()
    }
    kit.loadOlder.mockImplementationOnce(land as never)
    fireEvent.click(rowEls()[1]!)
    await act(async () => { await Promise.resolve() })
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
    expect(target.classList.contains(HIT)).toBe(true)
    expect(kit.loadOlder).toHaveBeenCalledTimes(1)
  })

  it('gives up the chase when older history never contains the target', async () => {
    const kit = makeFace(makeSnapshot(makeChat([]), true))
    const projection = { entries: [{ seq: 9, time: 9000, text: 'ghost' }] }
    render(listState(SID, projection), kit)
    fireEvent.click(rowEls()[0]!)
    for (let i = 0; i < MAX_LOAD_ROUNDS; i++) {
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0) }) })
    }
    expect(kit.loadOlder).toHaveBeenCalledTimes(MAX_LOAD_ROUNDS)
  })

  it('does not chase when the window is fully loaded', async () => {
    const kit = makeFace(makeSnapshot(makeChat([]), false))
    const projection = { entries: [{ seq: 9, time: 9000, text: 'ghost' }] }
    render(listState(SID, projection), kit)
    fireEvent.click(rowEls()[0]!)
    await act(async () => { await Promise.resolve() })
    expect(kit.loadOlder).not.toHaveBeenCalled()
  })

  it('clears a pending chase when loadOlder rejects', async () => {
    const kit = makeFace(makeSnapshot(makeChat([]), true))
    const reject: () => Promise<void> = () => Promise.reject(new Error('boom'))
    kit.loadOlder.mockImplementation(reject as never)
    const projection = { entries: [{ seq: 9, time: 9000, text: 'ghost' }] }
    render(listState(SID, projection), kit)
    fireEvent.click(rowEls()[0]!)
    await act(async () => { await Promise.resolve() })
    expect(kit.loadOlder).toHaveBeenCalledTimes(1)
  })

  it('does not arm a chase for a zero seq entry', async () => {
    const kit = makeFace(makeSnapshot(makeChat([]), true))
    const projection = { entries: [{ seq: 0, time: 0, text: 'bad' }] }
    render(listState(SID, projection), kit)
    fireEvent.click(rowEls()[0]!)
    await act(async () => { await Promise.resolve() })
    expect(kit.loadOlder).not.toHaveBeenCalled()
  })

  it('keeps an existing pending chase when another out-of-window tick is clicked', async () => {
    const kit = makeFace(makeSnapshot(makeChat([]), true))
    const hang: () => Promise<void> = () => new Promise(() => {})
    kit.loadOlder.mockImplementation(hang as never)
    const projection = {
      entries: [
        { seq: 8, time: 8000, text: 'ghost a' },
        { seq: 9, time: 9000, text: 'ghost b' },
      ],
    }
    render(listState(SID, projection), kit)
    fireEvent.click(rowEls()[0]!)
    fireEvent.click(rowEls()[1]!)
    await act(async () => { await Promise.resolve() })
    expect(kit.loadOlder).toHaveBeenCalledTimes(1)
  })

  it('abandons a chase when the session face lacks loadOlder', async () => {
    const kit = makeFace(makeSnapshot(makeChat([]), true))
    const projection = { entries: [{ seq: 9, time: 9000, text: 'ghost' }] }
    const inert = { ...kit.face, loadOlder: undefined } as unknown
    render(listState(SID, projection), kit, () => inert)
    fireEvent.click(rowEls()[0]!)
    await act(async () => { await Promise.resolve() })
    expect(kit.loadOlder).not.toHaveBeenCalled()
  })

  it('stays quiet when the strip unmounts while a chase rejects', async () => {
    const kit = makeFace(makeSnapshot(makeChat([]), true))
    const reject: () => Promise<void> = () => Promise.reject(new Error('boom'))
    kit.loadOlder.mockImplementation(reject as never)
    const projection = { entries: [{ seq: 9, time: 9000, text: 'ghost' }] }
    render(listState(SID, projection), kit)
    fireEvent.click(rowEls()[0]!)
    act(() => { root?.unmount() })
    await act(async () => { await Promise.resolve() })
    expect(kit.loadOlder).toHaveBeenCalledTimes(1)
  })

  it('degrades to window entries on a malformed projection payload', () => {
    const chat = makeChat([chatNode('k-user-1', 'user', 1, 1000, 'in window')])
    const kit = makeFace(makeSnapshot(chat))
    render(listState(SID, { entries: [{ seq: 'x' }, null] }), kit)
    expect(rowEls()).toHaveLength(1)
  })

  it('ignores hidden window nodes', () => {
    const chat = makeChat([chatNode('k-user-1', 'user', 1, 1000, 'hidden', false)])
    const kit = makeFace(makeSnapshot(chat))
    render(listState(SID, undefined), kit)
    expect(container.querySelector(`.${STRIP}`)).toBeNull()
  })

  it('re-measures on column resize and window resize', () => {
    const projection = { entries: [{ seq: 1, time: 1000, text: 'a' }] }
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    const strip = () => container.querySelector<HTMLElement>(`.${STRIP}`)
    expect(strip()).not.toBeNull()
    const scroll = document.querySelector('[data-conversation-scroll]')!
    const first = strip()!.getAttribute('style')
    vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue(rect(200, 100, 400, 700))
    act(() => { FakeResizeObserver.instances[0]!.callback() })
    expect(strip()!.getAttribute('style')).not.toBe(first)
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(strip()).not.toBeNull()
  })

  it('renders nothing when the scrollport or overlay is missing or empty', () => {
    const projection = { entries: [{ seq: 1, time: 1000, text: 'a' }] }
    document.querySelector('[data-conversation-scroll]')?.remove()
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    expect(container.querySelector(`.${STRIP}`)).toBeNull()
  })

  it('renders nothing when the overlay layer is missing', () => {
    const projection = { entries: [{ seq: 1, time: 1000, text: 'a' }] }
    document.querySelector('[data-shell-overlay]')?.remove()
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    expect(container.querySelector(`.${STRIP}`)).toBeNull()
  })

  it('renders nothing when the measured column has no height', () => {
    const projection = { entries: [{ seq: 1, time: 1000, text: 'a' }] }
    const scroll = document.querySelector('[data-conversation-scroll]')!
    vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue(rect(60, 100, 400, 60))
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    expect(container.querySelector(`.${STRIP}`)).toBeNull()
  })

  it('clears a pending chase when the session switches away', async () => {
    const kit = makeFace(makeSnapshot(makeChat([]), true))
    const hang: () => Promise<void> = () => new Promise(() => {})
    kit.loadOlder.mockImplementation(hang as never)
    const projection = { entries: [{ seq: 9, time: 9000, text: 'ghost' }] }
    render(listState(SID, projection), kit)
    fireEvent.click(rowEls()[0]!)
    await act(async () => { await Promise.resolve() })
    expect(kit.loadOlder).toHaveBeenCalledTimes(1)
    render(listState('s2' as SessionId, projection), kit)
    await act(async () => { await Promise.resolve() })
    expect(kit.loadOlder).toHaveBeenCalledTimes(1)
  })

  it('abandons a chase when the session is not addressable', async () => {
    const kit = makeFace(makeSnapshot(makeChat([]), true))
    const projection = { entries: [{ seq: 9, time: 9000, text: 'ghost' }] }
    render(listState(SID, projection), kit, () => undefined)
    fireEvent.click(rowEls()[0]!)
    await act(async () => { await Promise.resolve() })
    expect(kit.loadOlder).not.toHaveBeenCalled()
  })

  it('stays quiet when the strip unmounts mid-chase', async () => {
    const kit = makeFace(makeSnapshot(makeChat([]), true))
    const projection = { entries: [{ seq: 9, time: 9000, text: 'ghost' }] }
    render(listState(SID, projection), kit)
    fireEvent.click(rowEls()[0]!)
    act(() => { root?.unmount() })
    await act(async () => { await Promise.resolve() })
    expect(kit.loadOlder).toHaveBeenCalledTimes(1)
  })

  it('skips malformed window rows and steering rows defensively', () => {
    const byKey = new Map<string, unknown>([
      ['bad-data', { key: 'bad-data', kind: 'user', visibility: 'visible', data: { content: 'nope' } }],
      ['nodata', { key: 'nodata', kind: 'user', visibility: 'visible' }],
      ['steer-no-seq', { key: 'steer-no-seq', kind: 'steering' }],
    ])
    const chat = {
      order: ['missing', 'bad-data', 'nodata', 'throws', undefined as unknown as string, 'steer-no-seq'],
      nodes: {
        get: (key: string) => {
          if (key === 'throws') throw new Error('boom')
          return byKey.get(key)
        },
        values: () => [],
      },
      locations: { getTurn: () => [], getStep: () => [] },
      timeline: { turnOrder: [], turns: new Map() },
      legacy: { nodes: [], turnTimings: new Map(), turnEnds: new Map(), partial: null, runningCalls: [] },
    } as never
    const kit = makeFace(makeSnapshot(chat))
    render(listState(SID, { entries: [{ seq: 1, time: 1000, text: 'ok' }] }), kit)
    expect(rowEls()).toHaveLength(1)
  })

  it('degrades when the projection payload is not an array', () => {
    const kit = makeFace(makeSnapshot(makeChat([])))
    render(listState(SID, { entries: 'nope' }), kit)
    expect(container.querySelector(`.${STRIP}`)).toBeNull()
  })

  it('keeps the base width for ticks beyond the Gaussian radius', () => {
    const projection = {
      entries: [
        { seq: 1, time: 1000, text: 'a' },
        { seq: 2, time: 2000, text: 'b' },
        { seq: 3, time: 3000, text: 'c' },
        { seq: 4, time: 4000, text: 'd' },
        { seq: 5, time: 5000, text: 'e' },
      ],
    }
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    fireEvent.mouseEnter(rowEls()[0]!)
    const widths = rowEls().map(tickStyle)
    expect(widths[0]).toContain('width: 42px')
    expect(widths[4]).toContain('width: 18px')
  })

  it('falls back to window entries when the current summary is missing', () => {
    const chat = makeChat([chatNode('k-user-1', 'user', 1, 1000, 'in window')])
    const kit = makeFace(makeSnapshot(chat))
    const list = { ...listState(SID, { entries: [{ seq: 1, time: 1000, text: 'x' }] }), byId: {} }
    render(list, kit)
    expect(rowEls()).toHaveLength(1)
  })

  it('measures without a composer seat and with a zero-height composer', () => {
    const projection = { entries: [{ seq: 1, time: 1000, text: 'a' }] }
    const composer = document.querySelector('[data-composer-seat]')!
    composer.remove()
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    expect(container.querySelector(`.${STRIP}`)).not.toBeNull()
  })

  it('ignores a zero-height composer seat', () => {
    const projection = { entries: [{ seq: 1, time: 1000, text: 'a' }] }
    const composer = document.querySelector('[data-composer-seat]')!
    vi.spyOn(composer, 'getBoundingClientRect').mockReturnValue(rect(700, 0, 400, 700))
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    expect(container.querySelector(`.${STRIP}`)).not.toBeNull()
  })

  it('renders nothing when the composer overlaps the whole column', () => {
    const projection = { entries: [{ seq: 1, time: 1000, text: 'a' }] }
    const composer = document.querySelector('[data-composer-seat]')!
    vi.spyOn(composer, 'getBoundingClientRect').mockReturnValue(rect(60, 0, 400, 720))
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    expect(container.querySelector(`.${STRIP}`)).toBeNull()
  })

  it('keeps measuring when ResizeObserver is unavailable', () => {
    const projection = { entries: [{ seq: 1, time: 1000, text: 'a' }] }
    delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver
    const kit = makeFace(makeSnapshot())
    render(listState(SID, projection), kit)
    expect(container.querySelector(`.${STRIP}`)).not.toBeNull()
  })
})

describe('fmtTime', () => {
  it('formats HH:MM:SS locally', () => {
    expect(fmtTime(LOCAL_010203)).toBe('01:02:03')
  })

  it('formats two-digit hours without leading zero', () => {
    expect(fmtTime(new Date(2020, 0, 1, 10, 2, 3).getTime())).toBe('10:02:03')
  })

  it('returns empty for invalid timestamps', () => {
    expect(fmtTime(Number.NaN)).toBe('')
  })
})
