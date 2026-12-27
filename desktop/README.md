# NEM Logger — desktop program

The logger as a normal program for **Windows**, **Ubuntu Linux** and **Mac**. Everything is built in: no Python, no helper to start, no config file to edit.

- Rig control over the radio's USB cable (Icom CI-V, Yaesu, Kenwood/TX-500), or through Hamlib rigctld / flrig when you want WSJT-X to share the radio
- WSJT-X / JTDX contacts arrive instantly over the network (UDP 2237)
- Callsign lookup (HamQTH or QRZ)
- Uploads to QRZ Logbook, Club Log and LoTW (through TQSL)
- Contact map, POTA, Field Day and Contest modes, ADIF import/export

Download from the [Releases page](https://github.com/Dkill-max/ham-logger/releases).

## Install on Windows 10 / 11

Run **NEM-Logger-Setup-<version>.exe**. It's not code-signed yet, so Windows may say "Windows protected your PC": click **More info → Run anyway**. The **portable .exe** runs without installing.

For USB rig control, install your radio's USB driver (Icom, Yaesu, or the Silicon Labs CP210x driver). The radio then shows up under **Ports (COM & LPT)** in Device Manager. For LoTW, install TQSL from lotw.arrl.org; NEM Logger finds it in Program Files automatically.

## Install on a Mac (Apple-chip or Intel, macOS 12 or newer)

Open **NEM-Logger-<version>-mac.dmg** and drag **NEM Logger** into **Applications**. It isn't registered with Apple yet, so the first time only: open it, click **Done** when macOS says it can't verify the app, then go to **System Settings → Privacy & Security**, scroll to **Security**, click **Open Anyway** and confirm with your password. After that it opens normally.

For USB rig control, Yaesu, Kenwood and the IC-7300 may need the Silicon Labs CP210x driver; the radio then shows up in the port chooser as `cu.SLAB_USBtoUART`, `cu.usbserial…` or `cu.usbmodem…`. For LoTW, install TQSL from lotw.arrl.org; NEM Logger finds it in Applications automatically. Updates: NEM Logger tells you when a new version is out and opens the download page — drag the new version into Applications and choose **Replace**.

## Install on Ubuntu

```bash
sudo apt install ./NEM-Logger-<version>-amd64.deb
sudo usermod -aG dialout $USER     # lets the program use the radio's USB port (log out and back in once)
```

Open **NEM Logger** from the app menu. To remove it: `sudo apt remove nem-logger`.

**AppImage instead** (no install): `chmod +x NEM-Logger-*.AppImage && ./NEM-Logger-*.AppImage`. On Ubuntu 24.04 you may first need `sudo apt install libfuse2t64`.

## Updates

NEM Logger checks for a new release when it starts and every few hours, or on demand with **Help → Check for updates…**. When there is one, it shows what's new with **Download and install**, **Later** or **Skip this version**. The Windows installer, AppImage and .deb copies update themselves; the .deb asks for your password. Portable and zip copies open the download page instead. Your log and settings are kept.

## Field Day or a contest with several computers

The same steps work in the Contest tab: every computer picks the same contest and session first.


1. On the main computer, open **Field Day → Share the log with other computers** and choose **This is the main computer (host)**. It shows its address and an event key.
2. On every other computer, choose **Join the main computer** and type that address and key. Give each station a name, like "20m CW" or "GOTA".
3. Every contact now shows up on every computer within a couple of seconds. Dupes are checked site-wide, and the score counts the whole site.

All computers need to be on the same network: the site Wi-Fi, a travel router or network cables. No internet is needed. If Windows asks, allow NEM Logger on **private networks**. If a computer drops off, it keeps logging and catches up when it reconnects. You can also merge logs at the end with **Merge another station's log**.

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

### Making a release

1. On GitHub: **Releases → Draft a new release**, create a new tag such as `v1.2.0` (always higher than the last one), and title it `NEM Logger 1.2.0`.
2. Write what's new in the description. Everyone sees that text in the update prompt.
3. Click **Publish release**. GitHub Actions builds Windows and Ubuntu, takes the version number from the tag, and attaches the installers plus the update files (`latest.yml`, `latest-linux.yml`) about 10 minutes later. Running copies offer the update after that.

See `.github/workflows/release.yml`.
