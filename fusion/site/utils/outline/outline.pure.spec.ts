import { expect, test } from 'bun:test'
import { outlineOf } from './outline'

test('an underscore inside a word stays, and one around a word goes', () => {
  expect(outlineOf('## What an install adds to `node_modules`\n\n## _Quiet_ words\n')).toEqual([
    { id: 'what-an-install-adds-to-node-modules', label: 'What an install adds to node_modules' },
    { id: 'quiet-words', label: 'Quiet words' },
  ])
})
