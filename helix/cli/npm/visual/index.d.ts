import type { Page } from 'playwright'

/** A color scheme a shot is taken in, declared on the page and emulated both. */
export type Scheme = 'dark' | 'light'

/** One picture of every entry. */
export interface Shot {
  /** The viewport's height in pixels. The picture is the full page either way. 800 when not given. */
  height?: number
  /** Names the shot in the report, in exceptions and, unless `suffix` is given, in the baseline's file name. */
  name: string
  /** The color scheme the page is told it has. */
  scheme: Scheme
  /** What the baseline's file name carries after its stem. `.<name>` when not given, so `preview.phone.png`. */
  suffix?: string
  /** The viewport's width in pixels, set on `body` by the harness too. */
  width: number
}

/** One color for each scheme. */
export interface Pair {
  /** The color in the dark scheme. */
  dark: string
  /** The color in the light scheme. */
  light: string
}

/** The ground, the ink and the inset the harness sets on `body`. */
export interface Harness {
  /** The page's background. `#fff` and `#000` when not given. */
  ground?: Pair
  /** The page's text color. `#000` and `#fff` when not given. */
  ink?: Pair
  /** Pixels between the page's edge and its content. 24 when not given. */
  padding?: number
}

/** How a shot is compared with its baseline. */
export interface Diff {
  /**
   * `pixel` counts the pixels past `threshold`, and is the default. `perceptual` scores structural
   * similarity, for photographs and gradients whose pixels move a shade on every render.
   */
  mode?: 'perceptual' | 'pixel'
  /** Pixels a shot may differ by and still pass, in the pixel mode. 0 when not given. */
  pixels?: number
  /** The lowest structural similarity a shot may score and pass, in the perceptual mode, from 0 to 1. 0.99 when not given. */
  ssim?: number
  /** How far apart two colors may be and still be one pixel, from 0 to 1. 0.1 when not given. */
  threshold?: number
}

/** HTML files from a glob, each pictured inside a document the harness writes. */
export interface HtmlSource {
  /** The diff for this source's shots, in place of the config's. */
  diff?: Diff
  /**
   * Relative requests from a page answered by another file in its directory,
   * with `{stem}` for the page's own file name without its extension:
   * `{ 'styles.css': '{stem}.css' }`.
   */
  files?: Record<string, string>
  /**
   * Which files under `root` are entries. `*` matches within a path segment,
   * `**` matches any number of directories, and `{name}` is the one segment
   * that names the entry: `{name}/.examples/preview.html`.
   */
  glob: string
  /** The harness's colors and inset, or `false` to picture the file as it is. */
  harness?: boolean | Harness
  /** Picks this source out of the others. */
  kind: 'html'
  /** The first half of each entry's id, `<name>/<entry>`. One word. */
  name: string
  /** Where the glob starts, relative to the config. */
  root: string
  /** URLs of scripts the page loads, each with `defer`, after the harness style. */
  scripts?: string[]
  /** URLs of stylesheets the page links, before the harness style. */
  styles?: string[]
}

/** What every source on a server shares. */
interface Served {
  /** The directory each entry's baselines are written in, relative to the config. */
  baselines: string
  /** The directory `start` runs in, relative to the config. */
  cwd?: string
  /** The diff for this source's shots, in place of the config's. */
  diff?: Diff
  /** The first half of each entry's id, `<name>/<entry>`. One word. */
  name: string
  /**
   * A shell command that starts the server, run only when nothing answers at `url`, and stopped
   * when the run ends. Left out, the server has to be running already.
   */
  start?: string
  /** Seconds to wait for the server to answer after `start`. 120 when not given. */
  timeout?: number
  /** The server's address, `http://localhost:3000`. */
  url: string
}

/** A route with something to say about itself. */
export interface Route {
  /** The name its baselines take. Taken from `path` when not given. */
  name?: string
  /** The route's path on the server. */
  path: string
  /** Waited for on this route, in place of `settle.selector`. */
  selector?: string
  /**
   * The status the route answers on purpose, such as 404 for a not-found page. Any other answer
   * fails it. When not given, any status of 400 or above fails it.
   */
  status?: number
}

/** Pages of any server, by route or from its sitemap. */
export interface ServerSource extends Served {
  /** Picks this source out of the others. */
  kind: 'server'
  /** Routes to picture, each a path or a {@link Route}. `/` is named `index`. */
  routes?: (string | Route)[]
  /** A sitemap's path on the server, `/sitemap.xml`, whose every route is pictured too. */
  sitemap?: string
}

/** Stories from a running Storybook, read from its `index.json`. */
export interface StorybookSource extends Served {
  /** Stories carrying one of these tags are left out. */
  exclude?: string[]
  /** Only stories carrying one of these tags, when any are given. */
  include?: string[]
  /** Picks this source out of the others. */
  kind: 'storybook'
}

/** Entries listed in a JSON file: an array of `{ id, url }`, each `url` relative to the server. */
export interface CatalogSource extends Served {
  /** The catalog file, relative to the config. */
  catalog: string
  /** Picks this source out of the others. */
  kind: 'catalog'
}

/** One side of a pair: a document the harness writes, or a page at an address. */
export interface Side {
  /** The markup of the page's body. */
  body?: string
  /** The directory relative requests from the page resolve in. Nothing is served beside a side with none. */
  dir?: string
  /** Why the side could not be built, such as a server render that threw. The pair fails with it, unpictured. */
  error?: string
  /** Relative requests answered by another file in `dir`: `{ 'styles.css': 'preview.css' }`. */
  files?: Record<string, string>
  /** Markup placed after the harness style and before the deferred scripts, such as a style of the side's own. */
  head?: string
  /** URLs of scripts the page loads, each with `defer`. */
  scripts?: string[]
  /** URLs of stylesheets the page links, before the harness style. */
  styles?: string[]
  /** A page to load in place of a document, such as a server-rendered route. */
  url?: string
}

/** Two sides of one entry, compared with each other. */
export interface Pair {
  /** The first side. */
  a: Side
  /** The second side. */
  b: Side
  /** What the pair is packed into shards and timed by, such as its component family. Its name when not given. */
  group?: string
  /** The second half of the pair's id, `<source>/<name>`. May contain `/`. */
  name: string
}

/** What a pairs source's `prepare` returns: its pairs, or its pairs with files to serve and a note to print. */
export type Prepared =
  | Pair[]
  | {
      /** A sentence printed with the run, such as what a scoped run left out. */
      note?: string
      /** The pairs. */
      pairs: Pair[]
      /** URL paths served from absolute paths on disk, such as a directory of bundles. */
      serve?: Record<string, string>
    }

/**
 * Entries with two sides, compared with each other at every shot and with no baseline: React against
 * plain HTML, a server render against a client render, a framework wrapper against the element it wraps.
 * Both sides render on one machine seconds apart, so the platform cancels out and nothing is committed.
 */
export interface PairsSource {
  /**
   * Called on each side's page after its first shot. Returns problems that fail the pair, or none.
   * `console` is every message the page logged.
   */
  check?: (context: {
    /** Every console message the page logged, in order. */
    console: { text: string; type: string }[]
    /** The pair, and `side`, the label of the side on the page. */
    entry: Entry & { side: string }
    /** The Playwright page. */
    page: Page
  }) => Promise<string[] | undefined> | string[] | undefined
  /** Whether the two sides' pictures are compared. `true` when not given. */
  compare?: boolean
  /** The diff for this source's shots, in place of the config's. */
  diff?: Diff
  /**
   * Which console errors fail a pair. `new`, an error the second side logs and the first does not, is the
   * default. `any` counts every error on either side, and `ignore` none.
   */
  errors?: 'any' | 'ignore' | 'new'
  /** The harness's colors and inset, or `false` to picture each side as it is. */
  harness?: boolean | Harness
  /** Picks this source out of the others. */
  kind: 'pairs'
  /** What the two sides are called in a report. `['a', 'b']` when not given. */
  labels?: [string, string]
  /** The first half of each entry's id. One word. */
  name: string
  /**
   * Builds the pairs. `changed` is the git ref `--changed` named, for a source that decides what a change
   * since it reaches.
   */
  prepare: (context: {
    /** The git ref `--changed` named, when it was given. */
    changed?: string
  }) => Promise<Prepared> | Prepared
}

/** Any source of entries. */
export type Source = CatalogSource | HtmlSource | PairsSource | ServerSource | StorybookSource

/** An entry as `inspect` sees it. */
export interface Entry {
  /** The HTML file, absolute, for an entry from an HTML source. */
  file?: string
  /** `<source>/<name>`, unique across the run. */
  id: string
  /** What the glob named it. */
  name: string
  /** The name of the source it came from. */
  source: string
  /** The page's address, for an entry on a server. */
  url?: string
}

/** A run of `inspect.run`, collected for `inspect.report`. */
export interface Inspected<Result = unknown> {
  /** The entry that was inspected. */
  entry: Entry
  /** What `run` returned. */
  result: Result
}

/** Checks of your own on each page, after its first picture. */
export interface Inspect<Result = unknown> {
  /**
   * Called once at the end of the run with every result. Return `{ failed: true }` to fail the run.
   */
  report?: (
    runs: Inspected<Result>[],
    context: {
      /** Whether the run is `helix visual update`. */
      update: boolean
    },
  ) => Promise<{ failed?: boolean } | undefined> | { failed?: boolean } | undefined
  /** Called on the page that was pictured, after its first shot. What it returns is kept for `report`. */
  run: (context: {
    /** The entry on the page. */
    entry: Entry
    /** The Playwright page. */
    page: Page
  }) => Promise<Result> | Result
}

/** One exception to the comparison, with the reason it exists. */
export interface Exception {
  /** A second kept picture for the shot, `<stem><suffix>.alternate.png` beside its baseline: a capture that differs from the baseline and matches it passes, named in every run. For a shot that draws one of two ways on the machines a check runs on. Names a `shot`. */
  alternate?: boolean
  /**
   * Page checks whose findings on this entry are excused, by name: `clipped`, `code`, `contrast` or
   * `overlap`. Each fails the run once its check finds nothing on the entry.
   */
  checks?: Array<'clipped' | 'code' | 'contrast' | 'overlap'>
  /** A known difference between a pair's two sides, tolerated however large. It fails the run once the two match on two takes. */
  differs?: boolean
  /** An entry's id, `styled/aura`, or its name in every source, `aura`. */
  entry: string
  /** What was measured to justify it, said beside it in every run. */
  measured?: string
  /** How many pixels the shot may differ by. An exception whose shot stops differing fails the run. */
  pixels?: number
  /** Why the exception exists. */
  reason: string
  /** One shot by name, or every shot of the entry when not given. */
  shot?: string
  /** A surface that cannot hold still: never pictured, and named in every run as skipped. */
  unstable?: boolean
}

/** A `visual.config.ts`. */
export interface Config {
  /**
   * Whether each entry's accessibility snapshot, Playwright's `ariaSnapshot()` of its page, is kept beside
   * its baselines as `<stem>.aria.yml` and compared as text. A lost label fails even when no pixel moved.
   * `{ hide }` keeps it and leaves out the elements its selectors name, as `mask` does, for what is read
   * aloud and never drawn, which `mask` would paint over by its box.
   */
  aria?: boolean | { hide: string[] }
  /** Checks run on each entry's page after its first shot, which need no baseline. */
  checks?: {
    /**
     * A code block that draws all of its text in one color, as a highlighter that failed leaves it. `true`
     * reads `pre code` and a `pre` with no `code`; give `selector` for code blocks of your own, and
     * `minimum`, 20 when not given, for the fewest characters a block holds before it is judged.
     */
    code?: boolean | { minimum?: number; selector?: string }
    /**
     * A box under `overflow: hidden` or `clip` that cuts off its own text, where no `text-overflow` or line
     * clamp says it means to. Only words that cross the box's edge count, so slides scrolled wholly out of
     * view do not. `ignore` names elements the check leaves alone, with everything inside them.
     */
    clipped?: boolean | { ignore?: string[] }
    /**
     * Each ink against the ground it is painted on, in every color scheme the shots picture, against WCAG
     * 2.1 AA: `target`, 4.5, for text, and `component`, 3, for icons, for text hidden from the accessibility
     * tree, and for text from `large` pixels, 24, or from `largeBold` when bold, 18.66. A ground behind a
     * picture, a video or a background image is not one color, and is not judged. `rules` are colors that
     * draw a line that separates, held to no target.
     */
    contrast?:
      | boolean
      | {
          component?: number
          ignore?: string[]
          large?: number
          largeBold?: number
          rules?: string[]
          target?: number
        }
    /**
     * Two boxes of text or controls that draw over each other in the flow. A box positioned absolutely,
     * fixed or sticky, given a `z-index`, transformed, floated or in the top layer is placed on purpose, and
     * leaves the pair alone.
     */
    overlap?: boolean | { ignore?: string[] }
  }
  /** How a shot is compared with its baseline, unless its source sets its own. */
  diff?: Diff
  /** Exceptions to the comparison, each with its reason. */
  exceptions?: Exception[]
  /** Where the environment fingerprint is kept, relative to the config. `visual.fingerprint.json` when not given. */
  fingerprint?: string
  /** Checks of your own on each page, after its first picture. */
  inspect?: Inspect
  /**
   * Custom elements manifests, `custom-elements.json`, relative to the config. A change traced to a custom
   * element names the file its manifest says defines it.
   */
  manifest?: string[]
  /**
   * Selectors whose elements are painted over in one fixed color in every picture and left out of every
   * accessibility snapshot, for what changes on its own and says nothing about the page, such as a version
   * number or a date. A mask paints over its elements' boxes and whatever is drawn over them, and a run
   * names a mask that matches nothing on a page or only elements with no box.
   */
  mask?: string[]
  /**
   * `origin` refuses every request off the harness origin, and is the default. `open` lets them
   * through. `{ allow }` refuses them but those to the hosts it lists, each a host or `*.` and a
   * domain. A run names every request it refused, in its log and in `run.json`.
   */
  network?: 'open' | 'origin' | { allow: string[] }
  /** `linux` takes and compares baselines on Linux alone, and is the default. `any` compares wherever it runs. */
  platform?: 'any' | 'linux'
  /** Where each run writes its report and `run.json`, relative to the config. `.helix/visual` when not given. */
  report?: string
  /** How your project retakes its baselines, said when a run fails. */
  retake?: string
  /** URL paths the harness serves from disk, relative to the config. A path ending in `/` serves a directory. */
  serve?: Record<string, string>
  /** What the harness waits for before each picture. */
  settle?: {
    /**
     * Only custom elements whose tag starts with this are awaited, and one left undefined fails the
     * entry. Set it for a framework that writes hyphenated tags and never defines them, such as
     * Angular's component tags. Every custom element when not given, except a tag a script gave a
     * shadow root while nothing defined it, which is a plain host, as Next.js's
     * `next-route-announcer` is.
     */
    elements?: string
    /**
     * A property each element may carry holding a promise that resolves when it has rendered. A run
     * waits 5 seconds, then names the tags still waiting and takes the picture.
     */
    readyProperty?: string
    /**
     * A selector that matches once a page has drawn what it draws late, such as a map's tiles, for a
     * page that sets an attribute or adds an element when it is done. Each entry waits for it after
     * it loads, and fails when nothing matches in time.
     */
    selector?: string
    /** Seconds to wait for `selector`. 30 when not given. */
    timeout?: number
  }
  /** How `--shard` packs entries into shards. */
  shard?: {
    /** Measured seconds by entry name. */
    cost?: Record<string, number>
    /** Seconds a shot is taken to cost where `cost` names nothing. 1 when not given. */
    perShot?: number
  }
  /** The pictures taken of every entry. A wide width, a phone width and dark when not given. */
  shots?: Shot[]
  /** Where entries come from. */
  sources: Source[]
  /**
   * A stylesheet applied while each picture is taken and removed after, to hold still what `mask` alone
   * cannot, such as a masked element whose width follows its text.
   */
  style?: string
  /** A file to write the seconds each entry name took, relative to the config. */
  timings?: string
  /**
   * A model that explains each group of changes a failed run found, as intended, unintended or unclear. It
   * never approves a baseline. Off when not given, and then no run makes a network call. Only words are sent
   * unless `images` is `true`.
   */
  triage?: {
    /** How many groups are asked about, the largest first. 10 when not given. */
    groups?: number
    /** Whether the baseline and capture of each group's largest region are sent, cropped. */
    images?: boolean
    /** The model. `claude-opus-5-5` for `anthropic` when not given; required for `ollama`. */
    model?: string
    /** `anthropic`, through the optional peer `@anthropic-ai/sdk`, or `ollama`, on an endpoint of your own. */
    provider?: 'anthropic' | 'ollama'
    /** The Ollama endpoint. `http://127.0.0.1:11434` when not given. */
    url?: string
  }
}

/** Returns the config unchanged, typed. */
export declare const defineConfig: (config: Config) => Config
