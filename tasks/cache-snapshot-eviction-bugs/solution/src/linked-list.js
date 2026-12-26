// Minimal doubly linked list used for LRU bookkeeping. The head is the most
// recently used node, the tail the least recently used one. Nodes are plain
// objects { value, prev, next } handed out by pushFront().

export class DoublyLinkedList {
  constructor() {
    this.head = null;
    this.tail = null;
    this.length = 0;
  }

  pushFront(value) {
    const node = { value, prev: null, next: this.head };
    if (this.head) {
      this.head.prev = node;
    } else {
      this.tail = node;
    }
    this.head = node;
    this.length++;
    return node;
  }

  unlink(node) {
    if (node.prev) {
      node.prev.next = node.next;
    } else {
      this.head = node.next;
    }
    if (node.next) {
      node.next.prev = node.prev;
    } else {
      this.tail = node.prev;
    }
    node.prev = null;
    node.next = null;
    this.length--;
  }

  moveToFront(node) {
    if (this.head === node) return;
    this.unlink(node);
    node.next = this.head;
    if (this.head) {
      this.head.prev = node;
    } else {
      this.tail = node;
    }
    this.head = node;
    this.length++;
  }

  peekBack() {
    return this.tail;
  }

  popBack() {
    const node = this.tail;
    if (node) this.unlink(node);
    return node;
  }

  clear() {
    this.head = null;
    this.tail = null;
    this.length = 0;
  }

  // Values from head (most recent) to tail.
  toArray() {
    const out = [];
    for (let node = this.head; node; node = node.next) out.push(node.value);
    return out;
  }

  // Values from tail (least recent) to head.
  toArrayReverse() {
    const out = [];
    for (let node = this.tail; node; node = node.prev) out.push(node.value);
    return out;
  }
}
