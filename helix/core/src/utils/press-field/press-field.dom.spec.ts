import '@fusion.dev/helix-testing/dom/register'
import { describe, expect, test } from 'bun:test'
import { pressField } from './press-field.js'

const field = (control: (input: HTMLInputElement) => HTMLInputElement | null) => {
  const box = document.createElement('div')
  const input = document.createElement('input')
  const button = document.createElement('button')
  box.append(input, button)
  document.body.append(box)
  box.addEventListener('mousedown', (event) => pressField(event, control(input)))
  const press = (on: HTMLElement): MouseEvent => {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, composed: true })
    on.dispatchEvent(event)
    return event
  }
  return { box, button, input, press }
}

describe('pressField', () => {
  test('a press on the box itself puts focus in the text', () => {
    const { box, input, press } = field((control) => control)
    expect(press(box).defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(input)
  })

  test('a press on something in the box is left to it', () => {
    const { button, input, press } = field((control) => control)
    expect(press(button).defaultPrevented).toBe(false)
    expect(document.activeElement).not.toBe(input)
  })

  test('does nothing where there is no control to focus', () => {
    const { box, input, press } = field(() => null)
    expect(press(box).defaultPrevented).toBe(false)
    expect(document.activeElement).not.toBe(input)
  })
})
