/**
 * Hold to dictate: the key `voice-hold` names starts dictation once it is
 * held for `voice-hold-delay`, and letting it go stops dictation and keeps
 * the words in the field.
 *
 * **Space is the field's.** It counts only while the field is empty. Its first
 * press types a space as it always does, so a tap is a space; once the hold
 * starts, that space is taken out again, and dictation writes into an empty
 * field. A key typed during the delay is a person typing, which ends the hold.
 *
 * **Alt is either Alt key, pressed alone.** It works with text in the field.
 * A press with another modifier held, or another key pressed during the hold,
 * is a shortcut or a typed character, so the hold ends: during the delay
 * nothing started, and once dictation runs, the guess under way is dropped.
 *
 * **A held Space types one space.** Its repeats are stopped from the first
 * press until it goes up, whether dictation started or could not. A key an
 * input method is composing with is the input method's, and a hold leaves it
 * alone.
 *
 * The functions here decide, with no element and no timer: Voice runs the
 * timer and dictation. Moved from Hartley's `utils/voice/hold.ts`, where it
 * was proven in the desktop composer.
 */

/** The key held to dictate: `space` in an empty field, `alt` anywhere in it, or `off`. */
export type HoldKey = 'alt' | 'off' | 'space'

/** The `KeyboardEvent.code` values each key answers to. */
const CODES: Record<HoldKey, readonly string[]> = {
  alt: ['AltLeft', 'AltRight'],
  off: [],
  space: ['Space'],
}

/** The default delay, and the shortest and longest a field takes, in milliseconds. */
export const HOLD_DELAY = { longest: 800, shortest: 150, value: 250 }

/** A delay held to the range a hold takes, with the default for one that is not a number. */
export const holdDelay = (delay: number): number =>
  Number.isFinite(delay)
    ? Math.min(HOLD_DELAY.longest, Math.max(HOLD_DELAY.shortest, delay))
    : HOLD_DELAY.value

/**
 * Where a hold is: no key down, the key down for less than the delay,
 * dictation started, or the key still down after the delay where dictation
 * could not start.
 */
export type HoldPhase = 'armed' | 'held' | 'idle' | 'spent'

/** What the field does after a key: each effect in turn, and whether the key's default is stopped. */
export interface HoldStep {
  /**
   * `arm` starts the delay's timer and `disarm` clears it; `unspace` takes
   * Space's own space out of the field; `start` and `stop` start and stop
   * dictation, keeping the words; `discard` stops it and drops the guess under way.
   */
  effects: ('arm' | 'disarm' | 'discard' | 'start' | 'stop' | 'unspace')[]
  phase: HoldPhase
  /** Whether the key's default is stopped, such as a held Space's repeats. */
  prevent: boolean
}

/** The facts of a key event a hold reads. */
export interface HoldKeyFacts {
  altKey: boolean
  code: string
  ctrlKey: boolean
  isComposing?: boolean
  /** 229 while an input method takes the key, which WebKit sends as a composition ends. */
  keyCode?: number
  metaKey: boolean
  repeat: boolean
  shiftKey: boolean
}

/** The field the key was pressed in, and whether dictation can start now. */
export interface HoldPlace {
  /** The field's value as it stands. */
  value: string
  /** Whether dictation may start: the field draws its dictation button and is not disabled. */
  ready: boolean
}

const step = (phase: HoldPhase, effects: HoldStep['effects'] = [], prevent = false): HoldStep => ({
  effects,
  phase,
  prevent,
})

/** Whether `facts` is the key itself, with no other modifier held. An Alt key sets its own flag. */
const alone = (facts: HoldKeyFacts, key: HoldKey): boolean => {
  const held = [facts.altKey, facts.ctrlKey, facts.metaKey, facts.shiftKey].filter(Boolean).length
  return held === (key === 'alt' ? 1 : 0)
}

/** What another key ends in each phase: the delay's timer, or the guess under way. */
const ENDED: Record<HoldPhase, HoldStep['effects']> = {
  armed: ['disarm'],
  held: ['discard'],
  idle: [],
  spent: [],
}

/** What a hold's end does in each phase: the timer is cleared, or dictation stops, keeping the words. */
const LET_GO: Record<HoldPhase, HoldStep['effects']> = {
  armed: ['disarm'],
  held: ['stop'],
  idle: [],
  spent: [],
}

/** Whether a key event is the key a hold names. */
export const isHoldKey = (code: string, key: HoldKey): boolean => CODES[key].includes(code)

/** What a key going down does to a hold in `phase`, with `key` the one held. */
export const holdPressed = (
  phase: HoldPhase,
  facts: HoldKeyFacts,
  key: HoldKey,
  place: HoldPlace,
): HoldStep => {
  if (key === 'off' || facts.isComposing || facts.keyCode === 229) {
    return step(phase)
  }
  if (isHoldKey(facts.code, key)) {
    if (phase !== 'idle') {
      /* The key's own repeats, which would type more spaces, whether or not
         dictation started. */
      return step(phase, [], key === 'space')
    }
    if (facts.repeat || !alone(facts, key)) {
      return step('idle')
    }
    if (key === 'space' && place.value !== '') {
      return step('idle')
    }
    if (!place.ready) {
      /* Space in an empty field still types one space alone. */
      return step(key === 'space' ? 'spent' : 'idle')
    }
    /* Space types its space, so a tap is a space. */
    return step('armed', ['arm'])
  }
  /* Another key with the held one is typing, or a shortcut. */
  return step('idle', ENDED[phase])
}

/**
 * What the delay running out does: dictation starts, where nothing changed
 * the field. Where it cannot, the key is spent until it goes up.
 */
export const holdElapsed = (phase: HoldPhase, key: HoldKey, place: HoldPlace): HoldStep => {
  if (phase !== 'armed') {
    return step(phase)
  }
  /* Only the space the key typed is in the field. */
  if (!place.ready || (key === 'space' && place.value !== ' ')) {
    return step('spent')
  }
  return step('held', key === 'space' ? ['unspace', 'start'] : ['start'])
}

/**
 * What a key going up does: the held key stops dictation, or ends the delay
 * as a tap. A held Alt's release is stopped too, which on Windows would move
 * focus to the browser's menu.
 */
export const holdReleased = (phase: HoldPhase, facts: HoldKeyFacts, key: HoldKey): HoldStep => {
  if (!isHoldKey(facts.code, key)) {
    return step(phase)
  }
  return step('idle', LET_GO[phase], phase === 'held')
}

/** What focus leaving the field does, where no key-up will come: the hold ends, keeping the words. */
export const holdLeft = (phase: HoldPhase): HoldStep => step('idle', LET_GO[phase])
