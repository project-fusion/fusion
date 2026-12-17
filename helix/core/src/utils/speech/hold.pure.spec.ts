import { describe, expect, test } from 'bun:test'
import {
  type HoldKeyFacts,
  type HoldPlace,
  holdDelay,
  holdElapsed,
  holdLeft,
  holdPressed,
  holdReleased,
} from './hold.js'

const key = (code: string, extra: Partial<HoldKeyFacts> = {}): HoldKeyFacts => ({
  altKey: false,
  code,
  ctrlKey: false,
  metaKey: false,
  repeat: false,
  shiftKey: false,
  ...extra,
})

const empty: HoldPlace = { ready: true, value: '' }

describe('holding Space', () => {
  test('in an empty field it arms, and a tap types its space and nothing else', () => {
    expect(holdPressed('idle', key('Space'), 'space', empty)).toEqual({
      effects: ['arm'],
      phase: 'armed',
      prevent: false,
    })
    expect(holdReleased('armed', key('Space'), 'space')).toEqual({
      effects: ['disarm'],
      phase: 'idle',
      prevent: false,
    })
  })

  test('held past the delay, its space comes out and dictation starts, then stops on release', () => {
    expect(holdElapsed('armed', 'space', { ...empty, value: ' ' })).toEqual({
      effects: ['unspace', 'start'],
      phase: 'held',
      prevent: false,
    })
    expect(holdPressed('held', key('Space', { repeat: true }), 'space', empty).prevent).toBe(true)
    expect(holdReleased('held', key('Space'), 'space')).toEqual({
      effects: ['stop'],
      phase: 'idle',
      prevent: true,
    })
  })

  test('types normally where the field has text', () => {
    expect(holdPressed('idle', key('Space'), 'space', { ...empty, value: 'Rename' }).phase).toBe(
      'idle',
    )
  })

  test('a key typed during the delay is typing, so dictation never starts', () => {
    expect(holdPressed('armed', key('KeyH'), 'space', empty)).toEqual({
      effects: ['disarm'],
      phase: 'idle',
      prevent: false,
    })
    expect(holdElapsed('armed', 'space', { ...empty, value: ' h' }).phase).toBe('spent')
  })

  test('a key typed while dictation runs drops the guess under way', () => {
    expect(holdPressed('held', key('KeyH'), 'space', empty).effects).toEqual(['discard'])
  })

  test('where dictation cannot start, it types one space and its repeats none', () => {
    const off = { ...empty, ready: false }
    expect(holdPressed('idle', key('Space'), 'space', off).phase).toBe('spent')
    expect(holdPressed('spent', key('Space', { repeat: true }), 'space', off).prevent).toBe(true)
    expect(holdReleased('spent', key('Space'), 'space')).toEqual({
      effects: [],
      phase: 'idle',
      prevent: false,
    })
  })
})

describe('holding Alt', () => {
  test('works with text in the field, from either Alt key', () => {
    const typed = { ...empty, value: 'Rename the rows' }
    expect(holdPressed('idle', key('AltRight', { altKey: true }), 'alt', typed).phase).toBe('armed')
    expect(holdPressed('idle', key('AltLeft', { altKey: true }), 'alt', typed).phase).toBe('armed')
    expect(holdElapsed('armed', 'alt', typed).effects).toEqual(['start'])
    expect(holdReleased('held', key('AltLeft'), 'alt').effects).toEqual(['stop'])
  })

  test('with another modifier held it is a shortcut, and does nothing', () => {
    const chord = key('AltLeft', { altKey: true, metaKey: true })
    expect(holdPressed('idle', chord, 'alt', empty).phase).toBe('idle')
  })

  test('Space does nothing when the key is Alt, and nothing holds when it is off', () => {
    expect(holdPressed('idle', key('Space'), 'alt', empty).phase).toBe('idle')
    expect(holdPressed('idle', key('Space'), 'off', empty).phase).toBe('idle')
  })
})

describe('an input method', () => {
  test('keeps its keys: a hold never starts while it composes', () => {
    expect(holdPressed('idle', key('Space', { isComposing: true }), 'space', empty).phase).toBe(
      'idle',
    )
    expect(holdPressed('idle', key('Space', { keyCode: 229 }), 'space', empty).phase).toBe('idle')
  })
})

describe('the end of a hold', () => {
  test('focus leaving the field stops dictation, keeping the words', () => {
    expect(holdLeft('held').effects).toEqual(['stop'])
    expect(holdLeft('armed').effects).toEqual(['disarm'])
    expect(holdLeft('idle').effects).toEqual([])
  })

  test('a timer that runs out after the hold ended changes nothing', () => {
    expect(holdElapsed('idle', 'space', { ...empty, value: ' ' }).phase).toBe('idle')
  })

  test('the delay is held to its range', () => {
    expect(holdDelay(20)).toBe(150)
    expect(holdDelay(5000)).toBe(800)
    expect(holdDelay(300)).toBe(300)
    expect(holdDelay(Number.NaN)).toBe(250)
  })
})
