# Third-party notices

NEM Logger is Copyright (C) 2026 Nemury Valladares, W4NEM, and is free software under the
GNU General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE).

It uses or includes the following works. Each keeps its own license; all of them are compatible with the GPL.

| Component | Used for | License | Source |
|---|---|---|---|
| Electron | The desktop program (Windows / Linux) | MIT | https://www.electronjs.org/ |
| Chromium and its components (bundled inside Electron) | The desktop program | BSD-style and others; the full list is in `LICENSES.chromium.html` inside the installed program | https://www.chromium.org/ |
| electron-updater | Update prompts in the desktop program | MIT | https://github.com/electron-userland/electron-builder |
| electron-builder | Building the installers (not shipped in the program) | MIT | https://github.com/electron-userland/electron-builder |
| Natural Earth 1:50m land and country borders, via world-atlas | Offline world map (`world.js`) | Public domain | https://www.naturalearthdata.com/ · https://github.com/topojson/world-atlas |
| US state outlines (US Census Bureau), via us-atlas | Offline map (`world.js`) | Public domain (source data); us-atlas ISC | https://github.com/topojson/us-atlas |
| Amateur Radio Country Files by Jim Reisert AD1C, via @ham2k/lib-country-files | Country, DXCC, CQ and ITU zones (`rules/cty.json`) | MIT (ham2k); country data courtesy of AD1C | https://www.country-files.com/ · https://github.com/ham2k/lib-country-files |
| IBM Plex Mono and IBM Plex Sans Condensed | Fonts, loaded from Google Fonts when online (not included in this repository) | SIL Open Font License 1.1 | https://github.com/IBM/plex |

Online services the program talks to (QRZ.com, HamQTH, Club Log, LoTW / TQSL, POTA, DX clusters,
HamQSL / NOAA SWPC propagation data) are used through their public interfaces under their own terms;
none of their code is included.
