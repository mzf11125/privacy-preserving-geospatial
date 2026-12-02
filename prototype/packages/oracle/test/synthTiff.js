import { writeFileSync } from 'node:fs';

/** Write a minimal classic little-endian GeoTIFF (uint16, single uncompressed strip) for testing. */
export function writeSyntheticGeoTiff(path, { width, height, originX, originY, scaleX, scaleY, pixels }) {
  const pixelBytes = Buffer.alloc(width * height * 2);
  for (let i = 0; i < width * height; i++) pixelBytes.writeUInt16LE(pixels[i] ?? 0, i * 2);

  const scaleBuf = Buffer.alloc(24);
  scaleBuf.writeDoubleLE(scaleX, 0);
  scaleBuf.writeDoubleLE(scaleY, 8);
  scaleBuf.writeDoubleLE(0, 16);

  const tieBuf = Buffer.alloc(48);
  tieBuf.writeDoubleLE(originX, 24);
  tieBuf.writeDoubleLE(originY, 32);

  const numTags = 10;
  const ifdOffset = 8;
  const ifdSize = 2 + numTags * 12 + 4;
  const scaleOff = ifdOffset + ifdSize;
  const tieOff = scaleOff + 24;
  const dataOff = tieOff + 48;

  const buf = Buffer.alloc(dataOff + pixelBytes.length);
  buf.write('II', 0, 'ascii');
  buf.writeUInt16LE(42, 2);
  buf.writeUInt32LE(ifdOffset, 4);
  buf.writeUInt16LE(numTags, ifdOffset);

  const writeTag = (idx, tag, typ, cnt, valOrOff) => {
    const o = ifdOffset + 2 + idx * 12;
    buf.writeUInt16LE(tag, o);
    buf.writeUInt16LE(typ, o + 2);
    buf.writeUInt32LE(cnt, o + 4);
    buf.writeUInt32LE(valOrOff, o + 8);
  };
  writeTag(0, 256, 4, 1, width);
  writeTag(1, 257, 4, 1, height);
  writeTag(2, 258, 3, 1, 16); // uint16
  writeTag(3, 259, 3, 1, 1); // uncompressed
  writeTag(4, 273, 4, 1, dataOff);
  writeTag(5, 278, 4, 1, height);
  writeTag(6, 279, 4, 1, pixelBytes.length);
  writeTag(7, 339, 3, 1, 1); // uint
  writeTag(8, 33550, 12, 3, scaleOff);
  writeTag(9, 33922, 12, 6, tieOff);

  buf.writeUInt32LE(0, ifdOffset + 2 + numTags * 12);
  scaleBuf.copy(buf, scaleOff);
  tieBuf.copy(buf, tieOff);
  pixelBytes.copy(buf, dataOff);
  writeFileSync(path, buf);
}

