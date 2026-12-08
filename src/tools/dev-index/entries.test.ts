import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { developerModes, gameModeFor } from "../../game-modes";
import { consoleListedModes, devRoomEntries } from "./entries";

const gameUrl = "http://localhost:5173/game/";

describe("developer room index (#1564)", () => {
  it("lists every console-listed room exactly once, in ascending room order", () => {
    const entries = devRoomEntries(consoleListedModes(), gameUrl);
    expect(entries).toHaveLength(developerModes().length);
    const rooms = entries.map(({ room }) => room);
    expect(rooms).toEqual([...rooms].sort((a, b) => a - b));
    expect(new Set(rooms).size).toBe(rooms.length);
    expect(entries.map(({ href }) => new URL(href).searchParams.get("mode"))).toEqual(
      rooms.map((room) => `dev${room}`),
    );
    for (const { href } of entries) expect(new URL(href).pathname).toBe("/game/");
  });

  it("configures a description and a matching room number on every console trait", () => {
    for (const mode of consoleListedModes()) {
      const console = mode.traits.console;
      expect(console?.description.trim()).not.toBe("");
      expect(console?.name).toBe(`dev${console?.room}`);
      // The index link opens this mode: its console name resolves to it.
      expect(gameModeFor(console!.name)).toBe(mode);
    }
  });

  it("lists a newly configured room from its trait alone, sorted by room", () => {
    const [first, second] = consoleListedModes();
    const added = {
      ...second,
      traits: { ...second.traits, console: { name: "dev99", room: 99, description: "New." } },
    };
    const entries = devRoomEntries([added, first], gameUrl);
    expect(entries.map(({ room, description }) => [room, description])).toEqual([
      [first.traits.console?.room, first.traits.console?.description],
      [99, "New."],
    ]);
  });

  it("keeps dev.html out of the production build's inputs", () => {
    const config = readFileSync(join(import.meta.dirname, "../../../vite.config.ts"), "utf8");
    const input = config.match(/input: \[([^\]]*)\]/)?.[1] ?? "";
    expect(input).toContain("index.html");
    expect(input).not.toContain("dev.html");
  });
});
