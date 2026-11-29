# NEM Logger — desktop program

The logger as a normal program for **Windows** and **Ubuntu Linux** (Mac later). Everything is built in: no Python, no helper to start, no config file to edit.

- Rig control over the radio's USB cable (Icom CI-V, Yaesu, Kenwood/TX-500), or through Hamlib rigctld / flrig when you want WSJT-X to share the radio
- WSJT-X / JTDX contacts arrive instantly over the network (UDP 2237)
- Callsign lookup (HamQTH or QRZ)
- Uploads to QRZ Logbook, Club Log and LoTW (through TQSL)
- Contact map, POTA and Field Day modes, ADIF import/export

Download from the [Releases page](https://github.com/Dkill-max/ham-logger/releases).

## Install on Windows 10 / 11

Run **NEM-Logger-Setup-<version>.exe**. It's not code-signed yet, so Windows may say "Windows protected your PC": click **More info → Run anyway**. The **portable .exe** runs without installing.

For USB rig control, install your radio's USB driver (Icom, Yaesu, or the Silicon Labs CP210x driver). The radio then shows up under **Ports (COM & LPT)** in Device Manager. For LoTW, install TQSL from lotw.arrl.org; NEM Logger finds it in Program Files automatically.

## Install on Ubuntu

```bash
sudo apt install ./NEM-Logger-1.1.0-amd64.deb
sudo usermod -aG dialout $USER     # lets the program use the radio's USB port (log out and back in once)
```

Open **NEM Logger** from the app menu. To remove it: `sudo apt remove nem-logger`.

**AppImage instead** (no install): `chmod +x NEM-Logger-*.AppImage && ./NEM-Logger-*.AppImage`. On Ubuntu 24.04 you may first need `sudo apt install libfuse2t64`.

## First run

1. **Moving your log from the web version:** in the web logger click **Export ADIF**, then **Import ADIF** in the program. The two keep separate logs.
2. Open **Station settings**. Set your call and grid, choose how to connect the radio, and fill in lookup and **Logbook uploads**. Click **Save settings**. Everything stays in `config.ini` in the settings folder (readable only by you). **File → Open settings folder** opens it.
3. For LoTW, install TQSL (Windows: lotw.arrl.org; Ubuntu: `sudo apt install trustedqsl`), load your certificate and create a Station Location. Type its exact name in Station settings.

## Where things are kept

The settings folder is `%APPDATA%\NEM Logger` on Windows and `~/.config/NEM Logger` on Ubuntu. **File → Open settings folder** opens it.

| What | Where |
|---|---|
| Your log and app settings | the program's own storage in the settings folder |
| Lookup and upload logins | `config.ini` in the settings folder |
| Engine log (for troubleshooting) | `engine.log` in the settings folder |

Back up with **Export ADIF** now and then.

## Building it yourself

```bash
cd desktop
npm ci
npm run dist        # Ubuntu: dist/*.deb and dist/*.AppImage
npm run dist:win    # Windows installer, portable .exe and zip (run on Windows)
npm start           # or run it without packaging
```

Releases are built automatically by GitHub Actions when a version tag (e.g. `v1.0.0`) is pushed. See `.github/workflows/release.yml`.
