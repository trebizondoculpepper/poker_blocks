/**
 * What a mode's traits prepare before the mode opens (#1534; doc/alchemy-poker.md, "Prototype
 * playfield materials and card faces"). Each entry is keyed by the trait that brings it, as
 * `modeTraitRules` is: a mode composes the trait and its preparation runs, awaited before the
 * mode's load handler on a page load and before a console switch. No code asks which mode it is;
 * traits with no entry prepare nothing.
 */
import type { GameMode, ModeTraits } from "./game-modes";

type TraitPreparations = {
  [Name in keyof ModeTraits]?: (config: NonNullable<ModeTraits[Name]>) => Promise<void>;
};

export const modePreparations: TraitPreparations = {
  /**
   * Installs the configured Alchemy catalogue's materials and registers its recipes. The
   * prototype is development-only (#1534), so catalogue loading and its artwork stay out of the
   * production build: imported only in development, refused otherwise.
   */
  alchemyMaterials: (config) =>
    import.meta.env.DEV
      ? import("./alchemy/mode-materials").then(({ prepareAlchemyMaterials }) =>
          prepareAlchemyMaterials(config),
        )
      : Promise.reject(new Error("Alchemy materials are development-only")),
};

/** Runs every preparation the mode's traits bring, in trait order. */
export async function prepareMode(mode: Pick<GameMode, "traits">): Promise<void> {
  for (const name of Object.keys(mode.traits) as (keyof ModeTraits)[]) {
    const prepare = modePreparations[name] as ((config: unknown) => Promise<void>) | undefined;
    await prepare?.(mode.traits[name]);
  }
}
