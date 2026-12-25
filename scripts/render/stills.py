#!/usr/bin/env python3
"""Packs the stills that lab.ts `stills()` posted: python3 stills.py FOLDER_WITH_WEBP public/cars   (needs pillow, numpy)
The shadow's alpha is rounded to steps nobody can see, which halves the files."""
import glob, os, sys
import numpy as np
from PIL import Image
for f in sorted(glob.glob(os.path.join(sys.argv[1], "*.webp"))):
    a = np.array(Image.open(f).convert("RGBA")); al = a[..., 3].astype(int); sh = al < 140
    al[sh] = (al[sh] + 4) // 8 * 8; al[al < 4] = 0; al[al > 250] = 255; a[..., 3] = np.clip(al, 0, 255); a[al < 140, :3] = 0
    out = os.path.join(sys.argv[2], os.path.basename(f)); Image.fromarray(a).save(out, quality=76, alpha_quality=100, method=6); print(os.path.basename(f), os.path.getsize(out))
