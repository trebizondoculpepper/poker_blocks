import { describe, expect, it } from "vite-plus/test";
import { fittedOnFace } from "../visual/material-artwork";
import { alchemyAsset, assetIndex, decodeAlchemyAssets } from "./assets";
import { catalogueSources, CatalogueRefused, loadMaterialDefinitions } from "./catalogue-sources";
import { alchemyFixture } from "./fixture";
import {
  composeMaterialDefinitions,
  decodeDefinitionAssets,
  definitionAssets,
  materialFaceArt,
  materialIcon,
  type MaterialConfiguration,
} from "./material-definitions";

const image = (asset: string) => ({ provider: "image", config: { asset } });
const compose = (configuration: MaterialConfiguration) =>
  composeMaterialDefinitions(alchemyFixture, configuration);

describe("Alchemy material definitions and artwork (#1541)", () => {
  it("composes the fixture with its own configuration, independently of the real catalogue", async () => {
    const { definitions } = await loadMaterialDefinitions("fixture");
    expect(definitions.map(({ identity }) => identity.id)).toEqual(
      alchemyFixture.elements.map(({ id }) => id),
    );
    expect(definitions.find(({ identity }) => identity.id === "water")).toEqual({
      identity: { id: "water", name: "Water" },
      artwork: image("fixture-swatch"),
    });
  });

  it("gives a material without configuration identity only, and no icon or face art", async () => {
    const { definitions } = await loadMaterialDefinitions("fixture");
    const fire = definitions.find(({ identity }) => identity.id === "fire")!;
    expect(fire).toEqual({ identity: { id: "fire", name: "Fire" } });
    expect(materialIcon(fire)).toBeUndefined();
    expect(materialFaceArt(fire, new Map())).toBeUndefined();
  });

  it("refuses, as a whole and listing every problem, configuration the catalogue can't take", () => {
    const result = compose([
      { id: "aether", artwork: image("fixture-swatch") },
      { id: "fire", artwork: image("no-such-file") },
      { id: "earth", artwork: { provider: "hologram", config: {} } },
      { id: "air", artwork: { provider: "image", config: { asset: 7 } } },
      { id: "water" },
      { id: "water" },
    ]);
    expect(result).toEqual({
      valid: false,
      problems: [
        "configuration for unknown material aether",
        "fire: unknown asset no-such-file",
        "earth: unknown artwork provider hologram",
        "air: image artwork needs an asset key",
        "two configuration entries for water",
      ],
    });
  });

  it("refuses a source whose own configuration names an unknown asset when it loads", async () => {
    if (!catalogueSources.has("test-bad-artwork"))
      catalogueSources.register("test-bad-artwork", {
        load: async () => alchemyFixture,
        materials: [{ id: "lava", artwork: image("missing") }],
      });
    const refusal = await loadMaterialDefinitions("test-bad-artwork").catch((error) => error);
    expect(refusal).toBeInstanceOf(CatalogueRefused);
    expect((refusal as CatalogueRefused).problems).toEqual(["lava: unknown asset missing"]);
  });

  it("resolves an icon to a browser URL for SVG and HTML from the one asset lookup", async () => {
    const { definitions } = await loadMaterialDefinitions("fixture");
    const water = definitions.find(({ identity }) => identity.id === "water")!;
    const icon = materialIcon(water);
    expect(icon).toEqual(alchemyAsset("fixture-swatch"));
    expect(icon?.key).toBe("fixture-swatch");
    // Vite serves a fingerprinted file, or inlines a small one as a data URL: either works as an
    // `<img src>` or an SVG `<image href>`.
    expect(icon?.url).toMatch(/^data:image\/svg\+xml|fixture-swatch.*\.svg$/);
  });

  it("indexes assets by file name without extension and refuses a shared key", () => {
    const index = assetIndex({
      "../a/fire.png": "/fire.123.png",
      "../a/ice-crystal.svg": "/i.svg",
    });
    expect([...index.keys()]).toEqual(["fire", "ice-crystal"]);
    expect(index.get("fire")).toEqual({ key: "fire", url: "/fire.123.png" });
    expect(() => assetIndex({ "../a/x.png": "/1", "../b/x.svg": "/2" })).toThrow(
      /share the key "x"/,
    );
  });

  it("decodes each asset a load uses once, from its URL, before painting", async () => {
    const decoded: string[] = [];
    const decode = async (url: string) => {
      decoded.push(url);
      return { width: 64, height: 32 } as unknown as CanvasImageSource;
    };
    const { definitions } = await loadMaterialDefinitions("fixture");
    expect(definitionAssets(definitions)).toEqual(["fixture-swatch"]);
    const images = await decodeDefinitionAssets([...definitions, ...definitions], decode);
    expect(decoded).toEqual([alchemyAsset("fixture-swatch")!.url]);
    expect([...images.keys()]).toEqual(["fixture-swatch"]);
    await expect(decodeAlchemyAssets(["missing"], decode)).rejects.toThrow(/Unknown Alchemy asset/);
  });

  it("paints the image fitted and centred on every face, seeded by the material id", async () => {
    const { definitions } = await loadMaterialDefinitions("fixture");
    const water = definitions.find(({ identity }) => identity.id === "water")!;
    const picture = { width: 64, height: 32 } as unknown as CanvasImageSource;
    const art = materialFaceArt(water, new Map([["fixture-swatch", picture]]))!;
    expect(art.seed).toBe("water");
    const drawn: unknown[][] = [];
    const g = { drawImage: (...args: unknown[]) => drawn.push(args) };
    art.paint(g as unknown as CanvasRenderingContext2D, () => "black");
    expect(drawn).toEqual([[picture, 0, 64, 256, 128]]);
    // A portrait image is fitted by its height instead.
    expect(fittedOnFace(32, 64)).toEqual([64, 0, 128, 256]);
    expect(() => materialFaceArt(water, new Map())).toThrow(/not decoded/);
  });
});
