'use client'

import {
  aboutFact,
  aboutLeader,
  CHIEF,
  EVERYONE,
  LEADERSHIP,
  MEMORY,
  SOURCES,
  sourceOf,
} from '@/content/landing/build-examples'
import { RadialChart } from './radial-chart'

/** Who leads each team, and what each of them is responsible for. */
export function LeadershipChart() {
  return (
    <RadialChart
      center={CHIEF}
      hint="Press a person."
      label="Leadership of an example company"
      nodes={LEADERSHIP}
      said={{ group: aboutLeader }}
    />
  )
}

/** What an example company's AI systems remember, by who can read it. */
export function MemoryChart() {
  return (
    <RadialChart
      center={EVERYONE}
      hint="Press a team, then a fact."
      ink
      label="What an example company’s AI systems remember"
      nodes={MEMORY}
      said={{ note: aboutFact }}
      sourceOf={sourceOf}
      sources={SOURCES}
    />
  )
}
