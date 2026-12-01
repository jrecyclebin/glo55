// Boots unkernel with the glo55 image as soon as the page opens, sized to the
// browser window, draws its framebuffer on the canvas and forwards the
// keyboard and pointer to the guest's evdev devices.
import { checkSupport, createKernel, domButtonToLinux, domCodeToLinux } from "./unkernel/web.mjs";
import { openChunkedDisk } from "./disk.js";

const KERNEL_SHARE = 0.35; // of the progress bar; the rest is the system image

const $ = (id) => document.getElementById(id);
const canvas = $("screen"), ctx = canvas.getContext("2d");
const loading = $("loading"), progress = $("progress"), status = $("status");
let vm = null;

// The X screen takes the window's shape when the page opens, counted in
// device pixels. unkernel's framebuffer holds at most 4 MiB (about a million
// 32-bit pixels), so a big window gets a screen a whole number of times
// smaller, and each X pixel is drawn as a sharp k-by-k block (CSS
// image-rendering: pixelated). Whatever doesn't divide evenly is a thin black
// border.
const MAX_PIXELS = (4096 * 1024) / 4;
{
  const dpr = devicePixelRatio || 1;
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  let k = 1;
  while (Math.floor(w / k / 8) * 8 * Math.floor(h / k) > MAX_PIXELS) k++;
  canvas.width = Math.floor(w / k / 8) * 8;
  canvas.height = Math.floor(h / k);
}

// The largest whole-number scale that fits the window, centred on device
// pixels; a window shrunk below the screen's size scales down to fit.
function place() {
  const dpr = devicePixelRatio || 1;
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  let s = Math.min(w / canvas.width, h / canvas.height);
  if (s >= 1) s = Math.floor(s);
  const cw = canvas.width * s, ch = canvas.height * s;
  Object.assign(canvas.style, {
    width: cw / dpr + "px", height: ch / dpr + "px",
    left: Math.floor((w - cw) / 2) / dpr + "px", top: Math.floor((h - ch) / 2) / dpr + "px",
  });
}
place();
addEventListener("resize", place);

start();

async function start() {
  const support = await checkSupport();
  if (!support.ok) {
    progress.hidden = true;
    status.textContent = "This browser can't run glo55 yet: " + support.problems.join(" ") +
      " It needs Chrome or Edge 137+, Firefox 153+ or Safari 27+.";
    return;
  }
  let kernel = { loaded: 0, total: 0 }, disk = { fetchedBytes: 0, fetched: 0, boot: 1 };
  const showProgress = () => {
    const k = kernel.total ? kernel.loaded / kernel.total : 0;
    const d = Math.min(1, disk.fetched / Math.max(1, disk.boot));
    progress.value = KERNEL_SHARE * k + (1 - KERNEL_SHARE) * d;
  };
  try {
    const root = await openChunkedDisk(new URL("distro/", location.href).href, {
      onProgress: (p) => { disk = p; showProgress(); },
    });
    vm = await createKernel({
      distro: root,
      memoryMiB: 1024,
      display: { width: canvas.width, height: canvas.height },
      onProgress: (p) => { if (p.stage === "download") { kernel = p; showProgress(); } },
    });
    vm.exited.then(stopped);
    await guest(`printf '%s' '${posixTimeZone()}' > /run/glo55-tz`);
    await glo55Ready();
  } catch (e) {
    console.error(e);
    progress.hidden = true;
    status.textContent = "glo55 didn't start: " + (e?.message || e) + ". Reload the page to try again.";
    return;
  }
  loading.hidden = true;
  canvas.focus();
  requestAnimationFrame(draw);
}

function stopped() {
  vm = null;
  loading.hidden = false;
  progress.hidden = true;
  status.textContent = "The system stopped. Reload the page to start it again.";
}

// a root shell command in the guest; its standard output
async function guest(cmd) {
  return (await vm.exec("sh", ["-c", cmd], { user: "root" })).stdout;
}

async function glo55Ready() {
  for (let i = 0; i < 300; i++) {
    if ((await guest("grep -c 'entering event loop' /tmp/glo55.log 2>/dev/null; true")).trim() === "1") return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("glo55 didn't come up");
}

// The visitor's UTC offset as a POSIX TZ string ("LOC10" is UTC-10), which
// glibc reads without zone files. It doesn't follow daylight saving changes.
function posixTimeZone() {
  const off = new Date().getTimezoneOffset();
  const a = Math.abs(off);
  return `LOC${off < 0 ? "-" : ""}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`;
}

function draw() {
  if (!vm) return;
  const f = vm.frame();
  if (f) ctx.putImageData(new ImageData(f.data, f.width, f.height), 0, 0);
  requestAnimationFrame(draw);
}

// keyboard: while the page has focus, every key goes to the guest
addEventListener("keydown", (e) => {
  if (!vm) return;
  const k = domCodeToLinux(e.code);
  if (k === undefined) return;
  e.preventDefault();
  if (!e.repeat) vm.evdev.key(k, true);
});
addEventListener("keyup", (e) => {
  if (!vm) return;
  const k = domCodeToLinux(e.code);
  if (k === undefined) return;
  e.preventDefault();
  vm.evdev.key(k, false);
});
addEventListener("blur", () => vm?.evdev.releaseAll());

// pointer: the guest's tablet, so the cursor sits exactly under the mouse
const point = (e) => {
  const r = canvas.getBoundingClientRect();
  const s = Math.min(r.width / canvas.width, r.height / canvas.height);
  const w = canvas.width * s, h = canvas.height * s;
  vm.evdev.moveTo((e.clientX - r.left - (r.width - w) / 2) / w, (e.clientY - r.top - (r.height - h) / 2) / h);
};
canvas.addEventListener("pointermove", (e) => { if (vm) point(e); });
canvas.addEventListener("pointerdown", (e) => {
  if (!vm) return;
  canvas.focus();
  canvas.setPointerCapture(e.pointerId);
  point(e);
  const b = domButtonToLinux(e.button);
  if (b !== undefined) vm.evdev.tabletButton(b, true);
  e.preventDefault();
});
canvas.addEventListener("pointerup", (e) => {
  if (!vm) return;
  point(e);
  const b = domButtonToLinux(e.button);
  if (b !== undefined) vm.evdev.tabletButton(b, false);
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
let wheel = 0;
canvas.addEventListener("wheel", (e) => {
  if (!vm) return;
  e.preventDefault();
  wheel += e.deltaMode === 0 ? e.deltaY / 100 : e.deltaY;
  const clicks = Math.trunc(wheel);
  if (clicks) { vm.evdev.tabletWheel(-clicks); wheel -= clicks; }
}, { passive: false });
