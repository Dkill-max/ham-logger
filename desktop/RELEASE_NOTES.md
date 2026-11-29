NEM Logger 1.1.0 — now for **Windows** as well as **Ubuntu Linux**. Nothing else to install: no Python, no helper program.

### Windows 10 / 11 (64-bit)
- **NEM-Logger-Setup-1.1.0.exe**: the installer. It adds Start menu and desktop shortcuts.
- **NEM-Logger-1.1.0-portable.exe**: runs without installing (good on a USB stick).
- Windows may show "Windows protected your PC" because the program isn't code-signed yet. Click **More info → Run anyway**.

### Ubuntu 22.04 and newer (64-bit)
- **NEM-Logger-1.1.0-amd64.deb**: install with `sudo apt install ./NEM-Logger-1.1.0-amd64.deb`, then run `sudo usermod -aG dialout $USER` for USB rig control and log out and back in.
- **NEM-Logger-1.1.0-x86_64.AppImage**: runs without installing (Ubuntu 24.04 may need `sudo apt install libfuse2t64`).

### What's in it
General, POTA and Field Day logging; rig control over USB (Icom, Yaesu, Kenwood/TX-500) or through Hamlib rigctld / flrig; WSJT-X/JTDX auto-logging; HamQTH/QRZ lookup; uploads to QRZ Logbook, Club Log and LoTW; an offline contact map with WAS, DXCC and grid stats; ADIF import and export.

### New in 1.1.0
- Windows version.
- The built-in engine no longer needs Python on any system.

Moving from the web version? Export ADIF there and import it here.
