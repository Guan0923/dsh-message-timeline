/**
 * ui-message-timeline browser half on a real SlotRegistry: the plugin waits
 * for the frame's `shell.overlay` declaration, registers the tick strip
 * beside shipped entries, and unregisters on teardown (HMR safety). The
 * injected face resolves sessions through the sessions service.
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry, type SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { apply, inject } from '../src/client/index.ts'
import { TimelineTicks } from '../src/client/TimelineTicks.tsx'

const SID = 's-timeline' as SessionId

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({
    name: 'root',
    children: { 'shell.overlay': { kind: 'list', scope: 'root' } },
  } as never, () => null)
  const binding = vi.fn((id: SessionId) => (id === SID ? { sessionId: id, session: {}, ctx } : undefined))
  ctx.provide('sessions', { binding })
  return { ctx, slots, binding }
}

describe('ui-message-timeline browser apply', () => {
  it('declares the slot registry and sessions service', () => {
    expect(inject).toEqual(['slots', 'sessions'])
  })

  it('registers the strip into shell.overlay with the injected resolver', async () => {
    const b = await bench()
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    const entry = b.slots.entries('shell.overlay')[0]!
    expect(entry.options).toMatchObject({ id: 'message-timeline-ticks', order: 0 })
    expect(entry.component).toBe(TimelineTicks)
    const injected = (entry.inject as unknown as () => { resolveSession: (id: SessionId) => unknown } )()
    expect(injected.resolveSession(SID)).toEqual({})
    expect(b.binding).toHaveBeenCalledWith(SID)
    expect(injected.resolveSession('other' as SessionId)).toBeUndefined()
  })

  it('registers nothing when the sessions service is absent', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry).await()
    const slots = ctx.get('slots') as SlotRegistry
    slots.register({
      name: 'root',
      children: { 'shell.overlay': { kind: 'list', scope: 'root' } },
    } as never, () => null)
    const fiber = ctx.plugin({ inject: ['slots'], apply })
    await fiber.await()
    expect(slots.entries('shell.overlay')).toHaveLength(0)
  })

  it('unregisters the strip on teardown', async () => {
    const b = await bench()
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.slots.entries('shell.overlay')).toHaveLength(1)
    await fiber.dispose()
    expect(b.slots.entries('shell.overlay')).toHaveLength(0)
  })
})
