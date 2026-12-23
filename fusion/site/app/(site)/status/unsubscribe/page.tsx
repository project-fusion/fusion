import { pageMetadata } from '@/utils/metadata/metadata'
import { LinkAction } from '../link-action'

export const metadata = {
  ...pageMetadata({
    description: 'Stop outage emails to an address.',
    path: '/status/unsubscribe',
    title: 'Unsubscribe',
  }),
  robots: { index: false },
}

export default function Page() {
  return (
    <LinkAction
      ask={{ line: 'Stop outage emails to this address.', title: 'Unsubscribe' }}
      button="Unsubscribe"
      done={{
        action: (
          <a data-button="outlined" href="/status">
            Subscribe Again
          </a>
        ),
        line: 'You will get no more outage emails from us.',
        title: 'You Are Unsubscribed',
      }}
      gone={{
        line: 'The link is not complete. Open it again from the email, or write to support@fusion.dev.',
        title: 'This Link Does Not Work',
      }}
      route="leave"
    />
  )
}
