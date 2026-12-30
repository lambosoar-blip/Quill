"""Keeps only the RTL8188EU entries in the driver's Info.plist, so it ignores every other device."""
import plistlib, sys
p = sys.argv[1]
d = plistlib.load(open(p, "rb"))
all_ = d["IOKitPersonalities"]
keep = {k: v for k, v in all_.items() if k.startswith("RTL8188EU-")}
assert any(v["idVendor"] == 0x0BDA and v["idProduct"] == 0x8179 for v in keep.values())
d["IOKitPersonalities"] = keep
# macOS refuses this key's value "None" when the driver sits in /Library/Extensions; it only passes
# through a Hackintosh bootloader. Absent is the normal state.
d.pop("OSBundleRequired", None)
plistlib.dump(d, open(p, "wb"))
print(f"{len(keep)} of {len(all_)} dongles kept")
