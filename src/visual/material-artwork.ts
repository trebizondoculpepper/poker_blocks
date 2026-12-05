/**
 * Material artwork providers (#1541; doc/alchemy-explorer.md, "Material definitions and artwork"
 * and "Shared icon resolution and catalogue-scoped artwork"). A material's artwork names a
 * provider registered here and gives it configuration. The provider says which asset keys its
 * configuration uses (validated and decoded at load), which one stands for the material in 2D (its
 * icon) and how to paint it on a block's faces. Providers are keyed by provider name, never by
 * material, and read only their own configuration.
 */
import { Registry } from "../core/registry";
import type { FaceArt } from "./face-art";

export type MaterialArtworkProvider = {
  /** Problems with this configuration; empty when it is valid. */
  validate(config: unknown): readonly string[];
  /** The asset keys a valid configuration uses. */
  assets(config: unknown): readonly string[];
  /** The asset key that stands for the material in 2D, if any. */
  icon(config: unknown): string | undefined;
  /** The block face art, from the load's decoded images; `seed` is the material id. */
  faceArt(config: unknown, images: ReadonlyMap<string, CanvasImageSource>, seed: string): FaceArt;
};

export const materialArtworkProviders = new Registry<MaterialArtworkProvider>(
  "material artwork provider",
);

/** The face canvas the art is painted centred on (face-art.ts). */
const face = 256;

/** The size of a decoded image: an image element's natural size, or a bitmap's or canvas's. */
const sizeOf = (image: CanvasImageSource) => {
  const { naturalWidth, naturalHeight, width, height } = image as {
    naturalWidth?: number;
    naturalHeight?: number;
    width: number;
    height: number;
  };
  return { width: naturalWidth || width, height: naturalHeight || height };
};

/** Where an image of this size sits on the face: fitted, aspect kept, centred. */
export function fittedOnFace(
  width: number,
  height: number,
): [x: number, y: number, w: number, h: number] {
  const scale = Math.min(face / width, face / height);
  const [w, h] = [width * scale, height * scale];
  return [(face - w) / 2, (face - h) / 2, w, h];
}

type ImageConfig = { readonly asset: string };
const imageConfig = (config: unknown) => config as ImageConfig;

/**
 * The default artwork: one image on every face the block paints, fitted with its aspect ratio
 * kept and its transparency preserved. Configuration: `{ asset: <asset key> }`.
 */
materialArtworkProviders.register("image", {
  validate(config) {
    const asset = (config as Partial<ImageConfig> | null)?.asset;
    return typeof asset === "string" && asset.length > 0
      ? []
      : ["image artwork needs an asset key"];
  },
  assets: (config) => [imageConfig(config).asset],
  icon: (config) => imageConfig(config).asset,
  faceArt(config, images, seed) {
    const image = images.get(imageConfig(config).asset);
    if (!image) throw new Error(`Image artwork "${imageConfig(config).asset}" was not decoded`);
    const { width, height } = sizeOf(image);
    const placed = fittedOnFace(width, height);
    return {
      seed,
      paint(g) {
        g.drawImage(image, ...placed);
      },
    };
  },
});
