import { createKernel, openDisk } from "unkernel/node";
const dir = "/home/user/work/rootfs-build/";
const vm = await createKernel({
  initrd: null,
  cmdline: "console=hvc0 root=/dev/wda rw init=/stage2.sh",
  memoryMiB: 2048,
  disks: [await openDisk(dir + "root.ext4"), await openDisk(dir + "out.img")],
});
vm.onOutput((b) => process.stdout.write(b));
console.log("EXITED", await vm.exited);
