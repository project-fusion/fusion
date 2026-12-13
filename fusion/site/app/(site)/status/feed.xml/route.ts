import { INCIDENTS } from '@/content/status/incidents'
import { absolute } from '@/utils/site/site'

/*
 * The status page's incidents as an Atom feed, so a customer can subscribe in
 * any feed reader, or route it to Slack or email with a feed integration. Built
 * with the site: an incident is an entry in `content/status/incidents.ts`, so
 * a new one ships in a deploy.
 */
export const dynamic = 'force-static'

const xml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function GET(): Response {
  const page = absolute('/status')
  const entries = INCIDENTS.map((incident) => {
    const last = incident.updates.at(-1)?.at ?? incident.resolved ?? incident.started
    const body = incident.updates
      .map((update) => `${update.at}: ${update.body}`)
      .concat(incident.resolved ? [`Resolved ${incident.resolved}.`] : [])
      .join('\n\n')
    return `  <entry>
    <id>${xml(`${page}#${incident.id}`)}</id>
    <title>${xml(incident.title)}</title>
    <link href="${xml(`${page}#${incident.id}`)}"/>
    <published>${incident.started}</published>
    <updated>${last}</updated>
    <summary>${xml(`Affects ${incident.components.join(', ')}.`)}</summary>
    <content type="text">${xml(body)}</content>
  </entry>`
  })
  const updated =
    INCIDENTS.flatMap((incident) => [
      incident.started,
      incident.resolved ?? incident.started,
      ...incident.updates.map((update) => update.at),
    ])
      .sort()
      .at(-1) ?? '2026-12-13T00:00:00Z'
  const document = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${xml(page)}</id>
  <title>Fusion Status</title>
  <subtitle>Incidents affecting Fusion's services.</subtitle>
  <link href="${xml(page)}"/>
  <link href="${xml(absolute('/status/feed.xml'))}" rel="self"/>
  <updated>${updated}</updated>
  <author><name>Fusion Development Group</name></author>
${entries.join('\n')}
</feed>
`
  return new Response(document, {
    headers: { 'content-type': 'application/atom+xml; charset=utf-8' },
  })
}
