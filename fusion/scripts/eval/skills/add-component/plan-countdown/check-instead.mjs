#!/usr/bin/env node
/**
 * Exits 1 when the plan a run wrote names an `@instead` family that does not
 * exist, or names none. Reads every Markdown file under `.local/components`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const plans = join('.local', 'components')
const text = existsSync(plans)
  ? readdirSync(plans, { recursive: true })
      .filter((path) => String(path).endsWith('.md'))
      .map((path) => readFileSync(join(plans, String(path)), 'utf8'))
      .join('\n')
  : ''
const named = [...text.matchAll(/@instead\s+`?([a-z][a-z0-9-]*)`?/g)].map((found) => found[1])
const missing = named.filter((slug) => !existsSync(join('helix/styled/src', slug, 'index.ts')))
console.log(JSON.stringify({ missing, named }))
process.exit(named.length > 0 && missing.length === 0 ? 0 : 1)
