# __PROJECT_NAME__

React and TypeScript on Vite, with [Helix](https://fusion.dev/design).

```sh
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the app at http://localhost:5173 |
| `npm run build` | Builds it for production, into `dist` |
| `npm run preview` | Serves the production build on this computer |
| `npm run scan` | Checks your code against the Helix you installed |
| `npm run diagnostics` | Prints what Helix finds on the page you have open, while `npm run dev` runs |

## Where to Start

| File | What it holds |
|---|---|
| `src/main.tsx` | The import that registers the Helix elements |
| `src/app.css` | Your own styles, loaded after Helix's. Set `--helix-seed-brand` on `:root` here to use your brand color |
| `public/favicon.svg` | The icon in the browser tab. Replace it with yours |

`src/main.tsx` registers every Helix element, so a production build includes
them all. Before you publish, import only the families you use there, such as
`@fusion.dev/helix/button`.

The three pages in `src` are examples. Change or delete them.

- [Components](https://fusion.dev/design/components)
- [Theming](https://fusion.dev/design/docs/theming)
