import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";

const SHA256_INITIAL = new Uint32Array([
  0x6a09e667,
  0xbb67ae85,
  0x3c6ef372,
  0xa54ff53a,
  0x510e527f,
  0x9b05688c,
  0x1f83d9ab,
  0x5be0cd19,
]);

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5,
  0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
  0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
  0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotateRight(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function hex32(value: number): string {
  return (value >>> 0).toString(16).padStart(8, "0");
}

export class StreamingSha256 {
  readonly #state = SHA256_INITIAL.slice();
  readonly #buffer = new Uint8Array(64);
  readonly #schedule = new Uint32Array(64);
  #bufferLength = 0;
  #bytesHashed = 0n;
  #finished = false;

  update(bytes: Uint8Array): this {
    if (this.#finished) {
      throw new Error("SHA-256 hasher is already finalized");
    }
    this.#bytesHashed += BigInt(bytes.byteLength);

    let offset = 0;
    if (this.#bufferLength > 0) {
      const take = Math.min(
        64 - this.#bufferLength,
        bytes.byteLength,
      );
      this.#buffer.set(
        bytes.subarray(0, take),
        this.#bufferLength,
      );
      this.#bufferLength += take;
      offset += take;
      if (this.#bufferLength === 64) {
        this.#processBlock(this.#buffer, 0);
        this.#bufferLength = 0;
      }
    }

    while (offset + 64 <= bytes.byteLength) {
      this.#processBlock(bytes, offset);
      offset += 64;
    }

    if (offset < bytes.byteLength) {
      const rest = bytes.subarray(offset);
      this.#buffer.set(rest, 0);
      this.#bufferLength = rest.byteLength;
    }
    return this;
  }

  digestHex(): string {
    if (this.#finished) {
      throw new Error("SHA-256 hasher is already finalized");
    }
    this.#finished = true;

    const bitLength = this.#bytesHashed * 8n;
    this.#buffer[this.#bufferLength] = 0x80;
    this.#bufferLength += 1;

    if (this.#bufferLength > 56) {
      this.#buffer.fill(0, this.#bufferLength, 64);
      this.#processBlock(this.#buffer, 0);
      this.#bufferLength = 0;
    }

    this.#buffer.fill(0, this.#bufferLength, 56);
    for (let index = 0; index < 8; index += 1) {
      const shift = BigInt((7 - index) * 8);
      this.#buffer[56 + index] = Number(
        (bitLength >> shift) & 0xffn,
      );
    }
    this.#processBlock(this.#buffer, 0);
    this.#bufferLength = 0;

    return Array.from(this.#state, hex32).join("");
  }

  #processBlock(bytes: Uint8Array, offset: number): void {
    const words = this.#schedule;
    for (let index = 0; index < 16; index += 1) {
      const position = offset + index * 4;
      words[index] =
        (((bytes[position] ?? 0) << 24) |
          ((bytes[position + 1] ?? 0) << 16) |
          ((bytes[position + 2] ?? 0) << 8) |
          (bytes[position + 3] ?? 0)) >>>
        0;
    }

    for (let index = 16; index < 64; index += 1) {
      const w15 = words[index - 15] ?? 0;
      const w2 = words[index - 2] ?? 0;
      const s0 =
        rotateRight(w15, 7) ^
        rotateRight(w15, 18) ^
        (w15 >>> 3);
      const s1 =
        rotateRight(w2, 17) ^
        rotateRight(w2, 19) ^
        (w2 >>> 10);
      words[index] =
        ((words[index - 16] ?? 0) +
          s0 +
          (words[index - 7] ?? 0) +
          s1) >>>
        0;
    }

    let a = this.#state[0] ?? 0;
    let b = this.#state[1] ?? 0;
    let c = this.#state[2] ?? 0;
    let d = this.#state[3] ?? 0;
    let e = this.#state[4] ?? 0;
    let f = this.#state[5] ?? 0;
    let g = this.#state[6] ?? 0;
    let h = this.#state[7] ?? 0;

    for (let index = 0; index < 64; index += 1) {
      const s1 =
        rotateRight(e, 6) ^
        rotateRight(e, 11) ^
        rotateRight(e, 25);
      const choice = (e & f) ^ (~e & g);
      const temp1 =
        (h +
          s1 +
          choice +
          (SHA256_K[index] ?? 0) +
          (words[index] ?? 0)) >>>
        0;
      const s0 =
        rotateRight(a, 2) ^
        rotateRight(a, 13) ^
        rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + majority) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    this.#state[0] = ((this.#state[0] ?? 0) + a) >>> 0;
    this.#state[1] = ((this.#state[1] ?? 0) + b) >>> 0;
    this.#state[2] = ((this.#state[2] ?? 0) + c) >>> 0;
    this.#state[3] = ((this.#state[3] ?? 0) + d) >>> 0;
    this.#state[4] = ((this.#state[4] ?? 0) + e) >>> 0;
    this.#state[5] = ((this.#state[5] ?? 0) + f) >>> 0;
    this.#state[6] = ((this.#state[6] ?? 0) + g) >>> 0;
    this.#state[7] = ((this.#state[7] ?? 0) + h) >>> 0;
  }
}

export async function sha256ArchiveFile(
  filesystem: ArchiveFileSystem,
  relativePath: string,
): Promise<{
  readonly sha256: string;
  readonly byteSize: number;
}> {
  const hasher = new StreamingSha256();
  let byteSize = 0;
  for await (const chunk of filesystem.readChunks(relativePath)) {
    byteSize += chunk.byteLength;
    if (!Number.isSafeInteger(byteSize)) {
      throw new RangeError(
        "file byte size exceeds JavaScript safe integer range",
      );
    }
    hasher.update(chunk);
  }
  return Object.freeze({
    sha256: hasher.digestHex(),
    byteSize,
  });
}
