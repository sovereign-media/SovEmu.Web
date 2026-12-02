---
paths:
  - "schema.graphql"
  - "src/graphql-env.d.ts"
  - "src/lib/protocol.ts"
  - "src/lib/controllers.ts"
  - "src/lib/filter.ts"
  - "src/lib/display-filters.glsl"
  - "src/lib/queries.ts"
---

# What every client shares

Three things exist once per client (web, Android, iOS) and once on the server, which owns them:
SovEmu's [`.claude/rules/contracts.md`](https://github.com/sovereign-media/SovEmu/blob/main/.claude/rules/contracts.md)
is the whole rule. A change to any of them is a pull request in SovEmu and one in each client.

- **The GraphQL schema.** The server's `SovEmu.Backend/SovEmu.Server/schema.graphql` is the
  source; `schema.graphql` here is a copy. `npm run schema:sync` takes it (from `SOVEMU_DIR`, the
  checkout this one sits in, or SovEmu's `main`) and regenerates `src/graphql-env.d.ts`; commit
  both, never edit either by hand. The build fails on an operation the schema does not have.
  The server merges a schema change first; the client's pull request follows it.
- **The gameplay contract**, SovEmu's `docs/GAMEPLAY.md`: starting a game, connecting, and the
  `input` and `control` channels' messages in `src/lib/protocol.ts`, tested against
  `src/lib/protocol-vectors.json`, a byte-for-byte copy of SovEmu's `SovEmu.Protocol/vectors.json`
  (which the server's and the apps' tests read too).
- **Controllers**, `src/lib/controllers.ts`: SovEmu's `docs/CONTROLLERS.md` describes them once.
- **Display filters**, `src/lib/filter.ts`: SovEmu's `docs/DISPLAY_FILTERS.md` describes them,
  and `src/lib/display-filters.glsl` is a byte-for-byte copy of its `docs/display-filters.glsl`.

Admin screens (jobs, resources, server status) are this client's alone: the apps get the schema,
never the screens.
