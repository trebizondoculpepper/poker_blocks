/**
 * Draws a recipe graph layout as SVG markup (#1502; doc/alchemy-explorer.md, "Layout and
 * rendering"): a named square per element, an unnamed diamond per recipe, arrows from each input
 * into its diamond and from the diamond to its output, and `×2` on a repeated ingredient's arrow.
 * It draws only what the layout gives it and knows nothing about the catalogue.
 */
import type {
  Arrow,
  InputArrow,
  PlacedElement,
  PlacedRecipe,
  RecipeGraphLayout,
} from "../../alchemy/layout";

/** Shape sizes in layout units. */
export const shapes = { elementWidth: 132, elementHeight: 30, diamond: 9 };

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const fixed = (value: number) => Number(value.toFixed(1));

/** An arrow from one shape's edge to the other's, so its head stays visible. */
function trimmed({ from, to }: Arrow, startGap: number, endGap: number) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  return {
    x1: fixed(from.x + (dx / length) * startGap),
    y1: fixed(from.y + (dy / length) * startGap),
    x2: fixed(to.x - (dx / length) * endGap),
    y2: fixed(to.y - (dy / length) * endGap),
  };
}

const line = ({ x1, y1, x2, y2 }: ReturnType<typeof trimmed>, className: string) =>
  `<line class="${className}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#alchemy-arrow)"/>`;

const elementShape = ({ id, name, x, y }: PlacedElement) =>
  `<g class="alchemy-element" data-element="${escape(id)}"><rect x="${fixed(x - shapes.elementWidth / 2)}" y="${fixed(y - shapes.elementHeight / 2)}" width="${shapes.elementWidth}" height="${shapes.elementHeight}"/><text x="${fixed(x)}" y="${fixed(y)}">${escape(name)}</text></g>`;

const recipeShape = ({ id, x, y }: PlacedRecipe) => {
  const r = shapes.diamond;
  return `<polygon class="alchemy-recipe" data-recipe="${escape(id)}" points="${fixed(x)},${fixed(y - r)} ${fixed(x + r)},${fixed(y)} ${fixed(x)},${fixed(y + r)} ${fixed(x - r)},${fixed(y)}"><title>${escape(id)}</title></polygon>`;
};

const elementGap = shapes.elementWidth / 2;
const inputArrow = (arrow: InputArrow) =>
  line(trimmed(arrow, elementGap, shapes.diamond + 2), "alchemy-input");
const outputArrow = (arrow: Arrow) =>
  line(trimmed(arrow, shapes.diamond, elementGap + 2), "alchemy-output");
const repeatLabel = ({ from, to, multiplicity }: InputArrow) =>
  `<text class="alchemy-repeat" x="${fixed((from.x + to.x) / 2)}" y="${fixed((from.y + to.y) / 2 - 4)}">×${multiplicity}</text>`;

/** The whole graph as one `<svg>` element's markup, sized to the layout. */
export function renderRecipeGraph(layout: RecipeGraphLayout): string {
  return [
    `<svg class="alchemy-graph" xmlns="http://www.w3.org/2000/svg" width="${fixed(layout.width)}" height="${fixed(layout.height)}" viewBox="0 0 ${fixed(layout.width)} ${fixed(layout.height)}">`,
    `<defs><marker id="alchemy-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>`,
    `<g data-explorer="content">`,
    ...layout.inputArrows.map(inputArrow),
    ...layout.outputArrows.map(outputArrow),
    ...layout.inputArrows.filter(({ multiplicity }) => multiplicity > 1).map(repeatLabel),
    ...layout.recipes.map(recipeShape),
    ...layout.elements.map(elementShape),
    `</g></svg>`,
  ].join("");
}
