/**
 * **A trial, which nothing ships and no package exports**: writes a family's
 * headless Lit element from its intermediate form, to say what a web output for
 * the compiler would save and cost.
 *
 *   bun helix/neutral/scripts/web-element/emit.ts [toggle/root] [--machine]
 *
 * It knows what Toggle's form holds, and stops with a sentence at anything
 * else. By default the element calls what core has already for the behavior a
 * machine names. With `--machine` it runs core's compiled toggle machine.
 *
 * What a platform reads from the form is asked in `facts`, and what only Lit
 * needs is in `write`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const HERE = import.meta.dir
const IR = join(HERE, '../../build/ir')
export const OUT = join(HERE, '../../build/web-elements')

type Bound = { readonly bind: string }

interface Node {
  readonly attributes?: Readonly<Record<string, unknown>>
  readonly children?: readonly Node[]
  readonly kind: string
  readonly name: string
}

interface Prop {
  readonly default?: boolean | string
  readonly name: string
  readonly type: string | readonly string[]
}

interface Form {
  readonly api: {
    readonly events: readonly {
      readonly cancelable: boolean
      readonly detail: readonly string[]
      readonly name: string
    }[]
    readonly item?: { readonly of: string }
    readonly props: readonly Prop[]
    readonly states: readonly string[]
    readonly toggle?: { readonly before: string; readonly checked: string }
  }
  readonly machines: readonly { readonly machine: string }[]
  readonly tag: string
  readonly tree: readonly Node[]
}

const read = (path: string): Form => JSON.parse(readFileSync(join(IR, `${path}.json`), 'utf8'))

const refuse = (what: string): never => {
  throw new Error(`the trial has no web output for ${what}`)
}

const camel = (name: string): string =>
  name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
const pascal = (name: string): string => {
  const said = camel(name)
  return said.charAt(0).toUpperCase() + said.slice(1)
}

/** The role an item has in a set of each role, by the ARIA patterns. */
const ITEM_ROLE: Readonly<Record<string, string>> = { radiogroup: 'radio', toolbar: 'button' }

const all = (nodes: readonly Node[]): Node[] =>
  nodes.flatMap((node) => [node, ...all(node.children ?? [])])

/** What any platform needs of the element, read from its form and its set's. */
export const facts = (path: string) => {
  const form = read(path)
  const of = form.api.item?.of
  const set = of === undefined ? undefined : read(`${path.split('/')[0]}/group`)
  const picked = all(set?.tree ?? []).find((node) => node.attributes?.role !== undefined)
    ?.attributes?.role as
    | { readonly otherwise: string; readonly values: Readonly<Record<string, string>> }
    | undefined
  const chosen = ITEM_ROLE[picked?.otherwise ?? ''] ?? refuse('an item of a set with no role')
  const pressed = Object.values(picked?.values ?? {}).some((role) => ITEM_ROLE[role] === 'button')
  const known = new Set(['press', 'toggle'])
  const other = form.machines.find(({ machine }) => !known.has(machine))
  if (other) {
    refuse(`the ${other.machine} machine`)
  }
  const press = all(form.tree).find((node) => node.kind === 'pressable')
  return {
    chosen,
    form,
    press: press ?? refuse('an element with no pressable'),
    pressed,
    toggle: form.api.toggle ?? refuse('an item that does not toggle'),
  }
}

/** What `MixinSelectableItem` declares. */
const MIXED = new Set(['disabled', 'selected', 'value'])
/** The states core's base classes keep. */
const KEPT = new Set(['selected', 'settled'])

const slot = (node: Node): string =>
  node.name === 'default' ? '<slot></slot>' : `<slot name="${node.name}"></slot>`

const markup = (node: Node, open: (node: Node) => string): string => {
  const inside = (node.children ?? []).map((child) => markup(child, open)).join('')
  switch (node.kind) {
    case 'region':
      return slot(node)
    case 'box':
      return `<span part="${node.name}">${inside}</span>`
    case 'pressable':
      return `<button${open(node)}\n    >${inside}</button>`
    default:
      return refuse(`a ${node.kind} node`)
  }
}

const bound = (value: unknown): string => {
  const name = (value as Bound | undefined)?.bind
  return name === undefined ? refuse('an attribute that is not bound') : `this.${camel(name)}`
}

/** The element's module, for Lit. */
export const write = (path: string, machine: boolean): string => {
  const { chosen, form, press, pressed, toggle } = facts(path)
  const { api } = form
  const extra = api.props.filter(({ name }) => !MIXED.has(name))
  if (extra.length > 0) {
    refuse(`the ${extra[0]?.name} prop of an item`)
  }
  const states = api.states.filter((state) => !KEPT.has(state))
  const unknown = states.find((state) => state !== 'pressed' && state !== 'icon-only')
  if (unknown) {
    refuse(`the ${unknown} state`)
  }
  const request = `Helix${pascal(toggle.before)}Event`
  const tag = form.tag.replace(/^helix-/, 'helix-headless-')
  const name = pascal(tag)
  const { checked } = toggle
  const open = (node: Node): string => `
      part="${node.name}"
      type="button"
      role=\${radio ? '${chosen}' : nothing}
      aria-checked=\${radio ? String(this.${checked}) : nothing}
      aria-pressed=\${radio || pressed === undefined ? nothing : String(pressed)}
      ?disabled=\${${bound(node.attributes?.disabled)}}
      tabindex=\${alone || (this.focusable ?? this.${checked}) || !this.childrenKnown ? '0' : '-1'}
      @click=\${() => this.select()}`

  const ask = `const request = new ${request}({ checked: next })
    this.dispatchEvent(request)`
  const turn = machine
    ? `  private readonly turned = run<machine.ToggleContext, undefined, ToggleEffect>(
    machine,
    { checked: false, disabled: false, mixed: false, readOnly: false },
    {
      notifies: ['announce'],
      perform: {
        announce: ({ checked }) => {
          this.${checked} = checked
          this.dispatchEvent(new Event('change', { bubbles: true }))
          this.stood = true
        },
        report: () => {},
      },
    },
    {
      ask: (_, { checked: next }) => {
        ${ask.replace(/\n/g, '\n    ')}
        return !request.defaultPrevented
      },
    },
  )

  private stood = false

  override select(): boolean {
    if (!this.alone) {
      return super.select()
    }
    this.stood = false
    this.turned.reseat({
      checked: this.${checked},
      disabled: this.disabled,
      mixed: false,
      readOnly: false,
    })
    this.turned.send(machine.EVENT_PRESS, undefined)
    return this.stood
  }
`
    : `  override select(): boolean {
    if (!this.alone) {
      return super.select()
    }
    if (this.disabled) {
      return false
    }
    const next = !this.${checked}
    ${ask}
    if (request.defaultPrevented) {
      return false
    }
    this.${checked} = next
    this.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }
`
  return `/* Written by helix/neutral/scripts/web-element/emit.ts from the intermediate
   form of ${form.tag}. A trial: nothing ships it. */
import {
  AriaForwardController,
  customElement,
  ${request},
  HelixElement,
  HostClickController,
  internalsOf,
  ListedController,
  MixinSelectableItem,
} from '@fusion.dev/helix-core'
${machine ? "import * as machine from '@fusion.dev/helix-core/machines/toggle/toggle.generated'\nimport type { ToggleEffect } from '@fusion.dev/helix-core/machines/toggle/host'\nimport { run } from '@fusion.dev/helix-core/machines/runner'\n" : ''}import { html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property } from 'lit/decorators.js'

@customElement('${tag}')
export class ${name} extends MixinSelectableItem(HelixElement) {
  protected readonly listed = new ListedController(
    this,
    'press',
    () => internalsOf(this)?.ariaKeyShortcuts,
  )

  protected readonly aria = new AriaForwardController(this, {
    label: true,
    own: ['aria-pressed'],
    target: () => this.partNamed('${press.name}'),
    unnamed: '${form.tag.replace('helix-', '')}',
  })

  protected readonly clicks = new HostClickController(this, () => this.partNamed('${press.name}'))

  get defaultSelected(): boolean {
    return this.hasAttribute('${checked}')
  }

  set defaultSelected(next: boolean) {
    this.toggleAttribute('${checked}', next)
  }

  @property({ attribute: false })
  focusable?: boolean
${pressed ? '\n  @property({ attribute: false })\n  pressed?: boolean | undefined\n' : ''}
  private get alone(): boolean {
    return this.focusable === undefined && this.childrenKnown
  }

${turn}
  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed)
    this.toggleState('pressed', this.alone ? this.${checked} : this.pressed === true)
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed)
    this.finishHydration()
    this.renderRoot.addEventListener('slotchange', this.markIconOnly)
    this.markIconOnly()
  }

  private readonly markIconOnly = (): void => {
    let icons = 0
    let other = false
    for (const node of this.childNodes) {
      if (!(node instanceof Element)) {
        other ||= node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== ''
      } else if (node.slot !== 'end' && /(-icon|^svg)$/.test(node.localName)) {
        icons++
      } else {
        other = true
      }
    }
    this.toggleState('icon-only', icons > 0 && !other)
  }

  override click(): void {
    if (!this.clicks.click()) {
      super.click()
    }
  }

  protected override render(): TemplateResult {
    const alone = this.alone
    const radio = !alone && this.pressed === undefined
    const pressed = alone ? this.${checked} : this.pressed
    return html\`${form.tree.map((node) => markup(node, open)).join('')}\`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    '${tag}': ${name}
  }
}
`
}

if (import.meta.main) {
  const [path = 'toggle/root'] = process.argv.slice(2).filter((one) => !one.startsWith('--'))
  const machine = process.argv.includes('--machine')
  mkdirSync(OUT, { recursive: true })
  const file = join(OUT, `${path.replace('/', '-')}${machine ? '.machine' : ''}.ts`)
  writeFileSync(file, write(path, machine))
  console.log(file)
}
