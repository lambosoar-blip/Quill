#!/bin/bash
# Builds the Maya OS stick image. Run as root on Ubuntu 24.04 or later: ./build.sh <work folder>
# Steps: base (Linux and packages), wifi (Broadcom driver), voice, fit (Maya and settings), image. Without names: all.
set -euo pipefail
SRC=$(cd "$(dirname "$0")" && pwd); REPO=$(dirname "$SRC"); W=$1; shift; mkdir -p "$W"; cd "$W"; R=$W/root
STEPS=${*:-base wifi voice fit image}
into() { for m in proc sys dev dev/pts; do mount --bind /$m "$1/$m"; done; }
outof() { for m in dev/pts dev sys proc; do umount "$1/$m" 2>/dev/null || true; done; }
in_root() { chroot "$1" env https_proxy="${https_proxy:-}" http_proxy="${http_proxy:-}" DEBIAN_FRONTEND=noninteractive LC_ALL=C.UTF-8 PATH=/usr/sbin:/usr/bin:/sbin:/bin sh -ec "$2"; }
trap 'outof $R; outof $W/mrg; umount $W/mrg 2>/dev/null || true' EXIT

base() {
  [ -d $R/usr ] || debootstrap --variant=minbase --components=main,restricted,universe --include=ca-certificates noble $R http://archive.ubuntu.com/ubuntu
  cp $SRC/system/sources.list $R/etc/apt/sources.list
  cp $SRC/system/apt.conf $R/etc/apt/apt.conf.d/90maya; cp $SRC/system/dpkg.cfg $R/etc/dpkg/dpkg.cfg.d/maya
  printf '#!/bin/sh\nexit 101\n' > $R/usr/sbin/policy-rc.d; chmod +x $R/usr/sbin/policy-rc.d
  cp /etc/resolv.conf $R/etc/resolv.conf
  mkdir -p $R/etc/apt/keyrings; cp $SRC/system/mozilla.asc $R/etc/apt/keyrings/
  echo 'deb [signed-by=/etc/apt/keyrings/mozilla.asc] https://packages.mozilla.org/apt mozilla main' > $R/etc/apt/sources.list.d/mozilla.list
  printf 'Package: firefox*\nPin: origin packages.mozilla.org\nPin-Priority: 1000\n' > $R/etc/apt/preferences.d/mozilla
  into $R; in_root $R "apt-get update -qq; apt-get install -y -q $(tr '\n' ' ' < $SRC/system/packages)"; outof $R
}
wifi() { # built aside, so that no compiler ends up on the stick
  mkdir -p up work mrg; mount -t overlay overlay -o lowerdir=$R,upperdir=up,workdir=work mrg; into mrg
  in_root mrg "apt-get install -y -q broadcom-sta-dkms linux-headers-generic gcc make"
  mkdir -p wl; cp mrg/lib/modules/*/updates/dkms/wl.ko.zst mrg/usr/share/doc/broadcom-sta-dkms/copyright wl/; cp mrg/etc/modprobe.d/broadcom-sta-dkms.conf wl/
  outof mrg; umount mrg
}
voice() {
  mkdir -p wheels voices
  python3 -m pip download -q -d wheels --no-deps --python-version 3.12 --platform manylinux_2_28_x86_64 --platform manylinux_2_17_x86_64 --only-binary=:all: piper-tts==1.9.3 onnxruntime==1.32.0
  for v in fr/fr_FR/siwis/medium/fr_FR-siwis-medium en/en_GB/alba/medium/en_GB-alba-medium; do for e in onnx onnx.json; do
    f=voices/$(basename $v).$e; [ -s $f ] || curl -fsSL -o $f https://huggingface.co/rhasspy/piper-voices/resolve/main/$v.$e; done; done
}
fit() {
  local M=$R/usr/lib/maya K; K=$(ls $R/lib/modules | tail -1)
  into $R
  install -D wl/wl.ko.zst $R/lib/modules/$K/updates/wl.ko.zst; install -D wl/copyright $R/usr/share/doc/broadcom-sta/copyright
  cp wl/broadcom-sta-dkms.conf $R/etc/modprobe.d/broadcom.conf
  rm -rf $M; mkdir -p $M/voices
  python3 $SRC/shell/patch.py $REPO $M/web
  cp $SRC/shell/{maya,gate,disk,keyboards,voice}.py $SRC/shell/{new-password,web-browser,speak,session,openbox.xml} $M/
  cp voices/* $SRC/system/voices.json $M/voices/
  python3 -c "
from PIL import Image, ImageDraw
i = Image.open('$REPO/mac/Maya/web/face/portrait.jpg').convert('RGB'); s = 640; x, y = int(i.width * .47 - s / 2), 30
i = i.crop((x, y, x + s, y + s)).resize((200, 200), Image.LANCZOS); m = Image.new('L', (800, 800)); ImageDraw.Draw(m).ellipse((4, 4, 796, 796), fill=255)
i.putalpha(m.resize((200, 200), Image.LANCZOS)); i.save('$M/face.png')"
  cp $SRC/system/maya-*.service $R/etc/systemd/system/; cp $SRC/system/maya.rules $R/etc/polkit-1/rules.d/50-maya.rules
  mkdir -p $R/etc/firefox/policies; cp $SRC/system/firefox-policies.json $R/etc/firefox/policies/policies.json
  cp -r wheels $R/tmp/; cp $SRC/system/setup-inside.sh $R/tmp/
  in_root $R "sh /tmp/setup-inside.sh; rm -rf /tmp/*"
  outof $R
}
image() { # 1 setup, 2 start-up files, 3 Maya OS. The locked part is made on the stick itself, at the first start.
  local I=$W/maya-os.img L2 L3 U2 U3 K used size
  used=$(du -sxm $R | cut -f1); size=$((used * 107 / 100 + 180))
  rm -f $I; truncate -s $((size + 68))M $I
  sgdisk -n 1:2048:+1M -t 1:8300 -c 1:maya-setup -n 2:0:+64M -t 2:ef00 -c 2:maya-start -n 3:0:0 -t 3:8300 -c 3:maya-os $I >/dev/null
  place() { sgdisk -i $1 $I | awk '/First sector/{f=$3}/Last sector/{print "--offset "f*512" --sizelimit "($3-f+1)*512}'; }
  L2=$(losetup -f --show $(place 2) $I); L3=$(losetup -f --show $(place 3) $I)
  mkfs.vfat -F 32 -n MAYASTART $L2 >/dev/null; mkfs.ext4 -q -m 1 -L maya-os $L3
  mkdir -p mnt; mount $L3 mnt; cp -ax $R/. mnt/; mkdir -p mnt/boot/efi mnt/boot/grub
  U2=$(blkid -p -s UUID -o value $L2); U3=$(blkid -p -s UUID -o value $L3); K=$(ls mnt/lib/modules | tail -1)
  echo "UUID=$U3 / ext4 noatime,commit=30,errors=remount-ro 0 1
UUID=$U2 /boot/efi vfat umask=0077,nofail 0 0
tmpfs /tmp tmpfs nosuid,nodev,size=50% 0 0
tmpfs /var/tmp tmpfs nosuid,nodev,size=30% 0 0" > mnt/etc/fstab
  sed "s/@ID@/$U3/; s/@KERNEL@/$K/" $SRC/system/grub.cfg > mnt/boot/grub/grub.cfg
  printf 'search --no-floppy --fs-uuid --set=root %s\nset prefix=($root)/boot/grub\nconfigfile $prefix/grub.cfg\n' $U3 > early.cfg
  grub-mkimage -O x86_64-efi -c early.cfg -p /boot/grub -o BOOTX64.EFI part_gpt ext2 fat normal linux search search_fs_uuid configfile echo test sleep all_video efi_gop efi_uga video gfxterm gzio
  mmd -i $L2 ::/EFI ::/EFI/BOOT; mcopy -i $L2 BOOTX64.EFI ::/EFI/BOOT/
  umount mnt; fsck.ext4 -fy $L3 >/dev/null || true; losetup -d $L2 $L3
  ls -l $I
}
for s in $STEPS; do echo "== $s"; $s; done
