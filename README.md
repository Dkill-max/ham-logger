# NEM Logger

An offline ham radio logger that runs in any modern browser — Linux, Windows, phone or tablet. Install it once and it works in the field with no internet.

**Live app:** https://dkill-max.github.io/ham-logger/

**Desktop program for Windows and Ubuntu:** download from [Releases](https://github.com/Dkill-max/ham-logger/releases): `NEM-Logger-Setup-*.exe` for Windows, the `.deb` for Ubuntu. Everything is built in: no Python, no helper to run. See [desktop/README.md](desktop/README.md).

## Modes

- **General log** — everyday shack logging, all bands and modes.
- **POTA** — activator logging with your park reference, P2P (their park), a 10-QSO activation meter, and one-click export named the way POTA expects (`CALL@PARK-YYYYMMDD.adi`).
- **ARRL Field Day** — built from the official rules (rule pack in `rules/arrl-fd.json`, updated without a new release):
  - club (several operators) or single operator; station callsign, class, ARRL section, power level; main, GOTA or free VHF station
  - exchange checking against the 85 ARRL/RAC sections, Field Day bands only (plus SAT), dupes per band and mode
  - live claimed score: QSO points × power multiplier + bonus points, with the full bonus checklist (rule 7.3)
  - an Operator box so every contact is credited, with per-operator totals and a sections-worked board
  - exports: Field Day-only ADIF, Cabrillo 3.0, dupe sheet and a summary for the ARRL web app
  - combine stations: merge other computers' logs, or share live over the site network (desktop program)
  - the desktop program checks ARRL's rules page and warns when ARRL publishes a new revision
- **Contest** — every contest in the ADIF contest list (239), searchable by name. The list and the rules live in `rules/contests.json`, so they update from GitHub without a new release:
  - full rules (★) for Sweepstakes CW/SSB, CQ WW CW/SSB, CQ WPX CW/SSB, ARRL DX CW/SSB, NAQP CW/SSB/RTTY, Florida QSO Party, Winter Field Day, ARRL 10 Meter, ARRL RTTY Roundup and IARU HF: the exchange fields for that contest, exchange checks, dupes by the contest's own rule, and a live claimed score with multipliers, rate and band/mode table
  - every other contest gets a matching exchange template (serial, state/county, zone, grid, name…) with dupe checking; the sponsor calculates the score from the Cabrillo log
  - country, zone and WPX prefix lookups from the AD1C country files (`rules/cty.json`)
  - automatic serial numbers per station, zone prefill from the callsign
  - exports: contest ADIF (CONTEST_ID, STX/SRX strings) and Cabrillo 3.0 with the correct category header and claimed score
  - multi-op: merge other stations' logs, or share live over the network like Field Day (desktop program)

## Feedback

Testing NEM Logger? Use **Send feedback** at the bottom of Station settings (or Help → Send feedback… in the desktop program). It opens a short form on GitHub with your version, computer and screen already filled in. You need a free GitHub account to send it. [See all reports](https://github.com/Dkill-max/ham-logger/issues).

## Under the log entry: Log, DX cluster, Map, Propagation

The area under New QSO has tabs. It always opens on **Log**.

- **DX cluster** (desktop program): pick a cluster in Station settings (VE7CC, W3LPL, N2KI, Reverse Beacon Network and others, or type any address and port), log in with your callsign and optionally connect when the program starts. Every spot is marked **new country**, **new band** or **worked** against your log (in Field Day and Contest mode: **new** or **dupe**). Click a spot to fill in New QSO and tune the radio. Send your own spots with **Spot it**. A **band map** strip beside the spots shows the callsigns on the band your radio is on. The cluster console lets you answer first-login questions and type cluster commands. The list of clusters lives in `rules/clusters.json` and updates from GitHub.
- **POTA spots** (POTA log only): every activator on the air from pota.app, marked new park, new band, worked today or park-to-park. Click one to fill in New QSO and tune the radio. Choose **I'm activating** or **I'm hunting**: hunted contacts go in the general log with the activator's park, activation contacts count in both the general log and the activation, and park-to-park contacts keep both parks. **Spot me** self-spots your activation, and **Spot them** spots an activator you just worked. **End activation / start a new one** shows a summary and starts the next park; past activations can be exported any time.
- **Find park**: next to the park box when you start an activation and next to Their park. Lists the nearest POTA parks by your device's location or your grid, with distance, direction and how many times you've activated each, or search by name or number. The parks around you are saved on the device, so it works at the park with no signal.
- **New session** (Contest) and **New event** (Field Day) start fresh without deleting anything; earlier ones stay in the Session or Event list.
- **Map**: a more detailed offline map (Natural Earth 1:50m countries and US states), live gray line, Maidenhead grid squares when you zoom in, beam heading and distance for every contact, and a **From my station** view centred on your grid. Live spots show on the map too (desktop).
- **Propagation**: solar flux, sunspots, A and K index and day/night band conditions (N0NBH data in the desktop program, NOAA SWPC in the web app).
- **Fits your window**: resize the program window to any size and everything stays inside it, with no page scrolling. Text size follows the window, and every spare pixel goes to the Log / cluster / map window.
- **Layouts** (Settings → Appearance → Layout): **Compact** puts New QSO in two rows with chips underneath (call history, POTA / Field Day / Contest score, lookup, last POTA contact with Spot them, beam heading); click a chip to pop its full box open. **Side by side** (automatic on wide screens) puts New QSO and the full boxes in a left column and runs the log, cluster and map the full height on the right. **Classic** keeps the 1.7 layout. Search, Export ▾ and Upload sit in the tab row, log rows are slim (Edit / Delete appear on hover), and a status bar at the bottom shows storage, the radio, WSJT-X and uploads waiting.
- **Map** fills the whole tab area and aims at your contacts.
- **Appearance** in Station settings: Light, Dark or Follow my computer.


- Fast keyboard entry: type the call, press **Enter** to log, **Esc** to clear
- Band fills in from the frequency; RST defaults follow the mode
- Live UTC clock; leave date/time empty to log the current UTC time
- Dupe warnings and callsign history (fills name/QTH/grid from your last QSO)
- Search, edit, delete with undo
- ADIF 3.1.4 import and export (Log4OM 2, LoTW, QRZ, POTA), plus CSV export
- Station settings: callsign, operator, grid, power, Field Day class and section
- **Contact map** (works offline): every QSO placed by its grid square or lookup location, great-circle paths from your grid, band colors, filters for band, mode, today, this activation or Field Day, zoom and pan, and click a dot to find it in the log. Shows grid squares, DXCC entities, US states toward WAS, and your farthest contact.

### Built into the app (Chrome or Edge)

- **Radio over USB:** plug the radio's USB cable in, pick it in *Station settings → Radio*, and frequency, band and mode follow the radio. Typing a frequency tunes it. Pick your radio model and the protocol, CI-V address and baud rate are filled in: Icom (IC-7300MK2, IC-7300, IC-705, IC-9700, IC-7610, IC-7760, IC-905, IC-7100…), Yaesu (FTDX101, FTDX10, FT-710, FTX-1, FT-991A, FT-891), Kenwood (TS-890S, TS-990S, TS-590SG), Elecraft (K4, KX3, KX2), Xiegu (X6200, X6100, G90, G106) and Lab599 TX-500. The list lives in `rules/radios.json` and updates with the other rule files; any radio not listed still works with *Other*. In the desktop app the port chooser lists real USB ports first (with the chip maker's name and which of a radio's two ports is CAT) and folds away the computer's built-in ttyS/COM ports.
- **WSJT-X / JTDX:** *Watch WSJT-X log file* and pick `wsjtx_log.adi`. Every contact WSJT-X logs from then on is added, tagged with your park in POTA mode.
- **WSJT-X / JTDX in the desktop program:** contacts arrive over UDP (port 2237, or any port you set in Settings → WSJT-X / JTDX; multicast works too). Running GridTracker? Let it forward to 2238 and set 2238 here. Each contact is looked up (full name, City/ST, state, county, country) before it's uploaded.
- **Beam heading:** New QSO shows the short-path and long-path bearing and distance from your QTH (your Station grid, or the park you're activating).
- **Phone layout** (iPhone / Android, added to the home screen): a slim top bar (your call, log type menu, UTC clock, settings) and tabs at the bottom — New QSO, Logbook, Spots, Map. Every view fits the screen with no scrolling down: New QSO keeps Log QSO always visible (name, QTH, grid and date/time fold under "More"), the logbook shows cards instead of a wide table, and tapping a spot tunes the radio and fills in New QSO. Field Day and contest setup opens from the Setup button. Computers keep their layouts.
- **Winter Field Day** has its own switch in the Field Day tab (ARRL Field Day · June / Winter Field Day · January), with the 2027 WFDA rules: class and category exchange, objectives (the band and mode ones tick themselves), score = QSO points × (objectives + 1), dates and Cabrillo. Objectives are kept per event.
- **Check for rule updates** (Field Day and Contest tabs, and Settings → Updates & about): downloads the newest Field Day and contest rules now and checks the ARRL and WFDA rules pages for a new revision. Rules also update by themselves when the program starts.
- **Two-fers (n-fers):** type all your parks in My park (`US-1234, US-5678`). It's one activation for the counter and dupes; **Export activation** makes one ready-to-upload file per park, and a park-to-park QSO with an n-fer activator (their parks separated by commas) is listed once per park, as POTA asks. QRZ, LoTW and Club Log get one record per QSO with the full list in MY_POTA_REF / POTA_REF.
- **Logbook filters:** the **Filter ▾** button narrows the logbook by upload status (not sent / failed to QRZ, LoTW or Club Log), problems (callsign looks wrong, missing band or mode, possible dupe), log type, date, band and mode. A failed upload shows its reason under the red badge, and clicking the red "… failed" message in Upload… opens the logbook filtered to exactly those QSOs. Logging a call with no number (MOOPV instead of M0OPV) asks you to check it first.
- **Member badges:** beside the name, New QSO shows if the station has a QRZ page, when they last uploaded to LoTW (ARRL's public user list, refreshed daily — green within 90 days, orange if older), if they're a Club Log member and take OQRS (with your Club Log token: Club Log's user list, downloaded once a day), and eQSL. Turn them off in Settings → Callsign lookup.
- **Radio follows the spot:** clicking a DX cluster, band map or POTA spot sets the mode (LSB below 10 MHz, USB above, CW-U, DATA-U for digital) and, when the spot says "UP 2", "DN 1" or "QSX 14.200", puts VFO B on your transmit frequency and turns split on in the radio (other spots turn split off). QSOs made in split are logged with the transmit frequency and FREQ_RX. Both can be turned off in Settings → Radio.
- **Callsign lookup:** HamQTH or QRZ.com fills the full name, QTH ("City, ST"), grid, state, country, DXCC and zones. Fix a typo in the call and those fields refill for the right station; anything you typed yourself is kept. Results are saved for offline use. **Settings → Callsign lookup → Fill in city and full name for past QSOs** updates older contacts.

### Uploads to QRZ Logbook, Club Log and LoTW

Click **Upload…** above the log to send QSOs to QRZ Logbook, Club Log and LoTW, or tick **Auto** to send each QSO as you log it. The **Sent** column shows Q C L for what's been uploaded. Uploads run through the [rig helper](helper/#uploading-to-qrz-logbook-club-log-and-lotw), which keeps your keys on your computer and uses TQSL to sign LoTW uploads.

### Optional rig helper program

The [rig helper](helper/) does the same jobs from a small Python program, and handles uploads. Use it when you want to **share the radio** with WSJT-X or Log4OM through Hamlib, when you use **Firefox or Safari**, or if a lookup service blocks lookups from web pages.

## Logbooks
**My log** is your everyday log. For a club station or a one-time event, start a **separate logbook** (the logbook menu under the NEM Logger name, or *Start a separate logbook* in the Contest and Field Day setup; on phones it is in the log type menu). Each logbook has its own station callsign, QSOs, dupes, score, Cabrillo and ADIF. QSOs in a separate logbook are never uploaded to your own QRZ, LoTW or Club Log, and in My log only QSOs under your own callsign are uploaded. When the event is over, **Add to My log…** copies all its QSOs, or only the ones you operated, into My log for your records (they keep the station callsign and are not uploaded). *Manage logbooks…* exports, renames, archives or deletes logbooks; deleting saves an ADIF backup first.

## Your data

Your log, settings and lookup login are stored in the browser on the device you use (IndexedDB). It is not synced between devices. **Export an ADIF backup after each session.**

## Install

Open the live app, then use your browser's **Install** button (desktop Chrome/Edge) or **Add to Home Screen** (phone).

**Desktop program** (everything built in, no helper to run): download it from the [latest release](https://github.com/Dkill-max/ham-logger/releases/latest).
- **Windows:** `NEM-Logger-Setup-….exe`
- **Ubuntu / Linux:** `NEM-Logger-…-amd64.deb` or the `.AppImage`
- **Mac** (Apple-chip and Intel, macOS 12 or newer): `NEM-Logger-…-mac.dmg`. Open it and drag **NEM Logger** into **Applications**. The Mac version is not registered with Apple, so the first time only:
  1. Open NEM Logger. macOS says it can't verify the app — click **Done** (or **OK**).
  2. Open **System Settings → Privacy & Security**, scroll down to **Security** and click **Open Anyway** next to NEM Logger.
  3. Click **Open Anyway** again and enter your Mac password. From then on it opens normally.

  Updates: NEM Logger tells you when a new version is out and opens the download page; drag the new version into Applications and choose **Replace** (your log and settings are kept, in `~/Library/Application Support/NEM Logger`). USB radios: Yaesu, Kenwood and the IC-7300 may need the Silicon Labs CP210x driver; in the port chooser the radio appears as `cu.SLAB_USBtoUART`, `cu.usbserial…` or `cu.usbmodem…`.

## Roadmap

- Phone ↔ desktop pairing: send phone QSOs to the desktop program for QRZ / LoTW / Club Log uploads, and DX cluster spots on the phone
- Automatic backups of your log
- Safer storage for passwords and keys (Windows Credential Manager, Mac Keychain, Ubuntu keyring)
- Satellite operations log
- A complete user manual

## Support

NEM Logger is a personal project by Nemury Valladares, W4NEM. It's free and always will be. If it helps you, you can support its development (optional): [paypal.me/W4NEM](https://paypal.me/W4NEM). No features depend on it.

## License

NEM Logger — Copyright (C) 2026 Nemury Valladares, W4NEM.

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version. It is distributed in the hope that it will be
useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
FOR A PARTICULAR PURPOSE. See the full text in [LICENSE](LICENSE).

Parts made by others (Electron, the map data, the AD1C country files, fonts) keep their own
licenses, all GPL-compatible: see [THIRD_PARTY.md](THIRD_PARTY.md) and the full notices in
[THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt).

**Source code:** the complete source of every release is the git tag with the same name (for
example `v1.8.2`); the installers are built from it by `.github/workflows/release.yml`. See
"Corresponding source" in THIRD_PARTY.md. A licensing review is in
[LICENSING_AUDIT.md](LICENSING_AUDIT.md).

73 de W4NEM
