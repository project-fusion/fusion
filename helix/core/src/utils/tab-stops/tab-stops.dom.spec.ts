import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'

let core: typeof import('./tab-stops.js')
const tabStops = (root: Element): HTMLElement[] => core.tabStops(root)

beforeAll(async () => {
  registerDom()
  core = await import('./tab-stops.js')
})

describe('tabStops', () => {
  test('walks into shadow roots and slots in the order Tab reaches them', () => {
    document.body.innerHTML = `<div id="root">
      <button id="a">A</button>
      <div id="host"><button id="slotted">Slotted</button></div>
      <button id="z">Z</button>
    </div>`
    const host = document.getElementById('host') as HTMLElement
    const shadow = host.attachShadow({ mode: 'open' })
    shadow.innerHTML =
      '<button id="inner">Inner</button><slot></slot><span tabindex="0" id="span">S</span>'
    const ids = tabStops(document.getElementById('root') as Element).map((one) => one.id)
    expect(ids).toEqual(['a', 'inner', 'slotted', 'span', 'z'])
  })

  test('leaves out what Tab passes over', () => {
    document.body.innerHTML = `<div id="root">
      <button disabled>Off</button>
      <div hidden><button>Hidden</button></div>
      <span tabindex="-1">Roving</span>
      <div inert><button>Inert</button></div>
      <button id="on">On</button>
    </div>`
    expect(tabStops(document.getElementById('root') as Element).map((one) => one.id)).toEqual([
      'on',
    ])
  })

  test('stops at an editable region, whose tabIndex the browser gives as -1', () => {
    document.body.innerHTML = `<div id="root">
      <div id="words" contenteditable="true">Words</div>
      <div contenteditable="false">Fixed</div>
      <div contenteditable="true" tabindex="-1">Out of the order</div>
    </div>`
    expect(tabStops(document.getElementById('root') as Element).map((one) => one.id)).toEqual([
      'words',
    ])
  })

  test('passes over a component whose host is out of the order', () => {
    document.body.innerHTML =
      '<div id="root"><button id="on">On</button><div id="host"></div></div>'
    const host = document.getElementById('host') as HTMLElement
    host.attachShadow({ mode: 'open' }).innerHTML = '<button id="inner">Inner</button>'
    const ids = () => tabStops(document.getElementById('root') as Element).map((one) => one.id)
    expect(ids()).toEqual(['on', 'inner'])
    host.tabIndex = -1
    expect(ids()).toEqual(['on'])
  })
})

const named = (stops: Iterable<HTMLElement>): string => [...stops].map((one) => one.id).join(' ')

const page = (markup: string): HTMLElement => {
  document.body.innerHTML = `<div id="root">${markup}</div>`
  return document.getElementById('root') as HTMLElement
}

/** Gives `#id` a shadow root holding `markup`, as a component that delegates no focus has. */
const fill = (id: string, markup: string): HTMLElement => {
  const host = document.getElementById(id) as HTMLElement
  host.attachShadow({ mode: 'open' }).innerHTML = markup
  return host
}

describe('what a search counts', () => {
  test('native controls, in the order they are written', () => {
    const root = page(
      '<a id="a" href="#x">a</a><button id="b">b</button><input id="c"><textarea id="d"></textarea><select id="e"></select><span id="f" tabindex="0"></span>',
    )
    expect(named(tabStops(root))).toBe('a b c d e f')
  })

  test('nothing in a disabled fieldset', () => {
    const root = page('<fieldset disabled><input id="off"></fieldset><button id="on">c</button>')
    /* happy-dom does not disable a field through its fieldset, so this asserts
       in a browser. */
    if (document.getElementById('off')?.matches(':disabled')) {
      expect(named(tabStops(root))).toBe('on')
    }
  })

  test('nothing that draws no box', () => {
    const root = page('<button id="gone">b</button><button id="on">c</button>')
    const gone = document.getElementById('gone') as HTMLElement
    gone.getClientRects = (() => []) as unknown as typeof gone.getClientRects
    expect(named(tabStops(root))).toBe('on')
  })

  test('nothing the browser says is not visible, though it has a box', () => {
    const root = page('<button id="veiled">a</button><button id="on">b</button>')
    const veiled = document.getElementById('veiled') as HTMLElement
    veiled.checkVisibility = () => false
    expect(named(tabStops(root))).toBe('on')
  })

  test('the checked radio of a native group, and all of a group with none', () => {
    const root = page(
      '<input type="radio" name="g" id="a"><input type="radio" name="g" id="b" checked><input type="radio" name="h" id="c"><input type="radio" name="h" id="d">',
    )
    expect(named(tabStops(root))).toBe('b c d')
  })
})

describe('controls a composite holds at tabindex -1', () => {
  test('are found where the caller asks, inside a component too', () => {
    const root = page(
      '<button id="held" tabindex="-1">a</button><div id="host" tabindex="-1"></div>',
    )
    fill('host', '<span id="roving" tabindex="-1"></span><button id="inner">b</button>')
    expect(named(core.controlsIn(root.children))).toBe('')
    expect(named(core.controlsIn(root.children, { held: true }))).toBe('held inner')
  })

  test('a component with no control inside is its own', () => {
    const root = page('<div id="host" tabindex="-1"></div>')
    fill('host', '<span>Words</span>')
    expect(named(core.controlsIn(root.children, { held: true }))).toBe('host')
  })
})

describe('firstControl', () => {
  test('is the stop inside a component that delegates nothing', () => {
    const root = page('<p>Words</p><div id="host"></div><button id="b">b</button>')
    fill('host', '<button id="inner">a</button>')
    expect(core.firstControl(root.children)?.id).toBe('inner')
  })

  test('is the component where it says itself where focus goes', () => {
    const root = page('<div id="host"></div>')
    const host = fill('host', '<button id="attach">a</button><textarea id="text"></textarea>')
    host.focus = () => {}
    expect(core.firstControl(root.children)).toBe(host)
  })

  test('is undefined where there is none', () => {
    expect(core.firstControl(page('<p>Words</p>').children)).toBeUndefined()
  })
})

describe('tabStopsAround', () => {
  const around = (root: HTMLElement, node: Element): string[] => {
    const found = core.tabStopsAround(root, node)
    return found ? [found.before, found.inside, found.after].map(named) : []
  }

  test('reads the stops on each side of a node in a component', () => {
    const root = page('<button id="a">a</button><div id="host"></div><button id="z">z</button>')
    const host = fill('host', '<button id="one">1</button><button id="two">2</button>')
    expect(around(root, host.shadowRoot?.querySelector('#one') as Element)).toEqual([
      'a',
      'one',
      'two z',
    ])
    expect(around(root, host)).toEqual(['a', 'one two', 'z'])
  })

  test('counts what a slot holds as inside the box that draws it, in order', () => {
    const root = page(
      '<div id="host"><button id="slotted">b</button></div><button id="z">z</button>',
    )
    const host = fill(
      'host',
      '<div id="row" tabindex="0"><slot></slot><button id="dismiss">x</button></div>',
    )
    expect(around(root, host.shadowRoot?.querySelector('#row') as Element)).toEqual([
      '',
      'row slotted dismiss',
      'z',
    ])
  })

  test('from a node that is no stop, or that a search passes over', () => {
    const root = page(
      '<button id="a">a</button><h2 id="title" tabindex="-1">T</h2><div id="host" tabindex="-1"></div><button id="z">z</button>',
    )
    const host = fill('host', '<button id="in">b</button>')
    expect(around(root, document.getElementById('title') as Element)).toEqual(['a', '', 'z'])
    expect(around(root, host.shadowRoot?.querySelector('#in') as Element)).toEqual(['a', '', 'z'])
  })

  test('leaves out the rest of a native radio group, and answers nothing for a node outside', () => {
    const root = page(
      '<input type="radio" name="g" id="a"><input type="radio" name="g" id="b"><button id="z">z</button>',
    )
    expect(around(root, document.getElementById('a') as Element)).toEqual(['', 'a', 'z'])
    expect(core.tabStopsAround(root, document.body)).toBeUndefined()
  })
})

describe('takesFocus', () => {
  test('counts a native control and a component with a stop inside, drawn or not', () => {
    const root = page('<button></button><div id="field"></div><div id="words"></div><p></p>')
    const field = fill('field', '<button id="inner">a</button>')
    const inner = field.shadowRoot?.querySelector('#inner') as HTMLElement
    inner.getClientRects = (() => []) as unknown as typeof inner.getClientRects
    fill('words', '<span>Words</span>')
    expect([...root.children].map((one) => core.takesFocus(one))).toEqual([
      true,
      true,
      false,
      false,
    ])
  })
})

describe('untilRendered', () => {
  test('waits for the components that have not rendered, and for nothing else', async () => {
    const root = page('<div id="late"></div>')
    expect(core.untilRendered(root)).toBeUndefined()
    const late = Object.assign(document.getElementById('late') as HTMLElement, {
      hasUpdated: false,
      updateComplete: Promise.resolve(true),
    })
    expect(core.untilRendered(root)).toBeInstanceOf(Promise)
    late.hasUpdated = true
    expect(core.untilRendered(root)).toBeUndefined()
  })
})
