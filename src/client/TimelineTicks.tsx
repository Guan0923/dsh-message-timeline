/**
 * The per-session message timeline strip: a compact left-edge column of ticks
 * for the most recent user messages of the complete log. Hovering a tick
 * shows that message's time and content; clicking jumps the conversation to
 * it, loading older history first when the target lies outside the loaded
 * window.
 *
 * Data sources, both read through framework hooks or the injected session
 * resolver:
 * - `useSessions` carries the current session id and the
 *   `user-message-timeline` projection value (host fold over the complete
 *   durable log, pushed through the projection carriers).
 * - The session face's conversation snapshot supplies the loaded window:
 *   chat node keys (the DOM jump anchors), steering classification, and the
 *   `hasMore` pagination flag.
 */

import {
  useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore,
  type CSSProperties, type ReactNode,
} from 'react'
import type { ConversationSnapshot, SessionFace, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { UserMessageTimelineProjection } from '../types.ts'
import { timelineTextOf } from '../text.ts'
import css from './TimelineTicks.module.css'

/** Number of most recent user messages the strip shows. */
export const MAX_TICKS = 30
/** Row height of one tick (px); the stack is `MAX_TICKS × ROW_H` tall at most. */
export const ROW_H = 12
/** Base tick width (px). */
export const TICK_BASE_W = 18
/** Width added to the hovered tick (px); neighbours decay by the Gaussian weight. */
export const TICK_AMP = 24
/** Gaussian sigma of the hover bulge (tick-distance units). */
export const GAUSS_SIGMA = 1.2
/** Distance beyond which neighbours keep the base width. */
export const GAUSS_RADIUS = 3
/** Maximum tooltip height (px). */
export const TIP_MAX_H = 280
/** Upper bound on consecutive `loadOlder` pages while chasing one out-of-window target. */
export const MAX_LOAD_ROUNDS = 20

/** Base colour of an unselected tick (dark glass, visible on a light background). */
const COLOR_BASE = { r: 50, g: 50, b: 50, a: 0.55 }
/** Colour of the hovered tick. */
const COLOR_HOVER = { r: 0x36, g: 0x11, b: 0x15, a: 1 }

/** Callbacks the browser plugin injects into the strip contribution. */
export interface TimelineTicksInjected {
  /** Resolve the current session's outward face; undefined when the session is not addressable. */
  resolveSession: (sessionId: SessionId) => SessionFace | undefined
}

/** One timeline row: window entries carry a jump key, projection-only entries do not. */
interface TimelineEntry {
  /** Chat node key of an in-window message; absent for projection-only history. */
  key: string | undefined
  seq: number
  time: number
  text: string
}

/** The strip's measured placement relative to the overlay layer. */
interface StripRect {
  top: number
  left: number
  height: number
}

/** Pending out-of-window jump: load older pages until `seq` lands in the window. */
interface PendingJump {
  sessionId: SessionId
  seq: number
  rounds: number
}

/** Format a Unix epoch ms timestamp as HH:MM:SS in the local time zone. */
export function fmtTime(ms: number): string {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number): string => (n < 10 ? `0${n}` : String(n))
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** Most recent visible user-message entries of the loaded window, ascending seq. */
function windowEntries(snapshot: ConversationSnapshot | null): TimelineEntry[] {
  if (snapshot === null) return []
  const chat = snapshot.chat
  const order = chat.order
  const nodes = chat.nodes
  const out: TimelineEntry[] = []
  for (let i = order.length - 1; i >= 0 && out.length < MAX_TICKS; i--) {
    const key = order[i]
    if (key === undefined) continue
    let node: unknown
    try { node = nodes.get(key) } catch { node = undefined }
    if (node === null || node === undefined) continue
    const kind = (node as { kind?: unknown }).kind
    const visibility = (node as { visibility?: unknown }).visibility
    if (kind !== 'user' || visibility !== 'visible') continue
    const data = (node as { data?: unknown }).data
    if (data === null || data === undefined) continue
    const content = (data as { content?: unknown }).content
    const seq = (data as { seq?: unknown }).seq
    const time = (data as { time?: unknown }).time
    out.push({
      key,
      seq: typeof seq === 'number' ? seq : 0,
      time: typeof time === 'number' ? time : 0,
      text: timelineTextOf(Array.isArray(content) ? content : []),
    })
  }
  out.reverse()
  return out
}

/** In-window steering message seqs, excluded from the projection fold's history. */
function steeringSeqs(snapshot: ConversationSnapshot | null): Set<number> {
  const set = new Set<number>()
  if (snapshot === null) return set
  const chat = snapshot.chat
  const order = chat.order
  for (const key of order) {
    let node: unknown
    try { node = chat.nodes.get(key) } catch { node = undefined }
    if (node === null || node === undefined) continue
    if ((node as { kind?: unknown }).kind !== 'steering') continue
    const anchorSeq = (node as { anchorSeq?: unknown }).anchorSeq
    if (typeof anchorSeq === 'number') set.add(anchorSeq)
  }
  return set
}

/** Shape-checked projection payload; malformed payloads degrade to the window entries. */
function projectionEntries(value: unknown): readonly { seq: number; time: number; text: string }[] {
  if (value === null || value === undefined) return []
  const entries = (value as { entries?: unknown }).entries
  if (!Array.isArray(entries)) return []
  const out: { seq: number; time: number; text: string }[] = []
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object') continue
    const seq = (entry as { seq?: unknown }).seq
    const time = (entry as { time?: unknown }).time
    const text = (entry as { text?: unknown }).text
    if (typeof seq !== 'number' || typeof time !== 'number' || typeof text !== 'string') continue
    out.push({ seq, time, text })
  }
  return out
}

/** Merge window entries (jumpable) with the projection's full-log history. */
function mergeEntries(
  snapshot: ConversationSnapshot | null,
  projection: UserMessageTimelineProjection | undefined,
): TimelineEntry[] {
  const window = windowEntries(snapshot)
  const projected = projectionEntries(projection)
  if (projected.length === 0) return window
  const bySeq = new Map<number, TimelineEntry>()
  for (const entry of window) bySeq.set(entry.seq, entry)
  const steering = steeringSeqs(snapshot)
  const merged: TimelineEntry[] = []
  for (const entry of projected) {
    const inWindow = bySeq.get(entry.seq)
    if (inWindow !== undefined) {
      merged.push(inWindow)
      continue
    }
    if (steering.has(entry.seq)) continue
    merged.push({ key: undefined, seq: entry.seq, time: entry.time, text: entry.text })
  }
  merged.sort((a, b) => a.seq - b.seq)
  return merged.slice(-MAX_TICKS)
}

/** Subscribe to the session face's conversation snapshot (uSES binding). */
function useConversation(face: SessionFace | undefined): ConversationSnapshot | null {
  const subscribe = useCallback((onStoreChange: () => void): (() => void) => {
    if (face === undefined) return () => {}
    return face.subscribe(onStoreChange)
  }, [face])
  const getSnapshot = useCallback((): ConversationSnapshot | null => {
    if (face === undefined) return null
    try { return face.getSnapshot() } catch { /* v8 ignore next -- the observable contract never throws */ return null }
  }, [face])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Gaussian decay weight of a neighbour at tick distance d (1 at d=0, 0 past the radius). */
function gaussWeight(d: number): number {
  return d > GAUSS_RADIUS ? 0 : Math.exp(-(d * d) / (2 * GAUSS_SIGMA * GAUSS_SIGMA))
}

/** Hovered-tick highlight class; empty when the CSS module is missing the entry. */
/* v8 ignore next -- the module always carries the class, so the fallback is unreachable */
const HIT_CLASS = css.hit ?? ''

/**
 * The message timeline strip contribution.
 * @param props - global standard props plus the injected session resolver.
 * @returns the tick strip, or null while no session/messages/measured area exist.
 */
export function TimelineTicks(
  props: PropsRuntime<'shell.overlay'> & InjectFace<TimelineTicksInjected>,
): ReactNode {
  const { useSessions, resolveSession } = props
  const currentId = useSessions(s => s.current)
  const projection = useSessions((s): UserMessageTimelineProjection | undefined => {
    const id = s.current
    if (id === undefined) return undefined
    const summary = s.byId[id]
    return summary === undefined ? undefined : summary.projectionValues?.['user-message-timeline']
  })

  const face = useMemo(() => {
    if (currentId === undefined) return undefined
    try { return resolveSession(currentId) } catch { /* v8 ignore next -- the injected resolver never throws */ return undefined }
  }, [currentId, resolveSession])
  const snapshot = useConversation(face)
  const hasMore = snapshot === null ? false : snapshot.hasMore

  const entries = useMemo(() => mergeEntries(snapshot, projection), [snapshot, projection])
  const [rect, setRect] = useState<StripRect | null>(null)
  const [hover, setHover] = useState(-1)
  const [pending, setPending] = useState<PendingJump | null>(null)
  // One in-flight loadOlder chase at a time (the promise settles outside the
  // effect, so a ref — not effect cleanup — owns the guard).
  const inFlightRef = useRef(false)
  const aliveRef = useRef(true)
  useEffect(() => () => { aliveRef.current = false }, [])

  // Measure the conversation column once per window change and keep the strip
  // pinned to its left edge across column and window resizes.
  useEffect(() => {
    /* v8 ignore next 2 -- SSR guard: the jsdom lane always has document */
    if (entries.length === 0 || typeof document === 'undefined') { setRect(null); return }
    const scrollEl = document.querySelector('[data-conversation-scroll]')
    if (scrollEl === null) { setRect(null); return }
    const overlay = document.querySelector('[data-shell-overlay]')
    if (overlay === null) { setRect(null); return }
    const measure = (): void => {
      const box = scrollEl.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) { setRect(null); return }
      let bottom = box.bottom - 12
      const composer = document.querySelector('[data-composer-seat]')
      if (composer !== null) {
        const c = composer.getBoundingClientRect()
        if (c.height > 0) bottom = Math.min(bottom, c.top - 12)
      }
      const oRect = overlay.getBoundingClientRect()
      const height = Math.max(0, bottom - (box.top + 12))
      if (height <= 0) { setRect(null); return }
      setRect({
        top: box.top - oRect.top + 12,
        left: box.left - oRect.left + 8,
        height,
      })
    }
    measure()
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure)
      ro.observe(scrollEl)
      ro.observe(overlay)
    }
    const onResize = (): void => { measure() }
    window.addEventListener('resize', onResize)
    return () => {
      if (ro !== null) ro.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [entries.length])

  const scrollToKey = (key: string): void => {
    /* v8 ignore next 2 -- SSR guard: the jsdom lane always has document */
    if (typeof document === 'undefined') return
    const rows = document.querySelectorAll<HTMLElement>('[data-chat-anchor-key]')
    for (const row of rows) {
      if (row.dataset.chatAnchorKey === key) {
        try { row.scrollIntoView({ block: 'center', behavior: 'smooth' }) } catch { /* scrollIntoView is optional */ }
        const clear = (): void => {
          /* v8 ignore next 2 -- classList is always present on HTMLElements */
          try { row.classList.remove(HIT_CLASS) } catch { /* classList is present on HTMLElements */ }
        }
        /* v8 ignore next 2 -- addEventListener is always present on HTMLElements */
        try { row.addEventListener('animationend', clear, { once: true }) } catch { /* addEventListener is present */ }
        /* v8 ignore next 2 -- classList is always present on HTMLElements */
        try { row.classList.add(HIT_CLASS) } catch { /* classList is present on HTMLElements */ }
        return
      }
    }
  }

  const onTickClick = (entry: TimelineEntry): void => {
    if (entry.key !== undefined) { scrollToKey(entry.key); return }
    if (entry.seq <= 0 || currentId === undefined) return
    setPending(p => (p === null ? { sessionId: currentId, seq: entry.seq, rounds: 0 } : p))
  }

  // Out-of-window target: page older history until the seq lands in the
  // window, then jump. Bounded and guarded against session switches.
  useEffect(() => {
    if (pending === null) return
    if (pending.sessionId !== currentId) { inFlightRef.current = false; setPending(null); return }
    if (inFlightRef.current) return
    const found = entries.find(e => e.seq === pending.seq && e.key !== undefined)
    if (found !== undefined) { scrollToKey(found.key as string); setPending(null); return }
    if (!hasMore || pending.rounds >= MAX_LOAD_ROUNDS) { setPending(null); return }
    const session = face
    if (session === undefined || typeof session.loadOlder !== 'function') { setPending(null); return }
    inFlightRef.current = true
    Promise.resolve(session.loadOlder()).then(() => {
      inFlightRef.current = false
      if (aliveRef.current) setPending({ sessionId: pending.sessionId, seq: pending.seq, rounds: pending.rounds + 1 })
    }).catch(() => {
      inFlightRef.current = false
      if (aliveRef.current) setPending(null)
    })
  }, [pending, entries, hasMore, face, currentId])

  if (rect === null || entries.length === 0) return null

  const totalH = entries.length * ROW_H
  const stripTop = rect.top + Math.max(0, (rect.height - totalH) / 2)
  const tipMax = Math.max(120, Math.min(TIP_MAX_H, totalH - 16))
  let tipTop = 0
  if (hover >= 0) {
    const tickCenterAbs = stripTop + (hover + 0.5) * ROW_H
    const minTop = rect.top + 4
    const maxTop = Math.max(minTop, rect.top + rect.height - tipMax - 4)
    tipTop = Math.max(minTop, Math.min(tickCenterAbs - tipMax / 2, maxTop)) - stripTop
  }

  const tickStyle = (index: number): CSSProperties => {
    const g = hover < 0 ? 0 : gaussWeight(Math.abs(index - hover))
    const width = Math.round((TICK_BASE_W + TICK_AMP * g) * 10) / 10
    const t = 1 - g
    const r = Math.round(COLOR_HOVER.r + (COLOR_BASE.r - COLOR_HOVER.r) * t)
    const gg = Math.round(COLOR_HOVER.g + (COLOR_BASE.g - COLOR_HOVER.g) * t)
    const b = Math.round(COLOR_HOVER.b + (COLOR_BASE.b - COLOR_HOVER.b) * t)
    const a = COLOR_HOVER.a + (COLOR_BASE.a - COLOR_HOVER.a) * t
    return { width: `${width}px`, backgroundColor: `rgba(${r}, ${gg}, ${b}, ${a.toFixed(2)})` }
  }

  return (
    <div
      className={css.strip}
      style={{ top: `${stripTop}px`, left: `${rect.left}px`, height: `${totalH}px` }}
      onMouseLeave={() => { setHover(-1) }}
    >
      {entries.map((entry, index) => (
        <div
          key={entry.key ?? `h-${entry.seq}`}
          className={css.row}
          onMouseEnter={() => { setHover(index) }}
          onClick={() => { onTickClick(entry) }}
        >
          <div className={css.tick} style={tickStyle(index)} />
        </div>
      ))}
      {hover >= 0 && entries[hover] !== undefined && (
        <div className={css.tip} style={{ top: `${tipTop}px`, maxHeight: `${tipMax}px` }}>
          <div className={css.tipTime}>{fmtTime(entries[hover].time)}</div>
          <div className={css.tipText}>{entries[hover].text}</div>
        </div>
      )}
    </div>
  )
}
