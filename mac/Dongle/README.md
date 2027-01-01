# Dongle: TP-Link TL-WN723N v3 (RTL8188EU) on Big Sur

Packages the open-source driver [macOS-RTL-WIFI](https://github.com/chris1111/macOS-RTL-WIFI)
(GPL-2.0) for one real Intel Mac that has no internet of its own. The driver is not kept
here: `.github/workflows/dongle.yml` fetches one fixed commit, limits it to RTL8188EU
dongles (`only-this-dongle.py`), builds it, and adds the installer, remover and report.

- `driver.patch` changes the driver where it differed from Realtek's own and from Linux:
  - the receive gain follows the signal (it was fixed at a value for strong signals);
  - the driver chooses the transmit rate (it left that to the firmware, which on this chip
    doesn't do it), and no longer sends a command meant for older chips;
  - the link is given up after 10 s without any frame, after asking the router and retuning
    (it was 2 s without a beacon);
  - the temperature is read from the right place, so the radio recalibrates as it warms up.
  `test/gain.sh` and `test/rate.sh` run parts of this against a pretend chip.
- The kext is not signed by Apple, so the owner has to run `csrutil enable --without kext`
  in Recovery. The installer only checks for this and stops without it.
- `Install.command` sets aside TP-Link's old driver, which uses the same class name.
- `test/run.sh` tries install and removal on a GitHub Mac. No dongle is involved.
- To move to a newer driver, change `COMMIT` in the workflow and read what changed first.
