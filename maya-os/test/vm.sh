#!/bin/bash
# Starts a copy of the image on a pretend old Mac: 64-bit EFI, a Core 2 Duo's instructions, 3 GB, a USB 2 stick of 8 GB.
# vm.sh <image> <folder> ; then talk to it with qmp.py. The setup block is put in as the Terminal script does it.
set -e
I=$1; D=$2; mkdir -p $D
if [ ! -f $D/stick.img ]; then cp --sparse=always $I $D/stick.img; truncate -s 7800M $D/stick.img
  [ -z "$SETUP" ] || printf 'MAYA1\n%s\0' "$SETUP" | dd of=$D/stick.img bs=1M seek=1 conv=notrunc status=none; fi
cp /usr/share/OVMF/OVMF_VARS_4M.fd $D/vars.fd
exec qemu-system-x86_64 -machine q35 -accel tcg,thread=multi,tb-size=1024 -cpu core2duo -smp 4 -m 3072 -nodefaults \
  -drive if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.fd -drive if=pflash,format=raw,file=$D/vars.fd \
  -drive if=none,id=stick,format=raw,cache=unsafe,file=$D/stick.img -device usb-ehci -device usb-storage,drive=stick,bootindex=1 \
  -device VGA,edid=on,xres=1680,yres=1050 -device usb-kbd -device usb-tablet -device intel-hda -device hda-duplex,audiodev=a -audiodev none,id=a \
  -nic user,model=e1000,hostfwd=tcp:127.0.0.1:2222-:22${GUESTFWD} \
  -serial file:$D/serial.log -qmp unix:$D/qmp,server,nowait -display none -vga none $EXTRA
