const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const size = 256;
const bytesPerPixel = 4;
const scale = size / 64;

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const name = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}

function isInsideRoundedSquare(x, y) {
  const left = 3 * scale;
  const top = 3 * scale;
  const right = size - 4 * scale;
  const bottom = size - 4 * scale;
  const radius = 13 * scale;
  const closestX = Math.max(left + radius, Math.min(x, right - radius));
  const closestY = Math.max(top + radius, Math.min(y, bottom - radius));
  return (x - closestX) ** 2 + (y - closestY) ** 2 <= radius ** 2;
}

const scanlines = Buffer.alloc((size * bytesPerPixel + 1) * size);
for (let y = 0; y < size; y += 1) {
  const rowOffset = y * (size * bytesPerPixel + 1);
  scanlines[rowOffset] = 0;
  for (let x = 0; x < size; x += 1) {
    const offset = rowOffset + 1 + x * bytesPerPixel;
    if (!isInsideRoundedSquare(x, y)) continue;

    const isWaveBar =
      (x >= 13 * scale && x <= 17 * scale && y >= 23 * scale && y <= 41 * scale) ||
      (x >= 23 * scale && x <= 27 * scale && y >= 16 * scale && y <= 48 * scale) ||
      (x >= 33 * scale && x <= 37 * scale && y >= 10 * scale && y <= 54 * scale) ||
      (x >= 43 * scale && x <= 47 * scale && y >= 19 * scale && y <= 45 * scale) ||
      (x >= 53 * scale && x <= 57 * scale && y >= 25 * scale && y <= 39 * scale);

    if (isWaveBar) {
      scanlines[offset] = 255;
      scanlines[offset + 1] = 255;
      scanlines[offset + 2] = 255;
      scanlines[offset + 3] = 255;
    } else {
      scanlines[offset] = 104;
      scanlines[offset + 1] = 84;
      scanlines[offset + 2] = 217;
      scanlines[offset + 3] = 255;
    }
  }
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(size, 0);
ihdr.writeUInt32BE(size, 4);
ihdr[8] = 8;
ihdr[9] = 6;

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk("IHDR", ihdr),
  pngChunk("IDAT", zlib.deflateSync(scanlines)),
  pngChunk("IEND", Buffer.alloc(0)),
]);

const iconHeader = Buffer.alloc(6);
iconHeader.writeUInt16LE(1, 2);
iconHeader.writeUInt16LE(1, 4);

const directoryEntry = Buffer.alloc(16);
directoryEntry[0] = size === 256 ? 0 : size;
directoryEntry[1] = size === 256 ? 0 : size;
directoryEntry.writeUInt16LE(1, 4);
directoryEntry.writeUInt16LE(32, 6);
directoryEntry.writeUInt32LE(png.length, 8);
directoryEntry.writeUInt32LE(iconHeader.length + directoryEntry.length, 12);

const iconPath = path.join(__dirname, "..", "assets", "vocal-quest-icon.ico");
fs.mkdirSync(path.dirname(iconPath), { recursive: true });
fs.writeFileSync(iconPath, Buffer.concat([iconHeader, directoryEntry, png]));
