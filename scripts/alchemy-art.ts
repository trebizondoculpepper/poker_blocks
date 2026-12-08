/**
 * Helpers for preparing Alchemy material artwork (#1522): a small PNG codec (8-bit, non-interlaced
 * RGBA, RGB or palette images, which is what the generator returns) and the sprite checks the
 * ticket asks for: real transparency, clear corners and a centred silhouette. Pure, so the
 * generation script stays a thin loop and these are tested without any network.
 */
import { crc32, deflateSync, inflateSync } from "node:zlib";

/** A decoded image: `pixels` holds RGBA bytes, row by row. */
export type Sprite = {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
};

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const channelsByColourType = new Map([
  [2, 3], // RGB
  [3, 1], // palette index
  [6, 4], // RGBA
]);

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const toLeft = Math.abs(estimate - left);
  const toUp = Math.abs(estimate - up);
  const toUpLeft = Math.abs(estimate - upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
}

/** Reverses the per-row filters of PNG scanlines (filter method 0). */
function unfilter(data: Uint8Array, height: number, stride: number, bpp: number): Uint8Array {
  const out = new Uint8Array(height * stride);
  const filters = [
    (_x: number, _a: number, _b: number, _c: number) => 0,
    (_x: number, a: number) => a,
    (_x: number, _a: number, b: number) => b,
    (_x: number, a: number, b: number) => (a + b) >> 1,
    (_x: number, a: number, b: number, c: number) => paeth(a, b, c),
  ];
  for (let y = 0; y < height; y++) {
    const predict = filters[data[y * (stride + 1)]];
    if (!predict) throw new Error(`Unsupported PNG filter ${data[y * (stride + 1)]}`);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      out[y * stride + x] = (data[y * (stride + 1) + 1 + x] + predict(x, a, b, c)) & 0xff;
    }
  }
  return out;
}

/** Decodes a PNG into RGBA. Refuses formats the generator never produces. */
export function decodePng(file: Uint8Array): Sprite {
  const bytes = Buffer.from(file);
  if (!bytes.subarray(0, 8).equals(signature)) throw new Error("Not a PNG file");
  const header = { width: 0, height: 0, colourType: -1 };
  let palette = new Uint8Array(0);
  let paletteAlpha = new Uint8Array(0);
  const data: Buffer[] = [];
  const readChunk: Record<string, (body: Buffer) => void> = {
    IHDR: (body) => {
      if (body[8] !== 8 || body[12] !== 0) {
        throw new Error("Only 8-bit, non-interlaced PNGs are supported");
      }
      Object.assign(header, {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        colourType: body[9],
      });
    },
    PLTE: (body) => (palette = new Uint8Array(body)),
    tRNS: (body) => (paletteAlpha = new Uint8Array(body)),
    IDAT: (body) => data.push(body),
  };
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString("latin1", at + 4, at + 8);
    readChunk[type]?.(bytes.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const { width, height, colourType } = header;
  const channels = channelsByColourType.get(colourType);
  if (!channels) throw new Error(`Unsupported PNG colour type ${colourType}`);
  const raw = unfilter(inflateSync(Buffer.concat(data)), height, width * channels, channels);
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const source = raw.subarray(i * channels, i * channels + channels);
    const rgba =
      channels === 1
        ? [...palette.subarray(source[0] * 3, source[0] * 3 + 3), paletteAlpha[source[0]] ?? 255]
        : [source[0], source[1], source[2], channels === 4 ? source[3] : 255];
    pixels.set(rgba, i * 4);
  }
  return { width, height, pixels };
}

function chunk(type: string, body: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
  return Buffer.concat([head, body, crc]);
}

/** Encodes RGBA pixels as an 8-bit RGBA PNG, unfiltered. */
export function encodePng({ width, height, pixels }: Sprite): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    rows.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  }
  return Buffer.concat([
    signature,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

const alphaAt = (sprite: Sprite, x: number, y: number) =>
  sprite.pixels[(y * sprite.width + x) * 4 + 3];

/** The box around every pixel that is not fully transparent, or undefined for an empty image. */
export function opaqueBounds(
  sprite: Sprite,
): { left: number; top: number; right: number; bottom: number } | undefined {
  let left = sprite.width;
  let top = sprite.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < sprite.height; y++) {
    for (let x = 0; x < sprite.width; x++) {
      if (alphaAt(sprite, x, y) === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return right < 0 ? undefined : { left, top, right, bottom };
}

/**
 * Moves the silhouette by whole pixels so its box is centred (to within half a pixel), never
 * resampling it. Returns the moved sprite and the shift applied, for provenance.
 */
export function centreSprite(sprite: Sprite): { sprite: Sprite; shift: [number, number] } {
  const bounds = opaqueBounds(sprite);
  if (!bounds) return { sprite, shift: [0, 0] };
  const dx = Math.floor((sprite.width - 1 - bounds.right - bounds.left) / 2);
  const dy = Math.floor((sprite.height - 1 - bounds.bottom - bounds.top) / 2);
  const pixels = new Uint8Array(sprite.pixels.length);
  for (let y = bounds.top; y <= bounds.bottom; y++) {
    for (let x = bounds.left; x <= bounds.right; x++) {
      const from = (y * sprite.width + x) * 4;
      pixels.set(sprite.pixels.subarray(from, from + 4), ((y + dy) * sprite.width + x + dx) * 4);
    }
  }
  return { sprite: { ...sprite, pixels }, shift: [dx, dy] };
}

/** What a finished sprite must satisfy (#1522). */
export type SpriteRequirements = {
  readonly size: number;
  /** Fully transparent pixels needed along each edge. */
  readonly padding: number;
  /** Side of the fully transparent square needed in each corner. */
  readonly corner: number;
};

/** Every way the sprite misses the requirements; empty when it meets them. */
export function spriteProblems(sprite: Sprite, needs: SpriteRequirements): string[] {
  const problems: string[] = [];
  if (sprite.width !== needs.size || sprite.height !== needs.size) {
    problems.push(`is ${sprite.width}×${sprite.height}, not ${needs.size}×${needs.size}`);
  }
  const bounds = opaqueBounds(sprite);
  if (!bounds) return [...problems, "is fully transparent"];
  const transparent = sprite.pixels.filter((_, i) => i % 4 === 3 && sprite.pixels[i] === 0).length;
  if (transparent === 0) problems.push("has no transparent pixels");
  const margins = [
    bounds.left,
    bounds.top,
    sprite.width - 1 - bounds.right,
    sprite.height - 1 - bounds.bottom,
  ];
  if (Math.min(...margins) < needs.padding) {
    problems.push(`has edge padding ${Math.min(...margins)}px, needs ${needs.padding}px`);
  }
  if (Math.abs(margins[0] - margins[2]) > 1 || Math.abs(margins[1] - margins[3]) > 1) {
    problems.push(`is off centre (margins ${margins.join("/")})`);
  }
  const far = [0, sprite.width - needs.corner];
  for (const x0 of far) {
    for (const y0 of [0, sprite.height - needs.corner]) {
      for (let y = y0; y < y0 + needs.corner; y++) {
        for (let x = x0; x < x0 + needs.corner; x++) {
          if (alphaAt(sprite, x, y) !== 0) {
            problems.push(`has a non-transparent corner at (${x0}, ${y0})`);
            y = y0 + needs.corner;
            break;
          }
        }
      }
    }
  }
  return problems;
}

/**
 * Lays sprites out in a grid for review: each enlarged by `scale` (nearest neighbour) on a light
 * checkerboard that shows transparency, with a gap of `scale` pixels around every cell.
 */
export function contactSheet(sprites: readonly Sprite[], columns: number, scale: number): Sprite {
  const cellWidth = Math.max(...sprites.map(({ width }) => width)) * scale + scale * 2;
  const cellHeight = Math.max(...sprites.map(({ height }) => height)) * scale + scale * 2;
  const width = cellWidth * Math.min(columns, sprites.length);
  const height = cellHeight * Math.ceil(sprites.length / columns);
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const shade = (((i % width) >> 3) + (Math.floor(i / width) >> 3)) % 2 ? 205 : 235;
    pixels.set([shade, shade, shade, 255], i * 4);
  }
  sprites.forEach((sprite, n) => {
    const left = (n % columns) * cellWidth + scale;
    const top = Math.floor(n / columns) * cellHeight + scale;
    for (let y = 0; y < sprite.height * scale; y++) {
      for (let x = 0; x < sprite.width * scale; x++) {
        const from = (Math.floor(y / scale) * sprite.width + Math.floor(x / scale)) * 4;
        const alpha = sprite.pixels[from + 3] / 255;
        const to = ((top + y) * width + left + x) * 4;
        for (let channel = 0; channel < 3; channel++) {
          pixels[to + channel] = Math.round(
            sprite.pixels[from + channel] * alpha + pixels[to + channel] * (1 - alpha),
          );
        }
      }
    }
  });
  return { width, height, pixels };
}
