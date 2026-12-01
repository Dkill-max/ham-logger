# Third-party notices

NEM Logger is Copyright (C) 2026 Nemury Valladares, W4NEM, and is free software under the
GNU General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE).

It uses or includes the works below. Each keeps its own license, and all of them are compatible
with the GPL. The full copyright notices and license texts are in
[THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt), which also ships inside the desktop program.

## Included in NEM Logger

| Component | Used for | License | Source |
|---|---|---|---|
| Amateur Radio Country Files, © Jim Reisert AD1C | Country, DXCC, CQ and ITU zones (`rules/cty.json`) | MIT | https://www.country-files.com/ |
| @ham2k/lib-country-files, © 2023 Sebastian Delmont | Packaging of the AD1C files used to build `rules/cty.json` | MIT | https://github.com/ham2k/lib-country-files |
| world-atlas, © 2013-2019 Michael Bostock (Natural Earth 1:50m data) | Offline world map (`world.js`) | ISC; the Natural Earth map data is public domain | https://github.com/topojson/world-atlas · https://www.naturalearthdata.com/ |
| us-atlas, © 2013-2019 Michael Bostock (US Census Bureau data) | US state outlines (`world.js`) | ISC; the Census data is public domain | https://github.com/topojson/us-atlas |
| tcadif, © 2023-2026 Thomas Cort | ADIF Contest_ID list used to build `rules/contests.json` | ISC | https://github.com/tcort/tcadif |
| Electron 45.5.0, © Electron contributors, © 2013-2020 GitHub Inc. | The desktop program (Windows / Linux) | MIT | https://github.com/electron/electron |
| Chromium and its components (inside Electron) | The desktop program | BSD-style and others; listed in `LICENSES.chromium.html` next to the installed program | https://www.chromium.org/ |
| electron-updater 6.8.11 and its 15 dependencies (builder-util-runtime, debug, ms, fs-extra, jsonfile, universalify, graceful-fs, sax, js-yaml, argparse, lazy-val, lodash.escaperegexp, lodash.isequal, semver, tiny-typed-emitter) | Update prompts in the desktop program | MIT, ISC, BlueOak-1.0.0, Python-2.0 (argparse); each listed with its text in THIRD_PARTY_LICENSES.txt | https://github.com/electron-userland/electron-builder |

argparse is only used by the js-yaml command-line tool, which NEM Logger never runs; it is included
because it is part of the js-yaml package.

## Used, but not included

| Component | Used for | License |
|---|---|---|
| IBM Plex Mono, IBM Plex Sans Condensed | Fonts, loaded from Google Fonts when online | SIL Open Font License 1.1 |
| electron-builder 26.18.0 (and its build-time dependencies) | Building the installers | MIT |
| NSIS (Windows installer) and the AppImage runtime (Linux), added by electron-builder | Installer wrappers | zlib/libpng (NSIS), MIT (AppImage runtime) |

Online services the program talks to (QRZ.com, HamQTH, Club Log, LoTW / TQSL, ARRL's public LoTW user
activity list, the ARRL and Winter Field Day Association rules pages, POTA, DX clusters,
N0NBH / hamqsl.com and NOAA SWPC propagation data, GitHub) are used through their public interfaces
under their own terms with each user's own account where one is needed; none of their code is included.

## Corresponding source

The complete source code of every NEM Logger release is the git tag of the same name in this
repository (for example `v1.8.2`). The desktop installers are built from that tag by
[`.github/workflows/release.yml`](.github/workflows/release.yml) with the settings in
[`desktop/package.json`](desktop/package.json) and the exact dependency versions in
[`desktop/package-lock.json`](desktop/package-lock.json). The source of Electron 45.5.0 is at
https://github.com/electron/electron/tree/v45.5.0, and the source of each npm package at the address
listed for it in THIRD_PARTY_LICENSES.txt.
