import { useMemo, useRef } from 'react'
import type { MachineUse } from '../ir.generated'
import {
  type Behavior,
  merged,
  type PartBinding,
  type Props,
  type UseBehavior,
} from '../render/behavior'
import type { Pager } from '../render/scroll'
import type { Family } from '../style/form'
import { useAreaChart } from './area-chart'
import { useAura } from './aura'
import { aroundToolbar } from './axis'
import { useBarChart } from './bar-chart'
import type { Around, Binder } from './binder'
import { useCanvas, useCanvasNode } from './canvas'
import { useCarousel } from './carousel'
import { useChat } from './chat'
import { useChatComposer } from './chat-composer'
import { useChatMessage } from './chat-message'
import { useCodeBlock } from './code-block'
import { useColor } from './color'
import { useColorField } from './color-field'
import { useCombobox } from './combobox'
import { useCommand } from './command'
import { type Copied, useCopy } from './copy'
import { useDataTable } from './data-table'
import { useDatePicker } from './date-picker'
import { standsOpen, useReportOpen } from './disclosed'
import { useDonutChart } from './donut-chart'
import { type Entered, useEntry } from './entry'
import { useFiles } from './files'
import { useFilterInput } from './filter-input'
import { useFilterMenu } from './filter-menu'
import { useGraph } from './graph'
import { useHeatmap } from './heatmap'
import { HOOKS, leaving } from './hosted'
import { useInspector } from './inspector'
import { useJoin } from './join'
import { layering } from './layer'
import { useLegend } from './legend'
import { useLightbox } from './lightbox'
import { useLineChart } from './line-chart'
import { useListbox } from './listbox'
import { useLog } from './log'
import { useLogGroup } from './log-group'
import { useLogLine } from './log-line'
import { useMap } from './map'
import { useMapMarker, useMapPoints, useMapPosition } from './map-places'
import { mixedItem } from './mixed-item'
import { mixingSet } from './mixed-set'
import { heardBy, useNotice, useNoticeStack, useNotices } from './notices'
import { useNotification } from './notification'
import { useNotificationGroup } from './notification-group'
import { useNotifications } from './notifications'
import { useOption, useOptionGroup } from './option'
import { useOrb } from './orb'
import { usePage } from './page'
import { usePagination, usePaginationSize } from './pagination'
import { usePickerField } from './picker-field'
import { fieldKindFor } from './picker-field-kind'
import { pressing } from './pressing'
import { boundTo } from './props'
import { useRange } from './range'
import { useReorderItem } from './reorder-item'
import { useSplit } from './resize'
import { sandboxHook } from './sandbox'
import { useScale } from './scale'
import { useScatterChart } from './scatter-chart'
import { scrollersOf } from './scrolling'
import { useSelect } from './select'
import { setting } from './setting'
import { useSparkline } from './sparkline'
import { useSpatial } from './spatial-kinds'
import { spinShaping, useSpin } from './spin'
import { stacking } from './stack'
import { stackRow } from './stack-row'
import { useStrands } from './strands'
import { useTable } from './table'
import { useTableColumn, useTableRow } from './table-row'
import { useTail } from './tail'
import { useTerminal } from './terminal'
import { useTimePicker } from './time-picker'
import { useTour } from './tour'
import { useTourStop } from './tour-stop'
import { useTree } from './tree'
import { useTreeItem } from './tree-item'
import { settingTurns, turning, turnsAlone } from './turns'
import { type Judged, useValidation } from './validation'
import { useVideo } from './video'
import { useVideoPlaylist, useVideoPlaylistMenu } from './video-playlist'
import { useWindow } from './window'

export { scrollingOf } from './scrolling'

/** No methods beside `validate`, one object for every render so the ref keeps its handle. */
const NO_HANDLE: Readonly<Record<string, unknown>> = {}

/** The machines that hold a set's choice, one of which a set binds. */
const SELECTIONS: ReadonlySet<string> = new Set([
  'marked-set',
  'multiple-selection',
  'single-selection',
])

/**
 * Hosts the verdict on a form control's answer, where its form binds one: an
 * answer is missing while its toggle is not checked, while its field holds no
 * text, while its set has nothing chosen, or while its row of steps has no
 * score, and never for a range moved along a track. A field's text is held
 * to its own constraint as well.
 */
const validating = (
  family: Family,
  uses: readonly MachineUse[],
): ((props: Props, around: Around) => Judged | undefined) => {
  const use = uses.find((each) => each.machine === 'validation')
  if (use === undefined) {
    return () => undefined
  }
  const toggles = boundTo(use, 'checked', 'prop') !== undefined
  const types = boundTo(use, 'value', 'prop') !== undefined
  /* A range moved along a track always holds a value, so its answer is
     never missing. A score picked from a row of steps is missing until one
     is picked, which the scale holds as its choice. */
  const ranges =
    boundTo(use, 'ranged', 'prop') !== undefined && !uses.some((each) => each.machine === 'scale')
  return (props, around) =>
    useValidation(
      family,
      props,
      use,
      around.handle.current,
      types
        ? {
            empty: (around.entered?.value ?? '') === '',
            number: around.spun.current ?? around.entered?.number,
            text: around.entered,
          }
        : {
            empty: ranges
              ? false
              : toggles
                ? around.toggled?.checked !== true
                : (around.chosen.current ?? '') === '',
            /* A color's text that is no color is the verdict's as a number's is. */
            number: around.spun.current,
          },
    )
}

/** What a machine hosted on its own gives the element's drawing, where it is hosted. */
const behaviorOf = (hosted: { readonly behavior: Behavior } | undefined): readonly Behavior[] =>
  hosted === undefined ? [] : [hosted.behavior]

/**
 * The pager each scrolling part hands its binding as it is drawn, kept by
 * the part's name, and the bindings that take them.
 */
const usePagers = (
  scrollers: readonly string[],
): { readonly paged: Behavior; readonly pagers: Map<string, Pager> } => {
  const pagers = useRef(new Map<string, Pager>()).current
  const paged = useMemo(() => {
    const parts: Record<string, PartBinding> = {}
    for (const name of scrollers) {
      const pager = (handed: Pager | null) => {
        if (handed === null) {
          pagers.delete(name)
        } else {
          pagers.set(name, handed)
        }
      }
      parts[name] = { view: { pager } }
    }
    return { marks: [], parts }
  }, [pagers, scrollers])
  return { paged, pagers }
}

/** Draws an item by the grip its form names, as its set moves it. */
const gripping =
  (family: Family): Binder =>
  (_props, around) =>
    useReorderItem(family, around.joined)

/**
 * The hook that hosts the machines `family` binds, which `element` draws
 * with. **The machines are read once, as the element is made**, so each
 * render runs the same hooks in the same order: the item's join, the
 * element's toggle, the set's selection, moves, and keys, a press for each
 * part that takes one, the page it follows, the moves of an item whose form names a grip, the
 * verdict on a form control's answer, and the direction of an element that
 * runs across a toolbar. Last, whether it stands open, which it tells the
 * element around that names a `disclosed` state.
 *
 * A machine with no native binder yet binds nothing.
 */
export const behaviorFor = (family: Family): UseBehavior => {
  const uses = family.machines ?? []
  const select = uses.find((use) => SELECTIONS.has(use.machine))
  const set = uses.find((use) => use.machine === 'toggle-set')
  const mixed = uses.find((use) => use.machine === 'mixed-set')
  const binders: Binder[] = [
    ...(select === undefined ? [] : [setting(family, uses, select)]),
    ...(set === undefined ? [] : [settingTurns(family, set)]),
    ...(mixed === undefined ? [] : [mixingSet(family, uses, mixed)]),
    ...uses.filter((use) => use.machine === 'mixed-item').map((use) => mixedItem(family, use)),
    ...uses.filter((use) => use.machine === 'stack').map((use) => stacking(family, use)),
    ...uses.filter((use) => use.machine === 'stack-row').map((use) => stackRow(family, use)),
    /* A stack of messages before its layer, which opens while it holds one. */
    ...uses
      .filter((use) => use.machine === 'notices')
      .map(
        (use): Binder =>
          (props) =>
            useNotices(family, props, use),
      ),
    /* A tour and its stops before their layers, which open as they stand. */
    ...uses
      .filter((use) => use.machine === 'tour')
      .map(
        (use): Binder =>
          (props, around) =>
            useTour(family, props, use, around.toggled),
      ),
    ...uses
      .filter((use) => use.machine === 'tour-stop')
      .map(
        (use): Binder =>
          (props, around) =>
            useTourStop(family, props, use, around),
      ),
    /* A value moved along a track, which a move touches the verdict on. */
    ...uses
      .filter((use) => use.machine === 'range')
      .map(
        (use): Binder =>
          (props, around) =>
            useRange(family, props, use, around.touch),
      ),
    /* A score picked from a row of steps, which a choice touches the verdict
       on, and which the verdict reads as its answer. */
    ...uses
      .filter((use) => use.machine === 'scale')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, value } = useScale(family, props, use, around.touch)
            around.chosen.current = value
            return behavior
          },
      ),
    /* The files a reader picks, which the verdict reads as its answer, and
       whose methods the element's ref holds. */
    ...uses
      .filter((use) => use.machine === 'files')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, handle, names } = useFiles(family, props, use, around.touch)
            around.chosen.current = names
            around.handle.current = handle
            return behavior
          },
      ),
    /* A window over a long set, whose methods the element's ref holds. */
    ...uses
      .filter((use) => use.machine === 'window')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, handle } = useWindow(family, props, use)
            around.handle.current = handle as unknown as Readonly<Record<string, unknown>>
            return behavior
          },
      ),
    /* A tree, and an item of one, which opens by the toggle hosted before it. */
    ...uses
      .filter((use) => use.machine === 'tree')
      .map(
        (use): Binder =>
          (props) =>
            useTree(family, props, use),
      ),
    ...uses
      .filter((use) => use.machine === 'tree-item')
      .map(
        (use): Binder =>
          (props, around) =>
            useTreeItem(family, props, use, around.toggled),
      ),
    /* A table drawn from an array. */
    ...uses
      .filter((use) => use.machine === 'data-table')
      .map(
        (use): Binder =>
          (props) =>
            useDataTable(family, props, use),
      ),
    /* A table, and a row and a column of one. */
    ...uses
      .filter((use) => use.machine === 'table')
      .map(
        (use): Binder =>
          (props) =>
            useTable(family, props, use),
      ),
    ...uses
      .filter((use) => use.machine === 'table-row')
      .map(
        (use): Binder =>
          (props) =>
            useTableRow(family, props, use),
      ),
    ...uses
      .filter((use) => use.machine === 'table-column')
      .map(
        (use): Binder =>
          (props) =>
            useTableColumn(family, props, use),
      ),
    /* A box that follows its newest content, then the log drawn in it, and a
       line and a step of one, the step opening by the toggle hosted before it. */
    ...uses
      .filter((use) => use.machine === 'tail')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, tail } = useTail(family, props, use)
            around.tail.current = tail
            return behavior
          },
      ),
    ...uses
      .filter((use) => use.machine === 'chat')
      .map(
        (use): Binder =>
          (props, around) =>
            useChat(family, props, use, around.tail.current),
      ),
    ...uses
      .filter((use) => use.machine === 'chat-message')
      .map(
        (use): Binder =>
          (props) =>
            useChatMessage(family, props, use),
      ),
    ...uses
      .filter((use) => use.machine === 'chat-composer')
      .map(
        (use): Binder =>
          (props, around) =>
            useChatComposer(family, props, use, around.entered, around.touch),
      ),
    ...uses
      .filter((use) => use.machine === 'log')
      .map(
        (use): Binder =>
          (props, around) =>
            useLog(family, props, use, around.tail.current),
      ),
    ...uses
      .filter((use) => use.machine === 'log-line')
      .map(
        (use): Binder =>
          (props) =>
            useLogLine(family, props, use),
      ),
    ...uses
      .filter((use) => use.machine === 'log-group')
      .map(
        (use): Binder =>
          (props, around) =>
            useLogGroup(family, props, use, around.toggled),
      ),
    /* A list of options, and an option, a group, and a rule of one. */
    ...uses
      .filter((use) => use.machine === 'listbox')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, handle, value } = useListbox(family, props, use, around.touch)
            around.chosen.current = value
            around.handle.current = handle as unknown as Readonly<Record<string, unknown>>
            return behavior
          },
      ),
    ...uses
      .filter((use) => use.machine === 'select')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, handle, value } = useSelect(
              family,
              props,
              use,
              around.toggled,
              around.touch,
              around.layering,
            )
            around.chosen.current = value
            around.handle.current = handle as unknown as Readonly<Record<string, unknown>>
            return behavior
          },
      ),
    ...uses
      .filter((use) => use.machine === 'combobox')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, value } = useCombobox(
              family,
              props,
              use,
              around.toggled,
              around.touch,
            )
            around.chosen.current = value
            return behavior
          },
      ),
    ...uses
      .filter((use) => use.machine === 'filter-input')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, handle, value } = useFilterInput(
              family,
              props,
              use,
              around.toggled,
              around.touch,
            )
            around.chosen.current = value
            around.handle.current = handle
            return behavior
          },
      ),
    ...uses
      .filter((use) => use.machine === 'filter-menu')
      .map(
        (use): Binder =>
          (props) =>
            useFilterMenu(family, props, use),
      ),
    ...uses
      .filter((use) => use.machine === 'command')
      .map(
        (use): Binder =>
          (props, around) =>
            useCommand(family, props, use, around.toggled),
      ),
    ...uses
      .filter((use) => use.machine === 'option')
      .map(
        (use): Binder =>
          (props) =>
            useOption(family, props, use),
      ),
    ...uses
      .filter((use) => use.machine === 'option-group')
      .map(
        (use): Binder =>
          () =>
            useOptionGroup(use),
      ),
    /* A row of pages, and a page-size control. */
    ...uses
      .filter((use) => use.machine === 'pagination')
      .map(
        (use): Binder =>
          (props) =>
            usePagination(family, props, use),
      ),
    ...uses
      .filter((use) => use.machine === 'pagination-size')
      .map(
        (use): Binder =>
          (props) =>
            usePaginationSize(family, props, use),
      ),
    /* A month calendar. */
    ...uses
      .filter((use) => use.machine === 'date-picker')
      .map(
        (use): Binder =>
          (props) =>
            useDatePicker(family, props, use),
      ),
    /* A chart's key: its entries from the table, and the series its toggles hide. */
    ...uses
      .filter((use) => use.machine === 'legend')
      .map(
        (use): Binder =>
          (props) =>
            useLegend(family, props, use),
      ),
    /* A chart of columns: its columns from its readings, and its reading. */
    ...uses
      .filter((use) => use.machine === 'bar-chart')
      .map(
        (use): Binder =>
          (props) =>
            useBarChart(family, props, use),
      ),
    /* A chart of points: its points from its readings, and its reading. */
    ...uses
      .filter((use) => use.machine === 'scatter-chart')
      .map(
        (use): Binder =>
          (props) =>
            useScatterChart(family, props, use),
      ),
    /* A chart in a box seen in 3D: its box and readings, its view, and its reading. */
    ...uses
      .filter((use) => use.machine === 'spatial-chart')
      .map(
        (use): Binder =>
          (props) =>
            useSpatial(family, props, use),
      ),
    /* A viewer of one item at a time: its items, its zoom, and its chrome. */
    ...uses
      .filter((use) => use.machine === 'lightbox')
      .map(
        (use): Binder =>
          (props, around) =>
            useLightbox(family, props, use, around),
      ),
    /* A playlist that drives a player: its entries, its queue, and the player it points. */
    ...uses
      .filter((use) => use.machine === 'video-playlist')
      .map(
        (use): Binder =>
          (props) =>
            useVideoPlaylist(family, props, use),
      ),
    /* The menu of a playlist's entries, in a player's bar. */
    ...uses
      .filter((use) => use.machine === 'video-playlist-menu')
      .map(
        (use): Binder =>
          (props) =>
            useVideoPlaylistMenu(family, props, use),
      ),
    /* A player of one video: its picture, its bar, its keys, and its menus. */
    ...uses
      .filter((use) => use.machine === 'video')
      .map(
        (use): Binder =>
          (props) =>
            useVideo(family, props, use),
      ),
    /* An aura: its field drawn on the GPU, and its pause control. */
    ...uses
      .filter((use) => use.machine === 'aura')
      .map(
        (use): Binder =>
          (props) =>
            useAura(family, props, use),
      ),
    /* A ribbon of strands: its strands drawn on the GPU. */
    ...uses
      .filter((use) => use.machine === 'strands')
      .map(
        (use): Binder =>
          (props) =>
            useStrands(family, props, use),
      ),
    /* An orb: its dots drawn on the GPU, and its state. */
    ...uses
      .filter((use) => use.machine === 'orb')
      .map(
        (use): Binder =>
          (props) =>
            useOrb(family, props, use),
      ),
    /* A board of cards, read-only, and a card on one: the plane, its lines,
       its zoom, and what a screen reader hears. */
    ...uses
      .filter((use) => use.machine === 'canvas')
      .map((use): Binder => {
        /* A card is hosted by its own machine, the board by the board's. */
        const host = family.name === 'canvas-node' ? useCanvasNode : useCanvas
        return (props) => host(family, props, use)
      }),
    /* A frame around a map, and a marker, a position, or a points layer on
       one: the map drawn through the renderer capability, its controls, and
       each place stood on the view. */
    ...uses
      .filter((use) => use.machine === 'map')
      .map((use): Binder => {
        const host =
          family.name === 'map-marker'
            ? useMapMarker
            : family.name === 'map-position'
              ? useMapPosition
              : family.name === 'map-points'
                ? useMapPoints
                : useMap
        return (props) => host(family, props, use)
      }),
    /* A sandbox, read only on a phone, a source pane, a console, and a status bar. */
    ...uses
      .filter((use) => use.machine === 'sandbox')
      .map((use): Binder => {
        const host = sandboxHook(family)
        return (props) => host(family, props, use)
      }),
    /* A frame around a terminal: its screen from the emulator, its find bar, and its status line. */
    ...uses
      .filter((use) => use.machine === 'terminal')
      .map(
        (use): Binder =>
          (props) =>
            useTerminal(family, props, use),
      ),
    /* A frame around a graph: its picture, its list, its legend, and its zoom. */
    ...uses
      .filter((use) => use.machine === 'graph')
      .map(
        (use): Binder =>
          (props) =>
            useGraph(family, props, use),
      ),
    /* A strip of cells: its cells from its readings, its reading, and its selection. */
    ...uses
      .filter((use) => use.machine === 'heatmap')
      .map(
        (use): Binder =>
          (props) =>
            useHeatmap(family, props, use),
      ),
    /* A chart of stacked bands: its bands from its readings, and its reading. */
    ...uses
      .filter((use) => use.machine === 'area-chart')
      .map(
        (use): Binder =>
          (props) =>
            useAreaChart(family, props, use),
      ),
    /* A chart of lines: its lines from its readings, and its reading. */
    ...uses
      .filter((use) => use.machine === 'line-chart')
      .map(
        (use): Binder =>
          (props) =>
            useLineChart(family, props, use),
      ),
    /* A ring of shares: its ring from its readings, and its reading. */
    ...uses
      .filter((use) => use.machine === 'donut-chart')
      .map(
        (use): Binder =>
          (props) =>
            useDonutChart(family, props, use),
      ),
    /* A sparkline: its drawing from its readings, and its reading. */
    ...uses
      .filter((use) => use.machine === 'sparkline')
      .map(
        (use): Binder =>
          (props) =>
            useSparkline(family, props, use),
      ),
    /* A list of times, or a set of wheels. */
    ...uses
      .filter((use) => use.machine === 'time-picker')
      .map(
        (use): Binder =>
          (props) =>
            useTimePicker(family, props, use),
      ),
    /* A field of dates or times, which the verdict reads as its answer and its faults. */
    ...uses
      .filter((use) => use.machine === 'picker-field')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, spun, value } = usePickerField(
              family,
              props,
              use,
              around,
              fieldKindFor(family),
            )
            around.chosen.current = value
            around.spun.current = spun
            return behavior
          },
      ),
    /* A carousel. */
    ...uses
      .filter((use) => use.machine === 'carousel')
      .map(
        (use): Binder =>
          (props) =>
            useCarousel(family, props, use),
      ),
    /* A block of code. */
    ...uses
      .filter((use) => use.machine === 'code-block')
      .map(
        (use): Binder =>
          (props) =>
            useCodeBlock(family, props, use),
      ),
    /* A feed of notifications, a row, and a group, which folds by the toggle hosted before it. */
    ...uses
      .filter((use) => use.machine === 'notifications')
      .map(
        (use): Binder =>
          (props) =>
            useNotifications(family, props, use),
      ),
    ...uses
      .filter((use) => use.machine === 'notification')
      .map(
        (use): Binder =>
          (props) =>
            useNotification(family, props, use),
      ),
    ...uses
      .filter((use) => use.machine === 'notification-group')
      .map(
        (use): Binder =>
          (props, around) =>
            useNotificationGroup(family, props, use, around.toggled),
      ),
    /* An object inspector's rows, which its field's text narrows. */
    ...uses
      .filter((use) => use.machine === 'inspector')
      .map(
        (use): Binder =>
          (props, around) =>
            useInspector(family, props, use, around.entered),
      ),
    /* The color a reader builds, which the verdict reads as its answer. */
    ...uses
      .filter((use) => use.machine === 'color')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, flawed, value } = useColor(family, props, use, around.touch)
            around.chosen.current = value
            around.spun.current = flawed ? { flaw: { flag: 'badInput' }, locale: '' } : undefined
            return behavior
          },
      ),
    /* What a field that opens a color picker computes from its text. */
    ...uses
      .filter((use) => use.machine === 'color-field')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, flawed } = useColorField(family, props, use, around.entered)
            around.spun.current = flawed ? { flaw: { flag: 'badInput' }, locale: '' } : undefined
            return behavior
          },
      ),
    /* The divider of a split a reader moves between two panes. */
    ...uses
      .filter((use) => use.machine === 'resize')
      .map(
        (use): Binder =>
          (props) =>
            useSplit(family, props, use),
      ),
    /* A number a reader types and steps, which steps the text its entry holds. */
    ...uses
      .filter((use) => use.machine === 'spin')
      .map(
        (use): Binder =>
          (props, around) => {
            const { behavior, spun } = useSpin(family, props, use, around.entered)
            around.spun.current = spun
            return behavior
          },
      ),
    /* The layer before the presses, which read what it gives its anchor. */
    ...uses.filter((use) => use.machine === 'layer').map((use) => layering(family, use)),
    ...uses.filter((use) => use.machine === 'press').map((use) => pressing(family, use)),
    /* A message's place in its stack before its countdown, which waits while it does. */
    ...uses
      .filter((use) => use.machine === 'notice')
      .map(
        (use): Binder =>
          (props, around) =>
            useNotice(family, props, use, around.toggled),
      ),
    /* The machines a hook hosts on its own, each in the order the form binds it. */
    ...uses.flatMap((use): Binder[] => {
      const host = HOOKS[use.machine]
      return host === undefined
        ? []
        : [(props, around) => host(family, props, use, around.bound, around.toggled)]
    }),
    /* The page it follows, which an open folded region keeps it in view over. */
    ...uses
      .filter((use) => use.machine === 'page')
      .map(
        (use): Binder =>
          (props, around) =>
            usePage(family, props, use, around.toggled?.checked === true),
      ),
    ...(family.api?.item?.grip === undefined ? [] : [gripping(family)]),
    ...(leaving(family, uses) ?? []),
  ]
  const scrollers = scrollersOf(family, uses)
  const turns = turning(family, uses)
  const judges = validating(family, uses)
  const axisOf = aroundToolbar(family)
  const entering = uses.find((use) => use.machine === 'entry')
  /* A number a reader types and steps shapes the text its entry holds. */
  const spinning = uses.find((use) => use.machine === 'spin')
  const enterer =
    entering === undefined
      ? (): Entered | undefined => undefined
      : (props: Props, touch: () => void): Entered | undefined =>
          useEntry(
            family,
            props,
            entering,
            touch,
            spinning === undefined ? undefined : spinShaping(family, props, spinning),
          )
  const copying = uses.find((use) => use.machine === 'copy')
  const copier =
    copying === undefined
      ? (): Copied | undefined => undefined
      : (props: Props): Copied | undefined => useCopy(family, props, copying)
  return (_family, passed) => {
    /* A message hears what the stack around it hears of it, after its own handler. */
    const props = heardBy(useNoticeStack(family), passed)
    const joined = useJoin(family, props)
    /* A turn touches the verdict, which is hosted after the toggle. */
    const touched = useRef<() => void>(() => undefined)
    const toggled = turns(props, () => touched.current(), joined)
    const axis = axisOf(props)
    const { paged, pagers } = usePagers(scrollers)
    const chosen = useRef<string | undefined>(undefined)
    const copied = copier(props)
    const entered = enterer(props, () => touched.current())
    const bound: Behavior[] = []
    const touch = () => touched.current()
    const around: Around = {
      anchored: {},
      bound,
      chosen,
      copied,
      entered,
      handle: { current: entered?.methods ?? NO_HANDLE },
      joined,
      layering: {},
      pagers,
      spun: { current: undefined },
      stacked: {},
      tail: { current: undefined },
      toggled,
      touch,
    }
    for (const bind of binders) {
      bound.push(bind(props, around))
    }
    const judged = judges(props, around)
    touched.current = judged?.touch ?? (() => undefined)
    const behavior = merged(
      ...(joined === undefined ? [] : [joined.behavior]),
      paged,
      /* A set says whether its item is chosen, in place of the item's toggle. */
      ...(toggled === undefined || !turnsAlone(joined) ? [] : [toggled.behavior]),
      ...bound,
      ...behaviorOf(copied),
      ...behaviorOf(entered),
      ...behaviorOf(judged),
      axis,
    )
    /* An element that stands open tells the element around it, as a
       navigation is open while a megamenu among its destinations is. */
    useReportOpen(standsOpen(family, behavior, toggled))
    return behavior
  }
}
