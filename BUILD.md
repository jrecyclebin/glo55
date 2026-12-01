# How the try-glo55 page is built

The page (`index.html`, `app.js`, `disk.js`) boots [unkernel](https://github.com/pithings/unkernel)
(`unkernel/`, copied from the npm package `unkernel@0.3.0-261130-3ef745b`) with an Ubuntu 24.04 arm64
system image that holds Xorg (fbdev + evdev), xterm and glo55. The image is served as 256 KiB gzipped
chunks (`distro/`), which `disk.js` fetches as the guest reads them.

Steps (on an x86-64 Ubuntu host, Node 24 for unkernel):

1. **Base system**: `debootstrap --foreign --arch=arm64 --variant=minbase --components=main,universe
   --include=xserver-xorg-core,xserver-xorg-video-fbdev,xserver-xorg-input-evdev,x11-xserver-utils,x11-xkb-utils,xkb-data,xterm,fonts-dejavu-core,fontconfig,libxft2,libxinerama1,libxi6,libxext6,sudo,procps
   noble root http://ports.ubuntu.com/ubuntu-ports`
2. **Second stage inside unkernel**: copy `build/stage2.sh` to `root/`, `mkfs.ext4 -d root root.ext4 3G`,
   make an empty 3 GB `out.img`, and run `build/stage2.mjs`: it boots the tree as the root disk, finishes
   debootstrap and writes the configured tree as a tar to the second disk. Extract it to `final/`.
3. **Trim**: drop the Xorg modules a framebuffer doesn't use (glamor, modesetting, glx), every shared
   library nothing links (`build/closure.py final` lists the ones in use), Mesa's `dri/`, docs (keeping
   the copyright files), man pages, locales and apt's lists.
4. **glo55**: cross-build it for arm64 (V with `-arch arm64 -cc clang`, aarch64 sysroot from the -dev
   packages), then `build/setup-guest.sh final <glo55 source> <glo55 binary>`: demo user, themes, one
   demo config per theme (Alt as Mod, Alt+Enter for xterm), xorg.conf, and an init that starts X and glo55.
5. **Image**: `mkfs.erofs -Ededupe -T0 -Lkwroot glo55.erofs final` (uncompressed: this kernel can't
   read lz4 or lzma erofs, and the chunks are gzipped anyway).
6. **Chunks**: `node make-chunks.mjs glo55.erofs distro boot-trace.txt`. The boot trace lists the chunks a
   boot reads, so the page fetches them up front; `build/test-boot.mjs` records it, then drives glo55
   with keys and the pointer and saves screenshots.

The page needs no special headers: the kernel runs on the page's thread with one CPU.
