import { describe, expect, test } from 'bun:test'
import { everyIncident, fetchIncidents } from './incidents'

const incident = (id: string, started: string) => ({
  components: ['Maps'],
  id,
  started,
  title: id,
  updates: [],
})

describe('fetchIncidents', () => {
  test('writes the console’s times as the page and the feed do', async () => {
    const answer = {
      emails: true,
      incidents: [
        {
          ...incident('maps', '2026-12-23T14:10:00+00:00'),
          updates: [{ at: '2026-12-23T14:14:09.123456+00:00', body: 'Blank.' }],
        },
      ],
    }
    const { emails, incidents } = await fetchIncidents((async () => Response.json(answer)) as never)
    const [read] = incidents
    expect(emails).toBe(true)
    expect(read?.started).toBe('2026-12-23T14:10:00.000Z')
    expect(read?.updates).toEqual([{ at: '2026-12-23T14:14:09.123Z', body: 'Blank.' }])
    expect(read && 'resolved' in read).toBe(false)
  })

  test('the form is off unless the console says it is on', async () => {
    const answer = (async () => Response.json({ incidents: [] })) as never
    expect((await fetchIncidents(answer)).emails).toBe(false)
  })

  test('throws when the console fails, so the last answer is kept', async () => {
    const failing = (async () => new Response(null, { status: 503 })) as never
    await expect(fetchIncidents(failing)).rejects.toThrow('503')
  })
})

test('a written incident takes the place of the posted one with its id', () => {
  const written = [{ ...incident('a', '2026-12-01T00:00:00Z'), title: 'Written' }]
  const posted = {
    emails: false,
    incidents: [incident('a', '2026-12-01T00:00:00Z'), incident('b', '2026-12-02T00:00:00Z')],
  }
  expect(everyIncident(posted, written).map(({ title }) => title)).toEqual(['b', 'Written'])
  expect(everyIncident(null, written)).toHaveLength(1)
})
