// Refreshes ./schema.graphql, the copy of the SovEmu server's GraphQL schema that gql.tada types
// every operation against (`npm run schema:sync`, which then regenerates src/graphql-env.d.ts).
// The copy is committed, so this repository builds and checks on its own; a schema change lands
// in SovEmu first, then here, in a pull request of its own (SovEmu's .claude/rules/contracts.md).
//
// Where the schema comes from, the first that applies:
//
//   npm run schema:sync -- <file>       that file
//   SOVEMU_DIR=<checkout>               <checkout>/SovEmu.Backend/SovEmu.Server/schema.graphql
//   checked out inside SovEmu           ../SovEmu.Backend/SovEmu.Server/schema.graphql
//   otherwise                           SovEmu's main branch on GitHub
//
// `npm run schema:sync -- --main` takes main's even inside a checkout.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const inRepo = "SovEmu.Backend/SovEmu.Server/schema.graphql";
const main = `https://raw.githubusercontent.com/sovereign-media/SovEmu/main/${inRepo}`;
const arg = process.argv[2];

async function read() {
  if (arg && arg !== "--main") return { from: arg, text: readFileSync(resolve(arg), "utf8") };
  if (arg !== "--main") {
    const checkout = process.env.SOVEMU_DIR ? resolve(process.env.SOVEMU_DIR) : resolve(root, "..");
    const file = join(checkout, inRepo);
    if (existsSync(file)) return { from: file, text: readFileSync(file, "utf8") };
    if (process.env.SOVEMU_DIR) throw new Error(`${file} does not exist: is SOVEMU_DIR a SovEmu checkout?`);
  }
  const response = await fetch(main);
  if (!response.ok) throw new Error(`${main}: ${response.status} ${response.statusText}`);
  return { from: main, text: await response.text() };
}

const { from, text } = await read();
if (!/^type Query\b/m.test(text)) throw new Error(`${from} is not the server's schema: it has no Query type`);
const out = join(root, "schema.graphql");
const before = existsSync(out) ? readFileSync(out, "utf8") : "";
writeFileSync(out, text);
console.log(`schema.graphql ${before === text ? "already matches" : "updated from"} ${from}`);
