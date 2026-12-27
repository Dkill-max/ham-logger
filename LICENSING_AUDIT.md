# NEM Logger — GPLv3 licensing audit

**Status:** final. Findings were reported to the owner first; the approved corrections are applied in release 1.8.2 (section 3).
**Audited:** repository `Dkill-max/ham-logger`, branch `main` at commit `0a2a6b5` (= tag `v1.8.1`); official release assets of v1.8.1. Corrections verified on the 1.8.2 build.
**Date:** 2026-11-30
**Project license (intended):** GPL-3.0-or-later, Copyright (C) 2026 Nemury Valladares, W4NEM.
**Note:** this is a technical compliance review, not legal advice.

---

## 1. Summary

| # | Item | Result |
|---|---|---|
| 1 | `desktop/package-lock.json` vs `package.json` | **Fixed in 1.8.2** (C1) — was version 1.2.0, license MIT |
| 2 | Direct and transitive dependency licenses | **Pass with notes** — 16 shipped packages, all permissive; argparse (Python-2.0) needs a note; lazy-val ships no LICENSE file |
| 3 | AD1C Country Files permissions | **Pass; notice added in 1.8.2** (C2) — the AD1C data is itself MIT-licensed |
| 4 | Third-party copyright notices | **Fixed in 1.8.2** (C2, C3) — full notices added; two mislabelled licenses corrected |
| 5 | GPLv3 text and notices in Windows / Linux packages | **Pass** — verified in the official v1.8.1 installer, zip, .deb and AppImage |
| 6 | Corresponding source for binaries | **Pass; statement added in 1.8.2** (C4) |
| 7 | External API and data terms | **Pass with notes** — credit and agent requirements met; a few courtesy items |
| 8 | AI-generated code provenance | **Pass** — no third-party code, license headers or copied snippets found |
| 9 | Consistent GPL-3.0-or-later identification | **Fixed in 1.8.2** (C1, C3) |
| 10 | This report | This file |

---

## 2. Evidence and findings

### Item 1 — Lockfile

- `desktop/package.json`: `"version": "1.8.1"`, `"license": "GPL-3.0-or-later"`.
- `desktop/package-lock.json` root (`packages[""]`): `"version": "1.2.0"`, `"license": "MIT"`. 289 package entries.
- Dependencies declared in both files agree (`electron-updater ^6.8.11`; dev: `electron 45.5.0`, `electron-builder 26.18.0`), so builds are unaffected. The release workflow runs `npm ci`, which passed for v1.8.1.
- **Finding F1:** the lockfile's root metadata is stale and contradicts the project license.

### Item 2 — Dependency licenses

**Shipped inside the program** (in `app.asar`, from `npm ls --omit=dev --all`): 16 packages.

| Package | Version | License | Copyright line | LICENSE file in package |
|---|---|---|---|---|
| electron-updater | 6.8.11 | MIT | (c) 2015 Loopline Systems | yes |
| builder-util-runtime | 9.7.0 | MIT | (c) 2015 Loopline Systems | yes |
| debug | 4.4.3 | MIT | (c) 2014-2017 TJ Holowaychuk | yes |
| ms | 2.1.3 | MIT | (c) 2020 Vercel, Inc. | yes |
| fs-extra | 10.1.0 | MIT | (c) 2011-2017 JP Richardson | yes |
| jsonfile | 6.2.1 | MIT | (c) 2012-2015 JP Richardson | yes |
| universalify | 2.0.1 | MIT | (c) 2017 Ryan Zimmerman | yes |
| graceful-fs | 4.2.12 | BlueOak-1.0.0 | Isaac Z. Schlueter and contributors | yes |
| sax | 1.6.1 | BlueOak-1.0.0 | Isaac Z. Schlueter and contributors | yes |
| js-yaml | 4.3.2 | MIT | (C) 2011-2015 Vitaly Puzrin | yes |
| argparse | 2.0.1 | Python-2.0 (PSF license stack) | Python Software Foundation et al. | yes |
| lazy-val | 1.0.5 | MIT | Vladimir Krivosheev (package author) | **no** |
| lodash.escaperegexp | 4.1.2 | MIT | jQuery Foundation and contributors | yes |
| lodash.isequal | 4.5.0 | MIT | JS Foundation and contributors | yes |
| semver | 7.7.4 | ISC | Isaac Z. Schlueter and contributors | yes |
| tiny-typed-emitter | 2.1.0 | MIT | (c) 2020 Zurab Benashvili | yes |

- MIT, ISC: GPL-compatible permissive licenses.
- BlueOak-1.0.0: OSI-approved permissive license; its only condition is that recipients get the license text or a link to blueoakcouncil.org/license/1.0.0 — no conflict with the GPL.
- **Note N1 — argparse:** licensed under the Python license stack (PSF + BeOpen + CNRI + CWI). The FSF lists the license of Python 2.0.1 / 2.1.1 and later as GPL-compatible; reviewers have noted debate specifically about the npm argparse labelling. argparse is required only by `js-yaml/bin/js-yaml.js` (js-yaml's command-line tool), which NEM Logger never runs; it is packaged but unused.
- **Note N2 — lazy-val:** declares MIT but ships no LICENSE file; the MIT notice must be supplied by us.
- **Not shipped** (build tools only): electron-builder 26.18.0 (MIT) and ~270 transitive build dependencies. They do not become part of the distributed program, except for the installer wrappers below.
- **Installer wrappers:** the Windows installer is built with NSIS (zlib/libpng-style license; no notice required in binaries). The AppImage includes the AppImage runtime (MIT).
- **Electron 45.5.0:** MIT ("Copyright (c) Electron contributors; Copyright (c) 2013-2020 GitHub Inc."); bundled Chromium components are covered by `LICENSES.chromium.html`, which electron-builder ships automatically.

### Item 3 — AD1C Country Files

- `rules/cty.json` is generated from **@ham2k/lib-country-files**, which redistributes Jim Reisert AD1C's Amateur Radio Country Files.
- ham2k license: MIT, "Copyright ©2023 Sebastian Delmont" (LICENSE.md in the ham2k repo).
- AD1C's own copyright page (country-files.com/copyright) grants the standard MIT permission ("use, copy, modify, merge, publish, distribute, sublicense, and/or sell…"), with the usual condition that the copyright and permission notice be included. Debian packages that ship cty.dat (e.g. sdrangel) record it as "Copyright: Jim Reisert AD1C, License: Expat".
- **Finding F2:** redistribution is permitted, but the AD1C MIT notice (and the ham2k notice) must be reproduced; THIRD_PARTY.md currently only credits them.
- **U1 (resolved):** country-files.com blocks automated retrieval, so the owner copied the notice from the page by hand. It reads "Copyright © 1994-" followed by the MIT text; it is reproduced in THIRD_PARTY_LICENSES.txt as "Copyright © 1994- Jim Reisert, AD1C", with the permission text exactly as published.

### Item 4 — Third-party notices

THIRD_PARTY.md (v1.8.1) lists components and licenses but does not reproduce copyright lines or permission texts. MIT, ISC, BlueOak and the Python license all require the notice to accompany copies.

- Inside the desktop program, 15 of the 16 shipped npm packages carry their own LICENSE file inside `app.asar` (verified with `asar list`); lazy-val does not (N2).
- Not reproduced anywhere in the distribution: AD1C (MIT), ham2k (MIT), world-atlas (ISC), us-atlas (ISC), tcadif (ISC).
- **Finding F3:** add a complete notices file containing every required copyright line and permission text.
- **Finding F4 (mislabels):**
  - `rules/contests.json` says the contest list came "via tcadif, MIT". tcadif is **ISC**, Copyright (c) 2023-2026 Thomas Cort.
  - THIRD_PARTY.md calls world-atlas "Public domain". The Natural Earth data is public domain, but the world-atlas and us-atlas files are **ISC**, Copyright 2013-2019 Michael Bostock. `world.js` was derived from them.

### Item 5 — Release packages

Verified on the **official GitHub v1.8.1 assets** (built by the release workflow from tag `v1.8.1` = `0a2a6b5`):

| Package | GPLv3 `LICENSE` | `THIRD_PARTY.md` | `LICENSE.electron.txt` | `LICENSES.chromium.html` | npm LICENSE files in app.asar |
|---|---|---|---|---|---|
| NEM-Logger-Setup-1.8.1.exe (NSIS; inner 7z of 89 files inspected) | yes | yes | yes | yes | yes |
| NEM-Logger-1.8.1-win-x64.zip | yes | yes | yes | yes | yes |
| NEM-Logger-1.8.1-amd64.deb (+ control `License: GPL-3.0-or-later`) | yes | yes | yes | yes | yes |
| NEM-Logger-1.8.1-x86_64.AppImage | yes | yes | yes | yes | yes |

Portable .exe is built from the same unpacked directory as the zip. Optional: the .deb has no `/usr/share/doc/nem-logger/copyright` file (Debian packaging convention, not a GPL requirement).

### Item 6 — Corresponding source

- All 18 published releases (v1.0.0 – v1.8.1) have matching git tags; GitHub serves the source archive for each tag.
- Build scripts are in the repository: `desktop/package.json` (electron-builder config), `desktop/package-lock.json`, `.github/workflows/release.yml`.
- v1.8.1 binaries were built by the workflow from tag `v1.8.1` (= `0a2a6b5`).
- **Note N3:** Electron (MIT) is combined with the GPL code in each binary. Its source is publicly available (github.com/electron/electron, tag v45.5.0). A written statement naming the exact version and where its source lives satisfies GPLv3 §6 for the whole binary.
- **Note N4 (historical):** releases v1.0.0 – v1.8.0 shipped without a license file, and their package metadata said MIT. The GPL applies from v1.8.1. Copies of earlier versions may be treated by recipients as MIT-licensed; that cannot be withdrawn, and it does not affect v1.8.1 onward.

### Item 7 — External services and data

| Service | How NEM Logger uses it | Terms / requirement | Status |
|---|---|---|---|
| QRZ.com XML + Logbook API | User's own login / API key | Subscription required for full data and Logbook API; spec recommends an `agent` parameter and asks developers to register it by email | `agent=NEMLogger` is sent. **Courtesy item:** register the agent name with QRZ |
| HamQTH | User's own login | Free with registration | OK |
| Club Log REST API | User's personal token | Per-user tokens, created by the user | OK |
| LoTW / TQSL | User's own TQSL and certificate | ARRL; signing is done by the user's TQSL | OK |
| ARRL LoTW user activity list (added in 1.9.0) | Member badge: date of each station's last LoTW upload | Public file published by ARRL for logging programs (callsign and date only — facts); downloaded at most once a day and cached on the user's computer | OK |
| winterfieldday.org rules page (added in 1.10.0) | "Check for rule updates" reads the public rules page to see if a new rules revision was posted (same as the existing ARRL Field Day page check) | Public web page, read only when the user presses the button or opens Winter Field Day; no data sent | OK |
| Club Log users file `GET /api/v1/reference/clublog-users` (added in 1.11.0) | Member badge: Club Log member / OQRS, with the operator's own token | Club Log's API notes ask programs to download this file on a schedule rather than look up callsigns one by one; downloaded at most once a day, cached on the user's computer, stops on 401/403 | OK |
| Club Log `watch.php` (added in 1.9.0; only used with the older API key) | Member badge: Club Log member / OQRS | Needs the user's own Club Log API key; Club Log asks programs to avoid excessive requests and to stop at the first HTTP 403 | Results cached for a day per callsign; checks stop at the first 403. OK |
| POTA (api.pota.app) | Spots, spotting, park search | POTA rules allow self-spotting and spotting by anyone; no published developer terms found; many third-party apps use the same API | OK — **Courtesy item:** consider telling POTA about the app |
| DX clusters (telnet) | User-chosen public nodes | Public; login with own callsign | OK |
| hamqsl.com (N0NBH) | Solar data | "Must leave the credit" | Credit shown: "From N0NBH (hamqsl.com)". OK |
| NOAA SWPC | Solar data fallback | US Government work, public domain | OK (credited) |
| Google Fonts | IBM Plex fonts (OFL) | Google Fonts terms; the browser sends the user's IP address to Google | OK — **Privacy note:** self-hosting the fonts would remove this |
| GitHub | Rules updates, update checks, feedback form | GitHub terms | OK |
| ADIF specification | Contest IDs, field names | Public interchange standard; facts | OK |

### Item 8 — AI-generated code provenance

- Scanned all first-party sources (`index.html`, `sw.js`, `world.js`, `desktop/*.js`, `helper/rig_helper.py`) for license headers, copyright lines, "adapted from / ported from" markers, Stack Overflow or gist links. Only the project's own notices were found.
- Algorithms (Maidenhead grid conversion, great-circle bearing and distance, sub-solar point and gray line, ADIF parsing) are standard published formulas, written in the project's own style; none matches a recognisable third-party implementation.
- Data files: `rules/arrl-fd.json` (ARRL/RAC section list — facts), `rules/clusters.json` (public node addresses — facts), `rules/contests.json` (ADIF contest IDs via tcadif, ISC, plus rule summaries written from sponsors' published rules), `rules/cty.json` (item 3), `world.js` (item 4).
- Copyright in AI-assisted code: Anthropic's consumer terms assign to the user whatever rights it has in outputs. Under US Copyright Office guidance, purely AI-generated material is not copyrightable, while human selection, arrangement and modification are. This affects how much of the code is *enforceable* under the GPL; it does not create a licensing conflict.
- **Result:** no third-party code or licensing conflict identified.

### Item 9 — Consistency

GPL-3.0-or-later is stated correctly in: `LICENSE` (canonical GPLv3 text, md5 `1ebbd3e34237af26da5dc08a4e440464`), `README.md`, `THIRD_PARTY.md`, `desktop/package.json`, .deb control file, Settings → Updates & about, and the header of `index.html`, `sw.js`, `world.js`, `desktop/main.js`, `engine.js`, `preload.js`, `updates.js`, `helper/rig_helper.py`.

Inconsistent: `desktop/package-lock.json` (MIT, F1); `rules/contests.json` source note (tcadif "MIT", F4); THIRD_PARTY.md world-atlas "public domain" (F4).

Not labelled (acceptable, optional): `manifest.json`, `icon.svg`, `helper/config.example.ini`, `desktop/README.md`, `helper/README.md`, `.github/` files, `rules/*.json` (JSON has no comments; covered by the repository LICENSE).

---

## 3. Corrections applied in 1.8.2

None of these change features, behaviour, appearance or user data.

| # | Finding | Correction | Verification |
|---|---|---|---|
| C1 | F1 | `npm install --package-lock-only`: lockfile root now `1.8.2` / `GPL-3.0-or-later` | All 289 resolved package versions compared before and after: identical |
| C2 | F2, F3, N2 | New `THIRD_PARTY_LICENSES.txt` (22 sections) with every copyright line and license text: AD1C, ham2k, world-atlas, us-atlas, tcadif, Electron, and the 16 shipped npm packages (lazy-val's MIT text supplied with its author, since the package ships none). Added to the desktop program (`extraResources`) and linked from THIRD_PARTY.md, the README and Settings → Updates & about | Present in the 1.8.2 Windows zip, .deb and AppImage |
| C3 | F4 | THIRD_PARTY.md: world-atlas and us-atlas are ISC (data public domain), tcadif added as ISC; `rules/contests.json` note "MIT" → "ISC"; `world.js` header names the ISC packaging | grep: no remaining mislabels |
| C4 | N3 | "Corresponding source" section in THIRD_PARTY.md and the README: each release's tag, the build workflow, the lockfile, and the Electron 45.5.0 source link | — |
| C5 | N1 | argparse documented (license text, why it is present, that it is never run); left in the package, unchanged | — |
| C6 | — | This report saved as `LICENSING_AUDIT.md` | — |

The notices file is generated from the installed packages' own LICENSE files. When dependencies change, it should be regenerated and checked against `npm ls --omit=dev --all`.

Optional, not done (not required for compliance): a Debian `copyright` file in the .deb; registering the QRZ agent name; telling POTA about the app; self-hosting the IBM Plex fonts.

### Later versions

- **1.13.1** (optional support link): `https://paypal.me/W4NEM` in Settings → Updates & about, the desktop Help menu, the README and GitHub's Sponsor button (`.github/FUNDING.yml`). A plain external link, opened only when clicked; the app sends no data to PayPal and no feature depends on it. Accepting voluntary support is compatible with GPLv3 (section 4 allows charging any price or no price).
- **1.13.0** (macOS version): no new libraries shipped in the app. The Mac .dmg is built by electron-builder (already a build tool, not shipped) on GitHub's macOS machines; same licence files inside the app (Contents/Resources/web).
- **1.12.0** (separate logbooks): our own code only; no new libraries, services or data sources.
- **1.11.5** (radio model list, USB port chooser): no new libraries. New file `rules/radios.json` holds facts only (model names, CI-V addresses, factory baud rates) taken from the manufacturers' published manuals; written by us, GPLv3 like the rest. New `desktop/ports.js` is our own code. USB vendor IDs used to name chip makers are public identifiers.
- **1.10.0** (Winter Field Day in the Field Day tab, Check for rule updates): no new libraries; the WFDA rules page check added to Item 7. Winter Field Day rules in rules/contests.json are written from WFDA's published 2027 rules (facts: points, objectives, dates).
- **1.9.0** (member badges, split from spots): no new libraries or bundled files; two new data sources added to Item 7 above. Notices files unchanged except for that mention in THIRD_PARTY.md.

## 4. Unresolved items

- **U2:** the AI-authorship question is a matter of law, not of license compatibility. For certainty, consult an intellectual-property attorney.
- **U3:** no published POTA developer terms were found; current use follows the POTA rules on spotting and mirrors other apps.

## 5. Method

Evidence was gathered with:
- `npm ls --omit=dev --all` and each package's `package.json` / LICENSE file.
- `@electron/asar list` on `app.asar`; `dpkg-deb -c/-f`; `--appimage-extract`; and the 7z payload inside the official NSIS installer.
- The GitHub API (releases, tags, workflow runs) and the GitHub repositories of ham2k, topojson/world-atlas, topojson/us-atlas and tcort/tcadif.
- Searches of country-files.com, the Blue Oak Council / OSI, the FSF license list (via secondary sources), QRZ XML specifications, POTA rules and hamqsl.com.
- A grep-based provenance scan of all first-party sources.
