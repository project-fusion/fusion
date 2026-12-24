'use client'

import type {
  HelixBeforeEditEvent,
  HelixResizeEvent,
  HelixSandbox,
  HelixSandboxPreview,
} from '@fusion.dev/helix'
import { useEffect, useRef, useState } from 'react'
import { LeaveEditor } from '@/components/leave-editor/leave-editor'
import { useAddressTier, withAddressTier } from '@/hooks/use-address-tier/use-address-tier'
import { useSandboxEditor } from '@/hooks/use-sandbox-editor/use-sandbox-editor'
import { PREVIEW_RELAY } from '@/preview/preview-relay'
import {
  floatingMaterialOf,
  materialNote,
  PREVIEW_MATERIALS,
  type PreviewMaterial,
} from '@/utils/preview-material/preview-material'
import { useSiteScheme } from '@/utils/site-scheme/site-scheme'
import sheet from './preview.module.css'

/**
 * The cycle order, which is deliberate rather than alphabetical.
 *
 * `hug` to `centered` to `padded` to `fullscreen` is least room to most, so pressing
 * the control repeatedly walks one direction and arrives back where it started.
 * Ordered by what the modes do, so it is not sorted with the rest of this file.
 */
const LAYOUTS: PreviewLayout[] = ['hug', 'centered', 'padded', 'fullscreen']

/**
 * What each mode is called and what it is drawn as.
 *
 * The tooltip names the mode the reader is *in*, not the one the next press
 * would bring, because the control is showing a state rather than promising an
 * action: the icon and the words have to agree about which of the four is
 * currently true.
 */
const LAYOUT_LABEL: Record<PreviewLayout, string> = {
  centered: 'Centered layout',
  fullscreen: 'Fullscreen layout',
  hug: 'Hugged layout',
  padded: 'Padded layout',
}

const LAYOUT_ICON: Record<PreviewLayout, string> = {
  centered: 'corners-in',
  fullscreen: 'corners-out',
  hug: 'arrows-in-line-vertical',
  padded: 'layout',
}

/**
 * What the Material control says it is in, and draws. The same order as the
 * sandbox's menu, solid first, and the tooltip names the one in force, as the
 * layout control's does.
 */
const MATERIAL_LABEL: Record<PreviewMaterial, string> = {
  clear: 'Clear material',
  frosted: 'Frosted material',
  glass: 'Glass material',
  solid: 'Solid material',
}

const MATERIAL_ICON: Record<PreviewMaterial, string> = {
  clear: 'circle',
  frosted: 'cloud',
  glass: 'circle-half',
  solid: 'square',
}

/** The frame's four layout modes, which the example may pick from. */
export type PreviewLayout = 'centered' | 'fullscreen' | 'hug' | 'padded'

interface Props {
  /** The example's stylesheet, or empty where it needs none. */
  css: string
  html: string
  /**
   * What the example asked for with `@layout`, where it asked for anything.
   *
   * `centered` when it did not, because that is what suits most of the
   * library: only the examples the default is wrong for carry an annotation.
   */
  layout?: PreviewLayout
  /**
   * A floor for the pane, from `@min`, where measurement cannot answer.
   *
   * The overlay families and nothing else: they draw a trigger, and what they
   * open is `position: fixed` and excluded from the frame's measurement on
   * purpose, so the pane has to be given room to open into rather than fitted
   * to what it can see.
   */
  min?: number
  /** The tags whose surface floats, which the Material control dresses, from the catalog. */
  floating?: string[]
  /** Where the same example opens for real, with its siblings beside it. */
  sandboxHref: string
}

/**
 * How much room the two panes get, in pixels.
 *
 * The floor keeps a small example on a stage rather than collapsing it onto its
 * own content, and 180 rather than 300 because a floor should catch the ones that
 * would vanish rather than decide for most of them: measured on the carousel
 * page, the frame reported 79 pixels of content into a pane held at 299. The
 * ceiling keeps a long one from pushing the API tables beneath it off the screen;
 * past it the frame scrolls, which is what a frame is for.
 */
const PREVIEW_MIN = 180
const PREVIEW_MAX = 720

/**
 * How much room the source pane gets: its bar and the example's lines, up to
 * 256, past which the editor scrolls.
 *
 * **Fitted to the source, as the preview is fitted to its drawing.** Held at
 * 256 for every example, a source of five lines left about 110 pixels empty
 * under its last line. The bar is 53 at its tallest, on a touch screen; a line
 * is 19.5, the editor's 13px at a leading of 1.5; and 20 is the editor's own
 * padding with a line's room under the last one. The longer of the two files
 * decides, so switching tabs does not resize the pane, and the floor keeps room
 * to type a few lines into an example that has one.
 */
const EDITOR_MAX = 256
const EDITOR_MIN = 128
const EDITOR_BAR = 53
const EDITOR_LINE = 19.5
const EDITOR_PADDING = 20

const lineCount = (text: string): number =>
  text.trim() === '' ? 0 : text.trim().split('\n').length

const editorSize = (html: string, css: string): number =>
  Math.round(
    Math.min(
      EDITOR_MAX,
      Math.max(
        EDITOR_MIN,
        EDITOR_BAR + Math.max(lineCount(html), lineCount(css)) * EDITOR_LINE + EDITOR_PADDING,
      ),
    ),
  )

/** What the preview pane should be, given what the frame says it drew. */
const previewSize = (drawn: number | undefined, min = PREVIEW_MIN): number =>
  Math.min(PREVIEW_MAX, Math.max(min, drawn ?? min))

/**
 * The headline example, running.
 */
export function ComponentPreview({
  css,
  html,
  layout: declared = 'centered',
  floating = [],
  min = PREVIEW_MIN,
  sandboxHref,
}: Props) {
  /* **What the example asked for is the starting point, not the whole answer.**
     `@layout` is authored knowledge about the component and belongs in the
     file; which of the four a reader wants to look at right now is theirs and
     cannot be predicted. The annotation seeds the state and the control moves
     it. */
  const [layout, setLayout] = useState<PreviewLayout>(declared)
  /* Solid until the reader asks, as the sandbox starts: the example as it
     was written. */
  const [material, setMaterial] = useState<PreviewMaterial>('solid')
  /* The tier the address named, carried on to the sandbox. */
  const tier = useAddressTier()
  const openHref = withAddressTier(sandboxHref, tier)
  /* **The editor is a subpath and it is asked for after hydration**, which is
     two decisions rather than one. The subpath because it carries CodeMirror
     and a page showing a sandbox without an editable pane should not pay for
     one; this page has one, so it pays. The effect because a module-scope
     `import '@fusion.dev/helix-sandbox/editor'` registers the definitions during the
     client bundle's evaluation, so the elements upgrade before React hydrates.
     Moving a registration to the other side of hydration is a fix for a timing
     rather than for a cause, and the cause is fixed: `HelixElement` records
     private bookkeeping as an `ElementInternals.states` entry, which is not in
     the DOM at all, so nothing a route reports depends on when its definitions
     land. The effect stays on the first reason alone, this page having one
     sandbox and the editor being worth deferring on its own weight. */
  useSandboxEditor()

  /* The site's mode, sent to the frame. The frame is a document of its own and
     otherwise follows the system, so a reader who chose dark on a light system
     saw a white example on a black page. */
  const scheme = useSiteScheme()

  const preview = useRef<HelixSandboxPreview>(null)
  const sandbox = useRef<HelixSandbox>(null)

  /* What has been typed, per file.
   *
   * The editor is keyed on the file so that switching tabs swaps the language
   * as well as the text, and a keyed element is a *new* element: without this
   * it came back holding the example's original source and whatever had been
   * typed was gone. Keeping the edits out here means the remount restores them
   * instead of discarding them.
   *
   * Keyed by the editor's own `name`, which is what the change event carries,
   * so the two halves cannot disagree about which file was edited. */
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [file, setFile] = useState<'index.html' | 'styles.css'>('index.html')
  /* How tall the frame says its example is, once it has said so. `undefined`
     until the first measurement, so the pane sits at its floor through the
     moment before the frame has drawn anything rather than collapsing and then
     jumping. */
  const [drawn, setDrawn] = useState<number>()
  /* Both files, always. Only 35 of the 272 examples ship a stylesheet, and
     hiding the tab for the rest meant a reader could not add one: the sandbox
     is a place to try things, and the second file is where most of the trying
     happens. An empty `styles.css` is a blank page, which is the correct thing
     to hand someone who wants to write CSS. */
  const files = ['index.html', 'styles.css'] as const

  /* Pushed rather than waited for. The root relays a *change*, and nothing has
     changed yet on first paint: the source pane holds its value and has had no
     reason to announce it. Setting both here is what makes the preview show the
     example rather than an empty frame until someone types. */
  const source = edits.html ?? html
  const styles = edits.css ?? css

  const sourceEdited = (event: HelixBeforeEditEvent) => {
    /* Which pane is the element, not the detail: every pane reports `value`,
       and `composedPath()[0]` is what survives the shadow boundary the event
       crossed to get here. */
    const pane = event.composedPath()[0] as { name?: string }
    const key = pane?.name
    if (key !== 'html' && key !== 'css') {
      return
    }
    const { value } = event.detail
    setEdits((held) => (held[key] === value ? held : { ...held, [key]: value }))
  }

  /* **Only when it has moved, and only by enough to see.** The observer inside
     the frame reports through every step of an upgrade, so a run of measurements
     a pixel apart would set state on each and re-render the page under somebody
     who is typing into it. Eight pixels is under half a line and over the noise. */
  const measured = (event: HelixResizeEvent) => {
    const { size } = event.detail
    setDrawn((held) => (held !== undefined && Math.abs(held - size) < 8 ? held : size))
  }

  useEffect(() => {
    const frame = preview.current
    if (!frame) {
      return
    }
    frame.source = source
    frame.styles = styles
  }, [source, styles])

  const note = materialNote(material, source, floating)
  const editor = editorSize(html, css)
  return (
    <helix-sandbox
      class={sheet.docsPreview}
      data-preview-box=""
      lead="preview"
      onhelix-before-edit={sourceEdited}
      orientation="vertical"
      ref={sandbox}
      split={Math.round((previewSize(drawn, min) / (previewSize(drawn, min) + editor)) * 100)}
      style={{ blockSize: `${previewSize(drawn, min) + editor}px` }}
    >
      {/*
       *  Laid out by the frame, not by this page. The preview renders into a
       *           document with its own layout modes; styling the pane from out here
       *           instead shrank the iframe to its content and clipped the example,
       *           because a centered grid item does not stretch. The frame is the only
       *           thing that can lay out its own body.
       */}
      {/* **Bound here and not on the sandbox around it.** `helix-resize` is
          composed and does reach the root, but React repairs an `on` prop at the
          moment the element itself dispatches, and an event merely passing
          through a host on its way up never calls that host's own
          `dispatchEvent`. Written on `<helix-sandbox>` the prop was recorded and
          never wired, so nothing set the measured height and every page sat at
          the floor looking exactly like the fixed pane it replaced. */}
      <helix-sandbox-preview
        color-mode={scheme}
        floating-material={floatingMaterialOf(material)}
        label="Example preview"
        layout={layout}
        onhelix-resize={measured}
        ref={preview}
        relay={PREVIEW_RELAY}
        slot="preview"
        src="/sandbox/frame.html"
      ></helix-sandbox-preview>

      <div className={sheet.docsPreviewSource} slot="source">
        {/* Dense, because a toolbar is dense by nature and the library's own say
            so themselves. Without it the two controls come out at the full 40px
            control height inside a 49px bar. `data-density` costs the controls no
            API and crosses their shadow boundaries on its own. */}
        <div className={sheet.docsPreviewBar} data-density="sm">
          {files.map((name) => (
            <button
              aria-pressed={file === name}
              className={sheet.docsPreviewTab}
              key={name}
              onClick={() => setFile(name)}
              type="button"
            >
              {name}
            </button>
          ))}
          {/* The actions hold together, so on a narrow page they wrap as one
              group to the end of the bar rather than one button at a time. */}
          <div className={sheet.docsPreviewActions}>
            {/* Copies whichever file is showing, not the example as a whole. The
                tab and the button are one control between them: a reader looking
                at `styles.css` and pressing copy means that stylesheet. Keyed on
                the file so the confirmation cannot survive a tab change and claim
                the new file was the one copied. */}
            <helix-copy-button
              key={file}
              label={`Copy ${file}`}
              value={file === 'styles.css' ? styles : source}
            ></helix-copy-button>
            {/*
             *  Cycles the four frame layouts, showing the one it is in.
             * *A cycle rather than a menu**, because four is few enough that
             *               pressing through them is faster than opening anything, and the
             *               control stays one icon wide in a bar that already holds two. The
             *               order runs least framing to most, so repeated presses walk one way
             *               and come back round.
             */}
            <helix-tooltip content={LAYOUT_LABEL[layout]}>
              <button
                aria-label={LAYOUT_LABEL[layout]}
                className={sheet.docsPreviewOpen}
                onClick={() =>
                  setLayout(
                    LAYOUTS[(LAYOUTS.indexOf(layout) + 1) % LAYOUTS.length] as PreviewLayout,
                  )
                }
                type="button"
              >
                <helix-icon name={LAYOUT_ICON[layout]}></helix-icon>
              </button>
            </helix-tooltip>
            {/* Cycles the four materials, showing the one in force, for the
                layout control's reasons. */}
            <helix-tooltip content={MATERIAL_LABEL[material]}>
              <button
                aria-label={MATERIAL_LABEL[material]}
                className={sheet.docsPreviewOpen}
                onClick={() => {
                  const values = PREVIEW_MATERIALS.map((option) => option.value)
                  setMaterial(
                    values[(values.indexOf(material) + 1) % values.length] as PreviewMaterial,
                  )
                }}
                type="button"
              >
                <helix-icon name={MATERIAL_ICON[material]}></helix-icon>
              </button>
            </helix-tooltip>
            {/* The way out to the real thing. An anchor rather than a button,
                because it goes somewhere: middle click and open-in-new-tab are
                free, and a button would have had to reimplement both badly. */}
            {/* No `data-button`: that helper draws a button's fill and border, and
                beside a copy button that is transparent at rest the pair read as
                two different kinds of control. This is an icon button's box, and
                the tooltip is what the copy button already has. */}
            <helix-tooltip content="Open in the sandbox">
              <a
                aria-label="Open in the sandbox"
                className={sheet.docsPreviewOpen}
                href={material === 'solid' ? openHref : `${openHref}&m=${material}`}
              >
                <helix-icon name="arrow-square-out"></helix-icon>
              </a>
            </helix-tooltip>
          </div>
        </div>
        {/* One pane, re-keyed per file. Two panes both named `source` would be
            two elements answering to one slot, and the assignment goes to the
            first: the second file would never be shown. */}
        {/* CodeMirror, and still editable. A reference page is a place to look,
            but the cheapest way to understand a component is to change one line
            of it and watch the preview move. Editing here is not saved and is
            not meant to be: `View in Sandbox` is where an example is kept. */}
        {/* What the Material control applies that the code does not show. */}
        {note ? <p className={sheet.docsPreviewNote}>{note}</p> : null}
        <helix-sandbox-editor
          key={file}
          language={file === 'styles.css' ? 'css' : 'html'}
          name={file === 'styles.css' ? 'css' : 'html'}
          value={file === 'styles.css' ? styles : source}
        ></helix-sandbox-editor>
        <LeaveEditor />
      </div>
    </helix-sandbox>
  )
}
