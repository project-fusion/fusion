---
description: How we protect your account and your data, and how to report a security problem to us.
kicker: Security
path: /company/security
title: Security
---

Last updated December 13, 2026. This page covers the Fusion app at
app.fusion.dev, Folio, and the services they use.

## Report a Security Problem

Write to [security@fusion.dev](mailto:security@fusion.dev). Include:

- what you found, and where;
- the steps that show it;
- what someone could do with it.

Please test only with an account and data of your own. If you reach data that
is not yours, stop there and tell us what you saw. Do not publish the problem
until we have fixed it. We do not pay rewards for reports.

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

## Our Software

- Changes to our code go through pull requests and automated tests before
  they ship.
- We check our dependencies against known vulnerabilities every week, and
  update them as fixes come out.
- Our servers hold their secrets in their hosts' secret stores. No secret is
  kept in our code.

## Uptime

We check every service every five minutes, and we are alerted when one stops
answering. The [status page](/status) shows the result of those checks.

## Where We Host

| Provider | What it runs |
|---|---|
| Fly.io | The app, Folio's content service, and AI requests |
| Supabase | Sign-in and our databases |
| Vercel | This site and map tiles |
| Anthropic | AI answers, when you ask for one |
| Resend | Email, such as invitations |
| GitHub | Our code, and each Folio site's published content in its own repository |
