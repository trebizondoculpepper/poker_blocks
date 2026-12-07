import { describe, expect, it } from "vite-plus/test";
import {
  centreSprite,
  decodePng,
  encodePng,
  opaqueBounds,
  spriteProblems,
  type Sprite,
} from "./alchemy-art";

const needs = { size: 8, padding: 1, corner: 2 };

/** An 8×8 sprite, transparent except an opaque red block from (x0, y0) to (x1, y1) inclusive. */
function block(x0: number, y0: number, x1: number, y1: number): Sprite {
  const pixels = new Uint8Array(8 * 8 * 4);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) pixels.set([200, 30, 30, 255], (y * 8 + x) * 4);
  }
  return { width: 8, height: 8, pixels };
}

describe("alchemy artwork helpers (#1522)", () => {
  it("round-trips RGBA pixels through PNG", () => {
    const sprite = block(2, 3, 5, 4);
    const decoded = decodePng(encodePng(sprite));
    expect(decoded.width).toBe(8);
    expect(decoded.height).toBe(8);
    expect([...decoded.pixels]).toEqual([...sprite.pixels]);
  });

  it("refuses a file that is not a PNG", () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow("Not a PNG");
  });

  it("accepts a centred, padded sprite with clear corners", () => {
    expect(spriteProblems(block(2, 2, 5, 5), needs)).toEqual([]);
  });

  it("centres a silhouette by whole pixels and reports the shift", () => {
    const { sprite, shift } = centreSprite(block(0, 0, 3, 3));
    expect(shift).toEqual([2, 2]);
    expect(opaqueBounds(sprite)).toEqual({ left: 2, top: 2, right: 5, bottom: 5 });
    expect(spriteProblems(sprite, needs)).toEqual([]);
  });

  it("reports every problem: size, padding, centring and corners", () => {
    expect(spriteProblems(block(0, 0, 3, 3), { ...needs, size: 16 })).toEqual([
      "is 8×8, not 16×16",
      "has edge padding 0px, needs 1px",
      "is off centre (margins 0/0/4/4)",
      "has a non-transparent corner at (0, 0)",
    ]);
    expect(spriteProblems(block(0, 0, 7, 7), needs)).toContain("has no transparent pixels");
    expect(spriteProblems({ width: 8, height: 8, pixels: new Uint8Array(256) }, needs)).toEqual([
      "is fully transparent",
    ]);
  });
});
