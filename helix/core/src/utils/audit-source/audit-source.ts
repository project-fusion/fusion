import { reportRuntime } from '../report-runtime/report-runtime.js'

/** The hosts already read, so each is reported at most once in its life. */
const audited = new WeakSet<HTMLElement>()

/** The hosts already reported for the shape of their `data`. */
const misshapen = new WeakSet<HTMLElement>()

/** The hosts already reported for the times of their readings. */
const untimed = new WeakSet<HTMLElement>()

/**
 * Reports a chart, a legend or a sparkline whose `for` names no table once the
 * page has loaded, the one mistake that leaves it drawing nothing and saying
 * nothing.
 *
 * **Read a task after `load`**, so a table later in the markup, or one a
 * script writes as the page starts, counts. A table a framework renders later
 * than that is reported, and the chart still draws it when it arrives.
 *
 * **In a development build only**, as `missing-name` is: every chart would pay
 * for a sentence meant for the person writing the page. Core imports it as
 * `#audit-source`, which `package.json` resolves here under the `development`
 * condition and to `audit-source-off.ts`, which does nothing, everywhere else.
 *
 * `table` answers what `for` resolves to now: the table, or null.
 */
export const auditSource = (
  host: HTMLElement & { for: string },
  table: () => Element | null,
): void => {
  if (host.for === '' || audited.has(host) || typeof document === 'undefined') {
    return
  }
  audited.add(host)
  const read = (): void => {
    setTimeout(() => {
      if (host.isConnected && host.for !== '' && !table()) {
        reportRuntime({
          kind: 'missing-table',
          message:
            `<${host.localName} for="${host.for}"> names no table, so it draws nothing. ` +
            'Point `for` at the id of a <table>, an element with role="table" or "grid", or a ' +
            'helix-table, in the same tree.',
          tag: host.localName,
        })
      }
    }, 0)
  }
  if (document.readyState === 'complete') {
    read()
  } else {
    window.addEventListener('load', read, { once: true })
  }
}

/**
 * Reports a chart whose `data` is not `{ columns, rows }`, such as an array of
 * rows, once for each chart. The chart draws its empty state. In a development
 * build only, as the missing-table warning is.
 */
export const auditData = (host: HTMLElement): void => {
  if (misshapen.has(host)) {
    return
  }
  misshapen.add(host)
  reportRuntime({
    kind: 'malformed-data',
    message:
      `<${host.localName}> was given \`data\` that is not { columns, rows }, so it draws nothing. ` +
      "Pass an object such as { columns: ['Month', 'Sales'], rows: [['Jan', 10]] }, each row " +
      'an array.',
    tag: host.localName,
  })
}

/**
 * Reports a chart under `category-scale="time"` whose readings have no place
 * in time, once for each chart. The chart spaces them evenly. In a development
 * build only, as the others are.
 */
export const auditTimes = (host: HTMLElement): void => {
  if (untimed.has(host)) {
    return
  }
  untimed.add(host)
  reportRuntime({
    kind: 'unplaced-times',
    message:
      `<${host.localName} category-scale="time"> spaces its readings evenly, because one has no ` +
      'time or is no later than the one before it. Give each row header a <time datetime>, and ' +
      'put the rows in order, oldest first.',
    tag: host.localName,
  })
}

const unread = new WeakSet<HTMLElement>()

/** Says once that an entry of `reference-lines` is not one a chart can draw. */
export const auditReferences = (host: HTMLElement, entry: string): void => {
  if (unread.has(host)) {
    return
  }
  unread.add(host)
  reportRuntime({
    kind: 'unread-reference-line',
    message:
      `<${host.localName}> draws no line for "${entry}" in \`reference-lines\`, because it does ` +
      'not start with a number. Write the value with no separator or unit, then a space and a ' +
      'name, as in "1000 Target".',
    tag: host.localName,
  })
}
