import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  acquireCatalogue,
  littleAlchemyOne,
  rawCatalogueDir,
  rawFileName,
  rawSources,
  sha256,
  sourceUrl,
  type CatalogueSource,
} from "./alchemy-catalogue.ts";

const bytes = new TextEncoder().encode('{"names":["water"],"recipes":[]}');
const source: CatalogueSource = {
  url: "https://raw.githubusercontent.com/owner/repo/abc123/data/recipes.json",
  repository: "owner/repo",
  revision: "abc123",
  path: "data/recipes.json",
  sha256: sha256(bytes),
};
const tempDir = () => mkdtempSync(join(tmpdir(), "alchemy-catalogue-"));
const fixedNow = () => new Date("2026-12-03T00:00:00.000Z");

describe("raw Alchemy catalogue acquisition (#1497)", () => {
  it("pins the source to a revision-addressed URL", () => {
    expect(sourceUrl(source)).toBe(
      "https://raw.githubusercontent.com/owner/repo/abc123/data/recipes.json",
    );
    expect(sourceUrl(littleAlchemyOne)).toContain(`/${littleAlchemyOne.revision}/`);
    expect(littleAlchemyOne.sha256).toMatch(/^[0-9a-f]{64}$/);
    for (const pinned of rawSources) {
      expect(pinned.url).toContain(pinned.revision);
      expect(pinned.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(new Set(rawSources.map(rawFileName)).size).toBe(rawSources.length);
  });

  it("keeps the bytes unchanged and records URL, revision and checksum", async () => {
    const dir = tempDir();
    const fetchBytes = vi.fn(async () => bytes);
    const result = await acquireCatalogue(source, dir, fetchBytes, fixedNow);
    expect(result.status).toBe("downloaded");
    expect(fetchBytes).toHaveBeenCalledWith(sourceUrl(source));
    expect(new Uint8Array(readFileSync(join(dir, "recipes.json")))).toEqual(bytes);
    expect(JSON.parse(readFileSync(result.provenance, "utf8"))).toEqual({
      url: sourceUrl(source),
      repository: "owner/repo",
      revision: "abc123",
      path: "data/recipes.json",
      sha256: source.sha256,
      bytes: bytes.byteLength,
      retrievedAt: "2026-12-03T00:00:00.000Z",
    });
  });

  it("leaves a file that already matches the checksum alone", async () => {
    const dir = tempDir();
    await acquireCatalogue(source, dir, async () => bytes, fixedNow);
    const fetchBytes = vi.fn(async () => bytes);
    expect((await acquireCatalogue(source, dir, fetchBytes)).status).toBe("unchanged");
    expect(fetchBytes).not.toHaveBeenCalled();
  });

  it("repairs an incomplete provenance record instead of reporting unchanged", async () => {
    const dir = tempDir();
    const first = await acquireCatalogue(source, dir, async () => bytes, fixedNow);
    // An interrupted write left the record empty.
    writeFileSync(first.provenance, "");
    const fetchBytes = vi.fn(async () => bytes);
    const result = await acquireCatalogue(source, dir, fetchBytes, fixedNow);
    expect(result.status).toBe("downloaded");
    expect(fetchBytes).toHaveBeenCalledOnce();
    expect(JSON.parse(readFileSync(result.provenance, "utf8")).sha256).toBe(source.sha256);
  });

  it("repairs a record whose byte count or timestamp is wrong", async () => {
    for (const broken of [{ bytes: 1 }, { retrievedAt: "" }]) {
      const dir = tempDir();
      const first = await acquireCatalogue(source, dir, async () => bytes, fixedNow);
      const record = JSON.parse(readFileSync(first.provenance, "utf8"));
      writeFileSync(first.provenance, JSON.stringify({ ...record, ...broken }));
      const result = await acquireCatalogue(source, dir, async () => bytes, fixedNow);
      expect(result.status).toBe("downloaded");
      expect(JSON.parse(readFileSync(result.provenance, "utf8"))).toEqual(record);
    }
  });

  it("refuses a download whose checksum differs, writing nothing", async () => {
    const dir = tempDir();
    await expect(
      acquireCatalogue(source, dir, async () => new TextEncoder().encode("tampered")),
    ).rejects.toThrow(/Checksum mismatch/);
    expect(() => readFileSync(join(dir, rawFileName(source)))).toThrow();
  });

  it("keeps the raw folder out of Git", () => {
    const root = resolve(import.meta.dirname, "..");
    const file = join(rawCatalogueDir, rawFileName(littleAlchemyOne));
    // `git check-ignore` prints the path and exits 0 only when the path is ignored.
    expect(
      execFileSync("git", ["check-ignore", file], { cwd: root, encoding: "utf8" }).trim(),
    ).toBe(file);
  });
});
