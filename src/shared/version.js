// Version numbers ("0.2.0", "v1.10.3", "1.0.0-beta.2") for the update check.

/** "v1.10.3-beta.2" -> { parts: [1, 10, 3], pre: 'beta.2' }, or null. */
export function parseVersion(v) {
  const m = String(v || '').trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/);
  return m ? { parts: [+m[1], +(m[2] || 0), +(m[3] || 0)], pre: m[4] || '' } : null;
}

/** Whether `latest` is a newer version than `current`. A test release (1.0.0-beta) comes before 1.0.0. */
export function isNewer(latest, current) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a.parts[i] !== b.parts[i]) return a.parts[i] > b.parts[i];
  if (a.pre === b.pre) return false;
  if (!a.pre) return true; // 1.0.0 is newer than 1.0.0-beta
  if (!b.pre) return false;
  return a.pre.localeCompare(b.pre, undefined, { numeric: true }) > 0;
}
