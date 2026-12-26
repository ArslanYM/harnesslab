// Tag index: tag -> set of keys.

export class TagIndex {
  constructor() {
    this.byTag = new Map();
  }

  add(key, tags) {
    for (const tag of tags) {
      let keys = this.byTag.get(tag);
      if (!keys) {
        keys = new Set();
        this.byTag.set(tag, keys);
      }
      keys.add(key);
    }
  }

  remove(key, tags) {
    for (const tag of tags) {
      const keys = this.byTag.get(tag);
      if (!keys) continue;
      keys.delete(key);
      if (keys.size === 0) this.byTag.delete(tag);
    }
  }

  keysFor(tag) {
    return [...(this.byTag.get(tag) ?? [])];
  }

  tags() {
    return [...this.byTag.keys()].sort();
  }

  clear() {
    this.byTag.clear();
  }
}
