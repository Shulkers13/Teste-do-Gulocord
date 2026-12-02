/** Stable channel key for a private conversation between two server user ids. */
export function dmChannel(meUid: string | null, peerUid: string): string {
  const me = meUid ?? "local";
  return `dm:${[me, peerUid].sort().join(":")}`;
}
