---
description: How we protect your account and your data, and how to report a security problem to us.
kicker: Company
path: /company/security
title: Security
updated: 2026-12-22
---

This page covers the Fusion app at app.fusion.dev, Folio, and the services they
use.

## Report a Security Problem

Write to [security@fusion.dev](mailto:security@fusion.dev). For Helix, Cortex, or
anything else in our public repository, you can also [report it privately on
GitHub](https://github.com/project-fusion/fusion/security/advisories/new).
Include:

- What you found, and where.
- The steps that show it.
- What someone could do with it.

We aim to reply within two working days. We tell you whether we think it is a
vulnerability, what we intend to do, and by when.

### What to Report

- The Fusion app at app.fusion.dev, and the services behind it.
- Folio, and the way it serves Sites. For the content of a Site, write to its
  owner.
- This website.
- Hartley, Helix, Cortex, and every package we publish under `@fusion.dev`.

### How to Test

- Test only with an account and data of your own.
- If you reach data that is not yours, stop there and tell us what you saw.
- Do not run denial of service tests, send spam, or try to trick people into
  giving you access.
- Do not publish the problem until we have fixed it.

We do not pay rewards for reports. We credit you when we publish the fix, unless
you ask us not to.

The same address is in our [security.txt](https://fusion.dev/.well-known/security.txt).

## Signing In

- Sign-in uses the authorization code flow with PKCE.
- Your session is sealed with AES-GCM and kept in an `HttpOnly` cookie, so
  scripts on the page cannot read it.
- Our servers check your session on every request.

## Your Data

- Every connection to our servers uses TLS. Our servers talk to each other
  over our hosting provider's encrypted private network.
- Our databases and file storage are encrypted at rest by our hosting
  providers.
- Our servers check that you are a member of a workspace before they read or
  change its records.
- Folio's database enforces row-level security, so a request for one site
  cannot read another site's content.
- The secrets a site keeps with us, such as the token for its repository, are
  encrypted and bound to that site.
- Each database is backed up every day, and each backup is kept for seven days.
- Our servers run in the United States.

## Keeping and Deleting Data

These periods are in section 9 of our [Privacy
Policy](https://app.fusion.dev/privacy), which also lists the shorter ones, such
as backups and request logs. The notice below is in section 5 of our [Data
Processing Terms](https://app.fusion.dev/data-processing-terms).

| What | How long |
|---|---|
| Your account | Until you delete it in the app, under Settings, Your Account, or ask us to |
| A workspace and its content | Until it is deleted, then 30 days, so that its owners can take a copy, then deleted |
| A Site that is removed | Its owners are emailed an archive of its content and media. Its data is deleted 30 days later |
| A workspace's history of changes | For the life of the workspace |
| A record that an account was deleted | For as long as we need to show the deletion happened. It holds a coded form of the account's ID, when the deletion was asked for, and when each step finished, and nothing else about you |
| A coded form of each sign-in of a deleted account | 30 days after the deletion finishes, so that a browser still signed in is turned away |

## If Your Data Is Affected

If we confirm a Security Incident, we will tell your workspace's owners without
undue delay after we discover it, and in any case within 72 hours, or sooner if
the law requires.

## Our Software

- Changes to our code go through pull requests and automated tests before
  they ship.
- We check our dependencies against known vulnerabilities every week, and
  update them as fixes come out.
- Our servers hold their secrets in their hosts' secret stores. No secret is
  kept in our code.

## Uptime

We check our main services every five minutes, and we are alerted when one stops
answering. The [status page](/status) shows the result of those checks.

## Where We Host

| Provider | What it runs |
|---|---|
| Fly.io | The app, Folio's content service, and AI requests |
| Supabase | Sign-in, our databases, and the images and other files in Sites |
| Google Cloud | A backup copy of the images and other files in Sites, in Oregon |
| Vercel | This site and map tiles, the Sites that Folio publishes, Hartley's update checks, and error reports |
| Anthropic | AI answers, when you ask for one |
| Resend | Email, such as sign-in links and invitations |
| GitHub | Our code, and each Folio site's published content in its own repository |
