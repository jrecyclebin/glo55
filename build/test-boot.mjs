// Boot from the chunked image with disk.js, record which chunks the boot reads,
// then drive glo55 with keys and the pointer and save screenshots.
import { createKernel, domCodeToLinux } from "unkernel";
import { openChunkedDisk } from "/home/user/work/site/disk.js";
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
const S = "/tmp/claude-0/-home-user/2ec6ebd8-2c08-5d43-bebc-34d2220ccc5d/scratchpad/";
const base = "/home/user/work/site/distro/";
const order = [];
const disk = await openChunkedDisk(base, { load: async (u) => { order.push(u); return new Uint8Array(readFileSync(u)); } });
const idx = new Map(disk.manifest.chunks.map((h, i) => [h, i]));
const t0 = Date.now();
let xUp = 0;
const vm = await createKernel({ distro: disk, display: { width: 1024, height: 768 }, memoryMiB: 1024 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = async (c) => (await vm.exec("sh", ["-c", c], { user: "root" })).stdout;
await sh("printf %s LOC10:00 > /run/glo55-tz");
for (let i = 0; i < 120; i++) { if ((await sh("grep -c 'entering event loop' /tmp/glo55.log 2>/dev/null")).trim() === "1") break; await sleep(500); }
console.log("glo55 up after", Date.now() - t0, "ms; chunks read:", order.length);
writeFileSync(S + "boot-trace.txt", order.filter((u) => u.includes("/chunks/")).map((u) => idx.get(u.split("/").pop().slice(0, -3))).join("\n"));
await sleep(2500);
function png(f, out) {
  const { width: w, height: h, data } = f; const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(data.buffer, data.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch("IHDR", ih), ch("IDAT", deflateSync(raw)), ch("IEND", Buffer.alloc(0))]));
}
const k = (code, down) => vm.evdev.key(domCodeToLinux(code), down);
const tap = async (...codes) => { for (const c of codes) k(c, true); await sleep(60); for (const c of [...codes].reverse()) k(c, false); await sleep(60); };
const type = async (s) => { for (const ch of s) { const shift = /[A-Z_~!@#$%^&*()+{}|:"<>?]/.test(ch); const map = { " ": "Space", "-": "Minus", "\n": "Enter", ".": "Period", "/": "Slash", "_": "Minus" }; const code = map[ch] || (/\d/.test(ch) ? "Digit" + ch : "Key" + ch.toUpperCase()); shift ? await tap("ShiftLeft", code) : await tap(code); } };
console.log("open:", vm.evdev.keyboardOpen, vm.evdev.tabletOpen);
await tap("AltLeft", "Enter"); await sleep(2500);
png(vm.frame(), S + "shot-two-xterms.png");
await type("glo55-theme bluesteel\n"); await sleep(4000);
png(vm.frame(), S + "shot-bluesteel.png");
vm.evdev.moveTo(0.25, 0.5); await sleep(300); vm.evdev.tabletButton(0x110, true); await sleep(80); vm.evdev.tabletButton(0x110, false); await sleep(300);
await type("echo clicked\n"); await sleep(1500);
png(vm.frame(), S + "shot-click.png");
const ready = async () => { for (let i = 0; i < 100; i++) { if ((await sh("grep -c 'entering event loop' /tmp/glo55.log 2>/dev/null; true")).trim() === "1") return; await sleep(200); } };
for (const t of ["fresh-breath-sedona", "corpo", "pinkline", "fossils"]) { await sh("glo55-theme " + t); await sleep(500); await ready(); await sleep(1500); png(vm.frame(), S + "shot-" + t + ".png"); }
console.log(await sh("date; tail -3 /tmp/glo55.log"));
console.log("total chunks read:", order.length);
vm.write("poweroff\n"); setTimeout(() => process.exit(0), 3000); await vm.exited; process.exit(0);
