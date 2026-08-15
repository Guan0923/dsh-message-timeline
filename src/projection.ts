/**
 * The `user-message-timeline` projection unit: a pure fold of `user/message`
 * events into the most recent user-source messages of the complete durable
 * log.
 *
 * The fold mirrors the browser window's own user classification: an event
 * counts when `source.kind === 'user'`, which excludes context injections and
 * compaction checkpoints (plugin sources). Steering messages — user messages
 * admitted while a turn was running — carry the same `user` source and are
 * therefore indistinguishable in the log; the browser excludes the ones it
 * can identify in-window.
 *
 * @module dsh-message-timeline/projection
 */

import { z } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import { timelineTextOf } from './text.ts'
import type { UserMessageTimelineEntry } from './types.ts'
import type {} from './types.ts'

/** Number of most recent user messages the fold retains. */
export const MAX_TIMELINE_ENTRIES = 30

export { NON_TEXT_PLACEHOLDER } from './text.ts'

const entrySchema = z.object({
  seq: z.number().int().nonnegative(),
  time: z.number().nonnegative(),
  text: z.string(),
}).strict()

const timelineSchema = z.object({
  entries: z.array(entrySchema),
}).strict()

/** Fold state: retained entries in ascending seq order (plain JSON per the unit contract). */
export interface UserMessageTimelineState {
  readonly entries: readonly UserMessageTimelineEntry[]
}

/**
 * Concatenate the text blocks of one message's content blocks.
 * @param content - message content blocks.
 * @returns the joined trimmed text, or the non-text placeholder when the message has no text.
 */
export { timelineTextOf } from './text.ts'

/** The `user-message-timeline` unit registered on `ctx.sessionProjections` (exported for the unit spec). */
export const userMessageTimelineProjectionDefinition: ProjectionDefinition<
  'user-message-timeline',
  UserMessageTimelineState
> = {
  key: 'user-message-timeline',
  schema: timelineSchema,
  init: () => ({ entries: [] }),
  apply: (state, event) => {
    // Every uninteresting event returns the same reference (Object.is gates the change feed).
    if (event.type !== 'user/message') return state
    if (event.data.source.kind !== 'user') return state
    const entry: UserMessageTimelineEntry = {
      seq: event.seq,
      time: event.time,
      text: timelineTextOf(event.data.content),
    }
    const entries = [...state.entries, entry].slice(-MAX_TIMELINE_ENTRIES)
    return { entries }
  },
  view: state => ({ entries: state.entries }),
  stateVersion: 1,
}

/** SessionEvent type re-exported for callers that fold alongside the unit. */
export type { SessionEvent }
