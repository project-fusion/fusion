import { faceFile, faceStyles, isFace, sampleStyles } from '@/utils/faces/google-faces'

/**
 * The theme builder's typefaces, read from Google and served from this site,
 * so Google never sees a visitor's address and the content policy names none
 * of its hosts.
 *
 * - `sample.css` declares two letters of a family, for the sample in the list.
 * - `face.css` declares the whole family, for the page being themed.
 * - `<name>.woff2` is a file that `face.css` names.
 *
 * **Any origin can read them**, because the builder's preview is a sandboxed
 * frame whose requests arrive as `Origin: null`. **A failure is not kept**, so
 * a sample that failed once is asked for again.
 */
const DAY = 86_400

/** A stylesheet for a day. A file for a year, since its name changes when it does. */
const kept = (type: string) => ({
  'access-control-allow-origin': '*',
  'cache-control':
    type === 'font/woff2'
      ? `public, max-age=${DAY * 365}, s-maxage=${DAY * 365}, immutable`
      : `public, max-age=${DAY}, s-maxage=${DAY}`,
  'content-type': type,
})

const refused = (status: number) =>
  new Response(null, {
    headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
    status,
  })

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ face: string; file: string }> },
) {
  const { face, file } = await params
  if (!isFace(face)) {
    return refused(404)
  }
  if (file === 'sample.css' || file === 'face.css') {
    const css = await (file === 'sample.css' ? sampleStyles(face) : faceStyles(face))
    return css ? new Response(css, { headers: kept('text/css; charset=utf-8') }) : refused(502)
  }
  const name = /^([0-9a-f]{20})\.woff2$/.exec(file)?.[1]
  const font = name && (await faceFile(face, name))
  return font ? new Response(new Uint8Array(font), { headers: kept('font/woff2') }) : refused(404)
}
