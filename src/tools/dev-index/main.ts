/**
 * `/dev.html` (#1564): the developer room index, rendered generically from `devRoomEntries`.
 * A development page only: neither build lists dev.html (doc/game-architecture.md).
 */
import { consoleListedModes, devRoomEntries } from "./entries";

const list = document.querySelector<HTMLOListElement>("#rooms");
if (!list) throw new Error("dev.html has no #rooms list");
const gameUrl = new URL("/game/", window.location.href).href;
for (const { room, description, href } of devRoomEntries(consoleListedModes(), gameUrl)) {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = href;
  link.textContent = `Room ${room}`;
  const text = document.createElement("span");
  text.textContent = ` — ${description}`;
  item.append(link, text);
  list.append(item);
}
