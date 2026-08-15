/**
 * The invariant companion reserves package ownership on the invariant
 * registry (manual topology: the name matches the focused-invariant
 * convention, so the global test host leaves this root alone).
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { apply, inject } from '../src/invariant.ts'

describe('ui-message-timeline invariant companion', () => {
  it('declares the invariant registry as its only dependency', () => {
    expect(inject).toEqual(['invariants'])
  })

  it('registers package ownership', async () => {
    const ctx = new Context()
    const register = vi.fn(() => () => {})
    ctx.provide('invariants', { register })
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(register).toHaveBeenCalledWith('dsh-message-timeline', expect.any(Function))
    await fiber.dispose()
  })
})
