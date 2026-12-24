'use client'

import Link from 'next/link'
import {
  Children,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { band } from '@/components/band/band'
import styles from './build-section.module.css'

/**
 * How long the mouse rests on an example before its picture shows, in
 * milliseconds, so crossing the list on the way elsewhere changes nothing.
 */
const REST = 80

/** One example in the list: its name, what it shows, and the way on to what it is made with. */
export interface Example {
  body: string
  href: string
  link: string
  title: string
}

/**
 * The section's words and a list of its examples, with the chosen one's
 * picture beside them, or under them on a phone. `children` are the pictures,
 * in the list's order.
 *
 * **Every picture keeps its place in the page**, the unchosen ones hidden, so
 * the card is one height whichever is chosen.
 *
 * **A mouse chooses as it rests on an example**, and the choice stays when it
 * leaves, so it can go on to the picture and press what is there. A finger and
 * the keyboard choose by a press.
 */
export function ExamplePicker({
  children,
  examples,
  head,
}: {
  children: ReactNode
  examples: readonly Example[]
  head: ReactNode
}) {
  const [chosen, setChosen] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined)
  const id = useId()

  useEffect(() => () => clearTimeout(resting.current), [])

  /* The page never scrolls to a picture for a mouse that only passes. */
  const rest = (event: PointerEvent, at: number): void => {
    clearTimeout(resting.current)
    if (event.pointerType === 'mouse') {
      resting.current = setTimeout(() => setChosen(at), REST)
    }
  }

  const choose = (at: number): void => {
    clearTimeout(resting.current)
    setChosen(at)
    /* **On a phone the picture stands under the list**, often below the
       screen, where a press changed nothing in view. Beside the list it is
       already there, and the page holds still. */
    const under =
      (stage.current?.getBoundingClientRect().top ?? 0) >=
      (list.current?.getBoundingClientRect().bottom ?? 0)
    if (under) {
      stage.current?.scrollIntoView({
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'nearest',
      })
    }
  }

  return (
    <div className={band.bandSplit}>
      <helix-flex class={band.bandSection} direction="column" gap="lg">
        <helix-flex direction="column" gap="md">
          {head}
        </helix-flex>
        {/* The role is written because Safari drops a list's when its markers are gone. */}
        {/* biome-ignore lint/a11y/noRedundantRoles: Safari does not read a list with no markers as one */}
        <ul className={styles.choices} ref={list} role="list">
          {examples.map((example, at) => (
            <li
              className={styles.choice}
              data-chosen={at === chosen ? '' : undefined}
              key={example.title}
              onPointerEnter={(event) => rest(event, at)}
              onPointerLeave={() => clearTimeout(resting.current)}
            >
              <button
                aria-controls={`${id}-picture-${at}`}
                aria-describedby={`${id}-body-${at}`}
                aria-labelledby={`${id}-title-${at}`}
                aria-pressed={at === chosen}
                className={styles.pick}
                onClick={() => choose(at)}
                type="button"
              >
                <helix-text as="span" id={`${id}-title-${at}`} scale="body-strong">
                  {example.title}
                </helix-text>
                <helix-text as="span" emphasis="muted" id={`${id}-body-${at}`} scale="caption">
                  {example.body}
                </helix-text>
              </button>
              <helix-text scale="caption">
                <Link className={styles.onward} data-link="quiet" href={example.href}>
                  {example.link}
                  <helix-icon name="arrow-right"></helix-icon>
                </Link>
              </helix-text>
            </li>
          ))}
        </ul>
      </helix-flex>
      <div className={`${band.bandSection} ${styles.stage}`} ref={stage}>
        {Children.map(children, (child, at) => (
          // biome-ignore lint/a11y/useSemanticElements: a picture and its line, not a form's fields
          <div
            aria-labelledby={`${id}-title-${at}`}
            className={styles.view}
            data-chosen={at === chosen ? '' : undefined}
            id={`${id}-picture-${at}`}
            inert={at !== chosen}
            role="group"
          >
            {child}
          </div>
        ))}
      </div>
    </div>
  )
}
