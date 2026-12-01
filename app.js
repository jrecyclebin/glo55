// Boots unkernel with the glo55 image, draws its framebuffer on the canvas
// and forwards the keyboard and pointer to the guest's evdev devices.
import { checkSupport, createKernel, domButtonToLinux, domCodeToLinux } from "./unkernel/web.mjs";
import { openChunkedDisk } from "./disk.js";

const THEMES = [
  ["geo55", "geo55"],
  ["bluesteel", "Blue Steel"],
  ["fossils", "Fossils of the Machines"],
  ["corpo", "CORPO"],
  ["fresh-breath-sedona", "Fresh Breath: Sedona"],
  ["fresh-breath-painted-desert", "Fresh Breath: Painted Desert"],
  ["fresh-breath-chillwave", "Fresh Breath: Chillwave"],
  ["fresh-breath-office-print", "Fresh Breath: Office Print"],
  ["pinkline", "pinkline"],
  ["default", "default"],
];
const KERNEL_SHARE = 0.35; // of the progress bar; the rest is the system image

const $ = (id) => document.getElementById(id);
const canvas = $("screen"), ctx = canvas.getContext("2d");
const overlay = $("overlay"), startButton = $("start"), progress = $("progress"), status = $("status"), note = $("note"), hint = $("hint");
let vm = null, theme = "geo55", switching = false;

// theme buttons: the first press boots, later ones switch
for (const [name, label] of THEMES) {
  const b = document.createElement("button");
  b.textContent = label;
  b.dataset.theme = name;
  b.setAttribute("aria-pressed", String(name === theme));
  b.onclick = () => (vm ? switchTheme(name) : start(name));
  $("themes").append(b);
}
startButton.onclick = () => start(theme);

async function start(name) {
  if (startButton.disabled) return;
  startButton.disabled = true;
  theme = name;
  markTheme();
  const support = await checkSupport();
  if (!support.ok) {
    startButton.hidden = true;
    note.hidden = true;
    status.textContent = "This browser can't run it yet: " + support.problems.join(" ") +
      " It needs Chrome or Edge 137+, Firefox 153+ or Safari 27+.";
    return;
  }
  startButton.hidden = true;
  progress.hidden = false;
  status.textContent = "Downloading…";

  let kernel = { loaded: 0, total: 0 }, disk = { fetchedBytes: 0, fetched: 0, boot: 1 };
  const showProgress = () => {
    const k = kernel.total ? kernel.loaded / kernel.total : 0;
    const d = Math.min(1, disk.fetched / Math.max(1, disk.boot));
    progress.value = KERNEL_SHARE * k + (1 - KERNEL_SHARE) * d;
    status.textContent = `Downloading… ${((kernel.loaded + disk.fetchedBytes) / 1e6).toFixed(0)} MB`;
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
    vm.exited.then((e) => stopped(e));
    await guest(`printf '%s' '${posixTimeZone()}' > /run/glo55-tz`);
    if (theme !== "geo55") await guest(`glo55-theme ${theme}`);
    status.textContent = "Starting X and glo55…";
    await glo55Ready();
  } catch (e) {
    console.error(e);
    progress.hidden = true;
    status.textContent = "It didn't start: " + (e?.message || e) + ". Reload the page to try again.";
    return;
  }
  overlay.hidden = true;
  hint.hidden = false;
  canvas.focus();
  requestAnimationFrame(draw);
}

function stopped(e) {
  overlay.hidden = false;
  progress.hidden = true;
  note.hidden = true;
  status.textContent = e?.kind === "halt" ? "The system powered off. Reload the page to start again."
    : "The system stopped. Reload the page to start again.";
  vm = null;
}

// a root shell command in the guest; its standard output
async function guest(cmd) {
  const r = await vm.exec("sh", ["-c", cmd], { user: "root" });
  return r.stdout;
}

async function glo55Ready() {
  for (let i = 0; i < 300; i++) {
    if ((await guest("grep -c 'entering event loop' /tmp/glo55.log 2>/dev/null; true")).trim() === "1") return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("glo55 didn't come up");
}

async function switchTheme(name) {
  if (switching || name === theme) return;
  switching = true;
  theme = name;
  markTheme();
  document.querySelectorAll("#themes button").forEach((b) => (b.disabled = true));
  try {
    await guest(`glo55-theme ${name}`);
    await new Promise((r) => setTimeout(r, 400));
    await glo55Ready();
  } finally {
    document.querySelectorAll("#themes button").forEach((b) => (b.disabled = false));
    switching = false;
    canvas.focus();
  }
}

function markTheme() {
  document.querySelectorAll("#themes button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.theme === theme)));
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

// keyboard: while the canvas has focus, every key goes to the guest
canvas.addEventListener("keydown", (e) => {
  if (!vm) return;
  const k = domCodeToLinux(e.code);
  if (k === undefined) return;
  e.preventDefault();
  if (!e.repeat) vm.evdev.key(k, true);
});
canvas.addEventListener("keyup", (e) => {
  if (!vm) return;
  const k = domCodeToLinux(e.code);
  if (k === undefined) return;
  e.preventDefault();
  vm.evdev.key(k, false);
});
canvas.addEventListener("blur", () => { vm?.evdev.releaseAll(); if (vm) hint.hidden = false; });
canvas.addEventListener("focus", () => { hint.hidden = true; });

// pointer: the guest's tablet, so the cursor sits exactly under the mouse
const point = (e) => {
  const r = canvas.getBoundingClientRect();
  vm.evdev.moveTo((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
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
