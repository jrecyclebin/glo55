// make-chunks.mjs IMAGE OUTDIR [BOOT_TRACE]: split a disk image into gzipped
// chunks named by content, and write OUTDIR/manifest.json for disk.js.
// BOOT_TRACE lists chunk indices a boot reads (one per line, in order).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
const [img, out, trace] = process.argv.slice(2);
const chunkSize = 256 * 1024;
const data = readFileSync(img);
mkdirSync(out + "/chunks", { recursive: true });
const chunks = [];
let bytes = 0;
for (let off = 0; off < data.length; off += chunkSize) {
  const c = data.subarray(off, off + chunkSize);
  if (c.every((b) => b === 0)) { chunks.push(null); continue; }
  const h = createHash("sha256").update(c).digest("hex").slice(0, 20);
  const f = `${out}/chunks/${h}.gz`;
  if (!existsSync(f)) { const z = gzipSync(c, { level: 9 }); writeFileSync(f, z); bytes += z.length; }
  chunks.push(h);
}
const boot = trace ? [...new Set(readFileSync(trace, "utf8").split("\n").filter(Boolean).map(Number))].filter((i) => chunks[i] !== null) : [];
writeFileSync(out + "/manifest.json", JSON.stringify({ size: data.length, chunkSize, chunks, boot }));
console.log(`${chunks.length} chunks, ${chunks.filter(Boolean).length} stored, ${(bytes / 1e6).toFixed(1)} MB new, boot set ${boot.length}`);
