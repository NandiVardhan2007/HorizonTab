// A small zip reader for the in-browser updater (js/updater.js). Reads the zip's table of
// contents and unpacks each file with the browser's own DecompressionStream. Handles "stored"
// and "deflate" entries, which is what GitHub's and git's zips use. No Zip64 (files under 4 GB).

const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** ArrayBuffer of a .zip → Map of path → Uint8Array (folders left out). */
export async function unzip(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer);
  // End of central directory: the last record, signature 0x06054b50.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (u32(v, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip file');
  const count = u16(v, eocd + 10);
  let p = u32(v, eocd + 16);
  const names = new TextDecoder();
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (u32(v, p) !== 0x02014b50) throw new Error('Damaged zip file');
    const method = u16(v, p + 10), size = u32(v, p + 20);
    const nameLen = u16(v, p + 28), extraLen = u16(v, p + 30), commentLen = u16(v, p + 32);
    const local = u32(v, p + 42);
    const name = names.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // a folder
    if (u32(v, local) !== 0x04034b50) throw new Error('Damaged zip file');
    const start = local + 30 + u16(v, local + 26) + u16(v, local + 28);
    const data = bytes.subarray(start, start + size);
    if (method === 0) files.set(name, data.slice());
    else if (method === 8) files.set(name, await inflate(data));
    else throw new Error(`Unsupported zip compression (${method})`);
  }
  return files;
}
