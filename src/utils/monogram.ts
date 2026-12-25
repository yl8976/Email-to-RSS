import { deflateSync, crc32 } from "node:zlib";

// Five-bit rows, drawn at 8x for a small, font-independent RSS PNG.
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const glyphs = [
  "ehhhvhh",
  "uhhuhhu",
  "fgggggf",
  "uhhhhhu",
  "vgguggv",
  "vgguggg",
  "fggnhhf",
  "hhhvhhh",
  "e44444e",
  "72222ic",
  "hikokih",
  "ggggggv",
  "hrrlhhh",
  "hppnjjh",
  "ehhhhhe",
  "uhhuggg",
  "ehhhlid",
  "uhhukih",
  "fgge11u",
  "v444444",
  "hhhhhhe",
  "hhhhha4",
  "hhhlrlh",
  "hha4ahh",
  "hha4444",
  "v1248gv",
  "ehjlphe",
  "4c4444e",
  "eh1248v",
  "u11e11u",
  "26aiv22",
  "vggu11u",
  "egguhhe",
  "v124888",
  "ehhehhe",
  "ehhf11e",
];

function chunk(name: string, data: Buffer) {
  const part = Buffer.alloc(data.length + 12);
  part.writeUInt32BE(data.length);
  part.write(name, 4);
  data.copy(part, 8);
  part.writeUInt32BE(crc32(part.subarray(4, -4)), part.length - 4);
  return part;
}

export function monogram(title: string, id: string) {
  const letter = title.toUpperCase().match(/[A-Z0-9]/)?.[0] ?? "";
  const glyph = glyphs[letters.indexOf(letter || "?")] ?? "eh12404";
  const hue = Array.from(title + id).reduce(
    (n, c) => (31 * n + c.charCodeAt(0)) % 360,
    0,
  );
  const header = Buffer.alloc(13);
  header.writeUInt32BE(80);
  header.writeUInt32BE(80, 4);
  header[8] = 8;
  header[9] = 2;
  const offsets = [0, 8, 4];
  const pixels = Buffer.alloc(80 * 241);
  for (let y = 0; y < 80; y++) {
    const row = parseInt(glyph[Math.floor((y - 12) / 8)] || "0", 32);
    for (let x = 0; x < 80; x++) {
      const col = Math.floor((x - 20) / 8);
      const ink = col >= 0 && col < 5 && row & (16 >> col);
      for (let channel = 0; channel < 3; channel++) {
        const k = (hue / 30 + offsets[channel]) % 12;
        const light = 0.42 - (x + y) / 800;
        pixels[241 * y + 1 + 3 * x + channel] = ink
          ? 255
          : 255 * light * (1 - 0.55 * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
      }
    }
  }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
