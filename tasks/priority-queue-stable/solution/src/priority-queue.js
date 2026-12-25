// Binary min-heap keyed by priority. Stable: equal priorities pop in push order.
export class PriorityQueue {
  #heap = [];
  #seq = 0;

  get size() {
    return this.#heap.length;
  }

  push(item, priority) {
    if (typeof priority !== 'number' || Number.isNaN(priority)) {
      throw new TypeError('priority must be a number');
    }
    this.#heap.push({ item, priority, seq: this.#seq++ });
    this.#up(this.#heap.length - 1);
  }

  peek() {
    return this.#heap.length ? this.#heap[0].item : undefined;
  }

  pop() {
    const heap = this.#heap;
    if (heap.length === 0) return undefined;
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      this.#down(0);
    }
    return top.item;
  }

  #less(a, b) {
    const x = this.#heap[a];
    const y = this.#heap[b];
    return x.priority < y.priority || (x.priority === y.priority && x.seq < y.seq);
  }

  #swap(a, b) {
    const h = this.#heap;
    [h[a], h[b]] = [h[b], h[a]];
  }

  #up(i) {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.#less(i, p)) break;
      this.#swap(i, p);
      i = p;
    }
  }

  #down(i) {
    const n = this.#heap.length;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < n && this.#less(l, m)) m = l;
      if (r < n && this.#less(r, m)) m = r;
      if (m === i) break;
      this.#swap(i, m);
      i = m;
    }
  }
}
