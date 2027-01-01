import { describe, expect, it } from 'vitest';
import { readZip } from './zip';

/** A .zip of one deflated diary.csv, whose directory says what it is told. */
async function zip(content: string, size: number, sum: number) {
  const name = new TextEncoder().encode('diary.csv');
  const deflated = new Blob([content]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const data = new Uint8Array(await new Response(deflated).arrayBuffer());
  const record = (length: number, fields: [at: number, bytes: 2 | 4, value: number][]) => {
    const view = new DataView(new ArrayBuffer(length));
    for (const [at, bytes, value] of fields) {
      if (bytes === 2) view.setUint16(at, value, true);
      else view.setUint32(at, value, true);
    }
    return new Uint8Array(view.buffer);
  };
  const local = record(30, [
    [0, 4, 0x04034b50],
    [26, 2, name.length],
  ]);
  const listed = record(46, [
    [0, 4, 0x02014b50],
    [10, 2, 8],
    [16, 4, sum],
    [20, 4, data.length],
    [24, 4, size],
    [28, 2, name.length],
  ]);
  const end = record(22, [
    [0, 4, 0x06054b50],
    [10, 2, 1],
    [12, 4, listed.length + name.length],
    [16, 4, local.length + name.length + data.length],
  ]);
  return new Blob([local, name, data, listed, name, end]);
}

// The CRC-32 of « Name ».
const sum = 0xfe11d138;
const read = (file: Blob) => readZip(file, ['diary.csv']);

describe('readZip', () => {
  it('reads a file that is what the directory says', async () => {
    await expect(read(await zip('Name', 4, sum))).resolves.toEqual(['Name']);
  });

  it('refuses a wrong size or checksum', async () => {
    await expect(read(await zip('Name', 3, sum))).rejects.toMatchObject({ reason: 'damaged' });
    await expect(read(await zip('Name', 4, 0))).rejects.toMatchObject({ reason: 'damaged' });
  });

  it('stops at the limit while it unpacks, whatever size the .zip declares', async () => {
    await expect(read(await zip('x'.repeat(21 * 1024 * 1024), 10, 0))).rejects.toMatchObject({ reason: 'size' });
  });
});
