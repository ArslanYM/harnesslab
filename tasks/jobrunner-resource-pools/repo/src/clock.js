// A simulated clock: a min-heap of timed events. Nothing here ever waits for real time.
// Events at the same time come out in the order they were scheduled (FIFO by sequence number).

export class EventQueue {
  #heap = [];
  #seq = 0;

  get size() {
    return this.#heap.length;
  }

  /** Schedule `payload` at simulated time `time`. */
  push(time, payload) {
    if (!Number.isFinite(time) || time < 0) throw new RangeError(`invalid event time: ${time}`);
    const node = { time, seq: this.#seq++, payload };
    this.#heap.push(node);
    this.#siftUp(this.#heap.length - 1);
  }

  /** Time of the earliest event, or undefined when empty. */
  peekTime() {
    return this.#heap.length ? this.#heap[0].time : undefined;
  }

  /** Remove and return the earliest event as { time, payload }. */
  pop() {
    const heap = this.#heap;
    if (heap.length === 0) return undefined;
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      this.#siftDown(0);
    }
    return { time: top.time, payload: top.payload };
  }

  /** Remove and return every event scheduled at or before `time`, in order. */
  popDue(time) {
    const out = [];
    while (this.#heap.length && this.#heap[0].time <= time) out.push(this.pop());
    return out;
  }

  #less(a, b) {
    const x = this.#heap[a];
    const y = this.#heap[b];
    return x.time < y.time || (x.time === y.time && x.seq < y.seq);
  }

  #swap(a, b) {
    const heap = this.#heap;
    [heap[a], heap[b]] = [heap[b], heap[a]];
  }

  #siftUp(i) {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.#less(i, parent)) break;
      this.#swap(i, parent);
      i = parent;
    }
  }

  #siftDown(i) {
    const n = this.#heap.length;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let smallest = i;
      if (l < n && this.#less(l, smallest)) smallest = l;
      if (r < n && this.#less(r, smallest)) smallest = r;
      if (smallest === i) return;
      this.#swap(i, smallest);
      i = smallest;
    }
  }
}
