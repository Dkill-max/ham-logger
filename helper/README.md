# Rig control helper

`rig_helper.py` connects your radio to the W4NEM Logger. With it running:

- the logger's frequency, band and mode follow the radio (about once a second)
- typing a new frequency in the logger and leaving the box tunes the radio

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

## Sharing the radio with Log4OM 2 or WSJT-X

Only one program can open the radio's COM port. Let **rigctld** (or flrig) own the port and point everything else at it:

- **WSJT-X:** Radio = *Hamlib NET rigctl*, Network server = `127.0.0.1:4532`
- **Log4OM 2:** CAT interface = *Hamlib*, rig = *NET rigctl*, address `127.0.0.1:4532`

## Options

| Option | Default | Meaning |
|---|---|---|
| `--backend` | `rigctld` | `rigctld`, `flrig` or `demo` |
| `--rig-host` | `127.0.0.1` | computer running rigctld/flrig (can be a shack PC on your network) |
| `--rig-port` | 4532 / 12345 | rigctld or flrig port |
| `--port` | `8073` | port the logger connects to; change the **Rig helper address** in Station settings to match |
| `--interval` | `0.5` | seconds between radio polls |
| `--allow-origin` | | extra web address allowed to use the helper, e.g. `http://localhost:8000` when testing a local copy |

## Troubleshooting

- **"Rig helper not running"** in the logger: the helper isn't started, the port differs from the Station settings address, or the browser's local-network permission was refused. In Chrome, click the icon left of the address bar, then **Site settings**, and allow local network access.
- **"Rig not responding"**: the helper is running but can't reach rigctld or flrig. Check that rigctld is running and `rigctl -m 2 f` works.
- **Safari** blocks pages from reaching local programs. Use Chrome, Edge or Firefox for rig control.
