import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

/* `core` ships the rule for a mark only into the shadow root of an element that
   names it in `markRules`, so a family that writes `data-mirror` and leaves
   `MIRROR_RULE` out draws its carets the wrong way round on a right-to-left
   page, with nothing failing. This holds every module that writes a mark, or
   starts the controller that writes one, to naming exactly the rules it needs,
   in the order `mark-rules.ts` declares them. A family that takes core's
   `MixinVoice` writes `data-spoken` through it, in its dictation status. A
   class that extends another family's inherits both: what the parent writes,
   and the parent's list where it names none of its own. A module with no class
   that draws a mark passes it on to the modules that import it, whose shadow
   root it is drawn into. */

/** The tier's source, which this file sits one folder inside. */
const SOURCE = join(import.meta.dir, '..')

/** Every module of this tier's source, as a path relative to it. */
const modules = (): string[] =>
  readdirSync(SOURCE, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .filter((entry) => !entry.name.includes('.spec.') && !entry.name.endsWith('.css.ts'))
    .map((entry) => relative(SOURCE, join(entry.parentPath, entry.name)))
    .filter((path) => !path.startsWith('.') && !path.includes('/.examples/'))
    .sort()

/** A module's code, its comments taken out: a comment naming a mark writes none. */
const code = (path: string): string =>
  readFileSync(join(SOURCE, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')

/** Each rule, in declaration order, with what in a module means it is needed. */
const RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ['SCROLLER_RULE', /data-scroller/],
  /* A Graph's window marks its list wherever `drawGraphNotes` draws it. */
  ['VIRTUAL_RULE', /new (?:OptionWindow|Virtualize)Controller\b|\bdrawGraphNotes\(/],
  ['LAYERS_RULE', /data-layers/],
  ['SPOKEN_RULE', /data-spoken|\bMixinVoice\(/],
  ['MIRROR_RULE', /data-mirror/],
  ['SHUT_RULE', /data-shut/],
  ['TOUCHES_RULE', /data-touches/],
  ['DRAGS_RULE', /data-drags|new DragDismissController\b/],
  ['PRESSES_RULE', /data-presses/],
]

/** The rules a module's code calls for, in declaration order. */
const needed = (text: string): string[] =>
  RULES.filter(([, writes]) => writes.test(text)).map(([name]) => name)

/** The rules a module names in `markRules`, as written. */
const named = (text: string): string[] =>
  text
    .match(/static override markRules = \[([^\]]*)\]/)?.[1]
    ?.split(',')
    .map((name) => name.trim())
    .filter(Boolean) ?? []

/** Whether a module overrides `markRules` at all, an empty list included. */
const names = (text: string): boolean => /static override markRules = \[/.test(text)

/** Each module's headless class, and the headless class it extends where it extends one. */
const lineage = (text: string): { name: string | undefined; parent: string | undefined } => {
  const found = /export class (HelixHeadless\w+) extends (HelixHeadless\w+)?/.exec(text)
  return { name: found?.[1], parent: found?.[2] }
}

/** The modules of this tier a module imports values from, as paths relative to the source. */
const imports = (path: string, text: string): string[] =>
  [...text.matchAll(/^import (?!type\b)[^;]*?from '(\.[^']+)\.js'/gm)].map(([, from]) =>
    join(dirname(path), `${from}.ts`),
  )

/** Every module's rules as its class has them, inherited from the class it extends. */
const resolved = (): Array<{ named: string[]; needed: string[]; path: string }> => {
  const read = modules().map((path) => {
    const text = code(path)
    return {
      imports: imports(path, text),
      own: names(text),
      path,
      ...lineage(text),
      named: named(text),
      needed: needed(text),
    }
  })
  const drawn = new Map(
    read.filter((one) => !one.name && one.needed.length > 0).map((one) => [one.path, one.needed]),
  )
  const used = new Set(read.flatMap((one) => one.imports))
  const all = read
    /* One that nothing imports stays, and fails for want of a list. */
    .filter((one) => !(drawn.has(one.path) && used.has(one.path)))
    .map((one) => {
      const needs = new Set([
        ...one.needed,
        ...one.imports.flatMap((from) => drawn.get(from) ?? []),
      ])
      return { ...one, needed: RULES.map(([rule]) => rule).filter((rule) => needs.has(rule)) }
    })
  const byName = new Map(all.flatMap((one) => (one.name ? [[one.name, one] as const] : [])))
  const resolve = (one: (typeof all)[number]): { named: string[]; needed: string[] } => {
    const parent = one.parent ? byName.get(one.parent) : undefined
    if (!parent) {
      return one
    }
    const from = resolve(parent)
    const needs = new Set([...one.needed, ...from.needed])
    return {
      named: one.own ? one.named : from.named,
      needed: RULES.map(([rule]) => rule).filter((rule) => needs.has(rule)),
    }
  }
  return all.map((one) => ({ path: one.path, ...resolve(one) }))
}

describe('the rules for the marks an element writes', () => {
  test('are named by every module that writes a mark, and only those', () => {
    const wrong = resolved().filter((one) => one.named.join() !== one.needed.join())
    expect(wrong).toEqual([])
  })

  test('finds the modules that write each mark', () => {
    const writers = (rule: string): string[] =>
      modules().filter((path) => needed(code(path)).includes(rule))
    expect(writers('SCROLLER_RULE')).toContain('scroll-area/root/scroll-area-root.ts')
    expect(writers('VIRTUAL_RULE')).toContain('virtual-list/root/virtual-list-root.ts')
    expect(writers('SPOKEN_RULE')).toContain('kbd/root/kbd-root.ts')
    expect(writers('SPOKEN_RULE')).toContain('textarea/root/textarea-root.ts')
    expect(writers('MIRROR_RULE')).toContain('icon/root/icon-root.ts')
    expect(writers('SHUT_RULE')).toContain('object-inspector/root/object-inspector-root.ts')
    expect(writers('DRAGS_RULE')).toEqual([
      'drawer/root/drawer-root.ts',
      'slider/root/slider-root.ts',
      'toast/item/toast-item.ts',
    ])
  })
})
