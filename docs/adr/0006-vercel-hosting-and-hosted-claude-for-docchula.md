# Vercel hosting, and hosted Claude for Docchula members

Status: proposed on 7 Dec 2026. It amends ADR 0001. Plan: [docs/plans/2026-12-07-vercel-docchula.md](../plans/2026-12-07-vercel-docchula.md).

Knowsis Studio is served by Vercel instead of GitHub Pages, so the repository can be private while the Studio stays public. Everyone keeps using their own keys from the browser, as ADR 0001 decided. The one exception is a member who signs in with a verified Google account at `docchula.com`. Their Claude requests go through a Vercel Function that holds the owner's Claude Console API key and passes each request on as a new request. The function stores nothing about the member's work. Large PDFs pass through Vercel Blob for seconds on their way to Anthropic's Files API, and the Job deletes them when planning ends.

## Considered options

- Keep GitHub Pages and stay public. This was rejected because the owner wants the repository private, and GitHub Free serves no Pages site from a private repository.
- Share the owner's Claude Max plan. This is not allowed: Anthropic's terms forbid routing requests through Free, Pro or Max plan credentials on behalf of other users. The hosted quota is a Developer API key, billed per token.
- A proxy for everyone. This was rejected because it would put every user's material on the owner's bill and through the owner's server, which ADR 0001 set out to avoid.

## Consequences

- The owner pays for members' Claude use. A monthly spend limit and rate limits on the Claude Console workspace cap it.
- Members' lecture slides and past papers pass through Knowsis's function. Bodies are never logged.
- ADR 0002 still holds: no subscription login is used inside Knowsis. ADR 0004 still holds: the Docchula Preset's verifier is Gemini, from another family.
- Browser storage belongs to one site. Jobs and keys saved at `kaopunnawit.github.io/knowsis` do not appear at the new address until a person exports a project ZIP there and imports it here.
