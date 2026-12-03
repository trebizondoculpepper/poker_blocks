import { describe, expect, it } from "vite-plus/test";
import { alchemyFixture } from "../../alchemy/fixture";
import { defaultGenerationCutoff } from "../../alchemy/generation";
import { gameModeFor } from "../../game-modes";
import { explorerView } from "./room";

describe("the Alchemy Explorer (#1502)", () => {
  it("draws the whole graph without a cutoff", () => {
    const { graph, summary } = explorerView(alchemyFixture, undefined);
    expect(graph.elements).toHaveLength(10);
    expect(summary).toBe("Whole graph: 10 elements, 8 recipes");
  });

  it("draws a cutoff's subgraph and shows its counts", () => {
    const { graph, summary } = explorerView(alchemyFixture, 2);
    expect(graph.elements).toHaveLength(8);
    expect(graph.recipes).toHaveLength(5);
    expect(summary).toBe(
      "Cutoff 2: 8 elements and 5 recipes of 10 elements, 8 recipes (by generation 4 / 3 / 1; 1 beyond the cutoff, 1 unreachable, 3 recipes dropped)",
    );
  });

  it("is a developer mode opening straight onto the Explorer, configured by data", () => {
    const mode = gameModeFor("dev23");
    expect(mode.traits).toMatchObject({ onLoad: "scene", console: { name: "dev23" } });
    expect(mode.startScene).toBe("alchemy-explorer");
    const scene = mode.scenes.find(({ id }) => id === "dev23/alchemy-explorer");
    expect(scene?.traits.devAlchemyExplorer).toEqual({
      catalogue: "normalized",
      cutoff: defaultGenerationCutoff,
      backTo: "game",
    });
  });
});
