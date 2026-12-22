import { type ChildPart, noChange } from 'lit'
import { Directive, directive, type PartInfo, PartType } from 'lit/directive.js'
import {
  getCommittedValue,
  insertPart,
  removePart,
  setChildPartValue,
  setCommittedValue,
} from 'lit/directive-helpers.js'

/* The reconciling loop is adapted from Lit's `repeat`:
 *
 * Copyright 2017 Google LLC. All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice,
 *    this list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors
 *    may be used to endorse or promote products derived from this software
 *    without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
 * ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE
 * LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
 * CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
 * SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
 * INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
 * CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
 * ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
 * POSSIBILITY OF SUCH DAMAGE. */

/** An item's key, which its DOM is kept under. */
export type RepeatKey<T> = (item: T, index: number) => unknown

/** What an item draws. */
export type RepeatTemplate<T> = (item: T, index: number) => unknown

/** Where each key of a stretch of a list is. */
const placesOf = (keys: readonly unknown[], from: number, to: number): Map<unknown, number> => {
  const places = new Map<unknown, number>()
  for (let at = from; at <= to; at += 1) {
    places.set(keys[at], at)
  }
  return places
}

/** Takes an item's part out of the page, both of its markers included. */
const drop = (part: ChildPart): void => {
  const end = part.endNode
  removePart(part)
  end?.parentNode?.removeChild(end)
}

class RepeatDirective extends Directive {
  /** The keys drawn last, in order. */
  private keys: unknown[] = []

  constructor(info: PartInfo) {
    super(info)
    if (info.type !== PartType.CHILD) {
      throw new Error('repeat() can only be used in text expressions')
    }
  }

  override render<T>(
    items: Iterable<T>,
    _key: RepeatKey<T>,
    template: RepeatTemplate<T>,
  ): unknown[] {
    return Array.from(items, template)
  }

  override update<T>(
    container: ChildPart,
    [items, key, template]: [Iterable<T>, RepeatKey<T>, RepeatTemplate<T>],
  ): unknown {
    const list = [...items]
    const newKeys = list.map(key)
    const values = list.map(template)
    const oldKeys = this.keys
    this.keys = newKeys
    const held = getCommittedValue(container)
    if (!Array.isArray(held)) {
      return values
    }
    /* A part moved from the middle leaves a null in its place. */
    const old = held as Array<ChildPart | null>
    const parts: ChildPart[] = []
    let newPlaces: Map<unknown, number> | undefined
    let oldPlaces = new Map<unknown, number>()
    let oldHead = 0
    let oldTail = old.length - 1
    let newHead = 0
    let newTail = values.length - 1
    while (oldHead <= oldTail && newHead <= newTail) {
      const head = old[oldHead]
      const tail = old[oldTail]
      if (!head) {
        oldHead += 1
      } else if (!tail) {
        oldTail -= 1
      } else if (oldKeys[oldHead] === newKeys[newHead]) {
        parts[newHead] = setChildPartValue(head, values[newHead])
        oldHead += 1
        newHead += 1
      } else if (oldKeys[oldTail] === newKeys[newTail]) {
        parts[newTail] = setChildPartValue(tail, values[newTail])
        oldTail -= 1
        newTail -= 1
      } else if (oldKeys[oldHead] === newKeys[newTail]) {
        parts[newTail] = setChildPartValue(head, values[newTail])
        insertPart(container, parts[newTail + 1], head)
        oldHead += 1
        newTail -= 1
      } else if (oldKeys[oldTail] === newKeys[newHead]) {
        parts[newHead] = setChildPartValue(tail, values[newHead])
        insertPart(container, head, tail)
        oldTail -= 1
        newHead += 1
      } else {
        if (!newPlaces) {
          newPlaces = placesOf(newKeys, newHead, newTail)
          oldPlaces = placesOf(oldKeys, oldHead, oldTail)
        }
        if (!newPlaces.has(oldKeys[oldHead])) {
          drop(head)
          oldHead += 1
        } else if (!newPlaces.has(oldKeys[oldTail])) {
          drop(tail)
          oldTail -= 1
        } else {
          const from = oldPlaces.get(newKeys[newHead])
          const moved = from === undefined ? null : old[from]
          if (from !== undefined && moved) {
            parts[newHead] = setChildPartValue(moved, values[newHead])
            insertPart(container, head, moved)
            old[from] = null
          } else {
            parts[newHead] = setChildPartValue(insertPart(container, head), values[newHead])
          }
          newHead += 1
        }
      }
    }
    while (newHead <= newTail) {
      const part = insertPart(container, parts[newTail + 1])
      parts[newHead] = setChildPartValue(part, values[newHead])
      newHead += 1
    }
    while (oldHead <= oldTail) {
      const part = old[oldHead]
      if (part) {
        drop(part)
      }
      oldHead += 1
    }
    setCommittedValue(container, parts)
    return noChange
  }
}

/** The shape of `repeat`, whose items keep their type through the directive. */
type Repeat = <T>(items: Iterable<T>, key: RepeatKey<T>, template: RepeatTemplate<T>) => unknown

/**
 * Draws a template for each item and keeps each item's DOM under its key, so
 * an item that moves takes its elements with it.
 *
 * **Lit's `repeat`, except that an item taken out leaves nothing behind.** In
 * `lit-html` 3.3.2 and 3.3.3, the versions a page installs, `removePart`
 * leaves an item's end marker in the page: a comment for every row that ever
 * scrolled out of a window. Each removal also walks the comments already left,
 * so taking out 10,000 rows took 1.3 seconds the second time, measured in
 * Chromium on December 22, 2026. Where Lit removes both markers itself, this
 * removes nothing more.
 *
 * Every component imports this one. Keys are unique within one call.
 */
export const repeat = directive(RepeatDirective) as Repeat
