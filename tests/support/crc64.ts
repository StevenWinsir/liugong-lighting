/** CRC64-ECMA，与 COS 的 x-cos-hash-crc64ecma 一致。拆成高低 32 位计算，比 BigInt 快得多。 */
const POLY_HI = 0xc96c5795;
const POLY_LO = 0xd7870f42;
const tableHi = new Uint32Array(256);
const tableLo = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let hi = 0;
  let lo = n;
  for (let bit = 0; bit < 8; bit += 1) {
    const carry = lo & 1;
    lo = ((lo >>> 1) | (hi << 31)) >>> 0;
    hi >>>= 1;
    if (carry) {
      lo = (lo ^ POLY_LO) >>> 0;
      hi = (hi ^ POLY_HI) >>> 0;
    }
  }
  tableHi[n] = hi;
  tableLo[n] = lo;
}

export class Crc64 {
  #hi = 0xffffffff;
  #lo = 0xffffffff;

  update(bytes: Uint8Array): this {
    let hi = this.#hi;
    let lo = this.#lo;
    for (let i = 0; i < bytes.length; i += 1) {
      const index = (lo ^ bytes[i]!) & 0xff;
      lo = ((lo >>> 8) | (hi << 24)) ^ tableLo[index]!;
      hi = (hi >>> 8) ^ tableHi[index]!;
    }
    this.#hi = hi >>> 0;
    this.#lo = lo >>> 0;
    return this;
  }

  digest(): string {
    const hi = BigInt((this.#hi ^ 0xffffffff) >>> 0);
    const lo = BigInt((this.#lo ^ 0xffffffff) >>> 0);
    return ((hi << BigInt(32)) | lo).toString();
  }
}
