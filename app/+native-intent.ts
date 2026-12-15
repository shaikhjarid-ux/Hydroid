/** Opens market:// and Play Store links on the matching Hydroid details screen. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  const match = path.match(/(?:market:\/\/details|play\.google\.com\/store\/apps\/details)\?(?:[^#]*&)?id=([A-Za-z0-9_.]+)/);
  return match ? `/app/${match[1]}` : path;
}
