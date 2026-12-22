import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'

/**
 * Hearing a `<label>` change in the tree a control is in, which the platform
 * reports to nobody.
 *
 * Imported after `registerDom()`, so the module reads happy-dom's
 * `MutationObserver` and `Element`.
 */
let watchLabels: typeof import('./watch-labels.js').watchLabels

/** The watches a test started, stopped after it so no observer outlives it. */
const stops: Array<() => void> = []

beforeAll(async () => {
  registerDom()
  ;({ watchLabels } = await import('./watch-labels.js'))
})

afterEach(() => {
  for (const stop of stops.splice(0)) {
    stop()
  }
})

/** A host in the page, and how many times its watch has heard a label change. */
const watched = (): { count: () => number; host: HTMLElement } => {
  document.body.innerHTML = '<p>Words</p><span id="field"></span>'
  const host = document.getElementById('field') as HTMLElement
  let heard = 0
  stops.push(
    watchLabels(host, () => {
      heard += 1
    }),
  )
  return { count: () => heard, host }
}

/** Lets the observer deliver what it saw. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0))

describe('a watch on the labels in a tree', () => {
  test('hears a label added after the control', async () => {
    const { count } = watched()
    document.body.insertAdjacentHTML('beforeend', '<label for="field">Email</label>')
    await settle()
    expect(count()).toBe(1)
  })

  test('hears a label inside something added, its `for` changed, and its words changed', async () => {
    const { count } = watched()
    document.body.insertAdjacentHTML('beforeend', '<div><label>Name</label></div>')
    await settle()
    const label = document.querySelector('label') as HTMLLabelElement
    label.setAttribute('for', 'field')
    await settle()
    ;(label.firstChild as Text).data = 'Full name'
    await settle()
    expect(count()).toBe(3)
  })

  test('hears a label taken out', async () => {
    document.body.innerHTML = '<label for="field">Email</label><span id="field"></span>'
    let heard = 0
    stops.push(
      watchLabels(document.getElementById('field') as HTMLElement, () => {
        heard += 1
      }),
    )
    document.querySelector('label')?.remove()
    await settle()
    expect(heard).toBe(1)
  })

  test('and hears nothing for a change that touches no label', async () => {
    const { count } = watched()
    document.body.insertAdjacentHTML('beforeend', '<p>More</p>')
    ;(document.querySelector('p') as HTMLElement).textContent = 'Other words'
    document.querySelector('p')?.setAttribute('for', 'field')
    await settle()
    expect(count()).toBe(0)
  })

  test('stops when it is stopped', async () => {
    const { count } = watched()
    stops.pop()?.()
    document.body.insertAdjacentHTML('beforeend', '<label for="field">Email</label>')
    await settle()
    expect(count()).toBe(0)
  })

  test('serves every control in a tree from one observer', async () => {
    document.body.innerHTML = '<span id="a"></span><span id="b"></span>'
    const heard: string[] = []
    for (const id of ['a', 'b']) {
      stops.push(watchLabels(document.getElementById(id) as HTMLElement, () => heard.push(id)))
    }
    document.body.insertAdjacentHTML('beforeend', '<label for="a">A</label>')
    await settle()
    expect(heard).toEqual(['a', 'b'])
  })

  test('lets go of a shadow root when the last control in it stops watching', () => {
    /* A select's field sits in the select's shadow root, which never changes
       again once the select is removed, so nothing but the stop can end the
       observer that holds it. Observed through a stand-in, put back
       afterwards, that records each root observed and each disconnect. */
    const real = globalThis.MutationObserver
    const observed: Node[] = []
    let disconnected = 0
    globalThis.MutationObserver = class extends real {
      override disconnect(): void {
        disconnected += 1
        super.disconnect()
      }
      override observe(target: Node, options?: MutationObserverInit): void {
        observed.push(target)
        super.observe(target, options)
      }
    }
    try {
      document.body.innerHTML = '<div id="outer"></div>'
      const shadow = (document.getElementById('outer') as HTMLElement).attachShadow({
        mode: 'open',
      })
      shadow.innerHTML = '<span id="a"></span><span id="b"></span>'
      const stopA = watchLabels(shadow.getElementById('a') as HTMLElement, () => {})
      const stopB = watchLabels(shadow.getElementById('b') as HTMLElement, () => {})
      stopA()
      expect(disconnected).toBe(0)
      stopB()
      expect(disconnected).toBe(1)
      stops.push(watchLabels(shadow.getElementById('a') as HTMLElement, () => {}))
      expect(observed).toHaveLength(2)
      expect(observed.every((root) => root === shadow)).toBe(true)
    } finally {
      globalThis.MutationObserver = real
    }
  })

  test('a change to a big tree is read from what changed, and the tree is not searched', async () => {
    const { count } = watched()
    const list = document.createElement('ul')
    document.body.append(list)
    await settle()
    let searched = 0
    const find = list.querySelector.bind(list)
    list.querySelector = ((words: string) => {
      searched += 1
      return find(words)
    }) as typeof list.querySelector
    list.append(document.createElement('li'))
    list.firstElementChild?.remove()
    await settle()
    expect(searched).toBe(0)
    expect(count()).toBe(0)
  })
})
