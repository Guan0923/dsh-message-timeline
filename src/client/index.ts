/**
 * Browser plugin mounting the per-session message timeline into the frame
 * overlay: the current session's most recent user messages as a left-edge
 * tick strip, fed by the `user-message-timeline` projection value and the
 * live conversation window.
 *
 * @module dsh-message-timeline/client
 */

import type { ClientContext, ISessions, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { TimelineTicks, type TimelineTicksInjected } from './TimelineTicks.tsx'

export type { TimelineTicksInjected } from './TimelineTicks.tsx'

/** Cordis plugin name. */
export const name = 'client-ui-message-timeline'
/** The slot registry and the sessions service are hard dependencies of the overlay contribution. */
export const inject = ['slots', 'sessions']

/**
 * Mount the timeline strip into `shell.overlay` beside the shipped entries.
 * @param ctx - browser context carrying slots and sessions services.
 */
export function apply(ctx: ClientContext): void {
  // The projection seam's transitive dsh-session root merges the host
  // SessionStore under the same 'sessions' key; the browser runtime's ISessions
  // face is the live service, so the read is asserted through the client contract.
  const sessions = ctx.get('sessions') as unknown as ISessions | undefined
  if (sessions === undefined) return
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'message-timeline-ticks',
    order: 0,
    inject: (): TimelineTicksInjected => ({
      resolveSession: (sessionId: SessionId) => sessions.binding(sessionId)?.session,
    }),
  }, TimelineTicks))
}
