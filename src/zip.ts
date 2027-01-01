// Reads named files of a .zip, in the browser. What the .zip says of itself is checked, never trusted.

const maxFiles = 1000;
const maxBytes = 20 * 1024 * 1024;

export class ZipError extends Error {
  reason: 'damaged' | 'files' | 'size';
  constructor(reason: ZipError['reason']) {
    super(reason);
    this.reason = reason;
  }
}

type Listed = { method: number; sum: number; packed: number; size: number; at: number };

const view = async (blob: Blob) => new DataView(await blob.arrayBuffer());

/** The files that the directory at the end of the .zip lists, by their full path. */
async function directory(zip: Blob) {
  // The end record takes 22 bytes, then a comment of 65,535 at most.
  const tail = await view(zip.slice(-65_557));
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new ZipError('damaged');
  const count = tail.getUint16(end + 10, true);
  const length = tail.getUint32(end + 12, true);
  const offset = tail.getUint32(end + 16, true);
  if (count > maxFiles) throw new ZipError('files');
  // A directory of 1,000 files with long names stays far under this.
  if (length > 1024 * 1024) throw new ZipError('files');
  const list = await view(zip.slice(offset, offset + length));
  const files = new Map<string, Listed>();
  let at = 0;
  let found = 0;
  let size = 0;
  while (at < list.byteLength) {
    if (list.getUint32(at, true) !== 0x02014b50) throw new ZipError('damaged');
    const nameLength = list.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameLength));
    const file = {
      method: list.getUint16(at + 10, true),
      sum: list.getUint32(at + 16, true),
      packed: list.getUint32(at + 20, true),
      size: list.getUint32(at + 24, true),
      at: list.getUint32(at + 42, true),
    };
    files.set(name, file);
    size += file.size;
    found += 1;
    if (found > maxFiles) throw new ZipError('files');
    at += 46 + nameLength + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
  }
  if (found !== count) throw new ZipError('damaged');
  if (size > maxBytes) throw new ZipError('size');
  return files;
}

function crc32(bytes: Uint8Array) {
  let sum = ~0;
  for (const byte of bytes) {
    sum ^= byte;
    for (let bit = 0; bit < 8; bit += 1) sum = (sum >>> 1) ^ (0xedb88320 & -(sum & 1));
  }
  return ~sum >>> 0;
}

/** The bytes of a stream, stopped as soon as they pass the limit: a .zip can lie about its sizes. */
async function upTo(stream: ReadableStream<Uint8Array>, limit: number) {
  const reader = stream.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(await new Blob(parts).arrayBuffer());
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new ZipError('size');
    }
    parts.push(new Uint8Array(value));
  }
}

async function unpack(zip: Blob, file: Listed, limit: number) {
  // The name and the extra field of the header before the data may differ from those of the directory.
  const header = await view(zip.slice(file.at, file.at + 30));
  if (header.getUint32(0, true) !== 0x04034b50) throw new ZipError('damaged');
  const start = file.at + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const data = zip.slice(start, start + file.packed);
  // 0: kept as is. 8: deflated. A .zip uses nothing else in practice.
  if (file.method !== 0 && file.method !== 8) throw new ZipError('damaged');
  const stream = file.method ? data.stream().pipeThrough(new DecompressionStream('deflate-raw')) : data.stream();
  const bytes = await upTo(stream, limit);
  if (bytes.length !== file.size || crc32(bytes) !== file.sum) throw new ZipError('damaged');
  return bytes;
}

/** The text of each of these files, in their order: undefined for one the .zip does not hold. Throws a ZipError. */
export async function readZip(zip: Blob, paths: string[]) {
  try {
    const files = await directory(zip);
    const texts: (string | undefined)[] = [];
    let left = maxBytes;
    for (const path of paths) {
      const file = files.get(path);
      if (!file) {
        texts.push(undefined);
        continue;
      }
      const bytes = await unpack(zip, file, left);
      left -= bytes.length;
      texts.push(new TextDecoder().decode(bytes));
    }
    return texts;
  } catch (failure) {
    // A cut or spoiled file also fails while it is read or inflated.
    throw failure instanceof ZipError ? failure : new ZipError('damaged');
  }
}
