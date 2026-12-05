/**
 * The one Alchemy asset lookup (#1541; doc/alchemy-explorer.md, "Shared icon resolution and
 * catalogue-scoped artwork"). The only glob of `src/assets/alchemy/`, eager and with `?url` as the
 * sound and music catalogues do: an asset key (a file's name without extension) resolves to a
 * browser URL that an SVG `<image href>` or an HTML `<img src>` can use, and the same URL is
 * decoded once per load for canvas face art. No consumer resolves an asset key any other way.
 */

/** A bundled artwork file: its key and a browser-consumable URL. */
export type AlchemyAsset = { readonly key: string; readonly url: string };

/** Asset keys to URLs, from a glob's paths. Two files with one key are refused at build. */
export function assetIndex(files: Record<string, string>): ReadonlyMap<string, AlchemyAsset> {
  const index = new Map<string, AlchemyAsset>();
  for (const [path, url] of Object.entries(files)) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const key = name.slice(0, name.lastIndexOf(".") > 0 ? name.lastIndexOf(".") : undefined);
    if (index.has(key)) throw new Error(`Two Alchemy assets share the key "${key}"`);
    index.set(key, Object.freeze({ key, url }));
  }
  return index;
}

const bundled = assetIndex(
  import.meta.glob<string>("../assets/alchemy/*.{png,svg,webp}", {
    eager: true,
    query: "?url",
    import: "default",
  }),
);

/** The bundled asset with this key, or undefined when there is no such file. */
export function alchemyAsset(key: string): AlchemyAsset | undefined {
  return bundled.get(key);
}

/** Decodes one image URL for canvas painting. */
export type ImageDecoder = (url: string) => Promise<CanvasImageSource>;

/** The browser's decoder: an image element, fully decoded before it is returned. */
export const decodeImage: ImageDecoder = async (url) => {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
};

/**
 * Decodes each distinct key once, for one load. The images are shared, read-only inputs to the
 * face art built from them. An unknown key is refused: load validation should have caught it.
 */
export async function decodeAlchemyAssets(
  keys: readonly string[],
  decode: ImageDecoder = decodeImage,
  lookup: (key: string) => AlchemyAsset | undefined = alchemyAsset,
): Promise<ReadonlyMap<string, CanvasImageSource>> {
  const distinct = [...new Set(keys)];
  const images = await Promise.all(
    distinct.map((key) => {
      const asset = lookup(key);
      if (!asset) throw new Error(`Unknown Alchemy asset "${key}"`);
      return decode(asset.url);
    }),
  );
  return new Map(distinct.map((key, index) => [key, images[index]]));
}
