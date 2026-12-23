/**
 * Flattens a stylesheet into the declarations it makes, each keyed by where it
 * applies, so two sheets written in different shapes compare by what they say.
 */

import { generate, parse, toPlainObject } from 'css-tree'

/** A plain node of the tree `toPlainObject` returns, as far as this reads one. */
interface Node {
  readonly block?: Node | null
  readonly children?: readonly Node[] | null
  readonly important?: boolean | string
  readonly name?: string
  readonly prelude?: Node | null
  readonly property?: string
  readonly type: string
  readonly value?: Node | string
}

/**
 * A declaration and where it applies: the at-rules around it, outermost
 * first, and one selector of its rule. `@keyframes` steps are selectors here.
 */
export interface Declared {
  readonly context: string
  readonly property: string
  readonly selector: string
  readonly value: string
}

/** Where the parenthesis opened at `open` closes. */
const closing = (text: string, open: number): number => {
  let depth = 0
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === '(') {
      depth += 1
    } else if (text[at] === ')') {
      depth -= 1
      if (depth === 0) {
        return at
      }
    }
  }
  return text.length - 1
}

/**
 * A `calc()` inside a math function is a pair of parentheses, and one that is
 * a whole argument of `min()`, `max()` or `clamp()` is not even that.
 */
const plainMath = (text: string): string => {
  let out = text
  let from = 0
  for (;;) {
    const match = /\b(calc|clamp|max|min)\(/.exec(out.slice(from))
    if (!match) {
      return out
    }
    const open = from + match.index + match[0].length - 1
    const close = closing(out, open)
    let body = out.slice(open + 1, close).replace(/\bcalc\(/g, '(')
    if (match[1] !== 'calc') {
      body = splitTop(body)
        .map((one) =>
          one.startsWith('(') && closing(one, 0) === one.length - 1 ? one.slice(1, -1) : one,
        )
        .join(',')
    }
    out = `${out.slice(0, open + 1)}${body}${out.slice(close)}`
    from = open + 1
  }
}

/** Whitespace, case and the forms of one value that mean the same. */
const tidy = (text: string): string => plainMath(tidyText(text))

const tidyText = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/\s*([(),>+~])\s*/g, '$1')
    .replace(/#[0-9a-f]{3,8}\b/gi, (hex) => hex.toLowerCase())
    .replace(/(^|[^\w.-])0\.(\d)/g, '$1.$2')
    .replace(/'/g, '"')
    .trim()

/**
 * One selector of a list, written one way: attribute values quoted, a
 * `:where()` around one simple selector unwrapped, and a leading `:host `
 * dropped, since inside a shadow root `:host [part]` and `[part]` match the
 * same elements. The compiler writes both forms to hold specificity, which
 * this compares apart from what a rule matches.
 */
const tidySelector = (selector: string): string => {
  let out = selector
    .replace(/\s+/g, ' ')
    .replace(/\s*([>+]|~(?!=))\s*/g, ' $1 ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/'/g, '"')
    .trim()
    .replace(/\[([\w-]+)=([\w-]+)\]/g, '[$1="$2"]')
  let before = ''
  while (before !== out) {
    before = out
    out = out.replace(/:where\(([^(),]*(?:\([^()]*\))?[^(),]*)\)/g, '$1')
  }
  return out.replace(/^:host (?=\S)/, '')
}

/** Splits text at its top-level commas, outside brackets and parentheses. */
const splitTop = (list: string): string[] => {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let at = 0; at < list.length; at += 1) {
    const char = list[at]
    if (char === '(' || char === '[') {
      depth += 1
    } else if (char === ')' || char === ']') {
      depth -= 1
    } else if (char === ',' && depth === 0) {
      parts.push(list.slice(start, at))
      start = at + 1
    }
  }
  parts.push(list.slice(start))
  return parts.map((part) => part.trim())
}

/**
 * One selector per alternative of each `:is()` and `:where()` in it, which
 * match the same elements as the list written out.
 */
const expand = (selector: string): string[] => {
  const match = /:(is|where)\(/.exec(selector)
  if (!match) {
    return [selector]
  }
  const open = match.index + match[0].length - 1
  const close = closing(selector, open)
  const before = selector.slice(0, match.index)
  const after = selector.slice(close + 1)
  return splitTop(selector.slice(open + 1, close)).flatMap((one) =>
    expand(`${before}${one}${after}`),
  )
}

/** `:not(a, b)` as `:not(a):not(b)`, which match the same elements. */
const splitNots = (selector: string): string => {
  let out = selector
  let from = 0
  for (;;) {
    const found = out.indexOf(':not(', from)
    if (found === -1) {
      return out
    }
    const close = closing(out, found + 4)
    const each = splitTop(out.slice(found + 5, close)).map((one) => `:not(${one})`)
    out = `${out.slice(0, found)}${each.join('')}${out.slice(close + 1)}`
    from = found + 5
  }
}

/**
 * What a named slot is given, as the elements that name it: both match the
 * same ones, and the compiler writes the slot's own form.
 */
const slottedByName = (selector: string): string =>
  selector.replace(
    /(^|[\s>+~])slot\[name="([^"]+)"\]::slotted\(\*?/g,
    (_, before, name) => `${before}::slotted([slot="${name}"]`,
  )

/** Where the simple selector starting at `at` ends. */
const simpleEnd = (selector: string, at: number): number => {
  if (selector[at] === '[') {
    return selector.indexOf(']', at) + 1
  }
  let end = at + 1
  if (selector.startsWith('::', at)) {
    end = at + 2
    while (end < selector.length && /[\w-]/.test(selector[end] as string)) {
      end += 1
    }
  } else {
    while (end < selector.length && !/[\s>+~[.#:(]/.test(selector[end] as string)) {
      end += 1
    }
  }
  return selector[end] === '(' ? closing(selector, end) + 1 : end
}

/** A compound's simple selectors: its element first, its pseudo-elements last, the rest sorted. */
const sortCompound = (compound: string[]): string => {
  const [head, ...rest] = compound
  const element = head && /^[\w*-]/.test(head) ? [head] : []
  const simple = element.length > 0 ? rest : compound
  const pseudo = simple.filter((one) => one.startsWith('::'))
  const others = simple.filter((one) => !one.startsWith('::')).sort()
  return [...element, ...others, ...pseudo].join('')
}

/**
 * The simple selectors of each compound in a sorted order, and of each
 * `:host()` argument, so `[a]:not([b])` and `:not([b])[a]` read the same.
 */
const sortCompounds = (selector: string): string => {
  const out: string[] = []
  let compound: string[] = []
  let at = 0
  while (at < selector.length) {
    const char = selector[at] as string
    if (/[\s>+~]/.test(char)) {
      if (compound.length > 0) {
        out.push(sortCompound(compound))
        compound = []
      }
      if (char !== ' ') {
        out.push(char)
      }
      at += 1
      continue
    }
    const end = simpleEnd(selector, at)
    const token = selector.slice(at, end)
    const inner = /^(:host|::slotted)\((.*)\)$/.exec(token)
    compound.push(inner ? `${inner[1]}(${sortCompounds(inner[2] as string)})` : token)
    at = end
  }
  if (compound.length > 0) {
    out.push(sortCompound(compound))
  }
  return out.join(' ')
}

/** Splits a selector list at its top-level commas, each one written one way. */
const splitList = (list: string): string[] =>
  splitTop(list)
    .map(tidySelector)
    .flatMap(expand)
    .map((one) => sortCompounds(slottedByName(splitNots(one.replace(/^:host (?=\S)/, '')))))

/** A nested rule's selectors inside its parent's, `&` standing for the parent. */
const nest = (outer: string[], inner: string[]): string[] =>
  outer.length === 0
    ? inner
    : outer.flatMap((parent) =>
        inner.map((one) => (one.includes('&') ? one.replace(/&/g, parent) : `${parent} ${one}`)),
      )

/** Where a walk through the tree is: the at-rules around it, and the selectors. */
interface Place {
  readonly context: string[]
  readonly selectors: string[]
}

/** The place inside an at-rule or a rule, or `undefined` for any other node. */
const inside = (node: Node, place: Place): Place | undefined => {
  if (node.type === 'Atrule') {
    const prelude = node.prelude ? tidy(generate(node.prelude as object)) : ''
    return { ...place, context: [...place.context, `@${node.name} ${prelude}`.trim()] }
  }
  if (node.type === 'Rule') {
    const list = node.prelude ? splitList(generate(node.prelude as object)) : []
    return { ...place, selectors: nest(place.selectors, list) }
  }
  return undefined
}

/**
 * Every declaration a stylesheet makes. Comments go; a later declaration of
 * the same property in the same place wins, as the cascade has it.
 */
export const flatten = (css: string): Map<string, Declared> => {
  const tree = toPlainObject(parse(css, { parseCustomProperty: false })) as Node
  const out = new Map<string, Declared>()
  const declare = (node: Node, place: Place): void => {
    const raw = typeof node.value === 'string' ? node.value : generate(node.value as object)
    const value = tidy(raw) + (node.important ? ' !important' : '')
    for (const selector of place.selectors.length > 0 ? place.selectors : ['']) {
      const one = {
        context: place.context.join(' '),
        property: node.property ?? '',
        selector,
        value,
      }
      out.set(keyOf(one), one)
    }
  }
  const visit = (node: Node, place: Place): void => {
    if (node.type === 'Declaration' && node.property) {
      declare(node, place)
      return
    }
    const next = inside(node, place) ?? place
    for (const child of (next === place ? node.children : node.block?.children) ?? []) {
      visit(child, next)
    }
  }
  visit(tree, { context: [], selectors: [] })
  return out
}

/** Where a declaration applies and what it sets, as one line. */
export const keyOf = (one: Pick<Declared, 'context' | 'property' | 'selector'>): string =>
  `${one.context ? `${one.context} ` : ''}${one.selector} { ${one.property} }`

/** How two sheets differ, each entry keyed by `keyOf`. */
export interface Difference {
  /** Set by the hand-written sheet and not by the generated one. */
  readonly missing: Declared[]
  /** Set by both, to different values: the hand-written value first. */
  readonly changed: Array<readonly [Declared, Declared]>
  /** Set by the generated sheet and not by the hand-written one. */
  readonly extra: Declared[]
}

/** Compares a hand-written sheet with the one generated in its place. */
export const compareSheets = (written: string, generated: string): Difference => {
  const want = flatten(written)
  const got = flatten(generated)
  const missing: Declared[] = []
  const changed: Array<readonly [Declared, Declared]> = []
  for (const [key, one] of want) {
    const other = got.get(key)
    if (!other) {
      missing.push(one)
    } else if (other.value !== one.value) {
      changed.push([one, other])
    }
  }
  const extra = [...got].filter(([key]) => !want.has(key)).map(([, one]) => one)
  return { changed, extra, missing }
}
