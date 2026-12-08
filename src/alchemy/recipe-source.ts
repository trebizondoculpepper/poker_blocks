/**
 * The recipe source an `alchemyMaterials` trait's preparation registers: one per catalogue
 * source (#1534). Its own module, with no imports, so the mode's run rules can name it without
 * pulling catalogue loading into the production build.
 */
export function alchemyRecipeSource(catalogue: string): string {
  return `alchemy:${catalogue}`;
}
