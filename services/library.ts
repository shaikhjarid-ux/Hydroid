/** Favourites and ignored updates. */
import { readKv, writeKv } from "./db";
import { createEmitter } from "./events";

export const libraryEvents = createEmitter();

export const getFavourites = () => readKv<string[]>("favourites", []);

export async function toggleFavourite(id: string) {
  const list = await getFavourites();
  await writeKv("favourites", list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  libraryEvents.emit();
}

export const exportFavourites = async () =>
  JSON.stringify({ app: "hydroid", favourites: await getFavourites() });

export async function importFavourites(text: string): Promise<number> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("The clipboard does not hold a favourites export.");
  }
  const incoming = (data as { favourites?: unknown }).favourites;
  if (!Array.isArray(incoming)) throw new Error("The clipboard does not hold a favourites export.");
  const current = await getFavourites();
  const added = incoming.filter((x): x is string => typeof x === "string" && !current.includes(x));
  await writeKv("favourites", [...current, ...added]);
  libraryEvents.emit();
  return added.length;
}

/** packageName -> "*" (all updates) or one version name to skip. */
export const getIgnored = () => readKv<Record<string, string>>("ignored", {});

export async function setIgnored(id: string, rule: string | null) {
  const ignored = await getIgnored();
  if (rule) ignored[id] = rule;
  else delete ignored[id];
  await writeKv("ignored", ignored);
  libraryEvents.emit();
}
