/**
 * Alchemy material definitions (#1541; doc/alchemy-explorer.md, "Material definitions and
 * artwork" and "Shared icon resolution and catalogue-scoped artwork"). A definition composes the
 * catalogue's licensed identity with the committed configuration its catalogue source registers.
 * Composition validates strictly against that one catalogue: an entry for an id it lacks, two
 * entries for one id, an unknown artwork provider, a malformed provider configuration or an
 * unknown asset key refuses the definitions as a whole. A material without an entry has identity
 * only. Consumers read only the composed definitions; nothing looks configuration up by kind.
 */
import { materialArtworkProviders } from "../visual/material-artwork";
import { alchemyAsset, decodeAlchemyAssets, type AlchemyAsset, type ImageDecoder } from "./assets";
import type { Catalogue, ElementId } from "./records";

export type MaterialIdentity = { readonly id: ElementId; readonly name: string };
/** A registered artwork provider and its configuration. */
export type MaterialArtwork = { readonly provider: string; readonly config: unknown };
export type AlchemyMaterialDefinition = {
  readonly identity: MaterialIdentity;
  /** Omitted: the material has no artwork, and each consumer shows its text label. */
  readonly artwork?: MaterialArtwork;
};

/** One committed configuration entry: the material id it configures and what it adds. */
export type MaterialConfigurationEntry = {
  readonly id: ElementId;
  readonly artwork?: MaterialArtwork;
};
export type MaterialConfiguration = readonly MaterialConfigurationEntry[];

export type MaterialComposition =
  | { readonly valid: true; readonly definitions: readonly AlchemyMaterialDefinition[] }
  | { readonly valid: false; readonly problems: readonly string[] };

/** Problems with one artwork configuration, its asset keys included. */
function artworkProblems(
  id: ElementId,
  artwork: MaterialArtwork,
  lookup: (key: string) => AlchemyAsset | undefined,
): string[] {
  if (!materialArtworkProviders.has(artwork.provider))
    return [`${id}: unknown artwork provider ${artwork.provider}`];
  const provider = materialArtworkProviders.get(artwork.provider);
  const invalid = provider.validate(artwork.config);
  if (invalid.length) return invalid.map((problem) => `${id}: ${problem}`);
  return provider
    .assets(artwork.config)
    .filter((key) => !lookup(key))
    .map((key) => `${id}: unknown asset ${key}`);
}

/** Composes a catalogue's identities with its own configuration, in catalogue order. */
export function composeMaterialDefinitions(
  catalogue: Catalogue,
  configuration: MaterialConfiguration,
  lookup: (key: string) => AlchemyAsset | undefined = alchemyAsset,
): MaterialComposition {
  const problems: string[] = [];
  const known = new Set(catalogue.elements.map(({ id }) => id));
  const entries = new Map<ElementId, MaterialConfigurationEntry>();
  for (const entry of configuration) {
    if (!known.has(entry.id)) problems.push(`configuration for unknown material ${entry.id}`);
    else if (entries.has(entry.id)) problems.push(`two configuration entries for ${entry.id}`);
    else entries.set(entry.id, entry);
    if (entry.artwork) problems.push(...artworkProblems(entry.id, entry.artwork, lookup));
  }
  if (problems.length) return { valid: false, problems };
  return {
    valid: true,
    definitions: catalogue.elements.map(({ id, name }) => {
      const artwork = entries.get(id)?.artwork;
      return Object.freeze({
        identity: Object.freeze({ id, name }),
        ...(artwork ? { artwork } : {}),
      });
    }),
  };
}

/** Every asset key a set of definitions uses, each once. */
export function definitionAssets(definitions: readonly AlchemyMaterialDefinition[]): string[] {
  return [
    ...new Set(
      definitions.flatMap(({ artwork }) =>
        artwork ? materialArtworkProviders.get(artwork.provider).assets(artwork.config) : [],
      ),
    ),
  ];
}

/**
 * The asset that stands for a material in 2D (an SVG `<image>` or an HTML `<img>`), or undefined
 * when it has no artwork or its provider offers no icon. Every 2D consumer reads this.
 */
export function materialIcon(
  definition: AlchemyMaterialDefinition,
  lookup: (key: string) => AlchemyAsset | undefined = alchemyAsset,
): AlchemyAsset | undefined {
  const { artwork } = definition;
  if (!artwork) return undefined;
  const key = materialArtworkProviders.get(artwork.provider).icon(artwork.config);
  return key === undefined ? undefined : lookup(key);
}

/** A material's block face art, from the images its load decoded; undefined without artwork. */
export function materialFaceArt(
  definition: AlchemyMaterialDefinition,
  images: ReadonlyMap<string, CanvasImageSource>,
) {
  const { artwork, identity } = definition;
  return artwork
    ? materialArtworkProviders.get(artwork.provider).faceArt(artwork.config, images, identity.id)
    : undefined;
}

/** Decodes every image a set of definitions uses, once, before anything is painted. */
export function decodeDefinitionAssets(
  definitions: readonly AlchemyMaterialDefinition[],
  decode?: ImageDecoder,
) {
  return decodeAlchemyAssets(definitionAssets(definitions), decode);
}
