#!/bin/sh
# Turns the configured Ubuntu arm64 tree in $1 into the try-glo55 guest:
# a demo user, glo55 with its themes and one demo config per theme, Xorg on
# unkernel's framebuffer, and an init that starts X and glo55 at boot.
set -e
F=$1 GLO=$2 BIN=$3
[ -d "$F/usr" ] && [ -f "$GLO/main.v" ] && [ -x "$BIN" ] || { echo "usage: setup-guest.sh ROOT GLO55_SRC GLO55_BIN"; exit 1; }

# demo user (no password; sudo without one)
grep -q '^user:' $F/etc/passwd || {
  echo 'user:x:1000:1000:user:/home/user:/bin/bash' >> $F/etc/passwd
  echo 'user:*:20000:0:99999:7:::' >> $F/etc/shadow
  echo 'user:x:1000:' >> $F/etc/group
  for g in sudo video input audio tty; do sed -i "s/^\($g:x:[0-9]*:\)\(.*\)$/\1\2,user/; s/:,user$/:user/" $F/etc/group; done
}
mkdir -p $F/home/user/.config/glo55
echo 'user ALL=(ALL) NOPASSWD:ALL' > $F/etc/sudoers.d/user; chmod 440 $F/etc/sudoers.d/user
echo glo55 > $F/etc/hostname

# glo55, its themes, and a demo config per theme: Alt is Mod (browsers and
# desktops keep the Super key), and Alt+Enter opens xterm
install -m 755 $BIN $F/usr/bin/glo55
D=$F/usr/share/glo55
rm -rf $D; mkdir -p $D/demo
cp -R $GLO/themes $D/themes
for c in $GLO/test/config-*.toml; do
  n=$(basename $c .toml); n=${n#config-}
  sed -e 's/^mod = .*/mod = "Mod1"/' -e '/^timezone = /d' -e 's/"exec kitty"/"exec xterm"/' $c > $D/demo/$n.toml
  grep -q '"Mod+Return"' $D/demo/$n.toml || echo '"Mod+Return" = "exec xterm"' >> $D/demo/$n.toml
done
ln -sfn /usr/share/glo55/demo/geo55.toml $F/home/user/.config/glo55/config.toml
cat > $F/usr/local/bin/glo55-theme <<'EOF'
#!/bin/sh
# glo55-theme NAME: switch the demo to another theme (glo55 restarts with it)
c=/usr/share/glo55/demo/$1.toml
[ -f "$c" ] || { ls /usr/share/glo55/demo | sed 's/\.toml$//'; exit 1; }
ln -sfn $c /home/user/.config/glo55/config.toml
pkill -x glo55
exit 0
EOF
chmod 755 $F/usr/local/bin/glo55-theme

cat > $F/home/user/.Xresources <<'EOF'
XTerm*faceName: DejaVu Sans Mono
XTerm*faceSize: 11
XTerm*background: #101418
XTerm*foreground: #d8dee9
XTerm*metaSendsEscape: true
EOF
cat > $F/home/user/.bashrc <<'EOF'
PS1='\u@\h:\w\$ '
echo "glo55 demo: Alt+Enter opens a terminal, glo55-theme NAME switches theme"
EOF
touch $F/home/user/.sudo_as_admin_successful
chown -R 1000:1000 $F/home/user

# Xorg on /dev/fb0 with unkernel's evdev keyboard (event0), mouse (event1)
# and tablet (event2, absolute: the page sends the pointer position)
mkdir -p $F/etc/X11
cat > $F/etc/X11/xorg.conf <<'EOF'
Section "ServerFlags"
  Option "AutoAddDevices" "false"
  Option "AutoEnableDevices" "false"
  Option "DontVTSwitch" "true"
  Option "BlankTime" "0"
  Option "StandbyTime" "0"
  Option "SuspendTime" "0"
  Option "OffTime" "0"
EndSection
Section "Module"
  Disable "glx"
EndSection
Section "Device"
  Identifier "fb"
  Driver "fbdev"
  Option "fbdev" "/dev/fb0"
EndSection
Section "Screen"
  Identifier "screen"
  Device "fb"
  DefaultDepth 24
EndSection
Section "InputDevice"
  Identifier "keyboard"
  Driver "evdev"
  Option "Device" "/dev/input/event0"
EndSection
Section "InputDevice"
  Identifier "tablet"
  Driver "evdev"
  Option "Device" "/dev/input/event2"
EndSection
Section "InputDevice"
  Identifier "mouse"
  Driver "evdev"
  Option "Device" "/dev/input/event1"
EndSection
Section "ServerLayout"
  Identifier "layout"
  Screen "screen"
  InputDevice "keyboard" "CoreKeyboard"
  InputDevice "tablet" "CorePointer"
  InputDevice "mouse" "SendCoreEvents"
EndSection
EOF

# boot: unkernel's base runs /usr/local/sbin/kw-init; busybox init (from the
# base) reads /etc/inittab, keeps the console and host sessions, starts X
cat > $F/usr/local/sbin/kw-init <<'EOF'
#!/bin/sh
exec /run/kw-lower/bin/busybox init
EOF
chmod 755 $F/usr/local/sbin/kw-init
for a in poweroff reboot halt; do ln -sfn /run/kw-lower/bin/busybox $F/sbin/$a; done
cat > $F/etc/inittab <<'EOF'
::sysinit:/usr/lib/kw/rc
::sysinit:/usr/lib/kw/welcome
::sysinit:/usr/lib/kw/net
hvc0::respawn:/usr/bin/kwbox tty login
::respawn:/usr/bin/kwbox tty serve
::respawn:/usr/local/bin/glo55-session
::ctrlaltdel:/sbin/reboot
::shutdown:/usr/lib/kw/shutdown
EOF
cat > $F/usr/local/bin/glo55-session <<'EOF'
#!/bin/sh
# X on the framebuffer, then the demo user's session: an xterm and glo55,
# which is started again whenever it exits (that is how a theme switch works)
rm -f /tmp/.X0-lock /tmp/.X11-unix/X0
/usr/lib/xorg/Xorg :0 -nolisten tcp -noreset -novtswitch -keeptty -logfile /tmp/Xorg.0.log &
x=$!
i=0; while [ ! -e /tmp/.X11-unix/X0 ] && [ $i -lt 100 ]; do sleep 0.1; i=$((i+1)); done
# the page writes the visitor's time zone (a POSIX TZ string) to /run/glo55-tz
i=0; while [ ! -s /run/glo55-tz ] && [ $i -lt 30 ]; do sleep 0.1; i=$((i+1)); done
tz=$(cat /run/glo55-tz 2>/dev/null)
exec setpriv --reuid=1000 --regid=1000 --init-groups env -i TZ="${tz:-UTC0}" HOME=/home/user USER=user LOGNAME=user SHELL=/bin/bash PATH=/usr/local/bin:/usr/bin:/bin DISPLAY=:0 LANG=C.UTF-8 /bin/sh -c '
  cd
  xrdb -merge ~/.Xresources 2>/dev/null
  xsetroot -solid "#1b2b34"
  (sleep 1; xterm) &
  while [ -d /proc/'$x' ]; do glo55 >/tmp/glo55.log 2>&1; sleep 0.3; done'
EOF
chmod 755 $F/usr/local/bin/glo55-session

echo ubuntu-glo55 > $F/usr/lib/kw-distro
echo "ubuntu-glo55-$(date -u +%Y%m%d%H%M)" > $F/usr/lib/kw-image
