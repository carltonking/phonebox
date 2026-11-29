import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";

// Draws the app icon: a green tile with a terminal window and a prompt.
function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const ink = [3, 23, 12, 255];
  const seg = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };
  const roundRect = (px, py, x0, y0, x1, y1, r) => {
    const cx = Math.max(x0 + r, Math.min(px, x1 - r));
    const cy = Math.max(y0 + r, Math.min(py, y1 - r));
    return Math.hypot(px - cx, py - cy) - r; // < 0 inside
  };
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const t = (u + v) / 2;
      // Full-bleed background: iOS applies its own rounded mask.
      let px = [Math.round(61 + (26 - 61) * t), Math.round(214 + (163 - 214) * t), Math.round(140 + (106 - 140) * t), 255];
      const outer = roundRect(u, v, 0.2, 0.3, 0.8, 0.7, 0.09);
      const stroke = 0.034;
      if (outer < 0 && outer > -stroke * 1.9) px = ink;
      if (seg(u, v, 0.33, 0.43, 0.41, 0.5) < stroke * 0.85 || seg(u, v, 0.41, 0.5, 0.33, 0.57) < stroke * 0.85) px = ink;
      if (seg(u, v, 0.47, 0.57, 0.6, 0.57) < stroke * 0.85) px = ink;
      raw.set(px, row + 1 + x * 4);
    }
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", compressed), chunk("IEND", Buffer.alloc(0))]);
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc(Buffer.concat([Buffer.from(type), data])), 8 + data.length);
  return out;
}

function crc(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
}

const dir = path.resolve("web/public");
fs.writeFileSync(path.join(dir, "icon-180.png"), png(180));
fs.writeFileSync(path.join(dir, "icon-512.png"), png(512));
console.log("icons written");
