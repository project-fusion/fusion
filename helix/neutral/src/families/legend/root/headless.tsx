import {
  bare,
  cancelable,
  headless,
  oneOf,
  Pressable,
  Repeat,
  Text,
  View,
  web,
} from '../../../render.js'

/**
 * Legend's headless tier: a list of the series in a chart, each name beside
 * the color it is drawn in.
 *
 * **It reads the table a `for` names**, as the charts do, so the two always
 * match: one entry for each column of numbers under `series`, one for each row
 * under `categories`, for a ring whose slices are the rows, and each column
 * but the first under `measures`, for a scatter. Each entry carries its
 * series' palette slot as `--chart-series`, which the swatch reads.
 *
 * **`toggles` makes each entry a button that hides its series** in every
 * chart reading the same table, which a phone holds by the table's id as the
 * web holds it on the table. The button is pressed while its series is shown.
 * `hidden-series` holds the hidden names, separated by commas, so a page can
 * start with some hidden; a press asks first, with `before-change` carrying
 * the list it would leave, and sends `change` once it stands.
 *
 * **Named by `label`**, or by the table's caption.
 *
 * **Web only:** the arrow keys, Home, End, and typed letters that move among
 * the toggles as one tab stop, which a phone's screen reader walks one by one.
 */
export default headless('legend', {
  props: {
    entries: oneOf(['categories', 'groups', 'measures', 'series']),
    fallbackLabel: web('Legend'),
    findLabel: web('Find'),
    for: '',
    groupBy: '',
    hiddenSeries: '',
    /* The panel that holds the entries past the lines: a phone's legend wraps and
       shows every entry. */
    hideAllLabel: web('Hide All'),
    label: '',
    lines: web(1),
    moreLabel: web('+{count} more'),
    noneLabel: web('Nothing matches'),
    overflow: web(oneOf(['more', 'wrap'])),
    presentation: web(oneOf(['auto', 'popover', 'sheet'], 'popover')),
    showAllLabel: web('Show All'),
    shownLabel: web('{shown} of {total} shown'),
    toggles: false,
  },
  events: {
    beforeChange: cancelable(['value']),
    change: bare([]),
  },
  states: ['dragging', 'settled', 'sheet'],
  legend: {
    entries: 'entries',
    named: 'named',
    onBeforeChange: 'beforeChange',
    onChange: 'change',
    role: 'role',
  },
  render: ({ entry, legend, props }) => (
    <View
      label={legend.named}
      part="list"
      role={legend.role}
    >
      <Repeat
        each={legend.entries}
        key="key"
        part="entries"
      >
        <View
          also={{ 'entry-hidden': entry.hidden }}
          data-emphasis={entry.emphasis}
          data-material={entry.material}
          data-series={entry.series}
          part="entry"
          role={props.toggles ? 'presentation' : 'listitem'}
          style={{ '--chart-series': entry.color }}
        >
          {props.toggles && (
            <Pressable
              label={entry.name}
              part="toggle"
              pressed={entry.pressed}
              role="button"
            >
              <View part="name">
                <Text part="name-words">{entry.name}</Text>
              </View>
            </Pressable>
          )}
          {!props.toggles && (
            <View part="name">
              <Text part="name-words">{entry.name}</Text>
            </View>
          )}
        </View>
      </Repeat>
      <View
        part="more-item"
        platform="web"
      >
        <View part="more" />
      </View>
      <View
        part="more-panel"
        platform="web"
      >
        <View part="grip" />
        <View part="more-header">
          <View part="more-title" />
          <View part="more-count" />
        </View>
        <View part="more-find" />
        <View part="more-entries">
          <View
            also={{ 'more-entry-hidden': true }}
            part="more-entry"
          >
            <View
              also={{
                'more-checkbox-box': true,
                'more-checkbox-control': true,
                'more-checkbox-field': true,
                'more-checkbox-label': true,
                'more-checkbox-mark': true,
                'more-checkbox-mark-checked': true,
              }}
              part="more-checkbox"
            >
              <View part="more-swatch" />
              <View part="more-name" />
              <View part="more-entry-count" />
            </View>
          </View>
        </View>
        <View part="more-none" />
        <View part="more-footer">
          <View
            also={{ 'more-show-all-button': true }}
            part="more-show-all"
          />
          <View
            also={{ 'more-hide-all-button': true }}
            part="more-hide-all"
          />
        </View>
      </View>
      <View
        part="backdrop"
        platform="web"
      />
    </View>
  ),
})
