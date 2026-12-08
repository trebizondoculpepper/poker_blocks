/**
 * The `alchemyMaterials` mode trait's preparation (#1534; doc/alchemy-poker.md, "Prototype
 * playfield materials and card faces", #1565). Before a mode that composes the trait opens, its
 * configured catalogue source is loaded, cut at the configured generation, its artwork decoded
 * once, and every kept material installed as a neutral playfield material; its recipes, in
 * playfield ids, become the registered recipe source an `alchemyRecipes` trait names, and the
 * installed materials a registered material pool (#1563). Reads
 * only the trait's configuration: it never names a source, material or mode.
 */
import { installMaterialDefinitions, materialPools } from "../materials";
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
import { alchemyMaterialPool, alchemyRecipeSource } from "./recipe-source";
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

/** Preparations still loading, by recipe source, so a repeated request awaits the same one. */
const inFlight = new Map<string, Promise<void>>();

/**
 * Loads, cuts, decodes and installs the trait's catalogue, then registers its recipes. A source
 * already prepared is left as it is, and a request made while it is still loading awaits that
 * same preparation, so nothing is installed twice. A failed preparation is forgotten, so it can
 * be retried.
 */
export function prepareAlchemyMaterials(
  trait: AlchemyMaterialsTrait,
  decode?: ImageDecoder,
): Promise<void> {
  const recipes = alchemyRecipeSource(trait.catalogue);
  if (recipeSources.has(recipes)) return Promise.resolve();
  const pending = inFlight.get(recipes);
  if (pending) return pending;
  const preparation = install(trait, recipes, decode).finally(() => inFlight.delete(recipes));
  inFlight.set(recipes, preparation);
  return preparation;
}

async function install(
  { catalogue: source, cutoff, playfield }: AlchemyMaterialsTrait,
  recipes: string,
  decode?: ImageDecoder,
): Promise<void> {
  const { catalogue, definitions } = await loadMaterialDefinitions(source);
  const graph = buildRecipeGraph(catalogue);
  const selection = withinCutoff(graph, generationDepths(graph, catalogue.starters), cutoff);
  const kept = new Set(selection.elements);
  const installed = definitions.filter(({ identity }) => kept.has(identity.id));
  const images = await decodeDefinitionAssets(installed, decode);
  const materials = installed.map((definition) =>
    playfieldDefinition(
      source,
      definition,
      playfield,
      paintOf(materialFaceArt(definition, images)),
    ),
  );
  installMaterialDefinitions(materials);
  materialPools.register(alchemyMaterialPool(source), () => materials);
  recipeSources.register(recipes, playfieldRecipes(source, catalogue, selection));
}
