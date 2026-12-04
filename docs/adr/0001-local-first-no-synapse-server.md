# Local-first web app, no Synapse server

Synapse is one open-source TypeScript web app served two ways: from GitHub Pages, with each person's API keys kept in their browser, and from localhost beside the optional Python Companion. We run no server of our own, so there is no hosting bill, no store of faculty slides or exam material, and nothing to keep alive between releases. Accepted on 4 Dec 2026.

## Considered options

- A local-only Python app built on the misconception detector: simpler to start, but every user must install it before seeing anything.
- A hosted service with accounts and a database: easiest for users, but we would pay hosting and AI costs, hold copyrighted lecture material, and maintain it.
