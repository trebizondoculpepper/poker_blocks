# Alchemy recipe catalogue: acquisition (#1497) and normalization (#1498)

This is the first stage of the [catalogue boundary](../../alchemy-explorer.md#catalogue-boundary): the raw recipe catalogue, kept byte for byte, outside Git and outside every build. It also covers the second stage, normalization (#1498): validated records in the shape of [Element and recipe records](../../alchemy-explorer.md#element-and-recipe-records), a cross-check against the Little Alchemy wiki, and the decision about what ships.

## Source

|            |                                                                                                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| File       | `JSONrecipes/com.sometimeswefly.littlealchemy.json`                                                                                                              |
| Repository | [redfast00/element-alchemy-cheater](https://github.com/redfast00/element-alchemy-cheater)                                                                        |
| Revision   | `fb7fbfa24fa0b87dfb4c1bc904f95b222938bdca`                                                                                                                       |
| URL        | <https://raw.githubusercontent.com/redfast00/element-alchemy-cheater/fb7fbfa24fa0b87dfb4c1bc904f95b222938bdca/JSONrecipes/com.sometimeswefly.littlealchemy.json> |
| SHA-256    | `813931ec05164a104e4e4e6f890b633906c7a8c5c371e39cb4c8c223145fb612`                                                                                               |
| Size       | 118,285 bytes                                                                                                                                                    |

This choice is an **assumption**, recorded on [#1497](https://github.com/trebizondoculpepper/poker_blocks/issues/1497#issuecomment-7393342209) with the alternatives considered. `com.sometimeswefly.littlealchemy` is Little Alchemy 1's app id. The file has `names` (item names) and `recipes` (`ingredients` and `results`, lists of item ids); at this revision it holds 978 recipes.

**Provenance and licensing.** The repository's README says its recipe files were extracted from the decompiled apps. Its MIT licence covers the repository's code, not the game's data. Nothing here grants a right to ship the catalogue, so the raw file is Git-ignored and never imported by the game. #1498 settles licensing and provenance before any normalized data ships. No artwork is fetched: the procedure downloads that one JSON file and nothing else.

## Procedure

```bash
npm run alchemy:acquire
```

`scripts/acquire-alchemy-catalogue.ts` downloads the file from the revision-pinned URL above. It refuses it unless its SHA-256 matches the pinned checksum, then writes it unchanged to `doc/research/alchemy/raw/` together with `<file>.provenance.json`, which records the URL, repository, revision, path, checksum, size and retrieval time. Running it again when the file is already there with the right checksum does nothing. The pinned source and checksum live in `scripts/alchemy-catalogue.ts`; changing the source means changing them there and recording why on the ticket.

**Confirming the file stays out of Git.** `doc/research/alchemy/raw/` is listed in `.gitignore`. `git check-ignore doc/research/alchemy/raw/com.sometimeswefly.littlealchemy.json` prints the path. `scripts/alchemy-catalogue.test.ts` checks the same thing, along with the checksum refusal and the unchanged bytes.

## Wiki cross-check source

`npm run alchemy:acquire` also keeps a second raw source: revision `44926` (3 Dec 2026) of the wiki page "Elements (Little Alchemy 1)", as the MediaWiki API's JSON for that revision. That is <https://little-alchemy.fandom.com/api.php?action=parse&oldid=44926&prop=wikitext&formatversion=2&format=json>, SHA-256 `b96a293544ebd6cebbf1a85c2e1cbb32e94e9dd0427986734401be22beb47ba1`. The API is used because the site's `index.php` raw view sits behind a browser challenge. The page lists every element by tier with its recipes. Wiki text is CC BY-SA (fandom.com licensing). It is kept beside the raw catalogue, Git-ignored, and used only for comparison.

## Normalization

```bash
npm run alchemy:normalize
```

`scripts/normalize-alchemy-catalogue.ts` reads the two raw files and writes two outputs:

- the normalized catalogue, to the Git-ignored `doc/research/alchemy/normalized/little-alchemy-1.json`;
- [normalization-report.md](normalization-report.md), which is committed. It lists the sources, counts, every finding and every wiki discrepancy, and it is deterministic, so rerunning gives the same file.

The rules live in `scripts/alchemy-normalize.ts`. The tests use the tiny raw-format fixture `scripts/fixtures/alchemy-raw-catalogue.json`, which has a repeated ingredient, two recipes for one result, a reversed duplicate, a pair with two outputs, an unresolved reference and a malformed recipe.

- **Element ids** are stable slugs of the element's name: lower case, hyphen-joined, punctuation dropped. For example `wild-animal`, `jack-o-lantern`. Raw numeric ids are not kept as ids. Two raw ids with the same name become one element and are reported.
- **Recipes** have exactly two inputs in canonical (sorted) order, so a repeated ingredient keeps both slots, plus one output. A raw recipe with several results becomes one recipe per output. Exact duplicates are kept once. Recipe ids are `<input>+<input>><output>`.
- **Dropped, never repaired:** recipes with unresolved references, and recipes without exactly two ingredients and at least one result. Every drop is listed in the report.
- **Starters** are `air`, `earth`, `fire` and `water`. These are the wiki's starting elements, and the normalizer checks they exist.
- The wiki is a cross-check only. The catalogue is not changed to match it.

### What the report found (raw `fb7fbfa`, wiki `44926`)

- The normalized catalogue has 595 elements and 973 recipes. It has no unresolved references and no malformed recipes.
- `popsicle` appears under two raw ids (277, 436), so they were merged. Five exact duplicate recipes were removed: four `human + X → X` and `ice + juice → popsicle`.
- 20 input pairs have several outputs, for example `fire + wood` gives campfire, charcoal and smoke. Each output is kept as its own recipe.
- **The raw catalogue is a different edition from the wiki's.**
  - It has 26 elements the wiki lacks, almost all branded candy and snack names (for example `skittles`, `twix`, `willy-wonka`) plus a few pop-culture ones.
  - The wiki has 21 elements the raw file lacks, for example `window`, `library`, `saturn` and `x-ray`.
  - 38 recipes appear only in the raw file and 40 only in the wiki, almost all involving those elements.
  - The full lists are in the report.

### Decision: nothing ships yet (assumption)

The normalized catalogue stays **Git-ignored and unshipped**. Dev tools read the local file through the `normalized` catalogue source. Recorded as an assumption on #1498; the owner can reverse it there. The reasons:

- The raw data was extracted from the decompiled commercial app, according to the upstream README, and no licence grants its use.
- The wiki is CC BY-SA, which would carry attribution and share-alike obligations into anything derived from it.
- The raw edition contains third-party brand names.

Shipping any catalogue needs an explicit owner decision about its source and licence. Options include an original catalogue written for Poker Blocks, which would also drop the branded elements, or the wiki's data under CC BY-SA.

## Generations (#1501)

```bash
npm run alchemy:generations
```

`scripts/alchemy-generations.ts` projects the local normalized catalogue onto its recipe graph and computes every element's generation with `generationDepths` (`src/alchemy/generation.ts`). It then applies the configured cutoff (`defaultGenerationCutoff`, initially 6) with `withinCutoff`. It writes the observed counts, and a comparison with the wiki's tiers, to [generation-report.md](generation-report.md), which is committed and regenerates identically.

At raw `fb7fbfa`:

- Generations run from 0 to 13, and every element is reachable.
- Cutoff 6 keeps 200 of 595 elements and 289 of 973 recipes.
- All 569 elements that are also on the wiki have a computed generation equal to the wiki's tier. That independently confirms both the depth rule and the normalization.
