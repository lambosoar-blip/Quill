"""Keeps only the RTL8188EU entries in the driver's Info.plist, so it ignores every other device."""
import plistlib, sys
p = sys.argv[1]
d = plistlib.load(open(p, "rb"))
all_ = d["IOKitPersonalities"]
keep = {k: v for k, v in all_.items() if k.startswith("RTL8188EU-")}
assert any(v["idVendor"] == 0x0BDA and v["idProduct"] == 0x8179 for v in keep.values())
d["IOKitPersonalities"] = keep
plistlib.dump(d, open(p, "wb"))
print(f"{len(keep)} of {len(all_)} dongles kept")
