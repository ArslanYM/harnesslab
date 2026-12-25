// Git tag naming helpers. Tags are "v" + version; the semver module itself
// never sees the "v" prefix.
export function tagForVersion(version) {
  return `v${version}`;
}

export function versionFromTag(tag) {
  return tag.startsWith('v') ? tag.slice(1) : null;
}
