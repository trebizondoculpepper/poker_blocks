/**
 * Draws a recipe graph layout as SVG markup (#1502; doc/alchemy-explorer.md, "Layout and
 * rendering"): a named square per element, an unnamed diamond per recipe, arrows from each input
 * into its diamond and from the diamond to its output, and `×2` on a repeated ingredient's arrow.
 * It draws only what the layout gives it and knows nothing about the catalogue. A material's icon,
 * when the caller supplies one (#1524), sits at the left of its square beside the name.
 */
import type {
  Arrow,
  InputArrow,
  PlacedElement,
  PlacedRecipe,
  RecipeGraphLayout,
} from "../../alchemy/layout";

/** Shape sizes in layout units. */
export const shapes = { elementWidth: 132, elementHeight: 30, diamond: 9, icon: 24 };

/** A material's icon URL, or undefined to draw the labelled square alone. */
export type ElementIcon = (id: string) => { readonly url: string } | undefined;

export const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const fixed = (value: number) => Number(value.toFixed(1));

type Gap = (ux: number, uy: number) => number;

/** The distance from an element's centre to its rectangle's edge along the unit ray (ux, uy). */
export const elementEdge =
  (extra = 0): Gap =>
  (ux, uy) =>
    Math.min(
      Math.abs(ux) > 1e-9 ? shapes.elementWidth / 2 / Math.abs(ux) : Infinity,
      Math.abs(uy) > 1e-9 ? shapes.elementHeight / 2 / Math.abs(uy) : Infinity,
    ) + extra;
const fixedGap =
  (gap: number): Gap =>
  () =>
    gap;

/** An arrow from one shape's edge to the other's, so its head stays visible. */
function trimmed({ from, to }: Arrow, start: Gap, end: Gap) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const startGap = start(dx / length, dy / length);
  const endGap = end(dx / length, dy / length);
  return {
    x1: fixed(from.x + (dx / length) * startGap),
    y1: fixed(from.y + (dy / length) * startGap),
    x2: fixed(to.x - (dx / length) * endGap),
    y2: fixed(to.y - (dy / length) * endGap),
  };
}

const line = ({ x1, y1, x2, y2 }: ReturnType<typeof trimmed>, className: string) =>
  `<line class="${className}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#alchemy-arrow)"/>`;

// Every node is focusable and named, so the inspector can select it from the keyboard (#1519).
// An icon keeps its aspect ratio and transparency (SVG's default `xMidYMid meet`), and the name
// moves right by half the icon's room so the two don't overlap (#1524).
const elementShape =
  (iconOf: ElementIcon) =>
  ({ id, name, x, y }: PlacedElement) => {
    const left = x - shapes.elementWidth / 2;
    const icon = iconOf(id);
    const room = icon ? shapes.icon + 4 : 0;
    const image = icon
      ? `<image class="alchemy-element-icon" href="${escape(icon.url)}" x="${fixed(left + 3)}" y="${fixed(y - shapes.icon / 2)}" width="${shapes.icon}" height="${shapes.icon}"/>`
      : "";
    return `<g class="alchemy-element" data-element="${escape(id)}" tabindex="0" role="button" aria-label="Material ${escape(name)}"><rect x="${fixed(left)}" y="${fixed(y - shapes.elementHeight / 2)}" width="${shapes.elementWidth}" height="${shapes.elementHeight}"/>${image}<text x="${fixed(x + room / 2)}" y="${fixed(y)}">${escape(name)}</text></g>`;
  };

const recipeShape = ({ id, x, y }: PlacedRecipe) => {
  const r = shapes.diamond;
  return `<polygon class="alchemy-recipe" data-recipe="${escape(id)}" tabindex="0" role="button" aria-label="Recipe ${escape(id)}" points="${fixed(x)},${fixed(y - r)} ${fixed(x + r)},${fixed(y)} ${fixed(x)},${fixed(y + r)} ${fixed(x - r)},${fixed(y)}"><title>${escape(id)}</title></polygon>`;
};

const inputArrow = (arrow: InputArrow) =>
  line(trimmed(arrow, elementEdge(), fixedGap(shapes.diamond + 2)), "alchemy-input");
const outputArrow = (arrow: Arrow) =>
  line(trimmed(arrow, fixedGap(shapes.diamond), elementEdge(2)), "alchemy-output");
const repeatLabel = ({ from, to, multiplicity }: InputArrow) =>
  `<text class="alchemy-repeat" x="${fixed((from.x + to.x) / 2)}" y="${fixed((from.y + to.y) / 2 - 4)}">×${multiplicity}</text>`;

/**
 * The whole graph as one `<svg>` element's markup, sized to the layout. `iconOf` gives each
 * material's icon; by default none has one.
 */
export function renderRecipeGraph(
  layout: RecipeGraphLayout,
  iconOf: ElementIcon = () => undefined,
): string {
  return [
    `<svg class="alchemy-graph" xmlns="http://www.w3.org/2000/svg" width="${fixed(layout.width)}" height="${fixed(layout.height)}" viewBox="0 0 ${fixed(layout.width)} ${fixed(layout.height)}">`,
    `<defs><marker id="alchemy-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>`,
    `<g data-explorer="content">`,
    ...layout.inputArrows.map(inputArrow),
    ...layout.outputArrows.map(outputArrow),
    ...layout.inputArrows.filter(({ multiplicity }) => multiplicity > 1).map(repeatLabel),
    ...layout.recipes.map(recipeShape),
    ...layout.elements.map(elementShape(iconOf)),
    `</g></svg>`,
  ].join("");
}
