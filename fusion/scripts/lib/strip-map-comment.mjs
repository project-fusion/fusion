/**
 * A built file without the comment naming its source map.
 *
 * **Only the comment on the file's last line, and only one naming a `.map`
 * file.** The compiler writes `//# sourceMappingURL=<file>.map` as a file's
 * last line and nowhere else. A pattern that took the comment off any line
 * also took it out of code: `@fusion.dev/helix`'s sandbox built a module whose
 * last line was a `//# sourceMappingURL=data:` comment, in a template literal,
 * and from 0.184.0 every release cut that line out of `compile.js`, which left
 * the file unparseable and with it every import of the package's root.
 */
export const stripMapComment = (code) =>
  code.replace(/\n?\/\/# sourceMappingURL=[^\n]*\.map[ \t]*\n?$/, '')

/**
 * Whether a built file holds a source map comment besides the one on its last
 * line, such as inside a string.
 *
 * **A CDN that bundles a package cuts it there.** jsDelivr minifies the file,
 * then takes out each such comment to the end of its line, with the code that
 * follows it. Every `@fusion.dev/helix/+esm` up to 0.316.2 failed to parse for
 * one string. Code that has to write the comment joins its name as it runs:
 * `['source', 'MappingURL'].join('')`.
 */
export const holdsMapComment = (code) => /\/\/[#@] ?sourceMappingURL=/.test(stripMapComment(code))
