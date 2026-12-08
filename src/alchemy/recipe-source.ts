/**
 * The names an `alchemyMaterials` trait's preparation registers under: one recipe source (#1534)
 * and one material pool (#1563) per catalogue source. Their own module, with no imports, so the
 * mode's run rules and configuration can name them without pulling catalogue loading into the
 * production build.
 */
export function alchemyRecipeSource(catalogue: string): string {
  return `alchemy:${catalogue}`;
}

/** The material pool of a catalogue source's installed playfield materials, in catalogue order. */
export function alchemyMaterialPool(catalogue: string): string {
  return `alchemy:${catalogue}`;
}
