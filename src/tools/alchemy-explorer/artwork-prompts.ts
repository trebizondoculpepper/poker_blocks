/**
 * Artwork prompts for developer material pages (#1542; doc/alchemy-explorer.md, "Artwork prompts
 * on material pages"). The artwork sets under `scripts/alchemy-art/` (#1522, #1523) are the one
 * stored copy of each material's appearance prompt. Each set names the catalogue source its ids
 * belong to. This dev-only module reads them and looks a material's prompts up, for one catalogue,
 * by its opaque id; nothing copies them into the catalogue or metadata.
 */
import type { ElementId } from "../../alchemy/records";

/** One set's prompt for a material. */
export type ArtworkPrompt = { readonly set: string; readonly prompt: string };

/** A material's prompts for one catalogue; empty when it has none. */
export type ArtworkPromptLookup = (id: ElementId) => readonly ArtworkPrompt[];

/** No prompts: the lookup for a catalogue no set names. */
export const noArtworkPrompts: ArtworkPromptLookup = () => [];

/** Unvalidated artwork set files, keyed by path. */
export type ArtworkSetFiles = Record<string, unknown>;

const setName = (path: string) => {
  const file = path.slice(path.lastIndexOf("/") + 1);
  return file.slice(0, file.lastIndexOf(".") > 0 ? file.lastIndexOf(".") : undefined);
};

const promptOf = (entry: unknown): string | undefined => {
  const prompt = (entry as { prompt?: unknown } | null)?.prompt;
  return typeof prompt === "string" ? prompt : undefined;
};

/**
 * Builds one catalogue's lookup from set files: each material's prompts, one per set naming that
 * catalogue source that has a string prompt for it, in set-name order. A set for another source,
 * naming none, or without a `materials` table contributes nothing.
 */
export function artworkPromptsFrom(files: ArtworkSetFiles, source: string): ArtworkPromptLookup {
  const byMaterial = new Map<ElementId, ArtworkPrompt[]>();
  const sets = Object.entries(files)
    .map(([path, data]) => ({ set: setName(path), data }))
    .sort((a, b) => a.set.localeCompare(b.set));
  for (const { set, data } of sets) {
    const { catalogue, materials } = (data ?? {}) as { catalogue?: unknown; materials?: unknown };
    if (catalogue !== source || typeof materials !== "object" || materials === null) continue;
    for (const [id, entry] of Object.entries(materials)) {
      const prompt = promptOf(entry);
      if (prompt !== undefined)
        byMaterial.set(id, [...(byMaterial.get(id) ?? []), { set, prompt }]);
    }
  }
  return (id) => byMaterial.get(id) ?? [];
}

/** The committed artwork sets; none outside development. */
const committedSets: ArtworkSetFiles = import.meta.env.DEV
  ? import.meta.glob("/scripts/alchemy-art/*.json", { eager: true, import: "default" })
  : {};

/** The committed artwork sets' prompts for one catalogue source. */
export function artworkPromptsFor(source: string): ArtworkPromptLookup {
  return artworkPromptsFrom(committedSets, source);
}
