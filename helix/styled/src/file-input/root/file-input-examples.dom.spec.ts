import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { example, hasLayout, idle, logged, part, registerDom } from '@fusion.dev/helix-testing/dom'
import events from '../.examples/events.html' with { type: 'text' }
import refused from '../.examples/refused.html' with { type: 'text' }

beforeAll(async () => {
  registerDom()
  await import('../index.js')
  await import('../../flex/index.js')
  await import('../../list/index.js')
})

/* Browser only: happy-dom does not run a script inserted by script. */
const run = hasLayout() ? test : (): void => {}

describe('the events example', () => {
  run('choosing a file proposes the list, announces it and commits it', async () => {
    await example(events)
    const control = part(
      document.getElementById('files') as HTMLElement,
      'control',
    ) as HTMLInputElement
    const transfer = new DataTransfer()
    transfer.items.add(new File(['x'], 'diagram.png', { type: 'image/png' }))
    control.files = transfer.files
    control.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    control.dispatchEvent(new Event('change', { bubbles: true }))
    await idle()
    expect(logged()).toEqual(['helix-before-change', 'input', 'change'])
  })
})

describe('the refused example', () => {
  run('a refused file is named beside the field, and the files it took still submit', async () => {
    await example(refused)
    const photos = document.getElementById('photos') as HTMLElement & {
      checkValidity: () => boolean
      files: File[]
    }
    const said = document.getElementById('refused') as HTMLElement
    const control = part(photos, 'control') as HTMLInputElement
    const pick = async (...files: File[]): Promise<void> => {
      const transfer = new DataTransfer()
      for (const file of files) {
        transfer.items.add(file)
      }
      control.files = transfer.files
      control.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
      control.dispatchEvent(new Event('change', { bubbles: true }))
      await idle()
    }
    const image = new File(['x'], 'diagram.png', { type: 'image/png' })
    await pick(image, new File(['x'], 'notes.txt', { type: 'text/plain' }))
    expect(photos.files.map((file) => file.name)).toEqual(['diagram.png'])
    expect(said.textContent).toBe('notes.txt is not an image.')
    expect(photos.checkValidity()).toBe(true)
    await pick(image)
    expect(said.textContent).toBe('')
  })
})
