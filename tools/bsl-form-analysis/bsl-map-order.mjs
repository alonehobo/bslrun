// The order Для Каждого goes over a Соответствие in, as 1C 8.3.27 and 8.5.4 do: a hash table of 16 buckets that
// doubles, all the entries in one list, a new one put first of its bucket, else first of the list (checked in 1C
// for strings, numbers, dates and identifiers, with a rebuild and removals).
const MAP_U64 = (1n << 64n) - 1n;
function mapBucketHash(k) {
  k = (~k + (k << 21n)) & MAP_U64; k ^= k >> 24n;
  k = (k + (k << 3n) + (k << 8n)) & MAP_U64; k ^= k >> 14n;
  k = (k + (k << 2n) + (k << 4n)) & MAP_U64; k ^= k >> 28n;
  k = (k + (k << 31n)) & MAP_U64;
  // The table stays far below 2^32 buckets.
  return Number(k & 0xffffffffn);
}

/** The hash of a key, or null for a kind whose hash is not known (a reference, a type, an object). */
export function mapKeyHash(key) {
  let h;
  if (!key) return null;
  if (key.k === 'str') { h = 0; for (let i = 0; i < key.v.length; i++) h = (Math.imul(h, 37) + key.v.charCodeAt(i)) | 0; } // eslint-disable-line no-bitwise
  else if (key.k === 'num' && key.d !== undefined) h = Number(BigInt.asIntN(32, key.d / 10n ** BigInt(key.s || 0)));
  else if (key.k === 'num' && Number.isFinite(key.v)) h = Number(BigInt.asIntN(32, BigInt(Math.trunc(key.v))));
  // The seconds from 01.01.0001.
  else if (key.k === 'date' && /^\d{14}$/.test(key.v)) {
    const n = (from, to) => Number(key.v.slice(from, to)), day = new Date(0);
    day.setUTCFullYear(n(0, 4), n(4, 6) - 1, n(6, 8));
    h = Number(BigInt.asIntN(32, BigInt(day.getTime() / 1000 + 62135596800 + n(8, 10) * 3600 + n(10, 12) * 60 + n(12, 14))));
  } else if (key.k === 'rec' && /^[0-9a-f]{8}-/i.test(key.uuid || '')) h = parseInt(key.uuid.slice(0, 8), 16) | 0; // eslint-disable-line no-bitwise
  else return null;
  return mapBucketHash(BigInt.asUintN(64, BigInt(h)));
}

/** A table of the names of entries by their hashes. */
export class MapOrder {
  constructor() { this.size = 0; this.buckets = 16; this.first = new Map(); this.nodes = new Map(); this.head = { next: null }; }
  #link(node) {
    const b = node.hash & (this.buckets - 1), at = this.first.get(b), before = at ? at.prev : this.head;
    node.prev = before; node.next = before.next;
    if (before.next) before.next.prev = node;
    before.next = node;
    this.first.set(b, node);
  }
  #unlink(node) {
    const b = node.hash & (this.buckets - 1);
    if (this.first.get(b) === node) {
      if (node.next && (node.next.hash & (this.buckets - 1)) === b) this.first.set(b, node.next); else this.first.delete(b);
    }
    node.prev.next = node.next;
    if (node.next) node.next.prev = node.prev;
  }
  add(name, hash) {
    if (this.nodes.has(name)) return;
    if (this.size + 1 > this.buckets) {
      while (this.buckets < this.size + 1) this.buckets *= 2;
      this.first = new Map();
      for (let node = this.head.next, next; node; node = next) {
        next = node.next;
        const b = node.hash & (this.buckets - 1);
        if (!this.first.has(b)) this.first.set(b, node);
        else { node.prev.next = next; if (next) next.prev = node.prev; this.#link(node); }
      }
    }
    const node = { name, hash, prev: null, next: null };
    this.#link(node);
    this.nodes.set(name, node);
    this.size++;
  }
  remove(name) {
    const node = this.nodes.get(name);
    if (!node) return;
    this.#unlink(node);
    this.nodes.delete(name);
    this.size--;
  }
  *names() { for (let node = this.head.next; node; node = node.next) yield node.name; }
}

/** The entries of a structure as they were put, of a Соответствие in the order 1C keeps them. */
export const mapFields = (s) => (s.isMap && s.map.inOrder ? s.map.inOrder() : [...s.map.values()]);
