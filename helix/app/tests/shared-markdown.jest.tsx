import { setOpenLink } from '@fusion.dev/helix-core/capabilities/open-link'
import { registerWords } from '@fusion.dev/helix-core/words'
import { HelixRoot } from '@fusion.dev/helix-native'
import { describe, expect, test } from '@jest/globals'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { jsx } from 'helix-shared/jsx-runtime'

/* `helix-markdown` on a phone: the document core reads from the text, drawn by
   the components shared code draws its HTML with. */

const rooted = (element: unknown) => <HelixRoot mode="light">{element as never}</HelixRoot>

const draw = (props: Record<string, unknown>) => render(rooted(jsx('helix-markdown', props)))

const styleOf = (words: string): Record<string, unknown> =>
  Object.assign({}, ...[screen.getByText(words).props.style].flat(9))

describe('markdown', () => {
  test('draws headings, a paragraph with its marks, and a rule', async () => {
    await draw({ text: '# Plan\n\nBe **bold**, _calm_, and ~~late~~ in `code`.\n\n---\n\nEnd' })
    expect(screen.getByRole('header', { name: 'Plan' })).toBeTruthy()
    expect(screen.getByText('Be bold, calm, and late in code.')).toBeTruthy()
    expect(styleOf('bold').fontWeight).toBe('700')
    expect(styleOf('calm').fontStyle).toBe('italic')
    expect(styleOf('late').textDecorationLine).toBe('line-through')
    expect(styleOf('code').fontSize).toBeCloseTo(13)
  })

  test('sets a paragraph on the page line height, and code in a heading by the heading', async () => {
    await draw({ text: '### Use `bun`\n\nWords' })
    expect(styleOf('Words').lineHeight).toBeCloseTo(21)
    expect(Number(styleOf('bun').fontSize)).toBeGreaterThan(20)
  })

  test('opens a link, and draws one without an address it may follow as words', async () => {
    const opened: string[] = []
    setOpenLink({ open: (to: string) => opened.push(to) })
    await draw({ text: 'Read [the docs](https://fusion.dev) or [this](javascript:alert(1)).' })
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(1)
    await fireEvent.press(links[0] as never)
    expect(opened).toEqual(['https://fusion.dev'])
  })

  test('draws a fence as a Code Block and an alert as a Callout with its heading', async () => {
    await draw({ text: '```sh\nbun test\n```\n\n> [!WARNING]\n> Back up first.' })
    expect(JSON.stringify(screen.toJSON())).toContain('bun test')
    expect(screen.getByText('sh')).toBeTruthy()
    expect(screen.getByText('Warning')).toBeTruthy()
    expect(screen.getByText('Back up first.')).toBeTruthy()
  })

  test('takes an alert heading from its prop, then from the words of the language', async () => {
    registerWords('en', { 'helix-markdown': { noteHeading: 'Heads up' } })
    const note = '> [!NOTE]\n> Words.'
    await draw({ text: note })
    expect(screen.getByText('Heads up')).toBeTruthy()
    await screen.rerender(rooted(jsx('helix-markdown', { 'note-heading': 'Mine', text: note })))
    expect(screen.getByText('Mine')).toBeTruthy()
  })

  test('numbers a list from its start and checks a finished task', async () => {
    await draw({ text: '3. Three\n4. Four\n   - Under\n\n- [x] Done\n- [ ] Open' })
    for (const words of ['Three', 'Four', 'Under', 'Done', 'Open']) {
      expect(screen.getByText(words)).toBeTruthy()
    }
    expect(JSON.stringify(screen.toJSON())).toContain('"3."')
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes.map((box) => box.props.accessibilityState?.checked)).toEqual([true, false])
    expect(boxes.map((box) => box.props.accessibilityLabel)).toEqual(['Done', 'Open'])
  })

  test('keeps a table column where it is as its rows arrive', async () => {
    const head = '| Step | Time |\n| :-- | --: |\n'
    const shares = () =>
      (JSON.stringify(screen.toJSON()).match(/"flexGrow":[\d.]+,"flexShrink":1/g) ?? []).slice(0, 2)
    await draw({ streaming: true, text: `${head}| A | 1 |\n` })
    const before = shares()
    expect(before).toHaveLength(2)
    await screen.rerender(
      rooted(
        jsx('helix-markdown', {
          streaming: true,
          text: `${head}| A | 1 |\n| A very long cell that would widen its column | 2 |\n`,
        }),
      ),
    )
    expect(shares()).toEqual(before)
    expect(styleOf('2').textAlign).toBe('right')
  })

  test('draws an open mark at once, and stays busy until the reply ends', async () => {
    const busy = () => JSON.stringify(screen.toJSON()).includes('"busy":true')
    await draw({ streaming: true, text: 'It is **very' })
    expect(styleOf('very').fontWeight).toBe('700')
    expect(busy()).toBe(true)
    await screen.rerender(rooted(jsx('helix-markdown', { text: 'It is **very** late.' })))
    expect(screen.getByText('It is very late.')).toBeTruthy()
    expect(busy()).toBe(false)
  })

  test('in a chat message takes a turn sizes', async () => {
    const reply = jsx('helix-markdown', { text: '## Steps\n\nGo.' })
    await render(rooted(jsx('helix-chat-message', { author: 'them', children: reply })))
    expect(styleOf('Steps').fontSize).toBeCloseTo(18)
  })

  test('says its words to the chat message around it, which copies and announces them', () => {
    const read = (props: Record<string, unknown>) =>
      (
        jsx('helix-markdown', props).type as { textContent: (props: unknown) => string }
      ).textContent(props)
    expect(read({ text: '# Done\n\nIt is **live**.' })).toBe('Done\nIt is live.')
    expect(read({ streaming: true, text: 'It is **li' })).toBe('It is **li')
  })
})
