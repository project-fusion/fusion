import { useState } from 'react'

type Arrival = { carried: string; name: string }

// The log keeps the last eight events.
const KEEP = 8

const RESTING: Arrival[] = [{ carried: '', name: 'No events yet' }]

export function Example() {
  const [heard, setHeard] = useState(RESTING)

  const say = (name: string, carried: string) => {
    setHeard((before) => {
      const kept = before === RESTING ? [] : before
      return [...kept, { carried, name }].slice(-KEEP)
    })
  }

  const showing = () => {
    say('helix-before-open', 'About to open')
  }

  const hiding = () => {
    say('helix-before-close', 'About to close')
  }

  const panelMoved = (event: Event & { newState?: string; oldState?: string }) => {
    say('toggle', `Changed from ${event.oldState} to ${event.newState}`)
  }

  const filtering = (event: CustomEvent<{ value: string }>) => {
    say('helix-before-filter', `About to filter by "${event.detail.value}"`)
  }

  const filtered = (event: CustomEvent<{ value: string }>) => {
    say('helix-filter', `Filtered by "${event.detail.value}"`)
  }

  const choosing = (event: CustomEvent<{ value: string }>) => {
    say('helix-before-select', `About to write "${event.detail.value}"`)
  }

  const chosen = (event: CustomEvent<{ value: string }>) => {
    say('helix-select', `Wrote "${event.detail.value}"`)
  }

  return (
    <helix-flex
      direction="column"
      gap="md"
    >
      <helix-chat-composer
        id="mentions-message"
        label="Message"
        placeholder="Type @ and a name"
      ></helix-chat-composer>
      <helix-suggestions
        for="mentions-message"
        label="People"
        onhelix-before-close={hiding}
        onhelix-before-filter={filtering}
        onhelix-before-open={showing}
        onhelix-before-select={choosing}
        onhelix-filter={filtered}
        onhelix-select={chosen}
        onToggle={panelMoved}
      >
        <helix-option value="@DanaReyes">Dana Reyes</helix-option>
        <helix-option value="@DanielCho">Daniel Cho</helix-option>
        <helix-option value="@MiraPatel">Mira Patel</helix-option>
      </helix-suggestions>

      <helix-list
        divided
        label="Events"
      >
        {heard.map((one, at) => (
          <helix-list-item key={`${one.name}-${at}`}>
            {one.name}
            {one.carried ? <span slot="description">{one.carried}</span> : null}
          </helix-list-item>
        ))}
      </helix-list>
    </helix-flex>
  )
}
