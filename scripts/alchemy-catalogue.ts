// Acquisition of the raw Alchemy recipe catalogue (#1497). See doc/research/alchemy/README.md.
// The raw file is kept byte for byte in a Git-ignored folder and is never imported by the game.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Where a raw catalogue comes from, pinned to one upstream revision and checksum. `url` is the
 * revision-addressed download; `path` names the upstream file, and its last segment is the
 * name the raw copy is saved under.
 */
export type CatalogueSource = {
  url: string;
  repository: string;
  revision: string;
  path: string;
  sha256: string;
};

/** The chosen Little Alchemy 1 catalogue (assumption recorded on #1497). */
export const littleAlchemyOne: CatalogueSource = {
  url: "https://raw.githubusercontent.com/redfast00/element-alchemy-cheater/fb7fbfa24fa0b87dfb4c1bc904f95b222938bdca/JSONrecipes/com.sometimeswefly.littlealchemy.json",
  repository: "redfast00/element-alchemy-cheater",
  revision: "fb7fbfa24fa0b87dfb4c1bc904f95b222938bdca",
  path: "JSONrecipes/com.sometimeswefly.littlealchemy.json",
  sha256: "813931ec05164a104e4e4e6f890b633906c7a8c5c371e39cb4c8c223145fb612",
};

/**
 * The Little Alchemy wiki's element list, the cross-check for normalization (#1498): page
 * revision 44926 of "Elements (Little Alchemy 1)" as wikitext, through the MediaWiki API (the
 * site's `index.php` raw view sits behind a browser challenge). Wiki text is CC BY-SA.
 */
export const littleAlchemyOneWiki: CatalogueSource = {
  url: "https://little-alchemy.fandom.com/api.php?action=parse&oldid=44926&prop=wikitext&formatversion=2&format=json",
  repository: "little-alchemy.fandom.com",
  revision: "44926",
  path: "wiki/little-alchemy-1-elements.json",
  sha256: "b96a293544ebd6cebbf1a85c2e1cbb32e94e9dd0427986734401be22beb47ba1",
};

/** Every raw source `npm run alchemy:acquire` keeps, in acquisition order. */
export const rawSources: readonly CatalogueSource[] = [littleAlchemyOne, littleAlchemyOneWiki];

/** The Git-ignored folder, relative to the repository root, that holds raw catalogues. */
export const rawCatalogueDir = "doc/research/alchemy/raw";

/** The Git-ignored folder for the normalized catalogue (#1498): not shipped until decided. */
export const normalizedCatalogueDir = "doc/research/alchemy/normalized";

export const sourceUrl = (source: CatalogueSource): string => source.url;

export const sha256 = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/** The file name a source is saved under: its upstream file name, unchanged. */
export const rawFileName = (source: CatalogueSource): string => source.path.split("/").at(-1)!;

export type Provenance = {
  url: string;
  repository: string;
  revision: string;
  path: string;
  sha256: string;
  bytes: number;
  retrievedAt: string;
};

/** Whether a provenance file holds a complete record for exactly this source and its file. */
function provenanceMatches(path: string, source: CatalogueSource, fileBytes: number): boolean {
  try {
    const record = JSON.parse(readFileSync(path, "utf8")) as Partial<Provenance>;
    return (
      record.url === sourceUrl(source) &&
      record.repository === source.repository &&
      record.revision === source.revision &&
      record.path === source.path &&
      record.sha256 === source.sha256 &&
      record.bytes === fileBytes &&
      typeof record.retrievedAt === "string" &&
      !Number.isNaN(Date.parse(record.retrievedAt))
    );
  } catch {
    return false;
  }
}

export type AcquireResult = {
  status: "downloaded" | "unchanged";
  file: string;
  provenance: string;
};

/**
 * Saves the source's bytes into `dir` unchanged, with a provenance record beside them. A file
 * already there with the pinned checksum and a valid provenance record is left alone; any download whose checksum differs from
 * the pinned one is refused and nothing is written.
 */
export async function acquireCatalogue(
  source: CatalogueSource,
  dir: string,
  fetchBytes: (url: string) => Promise<Uint8Array>,
  now: () => Date = () => new Date(),
): Promise<AcquireResult> {
  const file = join(dir, rawFileName(source));
  const provenance = join(dir, `${rawFileName(source)}.provenance.json`);
  // Only a matching file with a complete, matching provenance record is left alone; an
  // interrupted earlier write (an empty or partial record) is repaired by acquiring again.
  const existing = existsSync(file) ? readFileSync(file) : null;
  if (
    existing &&
    sha256(existing) === source.sha256 &&
    existsSync(provenance) &&
    provenanceMatches(provenance, source, existing.byteLength)
  )
    return { status: "unchanged", file, provenance };
  const url = sourceUrl(source);
  const bytes = await fetchBytes(url);
  const actual = sha256(bytes);
  if (actual !== source.sha256)
    throw new Error(`Checksum mismatch for ${url}: expected ${source.sha256}, got ${actual}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, bytes);
  const record: Provenance = {
    url,
    repository: source.repository,
    revision: source.revision,
    path: source.path,
    sha256: actual,
    bytes: bytes.byteLength,
    retrievedAt: now().toISOString(),
  };
  writeFileSync(provenance, `${JSON.stringify(record, null, 2)}\n`);
  return { status: "downloaded", file, provenance };
}
