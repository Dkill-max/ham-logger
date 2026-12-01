# Rig control helper

`rig_helper.py` connects your radio and WSJT-X to the NEM Logger. With it running:

- the logger's frequency, band and mode follow the radio (about once a second)
- typing a new frequency in the logger and leaving the box tunes the radio
- every contact you log in **WSJT-X** or **JTDX** shows up in the logger automatically
- typing a callsign looks it up on **QRZ.com** or **HamQTH** and fills in name, QTH and grid
- contacts upload to **QRZ Logbook**, **Club Log** and **LoTW**, by hand or automatically as you log

All logins and keys live in one file, `config.ini`, next to the helper. Copy `config.example.ini` to `config.ini` and fill in only what you use. The file never leaves your computer, and `.gitignore` keeps it out of GitHub.

The helper only answers pages from `https://dkill-max.github.io`, so other websites can't read or tune your radio.

```
Radio ──USB/CAT──> rigctld (Hamlib) or flrig ──> rig_helper.py ──> logger in your browser
```

It needs Python 3 only (no `pip install`) plus **Hamlib** or **flrig** to talk to the radio.

## Try it without a radio

```bash
python3 rig_helper.py --backend demo
```

In the logger, open **Station settings** and set **Rig control** to **On**. The header shows a green dot with the frequency and mode. If Chrome asks to allow the site to reach devices on your local network, choose **Allow**.

## Ubuntu / Linux

1. Install Hamlib and give yourself access to the USB serial ports (log out and back in afterwards):

   ```bash
   sudo apt install libhamlib-utils      # Arch/EndeavourOS: sudo pacman -S hamlib
   sudo usermod -aG dialout $USER        # Arch/EndeavourOS: uucp group instead of dialout
   ```

2. Find your radio's Hamlib model number:

   ```bash
   rigctl -l | grep -iE "7300|9700|101D|FT-891|TX-500"
   ```

3. Plug in the radio, find its port (`ls /dev/ttyUSB*`), and start rigctld. Use the model number from step 2 and the same CAT/CI-V baud rate that is set in the radio's menu:

   ```bash
   rigctld -m MODEL -r /dev/ttyUSB0 -s 115200
   ```

   Check it with `rigctl -m 2 f`. It should print the frequency in Hz.

4. In a second terminal, start the helper:

   ```bash
   python3 rig_helper.py
   ```

## Windows

1. Download the latest Hamlib for Windows from https://github.com/Hamlib/Hamlib/releases (the `w64` zip) and unzip it, for example to `C:\hamlib`.
2. Find the radio's COM port in Device Manager and its model number with `C:\hamlib\bin\rigctl.exe -l`.
3. Start rigctld, then the helper (from the folder holding `rig_helper.py`):

   ```bat
   start "" C:\hamlib\bin\rigctld.exe -m MODEL -r COM5 -s 115200
   python rig_helper.py
   ```

## Already using flrig?

Start flrig as usual and run:

```bash
python3 rig_helper.py --backend flrig
```

## WSJT-X / JTDX auto-logging

The helper listens for logged contacts on UDP port 2237, the WSJT-X default. No extra setup is needed if nothing else uses that port:

1. In WSJT-X, open **File → Settings → Reporting**. Under **UDP Server**, set the address to `127.0.0.1` and the port to `2237`.
2. Start the helper and turn on **Rig helper** in the logger's Station settings. The header shows **WSJT-X linked**.
3. When you click **OK** in WSJT-X's *Log QSO* window, the contact appears in the logger a second later.

Contacts take on the logger's current mode. In **POTA** mode they get your park reference and count toward the activation. In **Field Day** mode they go into the Field Day log. Duplicates are skipped, so you can safely reload the page. The helper holds the last 500 contacts, so anything logged while the browser was closed arrives the next time the logger connects.

**Already sending WSJT-X to Log4OM 2, GridTracker or JTAlert on port 2237?** Only one program can listen on a normal UDP port, so pick one of these:

- **Secondary server (simplest):** in WSJT-X **Settings → Reporting**, check **Enable logged contact ADIF broadcast** (Secondary UDP Server), set the server to `127.0.0.1` and the port to `2333`, then start the helper with `--wsjtx-port 2333`.
- **Multicast:** set the WSJT-X UDP Server to `224.0.0.1`, port `2237`, and start the helper with `--wsjtx-multicast 224.0.0.1`. Every app that supports multicast can then listen at the same time.

**WSJT-X only, no rig control:** if WSJT-X talks to the radio itself, start the helper with `--backend none`.

## Callsign lookup (QRZ or HamQTH)

The logger can also look up calls by itself (Station settings → Callsign lookup). Use the helper for lookups if a service blocks lookups from web pages.

In `config.ini`, under `[lookup]`, set `service` to `hamqth` (free) or `qrz` (needs a QRZ XML subscription for full data), plus your username and password. Restart the helper. It prints `Callsign lookup: HAMQTH`, and the logger header shows it too.

## Uploading to QRZ Logbook, Club Log and LoTW

Fill in the sections you want in `config.ini` and restart the helper. It prints which logbooks are ready, for example `Log uploads: QRZ Logbook, Club Log, LoTW`. Then, in the logger, click **Upload…** above the log:

- **Upload N** sends every QSO that hasn't gone to that logbook yet.
- **Auto** sends each new QSO as soon as you log it, including WSJT-X contacts. If you're offline, failed QSOs stay in the list so you can send them later.
- The **Sent** column in the log shows **Q C L** lit up for each QSO once it's in QRZ, Club Log and LoTW. ADIF exports carry the same status (`QRZCOM_QSO_UPLOAD_STATUS`, `CLUBLOG_QSO_UPLOAD_STATUS`, `LOTW_QSL_SENT`) so other programs know too.
- Editing a QSO marks it unsent, so the corrected version goes up again. QRZ replaces its old copy.

### QRZ Logbook — `[qrz]`

Needs a QRZ **XML Logbook Data subscription or higher** (QRZ's rule for API access). On qrz.com open **Logbook → Settings**, find the **API Key** for your W4NEM logbook, and paste it as `api_key`.

### Club Log — `[clublog]`

- `token`: the easy way. At clublog.org open **Settings → API**, type a label (NEM Logger), leave **Test mode** unticked and click **Create token**. Club Log shows it once, so copy it right away.
- `callsign`: the log to upload into (W4NEM). It must belong to the Club Log account that made the token.

Older method, only if you don't use a token: `email` (your Club Log login email), `app_password` (Club Log → Settings → App Passwords, not your normal password) and `api_key` (from the Club Log helpdesk). With a token the logger also shows a Club Log member / OQRS badge beside the station's name — the helper downloads Club Log's user list once a day (the LoTW badge needs nothing — the helper downloads ARRL's public LoTW user list once a day).

### LoTW — `[lotw]`

LoTW only accepts QSOs signed with your callsign certificate, so the helper uses ARRL's **TQSL** program to sign and upload.

1. Install TQSL from https://lotw.arrl.org (Ubuntu: `sudo apt install trustedqsl`) and load your callsign certificate.
2. In TQSL, create a **Station Location**, e.g. `Home EL96`. Make a separate one for each park you activate if you want the park's grid and county in LoTW.
3. Set `station_location` to that exact name. Leave `tqsl` empty unless TQSL is installed somewhere unusual. Set `certificate_password` only if your certificate has one.

TQSL skips QSOs it has already uploaded, so pressing Upload twice is harmless.

## Sharing the radio with Log4OM 2 or WSJT-X

Only one program can open the radio's COM port. Let **rigctld** (or flrig) own the port and point everything else at it:

- **WSJT-X:** Radio = *Hamlib NET rigctl*, Network server = `127.0.0.1:4532`
- **Log4OM 2:** CAT interface = *Hamlib*, rig = *NET rigctl*, address `127.0.0.1:4532`

## Options

| Option | Default | Meaning |
|---|---|---|
| `--backend` | `rigctld` | `rigctld`, `flrig`, `demo`, or `none` for WSJT-X logging only |
| `--rig-host` | `127.0.0.1` | computer running rigctld/flrig (can be a shack PC on your network) |
| `--rig-port` | 4532 / 12345 | rigctld or flrig port |
| `--port` | `8073` | port the logger connects to; change the **Rig helper address** in Station settings to match |
| `--interval` | `0.5` | seconds between radio polls |
| `--wsjtx-port` | `2237` | UDP port WSJT-X/JTDX sends logged contacts to |
| `--wsjtx-multicast` | | multicast group to join, e.g. `224.0.0.1` |
| `--no-wsjtx` | | don't listen for WSJT-X |
| `--config` | `config.ini` next to the script | settings file with lookup and upload logins |
| `--allow-origin` | | extra web address allowed to use the helper, e.g. `http://localhost:8000` when testing a local copy |

## Troubleshooting

- **"Rig helper not running"** in the logger: the helper isn't started, the port differs from the Station settings address, or the browser's local-network permission was refused. In Chrome, click the icon left of the address bar, then **Site settings**, and allow local network access.
- **"Rig not responding"**: the helper is running but can't reach rigctld or flrig. Check that rigctld is running and `rigctl -m 2 f` works.
- **"WSJT-X listener not started"** in the helper window: another program already uses that UDP port. Use the secondary server or multicast setup above.
- **Lookup shows "login failed"**: check the username and password in `config.ini`, then restart the helper. For QRZ, a free account returns very little data.
- **Upload shows an error**: the message comes straight from the logbook. "invalid api key" means check `config.ini`. For LoTW, a TQSL error usually means the Station Location name doesn't match exactly, or the certificate isn't loaded.
- **Safari** blocks pages from reaching local programs. Use Chrome, Edge or Firefox for rig control.
