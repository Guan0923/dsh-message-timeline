/**
 * Host-half bootstrap of ui-message-timeline: the node plugin registers the
 * projection unit through `ctx.sessionProjections`.
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { userMessageTimelineProjectionDefinition } from '../src/projection.ts'
import { apply as nodeApply, inject as nodeInject } from '../src/index.ts'

describe('ui-message-timeline host half', () => {
  it('declares the projection registry as its only dependency', () => {
    expect(nodeInject).toEqual(['sessionProjections'])
  })

  it('registers the projection unit on apply', async () => {
    const ctx = new Context()
    const register = vi.fn(() => () => {})
    ctx.provide('sessionProjections', { register })
    const fiber = ctx.plugin({ inject: [...nodeInject], apply: nodeApply })
    await fiber.await()
    expect(register).toHaveBeenCalledWith(userMessageTimelineProjectionDefinition)
    await fiber.dispose()
  })
})
