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
 * Scatter Chart's headless tier: whether two measures move together, one
 * point per row. **Core draws it, on a phone as on the web.** The table a
 * `for` names, or `data`, gives its first column of numbers across and every
 * other one up as a series, less the column `size-by` names, which sizes the points. Each
 * series is a few layers of paths, a path a size, so 100,000 rows are a few
 * dozen paths and a cluster reads darker where it is denser. The rules, the
 * lines of best fit, and both scales stand at the levels core picks.
 *
 * **The points and the reading are two layers**, so moving the reading
 * leaves the points as they are. **The plot is read**, as Line Chart's is:
 * by the arrow keys on the web, and on a phone by a tap or a drag to the
 * nearest point and as one adjustable control. The bubble is a Tooltip over
 * the point, with its row. With nothing to draw it says so, as the others do.
 *
 * **Web only:** the hidden table drawn from `data`, the summary sentence, the
 * Listen button `sonify` draws, a reading shown under a mouse, the plane held
 * left to right on a right-to-left page, and `points-hidden` fading out.
 */
export default headless('scatter-chart', {
  props: {
    aboutLabel: web(
      '{kind, select, area {Area chart} bar {Bar chart} line {Line chart} other {Chart}}, {series, plural, one {# series} other {# series}}. {count, plural, one {# reading} other {# readings}}, {first} to {last}. Values from {low} to {high}.',
    ),
    announceChanges: web(false),
    changedLabel: web('Readings changed. {summary}'),
    correlationLabel: web('correlation'),
    /* The readings as data, where no table is named, as a phone's app hands them over. */
    data: property(object()),
    emptyText: 'No readings',
    errorText: '',
    for: '',
    gridlines: oneOf(['both', 'x', 'y']),
    keysLabel: web(
      'The arrow keys move from reading to reading, and Home and End go to the first and the last.',
    ),
    label: '',
    loading: false,
    loadingText: 'Loading readings',
    locale: '',
    nextReadingsLabel: web('Next readings'),
    pointsLabel: web('{count, plural, one {point} other {points}}'),
    positionLabel: '{position} of {count}',
    previousReadingsLabel: web('Previous readings'),
    readingsLabel: web('Readings {first} to {last} of {count}'),
    roleDescriptionLabel: web('chart'),
    seriesLabel: web(
      '{correlation, select, none {{y} / {x}: {count} {pointsLabel}} other {{y} / {x}: {count} {pointsLabel}, {correlationLabel} {correlation}}}',
    ),
    sizeBy: '',
    sonify: web(false),
    sonifyDuration: web(3000),
    sonifyLabel: web('Listen'),
    sonifyStopLabel: web('Stop'),
    summary: web(oneOf(['hidden', 'visible'])),
    trend: false,
  },
  events: {
    readingChange: ['index', 'label', 'pointerType', 'series'],
    readingPress: ['index', 'label', 'pointerType', 'series'],
  },
  states: ['active', 'empty', 'error', 'loading', 'settled'],
  scatterChart: {
    active: 'active',
    cells: 'cells',
    drawn: 'drawn',
    empty: 'empty',
    error: 'error',
    gridlines: 'gridlines',
    layers: 'layers',
    live: 'live',
    loading: 'loading',
    markX: 'markX',
    markY: 'markY',
    named: 'named',
    onReadingChange: 'readingChange',
    onReadingPress: 'readingPress',
    placement: 'placement',
    role: 'role',
    summary: 'summary',
    tipLabel: 'tipLabel',
    tipped: 'tipped',
    trends: 'trends',
    xName: 'xName',
    xTicks: 'xTicks',
    yName: 'yName',
    yTicks: 'yTicks',
  },
  render: ({ entry, scatterChart, props }) => (
    <>
      <View part="plane">
        {/* What is measured up, over the plot. */}
        {scatterChart.drawn && (
          <View
            ariaHidden
            part="y-name"
          >
            <Text part="y-name-words">{scatterChart.yName}</Text>
          </View>
        )}
        <View
          label={scatterChart.named}
          part="plot"
          role={scatterChart.role}
        >
          {/* The numbers up, beside the plot: inside it on a phone, which stands
              them in the room at its start, as tall as it is. */}
          {scatterChart.drawn && (
            <View
              ariaHidden
              part="y-axis"
            >
              <Repeat
                each={scatterChart.yTicks}
                key="key"
                part="y-ticks"
              >
                <View
                  part="y-tick"
                  style={{ '--chart-tick': entry.at }}
                >
                  <Text part="y-tick-text">{entry.text}</Text>
                </View>
              </Repeat>
            </View>
          )}

          {/* The rules and the lines of best fit, behind the points. */}
          {scatterChart.drawn && (
            <Svg
              ariaHidden
              part="svg"
              preserveAspectRatio="none"
              viewBox="0 0 100 100"
            >
              <Repeat
                each={scatterChart.gridlines}
                key="key"
                part="gridlines"
              >
                <Path
                  d={entry.d}
                  part="gridline"
                />
              </Repeat>
              <Repeat
                each={scatterChart.trends}
                key="key"
                part="trends"
              >
                <Path
                  d={entry.d}
                  data-series={entry.series}
                  part="trend"
                  style={{ '--chart-series': entry.color }}
                />
              </Repeat>
            </Svg>
          )}
          {/* Each layer of a series' points, a canvas at the points' opacity,
              its rings under its dots, a path a size. */}
          <Repeat
            each={scatterChart.layers}
            key="key"
            part="layers"
          >
            <View
              also={{ 'points-hidden': entry.hidden }}
              ariaHidden
              data-series={entry.series}
              part="points"
            >
              <Svg
                part="points-svg"
                platform="native"
                preserveAspectRatio="none"
                viewBox="0 0 100 100"
              >
                <Repeat
                  each={entry.rings}
                  key="key"
                  part="rings"
                >
                  <Path
                    d={entry.d}
                    part="point-ring"
                    style={{ '--chart-point-weight': entry.weight }}
                  />
                </Repeat>
                <Repeat
                  each={entry.dots}
                  key="key"
                  part="dots"
                >
                  <Path
                    d={entry.d}
                    part="point"
                    style={{ '--chart-point-weight': entry.weight, '--chart-series': entry.color }}
                  />
                </Repeat>
              </Svg>
            </View>
          </Repeat>
          {/* The web's paths of a layer, which it draws in its own drawing. */}
          <View
            part="point-ring"
            platform="web"
          />
          <View
            part="point"
            platform="web"
          />
          {/* The row the reading rests on, drawn again over the rest. */}
          <Repeat
            each={scatterChart.active}
            key="key"
            part="actives"
          >
            <View
              ariaHidden
              data-series={entry.series}
              part="point-active"
              style={{
                '--chart-point-weight': entry.weight,
                '--chart-point-x': entry.x,
                '--chart-point-y': entry.y,
                '--chart-series': entry.color,
              }}
            />
          </Repeat>
          {scatterChart.error && (
            <View
              part="error"
              role="alert"
            >
              <Text part="error-words">{props.errorText}</Text>
              <Slot name="error" />
            </View>
          )}
          {scatterChart.loading && (
            <View part="loading">
              <Slot name="loading">
                <Text part="loading-words">{props.loadingText}</Text>
              </Slot>
            </View>
          )}
          {scatterChart.empty && (
            <View part="empty">
              <Slot name="empty">
                <Text part="empty-words">{props.emptyText}</Text>
              </Slot>
            </View>
          )}
          {/* The bubble, a Tooltip hung on a mark over the point. */}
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
            gives={{ open: scatterChart.tipped, persist: true, placement: scatterChart.placement }}
            part="tooltip"
            platform="native"
            when={scatterChart.tipped}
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
                <Text part="tooltip-label-words">{scatterChart.tipLabel}</Text>
              </View>
              <Repeat
                each={scatterChart.cells}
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
            follows={scatterChart.live}
            part="live"
          >
            {scatterChart.live}
          </Announce>
        </View>
        {/* The numbers across under the plot, and what is measured across at their far end. */}
        {scatterChart.drawn && (
          <View
            ariaHidden
            part="x-axis"
          >
            <Repeat
              each={scatterChart.xTicks}
              key="key"
              part="x-ticks"
            >
              <View
                data-edge={entry.edge}
                part="x-tick"
                style={{ '--chart-tick': entry.at }}
              >
                <Text part="x-tick-text">{entry.text}</Text>
              </View>
            </Repeat>
          </View>
        )}
        {scatterChart.drawn && (
          <View
            ariaHidden
            part="x-name"
          >
            <Text part="x-name-words">{scatterChart.xName}</Text>
          </View>
        )}
      </View>
      <View
        part="summary"
        platform="web"
      >
        <Text part="summary-words">{scatterChart.summary}</Text>
      </View>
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
