# W4NEM Logger — desktop program

The logger as a normal program for **Ubuntu Linux**. Windows comes next, Mac later. Everything is built in: no helper to start, no config file to edit.

- Rig control over the radio's USB cable (Icom CI-V, Yaesu, Kenwood/TX-500), or through Hamlib rigctld / flrig when you want WSJT-X to share the radio
- WSJT-X / JTDX contacts arrive instantly over the network (UDP 2237)
- Callsign lookup (HamQTH or QRZ)
- Uploads to QRZ Logbook, Club Log and LoTW (through TQSL)
- Contact map, POTA and Field Day modes, ADIF import/export

## Install on Ubuntu

Download `W4NEM-Logger-<version>-amd64.deb` from the [Releases page](https://github.com/Dkill-max/ham-logger/releases), then:

```bash
sudo apt install ./W4NEM-Logger-1.0.0-amd64.deb
sudo usermod -aG dialout $USER     # lets the program use the radio's USB port (log out and back in once)
```

Open **W4NEM Logger** from the app menu. To remove it: `sudo apt remove w4nem-logger`.

**AppImage instead** (no install, runs from any folder): `chmod +x W4NEM-Logger-*.AppImage && ./W4NEM-Logger-*.AppImage`. On Ubuntu 24.04 you may first need `sudo apt install libfuse2t64`.

## First run

1. **Moving your log from the web version:** in the web logger click **Export ADIF**, then **Import ADIF** in the program. The two keep separate logs.
2. Open **Station settings**. Set your call and grid, choose how to connect the radio, and fill in lookup and **Logbook uploads**. Click **Save settings**. Everything stays in `~/.config/W4NEM Logger/config.ini` (readable only by you). **File → Open settings folder** opens it.
3. For LoTW, install TQSL (`sudo apt install trustedqsl`), load your certificate and create a Station Location. Type its exact name in Station settings.

## Where things are kept

| What | Where |
|---|---|
| Your log and app settings | the program's own storage under `~/.config/W4NEM Logger/` |
| Lookup and upload logins | `~/.config/W4NEM Logger/config.ini` |
| Engine log (for troubleshooting) | `~/.config/W4NEM Logger/engine.log` |

Back up with **Export ADIF** now and then.

## Building it yourself

```bash
cd desktop
npm ci
npm run dist        # makes dist/*.deb and dist/*.AppImage
npm start           # or run it without packaging
```

Releases are built automatically by GitHub Actions when a version tag (e.g. `v1.0.0`) is pushed. See `.github/workflows/release.yml`.
