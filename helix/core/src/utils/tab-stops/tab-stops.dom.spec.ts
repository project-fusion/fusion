import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'

let tabStops: (root: Element) => HTMLElement[]

beforeAll(async () => {
  registerDom()
  ;({ tabStops } = await import('./tab-stops.js'))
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
