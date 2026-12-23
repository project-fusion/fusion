import { describe, expect, test } from 'bun:test'
import { readHashState, writeHashState } from '@/app/(tool)/design/sandbox/hash-state'
import { differs, isOwn, ownState } from './shared-edit'

const example = { css: '.a { color: red }', markup: '<p>Ours</p>' }
const nothing = { css: null, markup: null }

/** What a link that carries `code` is read as, whatever it leaves out. */
const link = (code: { css: string; markup: string }) =>
  readHashState(writeHashState(code, { css: null, markup: null }))

describe('differs', () => {
  test('a link to our example, spelled out or not, is ours', () => {
    expect(differs(nothing, example)).toBe(false)
    expect(differs(link(example), example)).toBe(false)
  })

  test('a link with other markup, or only another stylesheet, is not', () => {
    expect(differs(link({ ...example, markup: '<p>Theirs</p>' }), example)).toBe(true)
    expect(differs(link({ ...example, css: 'p::before { content: "Hi" }' }), example)).toBe(true)
  })

  test('nothing else in the link is asked', () => {
    const theirs = writeHashState({ ...example, markup: '<p>Theirs</p>' }, nothing)
    expect(differs(readHashState(`${theirs}&own=1&shared=0&run=1`), example)).toBe(true)
  })
})

test('an address is the tab’s own only by the state this site gave it', () => {
  expect(isOwn(ownState(true))).toBe(true)
  /* Next keeps its own fields beside it. */
  expect(isOwn({ __NA: true, ...ownState(true) })).toBe(true)
  for (const other of [ownState(false), undefined, {}, { fusionOwn: 'true' }, 'fusionOwn']) {
    expect(isOwn(other)).toBe(false)
  }
})
