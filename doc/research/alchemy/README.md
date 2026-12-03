# Alchemy recipe catalogue: raw acquisition (#1497)

This is the first stage of the [catalogue boundary](../../alchemy-explorer.md#catalogue-boundary): the raw recipe catalogue, kept byte for byte, outside Git and outside every build. Normalization and the decision about what, if anything, ships belong to #1498.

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
