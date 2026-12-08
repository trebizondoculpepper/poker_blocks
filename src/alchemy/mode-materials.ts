/**
 * The `alchemyMaterials` mode trait's preparation (#1534; doc/alchemy-poker.md, "Prototype
 * playfield materials and card faces", #1565). Before a mode that composes the trait opens, its
 * configured catalogue source is loaded, cut at the configured generation, its artwork decoded
 * once, and every kept material installed as a neutral playfield material; its recipes, in
 * playfield ids, become the registered recipe source the mode's recipe controller names. Reads
 * only the trait's configuration: it never names a source, material or mode.
 */
import { installMaterialDefinitions } from "../materials";
import { loadMaterialDefinitions } from "./catalogue-sources";
import { generationDepths, withinCutoff } from "./generation";
import { buildRecipeGraph } from "./graph";
import { decodeDefinitionAssets, materialFaceArt } from "./material-definitions";
import {
  playfieldDefinition,
  playfieldRecipes,
  type NeutralPlayfieldConfig,
} from "./playfield-materials";
import { recipeSources } from "./recipe-step";
import type { ImageDecoder } from "./assets";
import type { FaceArt } from "../visual/face-art";

/** A face art's painter, bound to it; none without art. */
const paintOf = (art: FaceArt | undefined): FaceArt["paint"] | undefined =>
  art && ((g, pen) => art.paint(g, pen));

export type AlchemyMaterialsTrait = {
  /** The registered catalogue source to load. */
  readonly catalogue: string;
  /** The highest generation installed (the shared initial import's limit). */
  readonly cutoff: number;
  /** The shared neutral playfield configuration every material is composed from. */
  readonly playfield: NeutralPlayfieldConfig;
};

/** The recipe source a trait's preparation registers: one per catalogue source. */
export function alchemyRecipeSource(catalogue: string): string {
  return `alchemy:${catalogue}`;
}

/**
 * Loads, cuts, decodes and installs the trait's catalogue, then registers its recipes. A source
 * already prepared is left as it is, so reopening the mode installs nothing twice.
 */
export async function prepareAlchemyMaterials(
  { catalogue: source, cutoff, playfield }: AlchemyMaterialsTrait,
  decode?: ImageDecoder,
): Promise<void> {
  const recipes = alchemyRecipeSource(source);
  if (recipeSources.has(recipes)) return;
  const { catalogue, definitions } = await loadMaterialDefinitions(source);
  const graph = buildRecipeGraph(catalogue);
  const selection = withinCutoff(graph, generationDepths(graph, catalogue.starters), cutoff);
  const kept = new Set(selection.elements);
  const installed = definitions.filter(({ identity }) => kept.has(identity.id));
  const images = await decodeDefinitionAssets(installed, decode);
  installMaterialDefinitions(
    installed.map((definition) =>
      playfieldDefinition(
        source,
        definition,
        playfield,
        paintOf(materialFaceArt(definition, images)),
      ),
    ),
  );
  recipeSources.register(recipes, playfieldRecipes(source, catalogue, selection));
}
