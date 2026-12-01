import os, sys, subprocess, re
root = sys.argv[1]
libdirs = ["usr/lib/aarch64-linux-gnu", "usr/lib", "usr/lib/aarch64-linux-gnu/pulseaudio"]
def is_elf(p):
  try:
    with open(p, "rb") as f: return f.read(4) == b"\x7fELF"
  except: return False
def needed(p):
  out = subprocess.run(["llvm-readelf", "-d", p], capture_output=True, text=True).stdout
  return re.findall(r"NEEDED\).*\[(.+?)\]", out)
roots = []
for d in ["usr/lib/aarch64-linux-gnu/security", "usr/lib/aarch64-linux-gnu/gconv", "usr/bin", "usr/sbin", "usr/lib/xorg", "usr/libexec", "usr/lib/sudo"]:
  for dp, dn, fn in os.walk(os.path.join(root, d)):
    for f in fn:
      p = os.path.join(dp, f)
      if not os.path.islink(p) and is_elf(p): roots.append(p)
seen = set(); todo = list(roots)
while todo:
  p = todo.pop()
  rp = os.path.realpath(p)
  if rp in seen: continue
  seen.add(rp)
  for n in needed(rp):
    for d in libdirs:
      c = os.path.join(root, d, n)
      if os.path.exists(c): todo.append(c); break
    else: print("MISSING", n, "for", p, file=sys.stderr)
for p in sorted(seen): print(p)
