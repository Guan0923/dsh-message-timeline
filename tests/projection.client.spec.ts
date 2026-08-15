/**
 * The `user-message-timeline` fold: user-source message retention, filtering,
 * text folding, the 30-entry cap, and the reference-stability contract of
 * unrelated events.
 */
import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import { MAX_TIMELINE_ENTRIES, userMessageTimelineProjectionDefinition } from '../src/projection.ts'
import { timelineTextOf } from '../src/text.ts'

function userMessage(seq: number, text: string, time = seq * 1000): SessionEvent {
  return {
    type: 'user/message',
    seq,
    time,
    data: { id: `m${seq}` as never, role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } },
  }
}

function injected(seq: number): SessionEvent {
  return {
    type: 'user/message',
    seq,
    time: seq * 1000,
    data: { id: `c${seq}` as never, role: 'user', content: [{ type: 'text', text: 'context' }], source: { kind: 'plugin', plugin: 'compact' } },
  }
}

function unrelated(seq: number): SessionEvent {
  return { type: 'turn/start', seq, time: seq * 1000, data: { turn: seq } }
}

describe('userMessageTimelineProjectionDefinition', () => {
  it('keeps unrelated events on the same state reference', () => {
    const state = userMessageTimelineProjectionDefinition.init()
    expect(userMessageTimelineProjectionDefinition.apply(state, unrelated(1))).toBe(state)
    expect(userMessageTimelineProjectionDefinition.apply(state, injected(2))).toBe(state)
  })

  it('folds user messages in ascending seq order with text', () => {
    let state = userMessageTimelineProjectionDefinition.init()
    state = userMessageTimelineProjectionDefinition.apply(state, userMessage(1, 'first'))
    state = userMessageTimelineProjectionDefinition.apply(state, userMessage(2, 'second'))
    state = userMessageTimelineProjectionDefinition.apply(state, userMessage(3, 'third'))
    const view = userMessageTimelineProjectionDefinition.view(state)
    expect(view.entries.map(e => e.seq)).toEqual([1, 2, 3])
    expect(view.entries[1]!).toMatchObject({ time: 2000, text: 'second' })
  })

  it('retains only the MAX_TIMELINE_ENTRIES most recent messages', () => {
    let state = userMessageTimelineProjectionDefinition.init()
    for (let seq = 1; seq <= MAX_TIMELINE_ENTRIES + 5; seq++) {
      state = userMessageTimelineProjectionDefinition.apply(state, userMessage(seq, `m${seq}`))
    }
    const view = userMessageTimelineProjectionDefinition.view(state)
    expect(view.entries).toHaveLength(MAX_TIMELINE_ENTRIES)
    expect(view.entries[0]!.seq).toBe(6)
    expect(view.entries.at(-1)?.seq).toBe(MAX_TIMELINE_ENTRIES + 5)
  })

  it('ignores non-user sources such as compaction checkpoints', () => {
    let state = userMessageTimelineProjectionDefinition.init()
    state = userMessageTimelineProjectionDefinition.apply(state, userMessage(1, 'real'))
    state = userMessageTimelineProjectionDefinition.apply(state, injected(2))
    expect(userMessageTimelineProjectionDefinition.view(state).entries.map(e => e.seq)).toEqual([1])
  })

  it('validates the view payload against its schema', () => {
    const view = userMessageTimelineProjectionDefinition.view(
      userMessageTimelineProjectionDefinition.apply(userMessageTimelineProjectionDefinition.init(), userMessage(1, 'ok')),
    )
    expect(() => userMessageTimelineProjectionDefinition.schema.parse(view)).not.toThrow()
  })
})

describe('timelineTextOf', () => {
  it('joins text blocks and trims', () => {
    expect(timelineTextOf([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }])).toBe('a b')
    expect(timelineTextOf([{ type: 'text', text: '  padded  ' }])).toBe('padded')
  })

  it('marks non-text-only content with the placeholder', () => {
    expect(timelineTextOf([{ type: 'image', attachment: {} }])).toBe('[非文本内容]')
    expect(timelineTextOf([{ type: 'text', text: 'x' }, { type: 'image' }])).toBe('x …')
  })

  it('returns empty text for empty or malformed content', () => {
    expect(timelineTextOf([])).toBe('')
    expect(timelineTextOf([null, 42, 'raw'])).toBe('[非文本内容]')
  })
})
