import { notFound } from 'next/navigation'

/**
 * Where `next.config.ts` sends every path on a name under fusion.dev that
 * nothing serves. It is only ever the 404 below, with status 404.
 */
export default function UnknownHost(): never {
  notFound()
}
