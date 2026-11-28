# SovEmu.Web

The web client for [SovEmu](https://github.com/sovereign-media/SovEmu): sign in to a SovEmu
server, pick a system and a game, and play it streamed over WebRTC; and, for an admin, every
screen that runs the server (the library, cores, users, jobs, settings).

Vite + React + TanStack Router, Tailwind, Radix UI and Lucide icons, typed against the server's
GraphQL schema by gql.tada. One static page: the server serves `dist/` next to its API.

Checked out as a submodule of `SovEmu` (unpinned, `branch = main`); it builds on its own. Its
history before it moved here is SovEmu's `SovEmu.Web/`, so a `#123` in an older commit message is
a SovEmu pull request.

## Building

Needs Node 22.23.4 or newer (CI uses 24).

```bash
npm ci
npm run lint && npm test && npm run build    # → dist/
```

`npm run dev` serves it with hot reload, proxying the API to a SovEmu server on `127.0.0.1:8080`
(`SOVEMU_API` for another); start one from a SovEmu checkout, or run its image.

| Command | What |
|---|---|
| `npm run schema:sync` | Copy the server's `schema.graphql` here (from `SOVEMU_DIR`, the SovEmu checkout this sits in, or SovEmu's `main`) and regenerate `src/graphql-env.d.ts` |
| `npm run schema:check` | `src/graphql-env.d.ts` matches `schema.graphql` |
| `npm run e2e` | Playwright against a real server: built from a SovEmu checkout, or `SOVEMU_E2E_IMAGE=ghcr.io/sovereign-media/sovemu:bleeding` to run the image with this `dist/` |
| `npm run format` | Biome, rewriting |

Turn on the pre-push hook once per clone: `git config core.hooksPath .githooks`.

## Releases

Trunk-based on `main`, released by tag (`.github/workflows/release.yml`):

| | Release | Taken by |
|---|---|---|
| a merge to `main` | `bleeding`, rolling | the server's bleeding image, when it is next built |
| tag `vX.Y.Z-rc.N` | a prerelease | a server release candidate that pins it |
| tag `vX.Y.Z` (on a commit an rc carries) | a release | a server release that pins it (SovEmu's `versions.json`) |

Each is `sovemu-web-<version>.tar.gz`, `dist/` at its root. A release never starts a server
build. The About page shows which bundle a browser has (`v0.1.0`, `bleeding · a1b2c3d`).

## Licence

[AGPL-3.0-or-later](LICENSE), as SovEmu.
