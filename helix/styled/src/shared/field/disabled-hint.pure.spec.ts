import { expect, test } from 'bun:test'
import { Glob } from 'bun'

/* **A disabled control's hint stays readable**, since it often says why the
   control is disabled. A family that fades its whole host fades the hint with
   it: at the muted ink, 2.77 to 1 in light (December 22, 2026). */
test('a family that fades its whole host draws its hint in the full ink', async () => {
  const root = new URL('../../', import.meta.url).pathname
  const faded: string[] = []
  const missing: string[] = []
  for await (const path of new Glob('*/root/*.css').scan(root)) {
    const sheet = await Bun.file(root + path).text()
    const rule = sheet.match(
      /:host\((?::where\(:disabled\)|:disabled)\) \{[^}]*?[\s;]opacity: var\(--helix-opacity-disabled\)[^}]*\}/,
    )
    if (!rule) {
      continue
    }
    faded.push(path)
    if (!rule[0].includes('--_field-hint-color: var(--helix-color-foreground);')) {
      missing.push(path)
    }
  }
  expect(faded.length).toBeGreaterThan(4)
  /* A calendar shows its message and no hint. */
  expect(missing).toEqual(['date-picker/root/date-picker-root.generated.css'])
})
