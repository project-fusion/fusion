# __PROJECT_NAME__

React and TypeScript on Next.js, with [Helix](https://fusion.dev/design).

```sh
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app at http://localhost:3000 |
| `npm run build` | Builds it for production, into `.next` |
| `npm run start` | Serves the production build |
| `npm run scan` | Checks your code against the Helix you installed |
| `npm run diagnostics` | Prints what Helix finds on the page you have open, while `npm run dev` runs |

## Where to Start

| File | What it holds |
|---|---|
| `app/helix-elements.tsx` | The import that registers the Helix elements |
| `app/app.css` | Your own styles, loaded after Helix's. Set `--helix-seed-brand` on `:root` here to use your brand color |
| `app/icon.svg` | The icon in the browser tab. Replace it with yours |

`app/helix-elements.tsx` registers every Helix element, so a production build
includes them all. Before you publish, import only the families you use there,
such as `@fusion.dev/helix/button`.

The three pages in `app` are examples. Change or delete them.

- [Components](https://fusion.dev/design/components)
- [Theming](https://fusion.dev/design/docs/theming)
