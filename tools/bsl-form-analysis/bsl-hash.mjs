// ХешированиеДанных: MD5, SHA1, SHA256, SHA512 and CRC32 of bytes, as 1C 8.3.27
// gives them (bsl-host.1c.json). Plain JavaScript: the analyzer also runs in a page.

const HASH_ROTL = (x, n) => (x << n) | (x >>> (32 - n));
const HASH_ROTR = (x, n) => (x >>> n) | (x << (32 - n));

// The message with its padding: 0x80, zeros, the length in bits (8 or 16 bytes).
function hashPadded(bytes, block, little) {
  const tail = block === 128 ? 16 : 8;
  const size = Math.ceil((bytes.length + 1 + tail) / block) * block;
  const out = new Uint8Array(size);
  out.set(bytes);
  out[bytes.length] = 0x80;
  let bits = BigInt(bytes.length) * 8n;
  for (let i = 0; i < 8; i++) { out[little ? size - 8 + i : size - 1 - i] = Number(bits & 255n); bits >>= 8n; }
  return out;
}

// The first bits of the fractional parts of the roots of the first primes.
function hashPrimes(n) {
  const out = [];
  for (let i = 2; out.length < n; i++) if (out.every((p) => i % p)) out.push(i);
  return out;
}
function hashRoot(p, power, bits) {
  // floor(p^(1/power) * 2^bits) mod 2^bits, by integers.
  const target = BigInt(p) << BigInt(bits * power);
  let lo = 0n, hi = 1n << BigInt(bits + 5);
  while (lo < hi) { const mid = (lo + hi + 1n) >> 1n; if (mid ** BigInt(power) <= target) lo = mid; else hi = mid - 1n; }
  return lo & ((1n << BigInt(bits)) - 1n);
}
let hashTables = null;
const hashConstants = () => (hashTables ||= {
  h256: hashPrimes(8).map((p) => Number(hashRoot(p, 2, 32))), k256: hashPrimes(64).map((p) => Number(hashRoot(p, 3, 32))),
  h512: hashPrimes(8).map((p) => hashRoot(p, 2, 64)), k512: hashPrimes(80).map((p) => hashRoot(p, 3, 64)),
});

function hashMd5(bytes) {
  const m = hashPadded(bytes, 64, true);
  const view = new DataView(m.buffer);
  const S = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]];
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let at = 0; at < m.length; at += 64) {
    let [a, b, c, d] = h;
    for (let i = 0; i < 64; i++) {
      const r = i >> 4;
      const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = r === 0 ? i : r === 1 ? (5 * i + 1) % 16 : r === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
      const k = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
      const sum = (a + f + k + view.getUint32(at + g * 4, true)) | 0;
      a = d; d = c; c = b;
      b = (b + HASH_ROTL(sum, S[r][i % 4])) | 0;
    }
    [a, b, c, d].forEach((x, i) => { h[i] = (h[i] + x) | 0; });
  }
  const out = new Uint8Array(16);
  h.forEach((x, i) => new DataView(out.buffer).setInt32(i * 4, x, true));
  return out;
}

function hashSha1(bytes) {
  const m = hashPadded(bytes, 64);
  const view = new DataView(m.buffer);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Int32Array(80);
  for (let at = 0; at < m.length; at += 64) {
    for (let i = 0; i < 80; i++) w[i] = i < 16 ? view.getInt32(at + i * 4) : HASH_ROTL(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6];
      const t = (HASH_ROTL(a, 5) + f + e + k + w[i]) | 0;
      e = d; d = c; c = HASH_ROTL(b, 30); b = a; a = t;
    }
    [a, b, c, d, e].forEach((x, i) => { h[i] = (h[i] + x) | 0; });
  }
  const out = new Uint8Array(20);
  h.forEach((x, i) => new DataView(out.buffer).setInt32(i * 4, x));
  return out;
}

function hashSha256(bytes) {
  const { h256, k256 } = hashConstants();
  const m = hashPadded(bytes, 64);
  const view = new DataView(m.buffer);
  const h = Int32Array.from(h256);
  const w = new Int32Array(64);
  for (let at = 0; at < m.length; at += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) { w[i] = view.getInt32(at + i * 4); continue; }
      const x = w[i - 15], y = w[i - 2];
      w[i] = (w[i - 16] + w[i - 7] + (HASH_ROTR(x, 7) ^ HASH_ROTR(x, 18) ^ (x >>> 3)) + (HASH_ROTR(y, 17) ^ HASH_ROTR(y, 19) ^ (y >>> 10))) | 0;
    }
    let [a, b, c, d, e, f, g, z] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (z + (HASH_ROTR(e, 6) ^ HASH_ROTR(e, 11) ^ HASH_ROTR(e, 25)) + ((e & f) ^ (~e & g)) + (k256[i] | 0) + w[i]) | 0;
      const t2 = ((HASH_ROTR(a, 2) ^ HASH_ROTR(a, 13) ^ HASH_ROTR(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      z = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, z].forEach((x, i) => { h[i] = (h[i] + x) | 0; });
  }
  const out = new Uint8Array(32);
  h.forEach((x, i) => new DataView(out.buffer).setInt32(i * 4, x));
  return out;
}

function hashSha512(bytes) {
  const { h512, k512 } = hashConstants();
  const cut = (x) => BigInt.asUintN(64, x);
  const rot = (x, n) => cut((x >> BigInt(n)) | (x << BigInt(64 - n)));
  const m = hashPadded(bytes, 128);
  const view = new DataView(m.buffer);
  const h = [...h512];
  const w = new Array(80);
  for (let at = 0; at < m.length; at += 128) {
    for (let i = 0; i < 80; i++) {
      if (i < 16) { w[i] = view.getBigUint64(at + i * 8); continue; }
      const x = w[i - 15], y = w[i - 2];
      w[i] = cut(w[i - 16] + w[i - 7] + (rot(x, 1) ^ rot(x, 8) ^ (x >> 7n)) + (rot(y, 19) ^ rot(y, 61) ^ (y >> 6n)));
    }
    let [a, b, c, d, e, f, g, z] = h;
    for (let i = 0; i < 80; i++) {
      const t1 = cut(z + (rot(e, 14) ^ rot(e, 18) ^ rot(e, 41)) + ((e & f) ^ (cut(~e) & g)) + k512[i] + w[i]);
      const t2 = cut((rot(a, 28) ^ rot(a, 34) ^ rot(a, 39)) + ((a & b) ^ (a & c) ^ (b & c)));
      z = g; g = f; f = e; e = cut(d + t1); d = c; c = b; b = a; a = cut(t1 + t2);
    }
    [a, b, c, d, e, f, g, z].forEach((x, i) => { h[i] = cut(h[i] + x); });
  }
  const out = new Uint8Array(64);
  h.forEach((x, i) => new DataView(out.buffer).setBigUint64(i * 8, x));
  return out;
}

// HMAC-SHA1 and the key of WinZip AES by a password (PBKDF2, 1000 rounds).
export function hashHmacSha1(key, data) {
  const k = new Uint8Array(64);
  k.set(key.length > 64 ? hashSha1(key) : key);
  const inner = new Uint8Array(64 + data.length), outer = new Uint8Array(84);
  for (let i = 0; i < 64; i++) { inner[i] = k[i] ^ 0x36; outer[i] = k[i] ^ 0x5c; }
  inner.set(data, 64);
  outer.set(hashSha1(inner), 64);
  return hashSha1(outer);
}
export function hashPbkdf2(password, salt, size) {
  const out = new Uint8Array(size);
  for (let block = 1, at = 0; at < size; block++, at += 20) {
    const first = new Uint8Array(salt.length + 4);
    first.set(salt);
    first[salt.length + 3] = block;
    let u = hashHmacSha1(password, first);
    const t = u.slice();
    for (let i = 1; i < 1000; i++) { u = hashHmacSha1(password, u); for (let j = 0; j < 20; j++) t[j] ^= u[j]; }
    out.set(t.slice(0, Math.min(20, size - at)), at);
  }
  return out;
}
// AES in the counter mode of ZIP (the counter grows from its first byte): the same both ways.
let hashSbox = null;
export function hashAesCtr(key, data) {
  const x2 = (v) => ((v << 1) ^ (v & 128 ? 0x11b : 0)) & 255;
  if (!hashSbox) {
    hashSbox = new Uint8Array(256);
    for (let p = 1, q = 1, first = true; first || p !== 1; first = false) {
      p = p ^ x2(p);
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9;
      hashSbox[p] = (q ^ (q << 1 | q >> 7) ^ (q << 2 | q >> 6) ^ (q << 3 | q >> 5) ^ (q << 4 | q >> 4) ^ 0x63) & 255;
    }
    hashSbox[0] = 0x63;
  }
  const S = hashSbox, nk = key.length / 4, rounds = nk + 6, w = new Uint8Array(16 * (rounds + 1));
  w.set(key);
  for (let i = nk, rc = 1; i < 4 * (rounds + 1); i++) {
    let t = w.slice(4 * i - 4, 4 * i);
    if (i % nk === 0) { t = Uint8Array.of(S[t[1]] ^ rc, S[t[2]], S[t[3]], S[t[0]]); rc = x2(rc); } else if (nk > 6 && i % nk === 4) t = t.map((v) => S[v]);
    for (let j = 0; j < 4; j++) w[4 * i + j] = w[4 * (i - nk) + j] ^ t[j];
  }
  const out = new Uint8Array(data.length), counter = new Uint8Array(16);
  for (let at = 0; at < data.length; at += 16) {
    for (let i = 0; i < 16; i++) { counter[i]++; if (counter[i]) break; }
    let s = counter.map((v, i) => v ^ w[i]);
    for (let r = 1; r <= rounds; r++) {
      const t = s.map((_, i) => S[s[(i + 4 * (i % 4)) % 16]]);
      if (r < rounds) for (let c = 0; c < 16; c += 4) { const [a, b, d, e] = t.slice(c, c + 4), all = a ^ b ^ d ^ e; t[c] = a ^ all ^ x2(a ^ b); t[c + 1] = b ^ all ^ x2(b ^ d); t[c + 2] = d ^ all ^ x2(d ^ e); t[c + 3] = e ^ all ^ x2(e ^ a); }
      s = t.map((v, i) => v ^ w[16 * r + i]);
    }
    for (let i = 0; i < 16 && at + i < data.length; i++) out[at + i] = data[at + i] ^ s[i];
  }
  return out;
}

let hashCrcTable = null;
export function hashCrcStep(c, b) { if (!hashCrcTable) hashCrc32([]); return (c >>> 8) ^ hashCrcTable[(c ^ b) & 255]; }
export function hashCrc32(bytes) {
  hashCrcTable ||= Int32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c; });
  let c = -1;
  for (const b of bytes) c = (c >>> 8) ^ hashCrcTable[(c ^ b) & 255];
  return (c ^ -1) >>> 0;
}

export const HASHES = { md5: hashMd5, sha1: hashSha1, sha256: hashSha256, sha512: hashSha512 };
