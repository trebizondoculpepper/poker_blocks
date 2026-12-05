/**
 * The Alchemy Explorer's node inspector (#1519; doc/alchemy-explorer.md, "Node inspector"). It
 * describes a selected material square or recipe diamond from the derived metadata lookup and
 * the graph, and computes nothing itself. Each inspectable node is found by its own data
 * attribute and described by its own handler, so nothing asks what kind a node is.
 */
import type { AlchemyAsset } from "../../alchemy/assets";
import type { GenerationDepths } from "../../alchemy/generation";
import type { RecipeGraph } from "../../alchemy/graph";
import type { MaterialMetadata, RecipeParts } from "../../alchemy/metadata";
import type { ElementId, RecipeId } from "../../alchemy/records";

/** What the inspector reads: always the whole graph's derived values, whatever the cutoff. */
export type InspectorModel = {
  readonly names: ReadonlyMap<ElementId, string>;
  readonly metadata: ReadonlyMap<ElementId, MaterialMetadata>;
  readonly recipes: ReadonlyMap<RecipeId, RecipeParts>;
  readonly depths: GenerationDepths;
  /**
   * Each material's icon, from its composed definition's artwork (#1521; `materialIcon`). A
   * material missing here has no artwork.
   */
  readonly icons: ReadonlyMap<ElementId, AlchemyAsset>;
};

/**
 * A described node's artwork (#1521): its icon when it has one, and a text label that stays when
 * there is no icon or the image fails to load.
 */
export type DescribedArtwork = {
  readonly icon: { readonly url: string; readonly alt: string } | undefined;
  readonly label: string;
};

/** A titled list of label and value rows, and the node's artwork where it has that capability. */
export type Description = {
  readonly title: string;
  readonly rows: readonly (readonly [label: string, value: string])[];
  readonly artwork?: DescribedArtwork;
};

export function inspectorModel(
  graph: RecipeGraph,
  depths: GenerationDepths,
  metadata: ReadonlyMap<ElementId, MaterialMetadata>,
  recipes: ReadonlyMap<RecipeId, RecipeParts>,
  icons: ReadonlyMap<ElementId, AlchemyAsset> = new Map(),
): InspectorModel {
  return {
    names: new Map(graph.elements.map(({ id, name }) => [id, name])),
    metadata,
    recipes,
    depths,
    icons,
  };
}

const nameOf = (model: InspectorModel, id: ElementId) => model.names.get(id) ?? id;

/** A recipe's ingredients as text, a repeated one shown ×2 rather than dropped. */
export function ingredientsText(model: InspectorModel, recipe: RecipeId): string {
  const parts = model.recipes.get(recipe);
  if (!parts) return recipe;
  return parts.inputs
    .map(
      ({ id, multiplicity }) =>
        `${nameOf(model, id)}${multiplicity > 1 ? ` ×${multiplicity}` : ""}`,
    )
    .join(" + ");
}

const unreachableText = "unreachable";
/** The inspector's empty state for a material without artwork (doc/alchemy-explorer.md, #1520). */
export const noArtworkText = "No artwork";

/** A material's artwork: its icon, captioned with its asset key, or the explicit empty state. */
export function describeArtwork(model: InspectorModel, id: ElementId): DescribedArtwork {
  const icon = model.icons.get(id);
  return icon
    ? { icon: { url: icon.url, alt: nameOf(model, id) }, label: icon.key }
    : { icon: undefined, label: noArtworkText };
}

export function describeMaterial(model: InspectorModel, id: ElementId): Description {
  const entry = model.metadata.get(id) ?? { reachable: false };
  const values = entry.reachable
    ? {
        generation: String(entry.generation),
        baseScore: String(entry.baseScore),
        primary: entry.primaryRecipe ? ingredientsText(model, entry.primaryRecipe) : "starter",
      }
    : { generation: unreachableText, baseScore: unreachableText, primary: unreachableText };
  return {
    title: nameOf(model, id),
    rows: [
      ["ID", id],
      ["Generation", values.generation],
      ["Base score", values.baseScore],
      ["Primary recipe", values.primary],
    ],
    artwork: describeArtwork(model, id),
  };
}

export function describeRecipe(model: InspectorModel, id: RecipeId): Description {
  const parts = model.recipes.get(id);
  const depth = model.depths.recipes.get(id);
  return {
    title: "Recipe",
    rows: [
      ["ID", id],
      ["Ingredients", ingredientsText(model, id)],
      ["Output", parts ? nameOf(model, parts.output) : unreachableText],
      ["Generation", depth?.reachable ? String(depth.generation) : unreachableText],
    ],
  };
}

/**
 * Each inspectable node: the data attribute holding its ID, how to describe it and, where its
 * detail page exists, the Explorable provider that addresses it (#1525; "Open details").
 */
const inspectableNodes: readonly {
  readonly attribute: string;
  readonly describe: (model: InspectorModel, id: string) => Description;
  readonly provider?: string;
}[] = [
  { attribute: "data-element", describe: describeMaterial, provider: "material" },
  { attribute: "data-recipe", describe: describeRecipe, provider: "recipe" },
];

/** The inspectable node at or around `target`, with its description, if there is one. */
export function inspectNode(
  model: InspectorModel,
  target: EventTarget | null,
):
  | {
      node: Element;
      description: Description;
      /** The node's detail page address, when one exists. */
      address?: { provider: string; id: string };
    }
  | undefined {
  // Only elements can be inspected; a text node or the window has no `closest`.
  const start = target as Partial<Pick<Element, "closest">> | null;
  if (typeof start?.closest !== "function") return undefined;
  for (const { attribute, describe, provider } of inspectableNodes) {
    const node = (start as Element).closest(`[${attribute}]`);
    if (!node) continue;
    const id = node.getAttribute(attribute)!;
    return {
      node,
      description: describe(model, id),
      ...(provider === undefined ? {} : { address: { provider, id } }),
    };
  }
  return undefined;
}

/** Keeps a dragged panel inside its container: offsets within the free space on each side. */
export function clampOffset(
  offset: readonly [number, number],
  free: { left: number; right: number; up: number; down: number },
): [number, number] {
  return [
    Math.min(free.right, Math.max(-free.left, offset[0])),
    Math.min(free.down, Math.max(-free.up, offset[1])),
  ];
}
