# Runs inside the new system, once, while the image is built.
set -e
id maya >/dev/null 2>&1 || useradd -m -s /bin/bash -G audio,video,input,netdev,plugdev maya 2>/dev/null || useradd -m -s /bin/bash -G audio,video,input,plugdev maya
passwd -l root >/dev/null; passwd -l maya >/dev/null
rm -rf /home/maya; mkdir -m 700 /home/maya; chown maya:maya /home/maya
echo 'maya ALL=(root) NOPASSWD: /usr/lib/maya/new-password' > /etc/sudoers.d/maya; chmod 440 /etc/sudoers.d/maya
mkdir -p /var/lib/maya; rm -f /var/lib/maya/ready; echo 'us mac' > /var/lib/maya/keyboard; chown maya:maya /var/lib/maya/keyboard
echo maya-os > /etc/hostname; printf '127.0.0.1 localhost maya-os\n::1 localhost\n' > /etc/hosts
echo 'en_GB.UTF-8 UTF-8\nfr_FR.UTF-8 UTF-8' > /etc/locale.gen; locale-gen >/dev/null; echo LANG=en_GB.UTF-8 > /etc/default/locale
ln -sf /usr/share/zoneinfo/UTC /etc/localtime
rm -f /etc/resolv.conf; ln -s /run/NetworkManager/resolv.conf /etc/resolv.conf
mkdir -p /etc/NetworkManager/conf.d /etc/NetworkManager/system-connections
printf '[main]\ndns=default\n[device]\nwifi.scan-rand-mac-address=no\n[ifupdown]\nmanaged=true\n[connectivity]\nuri=http://connectivity-check.ubuntu.com/\n' > /etc/NetworkManager/conf.d/maya.conf
printf '[keyfile]\nunmanaged-devices=none\n' > /etc/NetworkManager/conf.d/10-globally-managed-devices.conf
# gentle on the stick: memory instead of disk for logs and swap
mkdir -p /etc/systemd/journald.conf.d /etc/systemd/coredump.conf.d
printf '[Journal]\nStorage=volatile\nRuntimeMaxUse=24M\n' > /etc/systemd/journald.conf.d/maya.conf
printf '[zram0]\nzram-size = min(ram, 3072)\ncompression-algorithm = zstd\n' > /etc/systemd/zram-generator.conf
printf 'vm.swappiness=120\nvm.dirty_background_bytes=16777216\nvm.dirty_bytes=67108864\n' > /etc/sysctl.d/90-maya.conf
# security updates by themselves; the kernel stays, because the Wi-Fi driver belongs to it
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\nAPT::Periodic::AutocleanInterval "3";\n' > /etc/apt/apt.conf.d/20auto-upgrades
printf 'Unattended-Upgrade::Origins-Pattern { "origin=Ubuntu,archive=noble-security"; "site=packages.mozilla.org"; };\nUnattended-Upgrade::Remove-Unused-Dependencies "false";\n' > /etc/apt/apt.conf.d/52maya
apt-mark hold linux-image-generic $(dpkg-query -W -f '${Package}\n' 'linux-image-[0-9]*' 'linux-modules*' | grep generic) >/dev/null
echo RESUME=none > /etc/initramfs-tools/conf.d/resume
mkdir -p /etc/initramfs-tools/scripts/init-top
printf '#!/bin/sh\n[ "$1" = prereqs ] && exit 0\nprintf "\\n\\n   Maya OS is starting. This takes a minute or two.\\n" > /dev/console 2>/dev/null || true\n' > /etc/initramfs-tools/scripts/init-top/maya; chmod +x /etc/initramfs-tools/scripts/init-top/maya
printf 'needs_root_rights=yes\nallowed_users=anybody\n' > /etc/X11/Xwrapper.config
mkdir -p /etc/xdg/dunst; printf '[global]\n origin = top-right\n offset = 20x70\n width = 360\n font = Noto Sans 11\n frame_width = 1\n frame_color = "#46686a"\n corner_radius = 12\n padding = 14\n horizontal_padding = 18\n icon_position = off\n[urgency_normal]\n background = "#1b2427"\n foreground = "#e8eceb"\n timeout = 0\n[urgency_low]\n background = "#1b2427"\n foreground = "#e8eceb"\n timeout = 8\n' > /etc/xdg/dunst/dunstrc
# her voice
rm -rf /usr/lib/maya/voice-python; python3 -m venv --system-site-packages --without-pip /usr/lib/maya/voice-python
for w in /tmp/wheels/*.whl; do python3 -m zipfile -e "$w" /usr/lib/maya/voice-python/lib/python3.12/site-packages; done
chmod 755 /usr/lib/maya/gate.py /usr/lib/maya/maya.py /usr/lib/maya/new-password /usr/lib/maya/speak /usr/lib/maya/session /usr/lib/maya/web-browser
chown -R root:root /usr/lib/maya; chmod -R go-w /usr/lib/maya
systemctl set-default graphical.target >/dev/null; systemctl enable maya-session.service NetworkManager.service systemd-timesyncd.service >/dev/null 2>&1
systemctl mask getty@tty1.service NetworkManager-wait-online.service systemd-networkd.service systemd-networkd.socket 2>/dev/null >/dev/null || true
systemctl --global enable pipewire.socket pipewire-pulse.socket wireplumber.service >/dev/null 2>&1
rm -f /usr/sbin/policy-rc.d
depmod "$(ls /lib/modules | tail -1)"; update-initramfs -u >/dev/null
apt-get clean; rm -rf /var/lib/apt/lists/* /var/log/*.log /var/log/apt /var/cache/debconf/*-old /inst.sh /pk.txt /boot/*.old* /root/.cache
truncate -s 0 /etc/machine-id
