import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "./fixture";
import { validateCatalogue } from "./records";

const withRecipes = (recipes: unknown[]) => ({ ...alchemyFixture, recipes });
const problemsOf = (data: unknown) => {
  const result = validateCatalogue(data);
  return result.valid ? [] : result.problems;
};

describe("Alchemy catalogue validation (#1500)", () => {
  it("accepts the fixture unchanged", () => {
    expect(validateCatalogue(alchemyFixture)).toEqual({ valid: true, catalogue: alchemyFixture });
  });

  it("refuses a dangling reference", () => {
    expect(
      problemsOf(withRecipes([{ id: "r", inputs: ["fire", "unobtainium"], output: "steam" }])),
    ).toEqual(["recipe r: unknown element unobtainium"]);
  });

  it("refuses a recipe without exactly two inputs", () => {
    expect(
      problemsOf(withRecipes([{ id: "r", inputs: ["air", "fire", "water"], output: "steam" }])),
    ).toHaveLength(1);
    expect(problemsOf(withRecipes([{ id: "r", inputs: ["air"], output: "steam" }]))).toHaveLength(
      1,
    );
  });

  it("refuses a duplicate element id", () => {
    expect(
      problemsOf({
        ...alchemyFixture,
        elements: [...alchemyFixture.elements, { id: "fire", name: "Fire again" }],
      }),
    ).toEqual(["duplicate element fire"]);
  });

  it("refuses duplicate recipe ids and the same recipe twice", () => {
    expect(
      problemsOf(
        withRecipes([
          { id: "a", inputs: ["fire", "water"], output: "steam" },
          { id: "a", inputs: ["earth", "fire"], output: "lava" },
          { id: "b", inputs: ["fire", "water"], output: "steam" },
        ]),
      ),
    ).toEqual(["duplicate recipe id a", "the same recipe twice: fire + water → steam"]);
  });

  it("refuses inputs out of canonical order rather than repairing them", () => {
    expect(
      problemsOf(withRecipes([{ id: "r", inputs: ["water", "fire"], output: "steam" }])),
    ).toEqual(["recipe r: inputs are not in canonical order"]);
  });

  it("refuses an unknown starter and data of the wrong shape", () => {
    expect(problemsOf({ ...alchemyFixture, starters: ["aether"] })).toEqual([
      "unknown starter aether",
    ]);
    expect(problemsOf(null)).toEqual(["catalogue is not an object"]);
    expect(problemsOf({ elements: [] })).toHaveLength(1);
  });
});
