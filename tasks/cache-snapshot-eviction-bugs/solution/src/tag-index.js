// Two-way index between cache keys and tags so a whole group of responses
// (e.g. everything for one product) can be purged at once.

export class TagIndex {
  constructor() {
    this.keysByTag = new Map(); // tag -> Set<key>
    this.tagsByKey = new Map(); // key -> Set<tag>
  }

  // Associates key with exactly `tags`.
  add(key, tags) {
    this.remove(key);
    if (tags.length === 0) return;
    for (const tag of tags) {
      let keys = this.keysByTag.get(tag);
      if (!keys) {
        keys = new Set();
        this.keysByTag.set(tag, keys);
      }
      keys.add(key);
    }
    this.tagsByKey.set(key, new Set(tags));
  }

  remove(key) {
    const tags = this.tagsByKey.get(key);
    if (!tags) return;
    for (const tag of tags) {
      const keys = this.keysByTag.get(tag);
      if (!keys) continue;
      keys.delete(key);
      if (keys.size === 0) this.keysByTag.delete(tag);
    }
    this.tagsByKey.delete(key);
  }

  keysFor(tag) {
    return [...(this.keysByTag.get(tag) ?? [])];
  }

  tagsFor(key) {
    return [...(this.tagsByKey.get(key) ?? [])].sort();
  }

  allTags() {
    return [...this.keysByTag.keys()].sort();
  }

  clear() {
    this.keysByTag.clear();
    this.tagsByKey.clear();
  }
}
