# @fusion.dev/helix-templates

The Helix starter templates, as data. Read by `helix new` and by
`npm create @fusion.dev/helix-app`, which are one capability behind two doors.

```sh
npm create @fusion.dev/helix-app@latest
```

You are unlikely to install this package yourself. It exists so that the thing
that would drift between those two doors, the templates, is one artifact rather
than two copies, and so that a template is versioned with the components it was
written against.

| Template | What it is |
|---|---|
| `react-vite` | React and TypeScript on Vite. The shortest path to a running app. |
| `react-nextjs` | React and TypeScript on the Next.js App Router, the three pages as real routes. |
| `expo-router` | React and TypeScript on Expo Router: one app for the web, iOS, and Android. |
| `vue-vite` | Vue and TypeScript on Vite. |
| `angular` | Angular and TypeScript on the Angular CLI. |
| `svelte-vite` | Svelte and TypeScript on Vite. |
| `solid-vite` | Solid and TypeScript on Vite. |

Every web template lays down the same three pages, in the same order and with
the same copy:

- a landing page saying what is installed and where it is documented;
- an overview holding a sorted, paged, selectable data table;
- a form whose controls a `<form>` reads with `FormData`, because they are real
  form participants.

What differs between them is what each framework requires. `bun run
smoke:scaffold` builds every template and holds what each renders to React on
Vite's, in markup and in pictures, so a template that drifts fails CI.

`expo-router` is an app for the web, iOS, and Android, with an App Header
over its own routes, so `smoke:scaffold` builds it and compares it with
nothing. Its build checks that its theme files for the web and for a phone
are what its `helix.json` builds, checks the web's types and the phone's, and exports the
website.

Each one starts Helix diagnostics in development, checked against the lint data
of the Helix it installed. A production build never loads them. Every build but
Angular's leaves them out, and Angular's writes them to a file of their own that
the page never requests.

**There is no build-free HTML template**, and that is a fact about the packages
rather than an omission. `@fusion.dev/helix`'s published entry re-exports bare
specifiers (`@fusion.dev/helix-core`, ninety-odd `@fusion.dev/helix-headless/*`
subpaths, `lit` and its own graph) none of which a browser resolves without an
import map covering all of it, and an import map that large is a build artifact
wearing a template's clothes. A page with no build step loads the elements from
a CDN that rewrites the graph, as the Without a Bundler docs page shows.

## Reading it yourself

```js
import { findTemplate, HELIX_VERSION, PROJECT_NAME, templates } from '@fusion.dev/helix-templates'
```

`templates` is the register, in the order a chooser should offer them. Each entry
names the files a scaffolder substitutes in: `PROJECT_NAME` becomes the project's
own name, and `HELIX_VERSION` becomes this package's version, which is the Helix
the templates were published with. The payloads sit under `templates/<id>/` in
this package.

Each template carries its ignore file as `gitignore`, because npm leaves a file
named `.gitignore` out of a published package. A scaffolder writes it into the
project as `.gitignore`.

**The named files are named rather than discovered.** Scanning every file for the
placeholder would rewrite a template that merely mentions it in prose, and a
rename that missed a file would ship rather than fail. The register is held to the
directories by this package's own spec, in both directions.

MIT
