import { describe, expect, it } from "vite-plus/test";
import firstSet from "../../../scripts/alchemy-art/first-set.json";
import { alchemyFixture } from "../../alchemy/fixture";
import { artworkPromptsFor, artworkPromptsFrom } from "./artwork-prompts";
import { buildProviders } from "./explorable";
import { materialProvider } from "./material-explorable";
import { explorerView } from "./room";

const label = "Configured prompt (first-set)";

describe("artwork prompts on material pages (#1542)", () => {
  it("looks a material's prompts up for one catalogue, one per set, in set-name order", () => {
    const files = {
      "/scripts/alchemy-art/zeta.json": {
        catalogue: "real",
        materials: { water: { prompt: "Z", seed: 1 } },
      },
      "/scripts/alchemy-art/alpha.json": {
        catalogue: "real",
        materials: { water: { prompt: "A", seed: 1 }, fire: { prompt: "F", seed: 1 } },
      },
      "/scripts/alchemy-art/other.json": {
        catalogue: "fixture",
        materials: { water: { prompt: "O", seed: 1 } },
      },
    };
    const real = artworkPromptsFrom(files, "real");
    expect(real("water")).toEqual([
      { set: "alpha", prompt: "A" },
      { set: "zeta", prompt: "Z" },
    ]);
    expect(real("fire")).toEqual([{ set: "alpha", prompt: "F" }]);
    expect(real("stone")).toEqual([]);
    expect(artworkPromptsFrom(files, "fixture")("water")).toEqual([{ set: "other", prompt: "O" }]);
    expect(artworkPromptsFrom(files, "elsewhere")("water")).toEqual([]);
  });

  it("skips a set without a catalogue or materials table, and an entry without a string prompt", () => {
    const prompts = artworkPromptsFrom(
      {
        "/a.json": { catalogue: "real", style: {} },
        "/b.json": null,
        "/c.json": { materials: { air: { prompt: "no catalogue" } } },
        "/d.json": {
          catalogue: "real",
          materials: { water: { seed: 1 }, fire: { prompt: 3 }, air: { prompt: "ok" } },
        },
      },
      "real",
    );
    expect(prompts("water")).toEqual([]);
    expect(prompts("fire")).toEqual([]);
    expect(prompts("air")).toEqual([{ set: "d", prompt: "ok" }]);
  });

  it("shows the committed set's prompt on the normalized catalogue's material page", () => {
    const { explorable } = explorerView(
      alchemyFixture,
      1,
      [],
      artworkPromptsFor(firstSet.catalogue),
    );
    const material = buildProviders(explorable).get(materialProvider)!;
    expect(material("water")!.fields).toContainEqual([label, firstSet.materials.water.prompt]);
    expect(material("stone")!.fields.map(([name]) => name)).not.toContain(label);
  });

  it("shows no prompt for a catalogue no set names, such as the fixture", () => {
    const { explorable } = explorerView(alchemyFixture, 1, [], artworkPromptsFor("fixture"));
    const material = buildProviders(explorable).get(materialProvider)!;
    expect(material("water")!.fields.map(([name]) => name)).not.toContain(label);
    const unwired = buildProviders(explorerView(alchemyFixture, 1).explorable);
    expect(unwired.get(materialProvider)!("water")!.fields.map(([name]) => name)).not.toContain(
      label,
    );
  });
});
