# SovEmu.Web

The web client of [SovEmu](https://github.com/sovereign-media/SovEmu), a self-hosted console
emulation server: a static Vite + React page the server serves next to its GraphQL API. This
repository is checked out as a submodule of SovEmu (unpinned), and builds and releases on its own.
The detail loads from `.claude/rules/` as you work on files (`web.md` the architecture, `react.md`
the style, `web-tests.md` the tests, `contracts.md` what every client shares).

- **GraphQL only**, typed against `schema.graphql`, a copy of the server's. `npm run schema:sync`
  refreshes it and `src/graphql-env.d.ts`; never edit either. A schema change merges in SovEmu
  first, then here, and in every client it touches.
- **Releases are tags** (`release.yml`): a merge to `main` refreshes `bleeding`, `vX.Y.Z-rc.N` and
  `vX.Y.Z` cut versions. Nothing here starts a server build.
- **The icons in `public/` come from SovEmu's `brand/generate.mjs`**: change the drawing there and
  run it, never edit them here.
- **Never commit secrets or ROMs**; the e2e tests use stand-in files named like ROMs.
- **Long text goes through a file**: commit messages and PR or issue bodies are written to
  `test-results/<task>.md` and passed with `-F` / `--body-file`.
- **Trunk-based on `main`**: branch from a fresh `origin/main` (`feat/`, `fix/`, `chore/`,
  `docs/`), never commit to `main`.

```bash
npm ci
npm run schema:check && npm run lint && npm test && npm run build
npm run e2e        # a SovEmu checkout above this one, or SOVEMU_E2E_IMAGE
```
