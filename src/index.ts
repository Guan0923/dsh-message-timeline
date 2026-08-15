/**
 * Function plugin registering the `user-message-timeline` projection unit: the
 * most recent user-source messages of the complete durable log, served through
 * the session-projection seam (registry snapshot, change feed, and every
 * projection carrier) so the browser timeline covers history that paging
 * would otherwise truncate. The plugin owns only the fold; delivery is the
 * seam's.
 *
 * @module dsh-message-timeline
 */

import type { Context } from '@deepseek-ai/cordis'
import { userMessageTimelineProjectionDefinition } from './projection.ts'

export type * from './types.ts'

/** Cordis plugin name. */
export const name = 'ui-message-timeline'
/** The projection registry is the plugin's whole purpose; without it the fiber stays pending. */
export const inject = ['sessionProjections']

/**
 * Register the `user-message-timeline` unit; the registration is an effect on
 * this plugin's fiber, so unloading removes the key.
 * @param ctx - registrant context carrying the projection registry.
 */
export function apply(ctx: Context): void {
  ctx.sessionProjections.register(userMessageTimelineProjectionDefinition)
}
