/**
 * Starts the download of the preview's script once the page has loaded.
 *
 * The preview asks its page for `frame.js` only after the page's own scripts have
 * run and `frame.html` has arrived. This begins it before that, and leaves the
 * request in `helixPreviewFiles`, where Helix's relay takes it. The options are
 * the relay's own (`helix/styled/src/sandbox/relay.ts`).
 *
 * **After the page's `load`, not from its head.** From the head it shares a slow
 * line with the page's own files, and the first paint came 0.4 s later at 1.6 Mbit.
 *
 * The address is this build's, from `next.config.ts`. In development the frame is
 * rebuilt under a running server, which would start the script before last.
 */
export const PreviewScript = () => {
  const path = process.env.PREVIEW_SCRIPT
  return path ? (
    <script
      // biome-ignore lint/security/noDangerouslySetInnerHtml: our own address, written by the build
      dangerouslySetInnerHTML={{
        __html: `addEventListener('load',()=>{const u=new URL(${JSON.stringify(path)},location.origin).href,f=fetch(u,{credentials:'same-origin',mode:'same-origin',priority:'low',redirect:'error',referrerPolicy:'same-origin',signal:AbortSignal.timeout(50000)});f.catch(()=>{});(globalThis.helixPreviewFiles??={})[u]=f},{once:true})`,
      }}
    />
  ) : null
}
