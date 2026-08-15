/**
 * Pure types of the ui-message-timeline domain: the ONE home of the
 * `user-message-timeline` projection-key declaration, free of this package's
 * host-side value imports (cordis context, zod). The declaration merges into
 * the session-projection type table so both planes — the host fold and the
 * client read — name the same wire key.
 *
 * @module dsh-message-timeline/types
 */

// Marks this file a module so the declaration below AUGMENTS the projection
// table instead of declaring an ambient module.
export {}

/**
 * One user-source message folded from the complete durable log.
 */
export interface UserMessageTimelineEntry {
  /** Log seq of the owning `user/message` event. */
  seq: number
  /** Unix epoch ms of the event. */
  time: number
  /** Concatenated text blocks of the message content; `[非文本内容]` when the message has no text. */
  text: string
}

/**
 * Whole-log view of the `user-message-timeline` unit: the most recent
 * user-source messages in ascending seq order. Paging and compaction cannot
 * change the fold; only the log can.
 */
export interface UserMessageTimelineProjection {
  readonly entries: readonly UserMessageTimelineEntry[]
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Most recent user-source messages of the complete log; see {@link UserMessageTimelineProjection}. */
    'user-message-timeline': UserMessageTimelineProjection
  }
}
