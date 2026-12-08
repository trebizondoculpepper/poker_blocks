/**
 * Alchemy materials on the playfield (#1534; doc/alchemy-poker.md, "Prototype playfield materials
 * and card faces", #1565). Every Alchemy material becomes a new playfield material: a namespaced
 * id, composed from its Alchemy definition and one shared neutral configuration, with its icon (or
 * its name) on a `rankSuitAndArtwork` card face. Pure: loading, decoding and installing are the
 * `alchemyMaterials` mode trait's preparation (src/alchemy/mode-materials.ts).
 */
import type { SoundEffectId } from "../audio/sfx-registry";
import { getMaterialDefinition, type BlockMaterial, type MaterialDefinition } from "../materials";
import type { PhysicalMass } from "../physical-mass";
import type { CutoffSelection } from "./generation";
import type { MaterialRecipe } from "./recipe-matching";
import type { Catalogue } from "./records";
import type { FaceArt } from "../visual/face-art";
import type { AlchemyMaterialDefinition } from "./material-definitions";

/** The one shared neutral playfield configuration every Alchemy material is composed from. */
export type NeutralPlayfieldConfig = {
  readonly mass: PhysicalMass;
  readonly acoustics: MaterialDefinition["acoustics"];
  readonly transitionSound: SoundEffectId;
  /** The registered material whose base appearance (card stock and ink) every Alchemy card uses. */
  readonly appearanceOf: string;
};

/** An Alchemy material's playfield id: one rule for every material, so no id ever collides. */
export function alchemyPlayfieldId(source: string, id: string): BlockMaterial {
  return `alchemy:${source}:${id}` as BlockMaterial;
}

/** A plain base look: the named material's card stock and ink, without its own effects. */
function neutralAppearance(config: NeutralPlayfieldConfig): MaterialDefinition["appearance"] {
  const { pattern, assembly, surface, height, ink, edge, geometry, reliefScale, endGrainFaces } =
    getMaterialDefinition(config.appearanceOf as BlockMaterial).appearance;
  return { pattern, assembly, surface, height, ink, edge, geometry, reliefScale, endGrainFaces };
}

/** The playfield definition of one Alchemy material: neutral, with its own card artwork. */
export function playfieldDefinition(
  source: string,
  definition: AlchemyMaterialDefinition,
  config: NeutralPlayfieldConfig,
  paint: FaceArt["paint"] | undefined,
): MaterialDefinition {
  const id = alchemyPlayfieldId(source, definition.identity.id);
  return {
    id,
    name: definition.identity.name,
    mass: config.mass,
    // Each Alchemy material is its own family: neutral for diversity scoring (#1565).
    materialFamily: id,
    acoustics: config.acoustics,
    transitionSound: config.transitionSound,
    releaseStatus: { provisional: {} },
    lifecycle: { parent: "ordinaryCard" },
    payloadEligible: false,
    traits: {},
    cardFace: "rankSuitAndArtwork",
    cardArtwork: { paint, caption: definition.identity.name },
    appearance: neutralAppearance(config),
  };
}

/** The catalogue's recipes within a cutoff, in playfield ids. */
export function playfieldRecipes(
  source: string,
  catalogue: Catalogue,
  selection: Pick<CutoffSelection, "recipes">,
): MaterialRecipe[] {
  const kept = new Set(selection.recipes);
  return catalogue.recipes
    .filter(({ id }) => kept.has(id))
    .map(({ id, inputs, output }) => ({
      id,
      ingredients: [alchemyPlayfieldId(source, inputs[0]), alchemyPlayfieldId(source, inputs[1])],
      product: alchemyPlayfieldId(source, output),
    }));
}
