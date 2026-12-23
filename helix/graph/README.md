# @fusion.dev/helix-graph

Connects the Helix `Graph` frame to whatever draws the graph: Sigma.js, cosmos.gl,
three.js, an isometric diagram in SVG, or a driver of your own, colored from
your tokens.

```sh
bun add @fusion.dev/helix @fusion.dev/helix-graph sigma graphology graphology-layout-forceatlas2
```

The elements themselves are on the
[Graph reference](https://fusion.dev/design/components/graph).

```js
import '@fusion.dev/helix/graph'
import { connectGraph } from '@fusion.dev/helix-graph'
import { sigmaDriver, sigmaOptions } from '@fusion.dev/helix-graph/sigma'
import Graph from 'graphology'
import forceAtlas2 from 'graphology-layout-forceatlas2'
import FA2Layout from 'graphology-layout-forceatlas2/worker'
import Sigma from 'sigma'

const frame = document.querySelector('helix-graph')
frame.nodes = notes // [{ id, label, group, size, x, y }]
frame.links = links // [{ source, target, label }]

// The box the drawing goes in: a <div> inside the frame, sized by it.
const box = frame.querySelector('div')
const sigma = new Sigma(new Graph(), box, sigmaOptions())
const connection = connectGraph(
  frame,
  sigmaDriver(sigma, {
    layout: (graph) => new FA2Layout(graph, { settings: forceAtlas2.inferSettings(graph) }),
  }),
)

// Keep where the layout put each note, and pass it back as `x` and `y` next time.
frame.addEventListener('helix-graph-layout', (event) => save(event.detail.positions))

// After replacing a stylesheet, which no attribute shows:
connection.restyle()

// Lay the graph out again from the start, ignoring every place it has.
connection.relayout()

// Later, when the graph goes away: the connection first, then the renderer.
connection.disconnect()
sigma.kill()
```

**The renderer is the page's to free.** After `disconnect()`, call
`sigma.kill()` for Sigma and `graph.destroy()` for cosmos.gl; `threeDriver`
makes its own renderer, and `disconnect()` frees it. A frame taken off the
page without `disconnect()` leaves its renderer running, so disconnect it
first.

## What it does

- Draws the frame's `nodes` and `links`, and draws them again when either changes.
- Lays out only the notes without a position, in a worker, and stops once they
  are still. Notes keep where they were when a page adds one.
- Says where every note ended in `helix-graph-layout`, and makes the frame
  `:state(ready)`.
- Keeps the selection the same in the list and the drawing. A note chosen in
  the list is brought into view. The selected note's links and backlinks stand
  out, and the rest of the graph is faded.
- Colors each `group` from the series tokens, the selected note from `primary`,
  and the labels in the theme's face, and draws them again when the theme
  changes.
- Answers the frame's pan and zoom buttons and keys, and tells the renderer which
  gestures the frame's `gestures` lets it take. Once the drawing has moved, it
  calls the frame's `moved()`, and screen readers hear which way it went.
- Draws only what changed when the page hands the frame new notes or links, and
  draws the frame's `signal()`s.
- Fades out a snapshot drawn on the server by `graphSnapshot` once the renderer
  has drawn the graph whole.

## Live graphs

**Hand the frame new arrays as often as the graph changes.** The connection
compares them with what is drawn, by each note's `id` and each link's two ends,
and the renderer is told only what was added, taken away, renamed or moved. New
notes grow in and are laid out with the rest held still, and the frame stays
`:state(ready)` throughout.

```js
socket.addEventListener('message', ({ data }) => {
  const note = JSON.parse(data)
  frame.nodes = [...frame.nodes, note]
  frame.links = [...frame.links, { source: note.id, target: note.parent }]
})
```

**`frame.signal(from, to, { tone })` shows something passing between two
notes**: a message, a request, a payment. It is drawn as a comet traveling
from one to the other along the link between them, its tail tapering and
turning from the first note's color to the second's, or in the tone's color
where it has one. A small ring spreads from the note it leaves, and the note it
reaches brightens and ripples. It is drawn over the graph without redrawing it,
so a busy feed costs a few strokes each. A reader who asks for less motion sees
the link lit for a moment instead.

```js
frame.signal('Checkout', 'Payments', { tone: 'success' })
frame.signal('Payments', 'Fraud review', { tone: 'danger' })
```

A signal is drawn and never said: a screen reader does not hear it. Where what
passed matters to a reader, say it in the page's own words as well.

## How notes look

Each note can say how it is drawn, in the words Helix's other components use:

| Field | Values | What it does |
|---|---|---|
| `shape` | `circle`, `square`, `diamond`, `ring` | What kind of note it is at a glance |
| `emphasis` | `solid`, `outlined`, `subtle` | Filled, a ring with the ground showing through, or a tinted fill with a ring |
| `material` | `flat`, `glass`, `frosted` | Matte, a shaded sphere with a highlight and a lit rim, or a milky body with a soft fall of light |
| `tone` | `primary`, `accent`, `info`, `success`, `warning`, `danger`, `neutral` | What it means, which colors it over its group |

```js
frame.nodes = [
  { id: 'Roadmap', group: 'Product', shape: 'square' },
  { id: 'Outage 14', group: 'Support', tone: 'danger', emphasis: 'outlined' },
]
```

`sigmaDriver(sigma, { material, shape, emphasis })` sets what a note is drawn as
where it does not say. A note without a material is matte, lit across so it
reads as round. In three dimensions every note is a solid: a circle is a
sphere, worked out for each pixel and written at its depth, so notes meet the
shape and each other as solids do; a square is a cube and a diamond an
octahedron. On a dark ground a sphere is an orb of energy, a dark glassy body
with a glowing rim and a hot point at its middle, and on a light ground frosted
glass; a cube or an octahedron is a hologram, faint faces with fine edges of
light. Each catches a glint from a light fixed in the scene, so the glint moves
as the reader turns the graph. The selected note keeps its own color and is told apart by
a ring and a glow in that color.

**`palette: 'ink'` draws every note in the page's ink**, for a graph whose
groups are told apart by place and name, as a radial one's are. The accent is
then the one signal: the selected note and the links it lights, and every note
that asks for a look, by a tone other than `neutral` or an `outlined`
emphasis. A `neutral` note keeps the muted ink. Each group is drawn in its own
series color unless a page asks for ink.

```js
connectGraph(frame, radialDriver(box), { palette: 'ink' })
```

Under `ink` every tone at rest is the accent, so give a moment its own color
with `connection.ping(id, tone)`: a ring that spreads from the note in the
tone's color and fades over a second and a half, or fades where it stands for a
reader who asks for less motion. A note pinged again starts over, and no more
than twelve notes ring at once. A driver draws `ping` where it can.

The accent is the theme's, so set an accent seed: without one it is a gray
close to the muted ink. The frame's `legend` keeps its series colors, and a
page drawing in ink styles its swatches with `::part(legend-swatch)`. A driver
rings the selected note in the looks' `mark`: the ink, or the accent under
`ink`.

**Data without groups can take them from its links.** `groupByCommunity(notes,
links)` gives each note without a `group` the community its links form, found
by Louvain and named after its most linked note, so the drawing colors the
clusters and a `legend` names them. On 20,000 notes in twelve clusters it finds
the twelve in about 65 milliseconds.

**A note without a `size` is as large as it is connected**, so hubs read at a
glance. Links are tinted by the note they leave, the selected note's and the
hovered note's in their color, and choosing a note in the list frames it with
its neighbors.

**A press on a note selects it, and a press where no note is lets it go**,
so the graph's colors come back, in every driver.

**Notes are named on hover**, and the selected note and its neighbors where
there is room, each name ringed in the ground's color so it reads over the
links. Each group's name is drawn over its notes, which is how a reader finds
their way. With Sigma, `sigmaDriver(sigma, { labels: 'hubs' })` names the
busiest notes at rest as well, quietly, and `labels: 'all'` every note where
its name does not cover another.

## Large graphs

**Past fifty thousand notes, draw with cosmos.gl**, which lays the graph out
and draws it on the GPU. The frame, the list, selection and signals are the
same; only the driver changes:

```sh
bun add @cosmos.gl/graph
```

```js
import { Graph } from '@cosmos.gl/graph'
import { connectGraph } from '@fusion.dev/helix-graph'
import { cosmosDriver } from '@fusion.dev/helix-graph/cosmos'

const box = document.getElementById('drawing')
const graph = new Graph(box, { attribution: '', enableSimulation: true, scalePointsOnZoom: false })
connectGraph(frame, cosmosDriver(graph, box))
```

cosmos.gl draws notes with its own shaders, so a note's `shape` is honored and
its `material` and `emphasis` are not. Each group is given a place of its own
and its notes are drawn toward it, so twenty thousand notes in twelve groups
come apart into twelve regions. The view follows the layout as it opens out,
until the reader moves it. Zoomed out, a note is a fine point and a leaf is
drawn partly clear, so a group reads as a field of points with its hubs
standing out; notes grow as the reader zooms in.

**cosmos.gl's own start reports a `ResizeObserver loop` error**, which is
harmless and shows in the console: it observes its canvas from inside
luma.gl's resize callback. Make the GPU device yourself and hand it over a
frame after its canvas is measured, and cosmos.gl starts outside any callback:

```js
import { luma } from '@luma.gl/core'
import { webgl2Adapter } from '@luma.gl/webgl'

const canvas = Object.assign(document.createElement('canvas'), {
  style: 'width:100%;height:100%',
})
box.append(canvas)
const device = luma
  .createDevice({
    adapters: [webgl2Adapter],
    createCanvasContext: { autoResize: true, canvas, useDevicePixels: true },
    type: 'webgl',
    webgl: { antialias: false },
  })
  .then(async (made) => {
    await made.canvasContext?.initialized
    await new Promise((done) => requestAnimationFrame(done))
    return made
  })
const graph = new Graph(box, { attribution: '', enableSimulation: true }, device)
```

Use the `@luma.gl` version `@cosmos.gl/graph` depends on, since two versions
on one page throw, and destroy the device after the graph.

**The driver is for `@cosmos.gl/graph`, which is MIT.** Cosmograph, the
product built on it, is licensed for noncommercial use only.

## Shapes

**`stencil` draws the notes in a shape**, such as a brain or a country's
outline. Pass an SVG path and the box it is drawn in, as the SVG's `viewBox`
gives it:

```js
const brain = document.querySelector('#brain path')
connectGraph(frame, driver, {
  stencil: { path: brain?.getAttribute('d') ?? '', width: 220, height: 170 },
})
```

No layout runs, so the shape is there from the first frame. Each group takes
a region of the shape, each note sits by the hub it links to, and the notes
fill the shape evenly, with borders between regions that curve. Holes are cut
by the even-odd rule, which is how the grooves of a brain show. Every whole
drawing is shaped, whatever places its notes carry, so places a page kept from
an earlier drawing come back in the same shape; a note added later is placed
by the layout beside its neighbors. A shape with no inside to hold the notes
is warned of in the console, and the graph is laid out instead. `stencil` also
takes `inside(x, y)`, a test of whether a point in the box is in the shape, in
place of `path`, and `fitToStencil` fits places a page has into one.

**Every shape becomes a distance field**: for each point in its box, how far
it is from the shape's edge, below zero inside. `@fusion.dev/helix-graph/shapes`
makes one from what a page has, and a field is a stencil itself.
`shapeFromModel` is an entry of its own, `@fusion.dev/helix-graph/model`, since
it loads three.js, so a page that draws a flat shape never bundles it:

| Function | Makes |
|---|---|
| `shapeFromModel(url)` | From `/model`: a solid from a glTF model, `.glb` or `.gltf`, every mesh where the model places it, compressed with meshopt or not. Async; three.js reads the file, and an error names the model |
| `shapeFromTriangles(positions, index)` | A solid from a closed surface of triangles a page already holds |
| `shapeFromSvg(svg)` | A flat field from an `<svg>` or its markup: every path, rectangle, circle, ellipse and polygon in its `viewBox` |
| `shapeFromImage(image, { threshold })` | A flat field from an image's opaque pixels |
| `shapeFromPath(path, width, height)` | A flat field from an SVG path |
| `shapeFromInside(inside, { width, height, depth })` | A flat field, or a solid where `depth` is given, from a test of what is inside |
| `inflate(field, { depth, roundness })` | A solid puffed out of a flat field, as a cushion is, cut through where the flat shape has a hole |
| `sphere({ radius })`, `torus({ radius, tube })`, `cuboid({ width, height, depth, round })` | Solids measured exactly from their formulas |
| `onSphere(field, { radius, thickness })` | A flat map wrapped round a ball, as a world map is round a globe |
| `surfaceOf(field, { at, cells })` | The surface of a solid as triangles, to draw or to save as a model |

```js
import { shapeFromModel } from '@fusion.dev/helix-graph/model'

const stencil = { ...(await shapeFromModel('/models/brain.glb')), place: 'surface' as const }
connectGraph(frame, threeDriver(box), { stencil })
```

In a module script, as `await` at the top level needs. In TypeScript,
`as const` keeps `place` the word the stencil takes, where a plain object
widens it to any string.

**`regions` sends each group to a named part of the shape**, such as a lobe
of a brain or a state on a map:

```js
const stencil = {
  ...(await shapeFromModel('/models/brain.glb')),
  place: 'surface' as const,
  regions: { Vision: 'occipital', Hearing: 'temporal', Balance: 'cerebellum' },
}
```

A model's parts are its meshes, named as it names them, where it has two or
more; an SVG's are its shapes with an `id`, or in a group with one; and a
field a page makes says its own with `regionOf(x, y, z)`. Each part fills
evenly with the groups sent to it, and a group sent nowhere shares the parts
no group claims. A part the shape does not have, as one misspelled, is warned
of in the console with the parts it has, and its groups are placed with the
rest.

**A model is read a column of cells at a time**, so one of a hundred thousand
triangles becomes a field in a moment. Any closed mesh works; a mesh with
holes is read as closed where it can be. A model served from another origin
needs that origin to allow it, as any `fetch` does. Use a model whose license
lets your readers copy it, since the examples a reader takes away name it.

## In three dimensions

**`threeDriver(box)` draws the graph in three dimensions** with three.js, to
be turned and looked into. The frame, the list, selection, names and signals
are the same as in two:

```sh
bun add three d3-force-3d
```

```js
import { connectGraph } from '@fusion.dev/helix-graph'
import { inflate, shapeFromPath } from '@fusion.dev/helix-graph/shapes'
import { threeDriver } from '@fusion.dev/helix-graph/three'

connectGraph(frame, threeDriver(box), {
  stencil: { ...inflate(shapeFromPath(path, 220, 170), { depth: 140 }), place: 'surface' as const },
})
```

- **A solid stencil draws the notes in the solid**: all through it, or, with
  `place: 'surface'`, in a thin shell just inside its edge, which is how a
  solid reads as the thing it is shaped like. **Each group is given a piece
  of the shape of its own**, as many places as it has notes, and each hub a
  piece of its group's, so no group is cut in two: on a knot, a group is a
  stretch of its tube, and on a brain, a region of it.
- **On a surface, the shape itself is drawn** just inside the notes, so what
  is behind it is hidden and the pointer finds only the notes in front.
  **Each region is washed in its notes' color**, a translucent stain that
  fades into the next region's, and glows in that color at the edge turning
  away. It is lit faintly from above, and a model's own surface is drawn,
  with every fold the field's cells are too coarse to hold.
- **Without a stencil, a layout runs in three dimensions** with d3-force-3d.
- **Dragging turns the graph, and the wheel and a pinch bring it nearer.** It
  turns slowly by itself for its first five seconds, stops for good the moment
  the reader handles it, and never turns for a reader who asks for less
  motion. Motion that starts by itself and runs longer than five seconds needs
  a pause control, and this one ends first.
- **The far side recedes.** Through a graph, its far notes are a little
  quieter than its near ones.
- **Edges are smooth at any density.** On a screen worked with a mouse, the drawing has half as many pixels again as the screen, at least two for each of the page's. On a touch screen it has the screen's own, at most two, so a phone draws less than half the pixels it did. Links are lines of a set width with smooth edges, where WebGL draws its own a device pixel wide.
- **Each group is named over its near side**, and a group's name moves a line
  where it would cover another's.
- **It draws only while something moves**: the reader's hands, the turning, a
  layout, or a glide. At rest it asks the browser for no frames at all, and it
  draws nothing while its box is out of view.
- **Every graph on a page shares six WebGL contexts.** A browser holds only
  about sixteen and drops the oldest past that. Past six, a graph far off
  screen gives its context back, the one away longest first, and takes it
  again within half a screen of coming into view. A graph whose context the
  browser restores is drawn again at once.

| `threeDriver` option | Default | What else it takes |
|---|---|---|
| `autoRotate` | `true` | `false` leaves the graph still until the reader turns it. It turns for five seconds at most |
| `density` | screen × 1.5, 2 to 3; on a touch screen, the screen's own, at most 2 | How many pixels the drawing has for each of the page's; fewer is faster on a slow GPU |
| `shape` | `circle` | `square` or `diamond`, for every note that does not say; a `ring` is drawn as a circle |
| `groupLabels` | `true` | `false` leaves each group unnamed |
| `layoutLimit` | `10000` | The longest a layout runs, in milliseconds |
| `surfaceShade` | `1` | From 0 to 1, how much of a shape's surface is shaded; less leaves a faint outline that still hides the far side |

## An isometric diagram

**`isometricDriver(box)` draws the graph as an isometric diagram in SVG**, for
architecture and flow diagrams. It needs no renderer:

```js
import { isometricDriver } from '@fusion.dev/helix-graph/isometric'

connectGraph(frame, isometricDriver(frame.querySelector('div')))
```

- Each note is a solid standing on a cell of the floor at its `x` and `y`. A
  diagram that gives no note a place is laid out in columns along its links,
  and a note added without one goes to the nearest free cell beside the notes
  it links to.
- A note's `shape` picks its solid: `square` a block, `circle` or `ring` a
  cylinder, and `diamond` a pyramid. Its size sets its height.
- Each face is shaded from the note's color, and each edge is drawn in an ink
  that contrasts with its face, so the darkest note still reads as a solid.
- Each group stands on a plate in its color, with its name written along the
  floor. Links run along the floor with an arrow halfway.
- The view frames the whole diagram, and frames it again when the box changes
  size until the reader pans or zooms. Drag to pan and use the wheel to zoom,
  as the frame's `gestures` allows.

- `turn` and `tilt` set where the diagram is seen from. `driver.turnBy(90)`
  brings the next corner round, `driver.turnTo({ tilt: 90 })` looks from
  straight above, and Shift with a drag turns and tilts it. The faces each
  solid shows, and their shading, follow the camera.

| `isometricDriver` option | Default | What else it takes |
|---|---|---|
| `flat` | `false` | `true` draws every note at no height |
| `groupLabels` | `true` | `false` leaves each group's plate unnamed |
| `shape` | `square` | `circle`, `ring` or `diamond`, for every note that does not say |
| `tilt` | `35.26` | The camera's height above the floor in degrees, from `15` to `90`, a plan from straight above |
| `turn` | `45` | The compass bearing the diagram is seen from, in degrees |

| `isometricDriver` method | What it does |
|---|---|
| `camera()` | Where the diagram is seen from now: `{ turn, tilt }` |
| `turnBy(degrees, animate)` | Turns the view by `degrees`. Animated unless `animate` is false or the reader asked for reduced motion |
| `turnTo({ turn, tilt }, animate)` | Moves the camera to a bearing, a height, or both |

## What it exports

| Import | What |
|---|---|
| `@fusion.dev/helix-graph` | `communitiesOf`, `connectGraph`, `diffGraph`, `fitToStencil`, `graphColorsFrom`, `groupByCommunity`, `linkKey`, `seedPositions`, and the types `ConnectGraphOptions`, `DrawnLink`, `DrawnNode`, `GraphChanges`, `GraphColors`, `GraphConnection`, `GraphDriver`, `GraphGroup`, `GraphLooks`, `GraphPoint`, `GraphReach`, `GraphStencil`, `GraphTone`, `GroupByCommunityOptions`, `LinkLook`, `NodeLook`, `SeedLink`, `SeedNode`, `ShapeField` and `StencilFrame` |
| `@fusion.dev/helix-graph/sigma` | `sigmaDriver(sigma, options)`, `sigmaOptions(overrides)`, the options to make the renderer with, and the types `HelixEdgeData`, `SigmaDriverOptions`, `SigmaGraph`, `SigmaLayout`, `SigmaOptionsOverrides` and `SigmaRenderer` |
| `@fusion.dev/helix-graph/cosmos` | `cosmosDriver(graph, box, options)`, and the types `CosmosDriverOptions` and `CosmosGraph` |
| `@fusion.dev/helix-graph/three` | `threeDriver(box, options)`, and the type `ThreeDriverOptions` |
| `@fusion.dev/helix-graph/isometric` | `isometricDriver(box, options)`, `ISOMETRIC`, the camera it starts from, and the types `Camera`, `IsometricDriver` and `IsometricDriverOptions` |
| `@fusion.dev/helix-graph/shapes` | `shapeFromTriangles`, `shapeFromSvg`, `shapeFromImage`, `shapeFromPath`, `shapeFromInside`, `inflate`, `sphere`, `torus`, `cuboid`, `onSphere`, `surfaceOf`, and the types `ImageOptions`, `ShapeField` and `TriangleOptions` |
| `@fusion.dev/helix-graph/model` | `shapeFromModel(source, options)`, which needs three.js |
| `@fusion.dev/helix-graph/snapshot` | `graphSnapshot(nodes, links, options)`, an SVG of the graph to paint before the renderer loads, and the types `GraphSnapshotOptions`, `SnapshotLink` and `SnapshotNode` |

**Sigma, cosmos.gl, three.js and d3-force-3d are optional peers, and graphology is the page's.** Each
driver types its renderer by the calls it makes on it, so a page brings
whichever version it has, and a spec holds those shapes to the real classes,
so a renamed method fails a typecheck here before it reaches a page. `@fusion.dev/helix-graph/sigma` imports
Sigma's rendering module for the line and arrowhead the links are drawn with,
which is why Sigma 4 is a peer dependency.

**Make the renderer with `sigmaOptions()`.** Sigma 4 takes the programs a
note and a link are drawn with, and the reducers that draw them as the frame
says, only when it is made, so `sigmaDriver` refuses a renderer made without
them. `sigmaOptions({ settings })` sets Sigma's own settings over Helix's.
Sigma draws no names: the driver names notes over the drawing, as it names
groups.

| `connectGraph` option | Default | What else it takes |
|---|---|---|
| `center` | `true` | `false` leaves the view where it is when a note is chosen in the list |
| `reach` | `links` | How far a selection reaches, which the drawing lights: `upstream`, every note a path of links leads from to the selected one, or `downstream`, every note a path leads to from it |
| `stencil` | none | A shape to draw the notes in: a field from `shapes`, `{ path, width, height }` or `{ inside, width, height }`, with `place`, `fill` or `surface`; `shell`, how thick a surface's shell is as a share of the shape's size, `0.04` by default; and `regions`, the part each group goes to |

| `sigmaDriver` option | Default | What else it takes |
|---|---|---|
| `layout` | none | A function that makes a layout for the graph, such as ForceAtlas2's worker |
| `material` | `flat` | `glass` or `frosted`, for every note that does not say |
| `shape` | `circle` | `square`, `diamond` or `ring`, for every note that does not say |
| `emphasis` | `solid` | `outlined` or `subtle`, for every note that does not say |
| `labels` | `'hover'` | `'hubs'` or `'all'`: which notes are named at rest |
| `groupLabels` | `true` | `false` leaves each group unnamed |
| `layoutLimit` | `10000` | The longest a layout runs, in milliseconds, about where 10,000 notes settle |

| `cosmosDriver` option | Default | What else it takes |
|---|---|---|
| `shape` | `circle` | `square` or `diamond`, for every note that does not say; a `ring` is drawn as a circle |
| `groupLabels` | `true` | `false` leaves each group unnamed |
| `layoutLimit` | `15000` | The longest a layout runs, in milliseconds |
| `spaceSize` | `4096` | The size of cosmos.gl's space, as its own `spaceSize` says |

## Working on it

```sh
bun run --filter @fusion.dev/helix-graph build
bun run --filter @fusion.dev/helix-graph test
```

The specs in `src/sigma/sigma-scene.dom.spec.ts` draw with Sigma in WebGL, so
they run in a browser only, with `bun run specs:browser graph`. They check that
the drawing frames and rings the note chosen in the list, and moves with the
frame's keys.
