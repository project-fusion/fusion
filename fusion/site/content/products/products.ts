/**
 * Where a product stands for a reader deciding whether to use it, said plainly
 * (the owner, December 13, 2026: "if we need to say 'coming soon' or 'alpha'
 * anywhere, do so"). One word and one badge style everywhere the product is
 * named: the Products menu, the drawer, and its page.
 */
export type ProductState = 'Released' | 'Beta' | 'Alpha' | 'Coming Soon'

/**
 * The tag tone for a state. A released product carries no tag at all: a tag
 * says a product is not done yet (the owner, December 13, 2026, who also ruled
 * out "Building" for the standard Coming Soon, Alpha and Beta).
 *
 * **One quiet tone for every state** (queue row 788, December 13, 2026): the
 * word says which state it is. A tan Alpha beside blue Betas drew the eye to
 * the tags ahead of the names they sit beside.
 */
export const stateAppearance = (_state: ProductState) => 'neutral' as const

/** Whether a product shows its state, which a released one does not. */
export const showsState = (state: ProductState) => state !== 'Released'

/**
 * A place inside a product worth putting in the masthead.
 *
 * Only destinations that exist. A panel is the one surface where a link to
 * nothing is indistinguishable from a link to something, because the reader
 * committed to the click before they could see what was behind it.
 */
export interface Destination {
  /**
   * Where it goes, and absent while it has nowhere to go yet: a row without
   * one is not a link, whatever its stage.
   */
  href?: string
  /**
   * The drawing on its tile in the masthead panel, where it has one.
   *
   * A destination with a picture is a tile and one without is a row in the
   * panel's text column. The split is Tesla's: the things you open and use get
   * a picture, and the things you read get a line. The name is the drawing's
   * in `site-nav/tiles.tsx`, which draws every tile.
   */
  picture?: string
  /**
   * The heading its row sits under in the panel's text column, where it is a
   * row: `Tools` for the things you open beside the tiles, `Docs` for the
   * pages you read. A tile carries none.
   */
  column?: string
  /**
   * The sentence under the name, which is what the panel is for.
   */
  summary: string
  /**
   * The stage it is at, where it is named and not yet finished.
   *
   * **The stage says where the work stands; the `href` says whether there is
   * anywhere to go**, and the two are separate. A row named before it exists
   * has a stage and no `href`, and does not pretend to be a link: nothing is
   * followed and it leaves the tab order, rather than being focusable and
   * inert. A row that is still being built and already has a page is a link
   * that carries its stage. Naming the modules before they exist is the point,
   * since the division of the product is the argument; letting one be pressed
   * would be the part that lied.
   *
   * **The real stage, never a softer word standing in for it.** `AGENTS.md`
   * says never to soften these, and the Cortex page two clicks away reports
   * the stage of each module. A menu saying otherwise disagrees with the page
   * as well as with the rule.
   */
  stage?: 'Active' | 'Building' | 'Declared'
  /**
   * The name on the row.
   */
  title: string
  /**
   * Whether the Products panel and the drawer list it under its product.
   *
   * The panel holds four products side by side, so each column keeps the
   * few places a reader goes to by name and leaves the rest to the product's
   * page and its sidebar.
   */
  menu?: boolean
}

/**
 * A product: the evocative half of the naming rule.
 *
 * Four of them, and there will not be many more. `AGENTS.md` reserves an evocative
 * name for a module carrying a differentiated idea, so this list grows only
 * when something earns one, and everything else stays descriptive and stays
 * out of here.
 */
export interface Product {
  /**
   * The side of the Products menu it sits on: `build`, what a team builds
   * with in code (Helix, Cortex, Maps), or `use`, the products a reader uses
   * as they are (Folio, Hartley). The owner's lead, December 13, 2026.
   */
  group: 'build' | 'use'
  /**
   * The two or three places a reader goes to by name, as quiet links under the
   * product's line in the menu and the drawer. Everything else is on the
   * product's page. Empty where the product's page is the only place yet.
   */
  places: { href: string; title: string }[]
  /**
   * A part of it with a state of its own, shown with its places under the
   * product's line: Cortex's hosted team memory, a beta by invitation while
   * Cortex itself is released.
   */
  part?: { href: string; state: ProductState; title: string }
  /**
   * The paragraph the landing page gives it.
   *
   * Separate from `summary` because the two are read at different distances: a
   * row in a panel gets one line and a card on the landing page gets an
   * argument. Both live here so neither can drift into contradicting the other.
   */
  body: string
  /**
   * What a reader can actually open inside it, and nothing they cannot.
   */
  destinations: Destination[]
  /**
   * Its page, which is also its vertical's page where the two collapse.
   */
  href: string
  /**
   * How a reader takes it, as the command they would run.
   *
   * Absent where there is nothing to install, which is the honest state for
   * anything still `Building` with no package behind it. The landing page says
   * so in words rather than showing an empty box, so a reader learns what is
   * ready by reading the same field either way.
   */
  install?: string
  /**
   * The license the package ships under, for the reader who is deciding whether
   * they may use it rather than whether to buy anything. Beside `install`,
   * because the two questions arrive together and neither is answered by prose
   * further down the page.
   */
  license?: string
  /**
   * The product's own mark, from `helix/icons`.
   *
   * One mark per column and none on the rows beneath it: three glyphs stacked
   * under a fourth mark read as a panel of icons rather than a panel of
   * destinations, and a mark on everything means nothing. The base layer already
   * expects this, and its row grid keeps the mark's column at `auto`, so a row
   * with nothing in it starts where the heading does.
   *
   * Monograms in the parent's construction: one rounded body with material
   * removed, two notches for Helix and one slot for Cortex. A pictogram of the
   * product's metaphor is the shape to avoid, since the parent it stands beside
   * is a geometric monogram.
   *
   * **A tile, and the letter is painted rather than cut out.** A mask would
   * make it a real hole, which is the same thing only while the mark sits on
   * white: anywhere else the hole takes the ground behind it, and a letter on a
   * colored field has to stay light on every ground it lands on.
   *
   * **The drawing carries no color decision.** The tile is a gradient between
   * `--logo-color-from` and `--logo-color-to` and the letter is
   * `--logo-color-knockout`, each falling back to what the wordmark uses, which
   * is why the panel can render these as a near-black tile on a light ground
   * and a near-white one on a dark ground without a second asset: `site.css`
   * sets the three hooks and the drawing never moves. A monotone variant taking
   * `currentColor` is the wrong shape of solution, because it answers in the
   * drawing a question the hooks already answer in the stylesheet.
   *
   * The tile carries its own padding, so its letter is 58% of its box, which is
   * why `site.css` sizes it `icon-md` where the base layer says `icon-sm`: a
   * bare glyph fills its own box and this does not.
   */
  mark: string
  /**
   * The evocative name, which is what the masthead says.
   */
  name: string
  /**
   * Its one-word job, worn as the column's subtitle. `The DNA`, `The mind`.
   */
  role: string
  /**
   * What is true of it today, carried into the panel rather than left at the
   * door. A megamenu is the first thing a reader sees, so it is the first
   * place the state has to be legible.
   */
  state: ProductState
  /** A line beside the state where the owner set one, such as a date. */
  stateNote?: string
  /**
   * One line, for the panel's column head and the landing page's card.
   */
  summary: string
}

/**
 * The products, in the order the Products menu lists them.
 *
 * **The masthead names each product's vertical, and the panel names what is
 * in it.** Design and Agents say what kind of thing is there to a reader who
 * has not met Helix or Cortex yet. The rows say what each thing does, and the
 * product's own name appears once, on the first row. A product with pictured
 * destinations gets its own panel, a band of tiles beside a column of text
 * links. A product with none is a plain link to its page until it has pages to
 * tile: today that is Cortex.
 *
 * Cortex's rows are its three modules by what each does. Engram, Trace and
 * Recall keep their names on the Cortex page, where each is described, and
 * each row links to its cell there. A module named before it has anywhere to
 * go takes no `href`, and keeps its stage until it is finished.
 */
export const PRODUCTS: Product[] = [
  /* **Folio and Hartley lead**, because they are what a reader can use or join
     without writing code: the order of the Products menu, the drawer and the
     footer (launch plan D9, December 11, 2026). Folio is "Folio" (the owner,
     December 13, 2026, in place of D12's interim name). Its actions go to
     folio.fusion.dev, and the app a workspace lives in is reached by Sign In
     and never marketed (D8). */
  {
    body: 'A smart, easy CMS. Edit your site in forms or by clicking the page itself, ask the assistant for a change and approve it, and every published change is a commit in your site’s own repository.',
    destinations: [],
    group: 'use',
    href: '/folio',
    mark: 'folio',
    name: 'Folio',
    places: [
      { href: 'https://folio.fusion.dev', title: 'Join the Waitlist' },
      { href: '/folio#content', title: 'Content' },
    ],
    role: 'The CMS',
    /* Invitation-only from mid-January (launch plan D4); no later date is
       promised here. */
    state: 'Beta',
    stateNote: 'Invitation-only from mid-January',
    summary: 'A smart, easy CMS for your website.',
  },
  {
    body: 'An agent that works with any model and records every step. Hartley answers, researches, and works in your files, by text or voice.',
    destinations: [],
    group: 'use',
    href: '/hartley',
    mark: 'hartley',
    name: 'Hartley',
    places: [
      { href: '/hartley#models', title: 'Any Model' },
      { href: '/hartley#control', title: 'Voice and Approvals' },
    ],
    role: 'The agent',
    /* In alpha on macOS, with nothing to download until signed builds exist,
       so its page asks a reader to join the alpha. */
    state: 'Alpha',
    summary: 'An agent that works with any model and records every step.',
  },
  {
    body: 'A design system of web components. Helix computes a full color palette from your brand color, and every component uses the same tokens, so your interface stays consistent.',
    destinations: [
      /* **The tiles: what Helix ships.** The catalog of components, and the
         two things built with it, Maps and Graph, each a picture in the band.
         The tools and the pages are the column beside them: Sandbox and the
         theme builder are how you work with the components, and are opened
         as often as the catalog is, so they keep rows of their own beside
         it, under a heading that says what they are. */
      {
        href: '/design/components',
        menu: true,
        picture: 'components',
        summary: 'Helix: every component and its API.',
        title: 'Design System',
      },
      /* A part of Helix rather than a third product: its argument is Helix's,
         a map in the page's theme that a screen reader can find, and without
         Helix it is MapLibre and somebody's tiles. */
      {
        href: '/maps',
        picture: 'map',
        summary: 'Maps in your brand’s colors.',
        title: 'Maps',
      },
      /* Beside Maps, for Maps' reason: its argument is Helix's, a graph in
         the page's theme with a list of every note beside it, and without
         Helix it is Sigma.js, cosmos.gl, or three.js and somebody's data. */
      {
        href: '/design/graph',
        menu: true,
        picture: 'graph',
        summary: 'Graphs in 2D and 3D.',
        title: 'Graph',
      },
      /* **The column, and Docs leads it**: the panel is where a reader
         arrives, and the front door comes before the tools.

         **`/design/docs`, not `/design/docs/introduction`.** That route derives
         the first page of the first section rather than naming one, so a deep
         link here would hardcode the single thing it exists to compute, and the
         masthead would be the last place still pointing at the old front page
         the day the order changes. The two after it are the pages a reader
         arrives wanting by name: how to install it, and how the palette is
         computed, which is the idea the whole system rests on. Named pages
         with their own slugs, so a link to each is a link to a thing and
         never to a position in a list. */
      {
        column: 'Docs',
        href: '/design/docs',
        menu: true,
        summary: 'How to install and use Helix.',
        title: 'Introduction',
      },
      {
        column: 'Docs',
        href: '/design/docs/installation',
        summary: 'What to install, in order.',
        title: 'Installation',
      },
      {
        column: 'Docs',
        href: '/design/docs/theming',
        summary: 'Tokens from your brand color.',
        title: 'Deriving a Theme',
      },
      {
        column: 'Tools',
        href: '/design/sandbox',
        menu: true,
        summary: 'Edit code, see the result.',
        title: 'Sandbox',
      },
      {
        column: 'Tools',
        href: '/design/theme',
        menu: true,
        summary: 'A palette from your brand.',
        title: 'Theme Builder',
      },
      /* A tool with no page of its own: `helix visual` is a command, and its
         page is the one that documents it. */
      {
        column: 'Tools',
        href: '/design/docs/visual-testing',
        summary: 'Compare pages with baselines.',
        title: 'Visual Testing',
      },
    ],
    group: 'build',
    href: '/helix',
    install: 'bun add @fusion.dev/helix',
    license: 'MIT',
    mark: 'helix',
    name: 'Helix',
    places: [
      { href: '/design/components', title: 'Components' },
      { href: '/design/docs', title: 'Docs' },
      { href: '/design/sandbox', title: 'Sandbox' },
    ],
    role: 'The DNA',
    state: 'Released',
    summary: 'A design system of web components, themed from your brand color.',
  },
  {
    body: 'A memory and provenance layer for AI systems. Cortex records what a system knows, where each fact came from, and how far to trust it. The record stays when you replace the model.',
    /* Engram, Trace and Recall, the three modules that have earned an
       evocative name per `AGENTS.md`, listed by what each does. The `cortex`
       command line ships all three, and each links to its own cell on the
       Cortex page, which carries the name. */
    destinations: [
      {
        href: '/cortex',
        summary: 'Memory and provenance for AI systems.',
        title: 'Cortex',
      },
      {
        href: '/cortex#engram',
        menu: true,
        stage: 'Active',
        summary: 'What a system keeps, and for how long.',
        title: 'Memory',
      },
      {
        href: '/cortex#trace',
        menu: true,
        stage: 'Active',
        summary: 'Where each fact came from.',
        title: 'Provenance',
      },
      {
        href: '/cortex#recall',
        menu: true,
        stage: 'Active',
        summary: 'What to give a model, and why.',
        title: 'Context',
      },
    ],
    group: 'build',
    href: '/cortex',
    install: 'npm install --global @fusion.dev/cortex-cli',
    mark: 'cortex',
    name: 'Cortex',
    /* Released: open source and published (the owner, December 13, 2026).
       Its hosted team memory opened on December 13, 2026 as a beta, by
       invitation, which its row on the pricing page says. */
    part: { href: '/pricing#cortex', state: 'Beta', title: 'Team Memory' },
    /* Docs, then the hosted team memory as its `part`: one row with the
       tag. The example trace is on the Cortex page, a scroll from its top. */
    places: [{ href: '/cortex/docs', title: 'Docs' }],
    role: 'The mind',
    state: 'Released',
    summary: 'Memory and provenance for AI systems, kept when you change models.',
  },
  /* **Maps, a product of its own** under Design (the owner, December 13,
     2026), in beta: its tiles at tiles.fusion.dev work today and are free,
     and its price comes later. It has no mark yet. */
  {
    body: 'Maps in your brand’s colors, from Helix components, on tiles we host. Free during the beta.',
    destinations: [],
    /* **Developer Tools** (queue row 778, December 13, 2026): you add Maps to your
       own site with code, as you add Helix, so it sits beside Helix. */
    group: 'build',
    href: '/maps',
    mark: 'maps',
    name: 'Maps',
    places: [
      { href: '/maps#get-started', title: 'Get Started' },
      { href: '/design/theme?layout=map', title: 'Theme Builder' },
    ],
    role: 'The map',
    state: 'Beta',
    summary: 'Maps in your brand’s colors, on tiles we host.',
  },
]

/**
 * The two sides of the Products menu, in the order they read: Developer Tools
 * and Apps, named by the owner on December 13, 2026 (they were Build With and
 * Use).
 */
export const GROUPS = [
  { id: 'build', title: 'Developer Tools' },
  { id: 'use', title: 'Apps' },
] as const
