# Rig control helper

`rig_helper.py` connects your radio and WSJT-X to the W4NEM Logger. With it running:

- the logger's frequency, band and mode follow the radio (about once a second)
- typing a new frequency in the logger and leaving the box tunes the radio
- every contact you log in **WSJT-X** or **JTDX** shows up in the logger automatically
- typing a callsign looks it up on **QRZ.com** or **HamQTH** and fills in name, QTH and grid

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

1. In the `helper` folder, copy `lookup.example.ini` to `lookup.ini`.
2. Edit `lookup.ini` and set `service` to `qrz` or `hamqth`, plus your username and password:
   - **QRZ.com:** most fields need a QRZ **XML Logbook Data** subscription. A free account only gets limited data.
   - **HamQTH:** free. Register at hamqth.com and use that login.
3. Restart the helper. It prints `Callsign lookup: QRZ` (or `HAMQTH`), and the logger header shows it too.

When you type a callsign and pause, the logger shows the operator's name, location, grid and zones in the **Call history** card. It fills **Name**, **QTH** and **Grid** if they're empty, and saves state, county, country, DXCC and CQ/ITU zones with the QSO. Those fields go out in your ADIF exports, which helps LoTW and award tracking.

- **Your password stays on this computer** in `lookup.ini`. The browser never sees it, and `.gitignore` keeps the file out of GitHub.
- **Lookups are saved in the logger** (up to 5,000 calls), so calls you've looked up before still fill in offline or on a device without the helper.
- **Portable calls:** for `VE3/W4NEM` or `W4NEM/KH6` the logger fills the name but leaves the location blank, since the station isn't at its home QTH. `/P`, `/M` and `/QRP` keep the home location.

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
| `--lookup-config` | `lookup.ini` next to the script | file with the QRZ/HamQTH login |
| `--allow-origin` | | extra web address allowed to use the helper, e.g. `http://localhost:8000` when testing a local copy |

## Troubleshooting

- **"Rig helper not running"** in the logger: the helper isn't started, the port differs from the Station settings address, or the browser's local-network permission was refused. In Chrome, click the icon left of the address bar, then **Site settings**, and allow local network access.
- **"Rig not responding"**: the helper is running but can't reach rigctld or flrig. Check that rigctld is running and `rigctl -m 2 f` works.
- **"WSJT-X listener not started"** in the helper window: another program already uses that UDP port. Use the secondary server or multicast setup above.
- **Lookup shows "login failed"**: check the username and password in `lookup.ini`, then restart the helper. For QRZ, a free account returns very little data.
- **Safari** blocks pages from reaching local programs. Use Chrome, Edge or Firefox for rig control.
