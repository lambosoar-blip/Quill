# Looks inside the GECToR package and model, so Quill's port can match it exactly.
import inspect, json, os, sys, glob
import gector
root = os.path.dirname(gector.__file__)
print("GECTOR PACKAGE AT", root)
for f in sorted(glob.glob(os.path.join(root, "*.py"))):
    print("=" * 30, os.path.basename(f))
    print(open(f).read())
