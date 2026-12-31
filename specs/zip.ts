import { crc32, deflateRawSync } from 'node:zlib';

/** A file of an invented .zip. `stored` keeps it uncompressed; `broken` spoils its compressed data. */
export type Entry = { path: string; content: string | Buffer; stored?: boolean; broken?: boolean };

const bytes = (size: number, fields: [at: number, length: 2 | 4, value: number][]) => {
  const buffer = Buffer.alloc(size);
  for (const [at, length, value] of fields) buffer.writeUIntLE(value, at, length);
  return buffer;
};

/**
 * A .zip of these files. The sizes follow the data of each file, as many programs write them: only the directory at
 * the end gives them before.
 */
export function zip(entries: Entry[]) {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { path, content, stored = false, broken = false } of entries) {
    const name = Buffer.from(path);
    const plain = Buffer.from(content);
    const data = stored ? plain : deflateRawSync(plain);
    if (broken) data.fill(0xff);
    const sum = crc32(plain);
    const method = stored ? 0 : 8;
    // Bit 3: sizes after the data. Bit 11: names in UTF-8.
    const flags = 0x0808;
    const local = bytes(30, [
      [0, 4, 0x04034b50],
      [4, 2, 20],
      [6, 2, flags],
      [8, 2, method],
    ]);
    local.writeUInt16LE(name.length, 26);
    const after = bytes(16, [
      [0, 4, 0x08074b50],
      [4, 4, sum],
      [8, 4, data.length],
      [12, 4, plain.length],
    ]);
    const listed = bytes(46, [
      [0, 4, 0x02014b50],
      [4, 2, 20],
      [6, 2, 20],
      [8, 2, flags],
      [10, 2, method],
      [16, 4, sum],
      [20, 4, data.length],
      [24, 4, plain.length],
      [28, 2, name.length],
      [42, 4, offset],
    ]);
    files.push(local, name, data, after);
    directory.push(listed, name);
    offset += local.length + name.length + data.length + after.length;
  }
  const list = Buffer.concat(directory);
  const end = bytes(22, [
    [0, 4, 0x06054b50],
    [8, 2, entries.length],
    [10, 2, entries.length],
    [12, 4, list.length],
    [16, 4, offset],
  ]);
  return Buffer.concat([...files, list, end]);
}
