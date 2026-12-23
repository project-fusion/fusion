import {
  Announce,
  headless,
  object,
  oneOf,
  Path,
  Pressable,
  property,
  Repeat,
  Slot,
  Svg,
  Text,
  View,
  Wrap,
  web,
} from '../../../render.js'

/**
 * Spatial Bar Chart's headless tier: each row a category and each numeric
 * column a series, each place on the grid a block as tall as its value from
 * zero, in a box seen from a camera that turns and tilts. **Core draws it,
 * on a phone as on the web.** Core's `barsOf` reads the table a `for` names,
 * or `data`, and `barPicture` lays the box, the bars, a `row`'s floor and
 * names, and a toned bar's value, so a bar stands at one place in either
 * drawing. A phone draws it in react-native-svg, each face painted back to
 * front, its numbers and names as words over the drawing.
 *
 * **The plot is read**: by the arrow keys on the web and a hardware keyboard,
 * across from category to category and down and up from series to series,
 * and on a phone by a tap on the bar under it and as one adjustable control.
 * A drag across the drawing turns the view, and Shift with an arrow does too.
 * The bubble is a Tooltip over the bar, with its row. `grow` grows the bars
 * in from the floor the first time the chart draws readings, unless motion
 * is reduced or paused.
 *
 * **Web only:** the renderer the default region holds, which `helix-plot`'s
 * three.js driver draws in, `grow-again`, which waits for the chart to come
 * back into view, the glow under a toned bar, the hidden table drawn from
 * `data`, the summary sentence, and the Listen button `sonify` draws.
 */
export default headless('spatial-bar-chart', {
  props: {
    aboutLabel: web(
      '{kind, select, area {Area chart} bar {Bar chart} line {Line chart} other {Chart}}, {series, plural, one {# series} other {# series}}. {count, plural, one {# reading} other {# readings}}, {first} to {last}. Values from {low} to {high}.',
    ),
    announceChanges: web(false),
    changedLabel: web('Readings changed. {summary}'),
    /* The readings as data, where no table is named, as a phone's app hands them over. */
    data: property(object()),
    emptyText: 'No readings',
    errorText: '',
    for: '',
    grow: false,
    growAgain: web(false),
    keysLabel: web(
      'The arrow keys move from reading to reading, and Home and End go to the first and the last.',
    ),
    label: '',
    layout: oneOf(['diagonal', 'row']),
    loading: false,
    loadingText: 'Loading readings',
    locale: '',
    nextReadingsLabel: web('Next readings'),
    noBox: false,
    openLabel: '{category}, {series}: no value',
    plotLabel: '3D bar chart',
    positionLabel: '{position} of {count}',
    previousReadingsLabel: web('Previous readings'),
    readingsLabel: web('Readings {first} to {last} of {count}'),
    roleDescriptionLabel: web('chart'),
    sonify: web(false),
    sonifyDuration: web(3000),
    sonifyLabel: web('Listen'),
    sonifyStopLabel: web('Stop'),
    stacked: false,
    summary: web(oneOf(['hidden', 'visible'])),
    summaryLabel: web(
      '{count, plural, one {# bar} other {# bars}} in {series, plural, one {# series} other {# series}} over {categories, plural, one {# category} other {# categories}}, from {low} to {high}.',
    ),
  },
  events: {
    plotChange: web(['kind']),
    plotTurn: web(['across', 'up']),
    readingChange: ['index', 'label', 'pointerType', 'series'],
    readingPress: ['index', 'label', 'pointerType', 'series'],
  },
  states: ['active', 'drawn', 'empty', 'error', 'loading', 'settled'],
  spatialChart: {
    cells: 'cells',
    drawn: 'drawn',
    empty: 'empty',
    error: 'error',
    faces: 'faces',
    floor: 'floor',
    grid: 'grid',
    live: 'live',
    loading: 'loading',
    markX: 'markX',
    markY: 'markY',
    named: 'named',
    names: 'names',
    onReadingChange: 'readingChange',
    onReadingPress: 'readingPress',
    placement: 'placement',
    points: 'points',
    ring: 'ring',
    role: 'role',
    ticks: 'ticks',
    tipLabel: 'tipLabel',
    tipped: 'tipped',
    viewBox: 'viewBox',
    words: 'words',
  },
  render: ({ entry, spatialChart, props }) => (
    <>
      <View
        label={spatialChart.named}
        part="plot"
        role={spatialChart.role}
      >
        {/* The renderer's box, which the 3D drawing is made in on the web. */}
        <Slot />
        {spatialChart.drawn && (
          <View
            ariaHidden
            part="fallback"
          >
            {/* The box's grid, a row's floor, then each face of each bar back
                to front, then the ring on the bar the reading rests on, and
                its outline again, faint, over every bar. */}
            <Svg
              part="drawing"
              viewBox={spatialChart.viewBox}
            >
              <Path
                d={spatialChart.grid}
                part="grid"
              />
              <Repeat
                each={spatialChart.floor}
                key="key"
                part="floors"
              >
                <Path
                  d={entry.d}
                  part="floor"
                />
              </Repeat>
              <Repeat
                each={spatialChart.faces}
                key="key"
                part="faces"
              >
                <Path
                  d={entry.d}
                  data-tone={entry.tone}
                  part="face"
                  style={{
                    '--chart-series': entry.color,
                    '--spatial-bar-chart-edge': entry.edge,
                    '--spatial-bar-chart-face': entry.face,
                  }}
                />
              </Repeat>
              <Path
                d={spatialChart.ring}
                part="ring"
              />
              <Path
                d={spatialChart.ring}
                part="ring-behind"
              />
            </Svg>
            {/* A phone's numbers and names, words over the drawing at the
                places core gives them, where the web writes them in it. */}
            <Repeat
              each={spatialChart.ticks}
              key="key"
              part="ticks"
            >
              <View
                part="tick"
                platform="native"
                style={{
                  '--spatial-label-size': entry.size,
                  '--spatial-label-x': entry.x,
                  '--spatial-label-y': entry.y,
                }}
              >
                <Text part="tick-words">{entry.text}</Text>
              </View>
            </Repeat>
            <Repeat
              each={spatialChart.names}
              key="key"
              part="names"
            >
              <View
                part="axis-name"
                platform="native"
                style={{
                  '--spatial-label-size': entry.size,
                  '--spatial-label-x': entry.x,
                  '--spatial-label-y': entry.y,
                }}
              >
                <Text part="axis-name-words">{entry.text}</Text>
              </View>
            </Repeat>
            {/* A row's names under its floor, a toned one in its bar's tone,
                and a toned bar's value over it. */}
            <Repeat
              each={spatialChart.words}
              key="key"
              part="words"
            >
              <View
                data-toned={entry.toned}
                part="tick"
                platform="native"
                style={{
                  '--chart-series': entry.color,
                  '--spatial-label-size': entry.size,
                  '--spatial-label-x': entry.x,
                  '--spatial-label-y': entry.y,
                }}
              >
                <Text part="tick-words">{entry.text}</Text>
              </View>
            </Repeat>
            <Repeat
              each={spatialChart.points}
              key="key"
              part="values"
            >
              <View
                part="value"
                platform="native"
                style={{
                  '--spatial-label-size': entry.size,
                  '--spatial-label-x': entry.x,
                  '--spatial-label-y': entry.y,
                }}
              >
                <Text part="value-words">{entry.text}</Text>
              </View>
            </Repeat>
            {/* The bubble, a Tooltip hung on a mark over the bar's top. */}
            <Wrap
              draws="tooltip"
              exports={{
                arrow: 'native',
                'arrow-bottom': 'native',
                'arrow-left': 'native',
                'arrow-right': 'native',
                'arrow-top': 'native',
                surface: 'native',
                'surface-bottom': 'native',
                'surface-left': 'native',
                'surface-right': 'native',
                'surface-top': 'native',
                trigger: 'native',
              }}
              gives={{
                open: spatialChart.tipped,
                persist: true,
                placement: spatialChart.placement,
              }}
              part="tooltip"
              platform="native"
              when={spatialChart.tipped}
            >
              <View
                ariaHidden
                part="mark"
              />
              <Wrap
                into="content"
                part="tooltip-content"
                platform="native"
              >
                <View part="tooltip-label">
                  <Text part="tooltip-label-words">{spatialChart.tipLabel}</Text>
                </View>
                <Repeat
                  each={spatialChart.cells}
                  key="key"
                  part="tooltip-cells"
                >
                  <View
                    also={{ 'tooltip-cell-current': entry.current }}
                    data-series={entry.series}
                    part="tooltip-cell"
                    style={{ '--chart-series': entry.color }}
                  >
                    <View part="tooltip-name">
                      <Text part="tooltip-name-words">{entry.name}</Text>
                    </View>
                    <View part="tooltip-value">
                      <Text part="tooltip-value-words">{entry.text}</Text>
                    </View>
                  </View>
                </Repeat>
              </Wrap>
            </Wrap>
          </View>
        )}
        {/* The web's bars, numbers, names, values, and glow, which it draws
            in its own drawing: each bar a group of its faces. */}
        <View
          also={{ 'bar-active': true }}
          part="bar"
          platform="web"
        />
        <View
          part="glow"
          platform="web"
        />
        <View
          part="value"
          platform="web"
        />
        <View
          part="tick"
          platform="web"
        />
        <View
          part="axis-name"
          platform="web"
        />
        {/* The web's bubble, a `Tooltip` whose parts its `drawTooltip` names
            `tooltip-*`, which a phone's names as the parts of `tooltip`. */}
        <View
          part="tooltip-anchor"
          platform="web"
        >
          <View
            also={{
              'tooltip-arrow-bottom': true,
              'tooltip-arrow-left': true,
              'tooltip-arrow-right': true,
              'tooltip-arrow-top': true,
            }}
            part="tooltip-arrow"
          />
          <View
            also={{
              'tooltip-surface-bottom': true,
              'tooltip-surface-left': true,
              'tooltip-surface-right': true,
              'tooltip-surface-top': true,
            }}
            part="tooltip-surface"
          />
        </View>
        <View
          part="reading"
          platform="web"
          role="img"
        />
        <Announce
          follows={spatialChart.live}
          part="live"
        >
          {spatialChart.live}
        </Announce>
      </View>
      {spatialChart.error && (
        <View
          part="error"
          role="alert"
        >
          <Text part="error-words">{props.errorText}</Text>
          <Slot name="error" />
        </View>
      )}
      {spatialChart.loading && (
        <View part="loading">
          <Slot name="loading">
            <Text part="loading-words">{props.loadingText}</Text>
          </Slot>
        </View>
      )}
      {spatialChart.empty && (
        <View part="empty">
          <Slot name="empty">
            <Text part="empty-words">{props.emptyText}</Text>
          </Slot>
        </View>
      )}
      <View
        part="summary"
        platform="web"
      />
      <Pressable
        part="sonify"
        platform="web"
        role="button"
      />
      <View
        part="table"
        platform="web"
      />
      <View
        part="table-pages"
        platform="web"
      />
      {/* What a screen reader hears of the chart as it reaches it, in the web's own words. */}
      <View
        part="about"
        platform="web"
      />
      <View
        part="keys"
        platform="web"
      />
    </>
  ),
})
