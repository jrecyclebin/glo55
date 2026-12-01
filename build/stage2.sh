#!/bin/sh
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
mount -t proc proc /proc
mount -t sysfs sys /sys
mount -t devtmpfs dev /dev 2>/dev/null
echo "== stage2 start"; date
/debootstrap/debootstrap --second-stage
echo "== stage2 exit $?"
rm -rf /var/cache/apt/archives/*.deb /debootstrap
ldconfig
fc-cache -f >/dev/null 2>&1; echo "== fc-cache $?"
cd /
umount /proc /sys /dev 2>/dev/null
tar --one-file-system --numeric-owner -cf /dev/wdb --exclude=./stage2.sh .
echo "== tar exit $?"
sync
echo "== done"
echo o > /proc/sysrq-trigger
sleep 5
