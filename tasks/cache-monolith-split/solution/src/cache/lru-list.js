// Doubly linked list ordered from most recently used (head) to least (tail).

export class LruList {
  constructor() {
    this.head = null;
    this.tail = null;
    this.size = 0;
  }

  unshift(entry) {
    const node = { entry, prev: null, next: this.head };
    if (this.head) this.head.prev = node;
    this.head = node;
    if (!this.tail) this.tail = node;
    this.size++;
    return node;
  }

  remove(node) {
    if (node.prev) node.prev.next = node.next;
    else this.head = node.next;
    if (node.next) node.next.prev = node.prev;
    else this.tail = node.prev;
    node.prev = null;
    node.next = null;
    this.size--;
  }

  moveToFront(node) {
    if (node === this.head) return;
    this.remove(node);
    node.next = this.head;
    if (this.head) this.head.prev = node;
    this.head = node;
    if (!this.tail) this.tail = node;
    this.size++;
  }

  pop() {
    const node = this.tail;
    if (!node) return null;
    this.remove(node);
    return node;
  }

  clear() {
    this.head = null;
    this.tail = null;
    this.size = 0;
  }

  // Most recently used first.
  *entries() {
    for (let node = this.head; node; node = node.next) yield node.entry;
  }

  // Least recently used first.
  *entriesReverse() {
    for (let node = this.tail; node; node = node.prev) yield node.entry;
  }
}
