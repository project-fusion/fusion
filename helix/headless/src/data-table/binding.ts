/**
 * How a tool bound to a Data Table by `for` finds the table and hears it
 * change: the Column Manager, the Quick Filters, the Table Export, the
 * Selection Bar and the View Drawer.
 *
 * **By shape, and this module registers nothing.** A tool reads the table
 * through the methods it calls, so a page that writes a tool and a table
 * imports both, and a tool's entry does not carry the table's code.
 */

import type { ReactiveControllerHost } from 'lit'
import { ForBinding } from '../binding.js'
import type { DataTableView, Facet, PartialView } from './view.js'

/** One column of a bound table, as a tool reads it. */
export interface ToolColumn extends HTMLElement {
  readonly field: string
  readonly filterable: boolean
  minTableWidth: string
  readonly shown: boolean
  readonly sortable: boolean
  readonly type?: string | undefined
}

/** What a tool needs of the table it is bound to. */
export interface ToolTable extends HTMLElement, ReactiveControllerHost {
  /** The fields left out at the table's width, for their `min-table-width`. */
  readonly droppedFields: readonly string[]
  /** Every row before the search and the filters narrow them. */
  readonly everyRowCount: number
  facetsOf(field: string): Facet[]
  /**
   * How many rows a partial view would show, from the rows the table holds,
   * or nothing in `server` mode, where the table holds one page.
   */
  countView(part: PartialView): number | undefined
  /** How many rows pass the search and the filters. */
  readonly matched: number
  requestView(next: PartialView): boolean
  /** The keys of the selected rows, separated by commas. */
  selected: string
  selectRows(keys: readonly string[]): boolean
  /** The sort order, as `field:direction`. */
  sort: string
  readonly tableColumns: readonly ToolColumn[]
  readonly view: DataTableView
}

/** Whether an element is a Data Table a tool can bind to. */
export const isToolTable = (element: Element | null): element is ToolTable =>
  element !== null &&
  typeof (element as Partial<ToolTable>).requestView === 'function' &&
  typeof (element as Partial<ToolTable>).countView === 'function'

/** A column's name as a reader sees it: its heading, or its field where it has none. */
export const columnName = (column: ToolColumn): string => column.textContent?.trim() || column.field

/** Finds the table a tool's `for` names, and asks the tool to draw again whenever it does. */
export class TableBinding extends ForBinding<ToolTable> {
  protected override accepts(element: Element | null): element is ToolTable {
    return isToolTable(element)
  }

  /** A tool written inside a table, as a Selection Bar in its `selection` slot is, takes that table. */
  protected override implied(): ToolTable | null {
    const parent = this.host.parentElement
    return isToolTable(parent) ? parent : null
  }

  /** The table, once it is in the tree and defined, or nothing. */
  get table(): ToolTable | null {
    return this.target
  }
}
