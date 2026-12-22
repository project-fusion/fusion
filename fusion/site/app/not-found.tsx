import { NotFoundBody } from '@/components/trouble/trouble'

/**
 * The 404 for `notFound()` thrown outside the site's own group, such as in a
 * tool. An address that matched no route is `global-not-found.tsx`.
 */
export default function NotFound() {
  return <NotFoundBody />
}
