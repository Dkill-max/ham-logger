# W4NEM Logger

An offline ham radio logger that runs in any modern browser — Linux, Windows, phone or tablet. Install it once and it works in the field with no internet.

**Live app:** https://dkill-max.github.io/ham-logger/

## Modes

- **General log** — everyday shack logging, all bands and modes.
- **POTA** — activator logging with your park reference, P2P (their park), a 10-QSO activation meter, and one-click export named the way POTA expects (`CALL@PARK-YYYYMMDD.adi`).
- **Field Day** — class/section exchange, dupe checking by band and mode group, QSO points and sections worked.

## Features

- Fast keyboard entry: type the call, press **Enter** to log, **Esc** to clear
- Band fills in from the frequency; RST defaults follow the mode
- Live UTC clock; leave date/time empty to log the current UTC time
- Dupe warnings and callsign history (fills name/QTH/grid from your last QSO)
- Search, edit, delete with undo
- ADIF 3.1.4 import and export (Log4OM 2, LoTW, QRZ, POTA), plus CSV export
- Station settings: callsign, operator, grid, power, Field Day class and section
- **Rig control:** frequency, band and mode follow your radio, and typing a frequency tunes it (needs the [rig helper](helper/))
- **WSJT-X / JTDX auto-logging:** FT8/FT4 contacts land in the log automatically, tagged with your park in POTA mode (same helper)
- **Callsign lookup:** QRZ.com or HamQTH fills name, QTH, grid, state, country, DXCC and zones; lookups are saved for offline use (same helper)

## Your data

Your log is stored in the browser on the device you use (IndexedDB). It is not synced between devices. **Export an ADIF backup after each session.**

## Install

Open the live app, then use your browser's **Install** button (desktop Chrome/Edge) or **Add to Home Screen** (phone).

## Roadmap

- Contact map

73 de W4NEM
