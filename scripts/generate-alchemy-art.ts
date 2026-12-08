// Generate Alchemy material artwork with PixelLab (#1522). Run locally: the results are committed
// under src/assets/alchemy/ with their provenance, so builds and CI never call PixelLab.
//
//   npm run alchemy:art -- --list                 # show which configured icons are missing
//   npm run alchemy:art -- --set generation-3-audition --list  # another set in scripts/alchemy-art/
//   npm run alchemy:art -- --check                # verify every committed icon, no network
//   PIXELLAB_API_KEY=... npm run alchemy:art      # generate missing icons only
//   PIXELLAB_API_KEY=... npm run alchemy:art -- --force energy   # regenerate these ids
//   PIXELLAB_API_KEY=... npm run alchemy:art -- --seed 7 energy  # retry with another seed
//
// Each set (scripts/alchemy-art/<set>.json, default first-set) holds prompts and seeds keyed by
// material id, its shared style settings and its output folder, outside the runtime build. The asset key of each file is its material id. A
// generated sprite is moved by whole pixels to centre it, then checked for transparency, edge
// padding and clear corners; a sprite that fails is not written.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  centreSprite,
  decodePng,
  encodePng,
  spriteProblems,
  type SpriteRequirements,
} from "./alchemy-art.ts";

type ArtSet = {
  readonly ticket: number;
  readonly endpoint: string;
  readonly model: string;
  readonly style: { readonly suffix: string } & Record<string, unknown>;
  readonly requirements: SpriteRequirements;
  /** The folder, from the repository root, that receives the PNGs and provenance.json. */
  readonly output: string;
  readonly materials: Record<string, { readonly prompt: string; readonly seed: number }>;
};
type Provenance = Record<string, Record<string, unknown>>;

const args = process.argv.slice(2);
const option = (name: string) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args.splice(at, 2)[1];
};
const setName = option("--set") ?? "first-set";
const seedOverride = option("--seed");
const root = join(import.meta.dirname, "..");
const artSet: ArtSet = JSON.parse(
  readFileSync(join(import.meta.dirname, "alchemy-art", `${setName}.json`), "utf8"),
);
const outputDir = join(root, artSet.output);
const provenancePath = join(outputDir, "provenance.json");
mkdirSync(outputDir, { recursive: true });
const provenance: Provenance = existsSync(provenancePath)
  ? JSON.parse(readFileSync(provenancePath, "utf8"))
  : {};

const flags = new Set(args.filter((arg) => arg.startsWith("--")));
const wanted = new Set(args.filter((arg) => !arg.startsWith("--")));
const unknown = [...wanted].filter((id) => !(id in artSet.materials));
if (unknown.length > 0) {
  console.error(`No prompt configured for: ${unknown.join(", ")}`);
  process.exit(1);
}
const fileOf = (id: string) => join(outputDir, `${id}.png`);
const ids = Object.keys(artSet.materials).filter((id) => wanted.size === 0 || wanted.has(id));

if (flags.has("--check")) {
  const failures = ids.flatMap((id) => {
    if (!existsSync(fileOf(id))) return [`${id}: missing`];
    if (!provenance[id]) return [`${id}: no provenance entry`];
    const problems = spriteProblems(decodePng(readFileSync(fileOf(id))), artSet.requirements);
    return problems.map((problem) => `${id}: ${problem}`);
  });
  console.log(failures.length > 0 ? failures.join("\n") : `${ids.length} icon(s) pass.`);
  process.exit(failures.length > 0 ? 1 : 0);
}

const jobs = ids.filter((id) => flags.has("--force") || !existsSync(fileOf(id)));
if (flags.has("--list") || jobs.length === 0) {
  console.log(jobs.length > 0 ? `Missing:\n  ${jobs.join("\n  ")}` : "Nothing to generate.");
  process.exit(0);
}
const apiKey = process.env.PIXELLAB_API_KEY;
if (!apiKey) {
  console.error("Set PIXELLAB_API_KEY to generate icons.");
  process.exit(1);
}

const { suffix, ...settings } = artSet.style;
let failed = 0;
for (const id of jobs) {
  const { prompt } = artSet.materials[id];
  const seed = seedOverride === undefined ? artSet.materials[id].seed : Number(seedOverride);
  const request = { ...settings, description: `${prompt} ${suffix}`, seed };
  const response = await fetch(artSet.endpoint, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    console.error(`${id}: HTTP ${response.status} ${await response.text()}`);
    process.exit(1);
  }
  const { image, usage } = (await response.json()) as {
    image: { base64: string };
    usage: unknown;
  };
  const generated = decodePng(Buffer.from(image.base64.replace(/^data:[^,]*,/, ""), "base64"));
  const { sprite, shift } = centreSprite(generated);
  const problems = spriteProblems(sprite, artSet.requirements);
  if (problems.length > 0) {
    console.error(
      `${id} (seed ${seed}) rejected: ${problems.join("; ")}. Usage: ${JSON.stringify(usage)}`,
    );
    failed++;
    continue;
  }
  writeFileSync(fileOf(id), encodePng(sprite));
  provenance[id] = {
    file: `${id}.png`,
    material: id,
    set: setName,
    ticket: artSet.ticket,
    source: "generated",
    model: artSet.model,
    request,
    centringShift: shift,
    usage,
    generatedAt: new Date().toISOString(),
  };
  writeFileSync(provenancePath, `${JSON.stringify(provenance, null, 2)}\n`);
  console.log(
    `wrote ${id}.png (seed ${seed}, shift ${shift.join(",")}, usage ${JSON.stringify(usage)})`,
  );
}
process.exit(failed > 0 ? 1 : 0);
