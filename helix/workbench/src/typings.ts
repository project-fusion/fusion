/*
 * What `@fusion.dev/helix-workbench/jsx` is when a bundler asks: nothing.
 *
 * The entry holds typings, and `import '…/jsx'` in a module TypeScript
 * compiles is an import a bundler follows as well. Pointed at the `.d.ts`
 * itself, it stopped `next build` with a parse error, in Turbopack and in
 * webpack (Next.js 16.5.3, December 22, 2026).
 */
export {}
