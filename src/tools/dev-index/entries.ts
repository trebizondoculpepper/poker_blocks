/**
 * The developer room index (#1564; doc/game-architecture.md, "Developer room index"): one entry
 * per mode the developer console lists, from the same discovery, in ascending room order. Reads
 * only each mode's `console` trait, so a newly registered room appears by composing it.
 */
import { developerModes, gameModeFor, modeLink, type GameMode } from "../../game-modes";

export type DevRoomEntry = {
  readonly room: number;
  readonly description: string;
  readonly href: string;
};

/** The entries for these modes, sorted by room, each linking to the game page at `gameUrl`. */
export function devRoomEntries(modes: readonly GameMode[], gameUrl: string): DevRoomEntry[] {
  return modes
    .flatMap((mode) =>
      [mode.traits.console ?? []].flat().map(({ room, description }) => ({
        room,
        description,
        href: modeLink(mode, gameUrl).href,
      })),
    )
    .sort((a, b) => a.room - b.room);
}

/** The modes the developer console lists, resolved from its own discovery (console names). */
export function consoleListedModes(): GameMode[] {
  return developerModes().map(gameModeFor);
}
