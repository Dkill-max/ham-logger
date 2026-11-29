First desktop release of W4NEM Logger, for Ubuntu Linux (22.04 and newer, 64-bit).

**Install:** download the `.deb` below, then run `sudo apt install ./W4NEM-Logger-1.0.0-amd64.deb`. For rig control over USB, also run `sudo usermod -aG dialout $USER`, then log out and back in. Or run the `.AppImage` directly (Ubuntu 24.04 may need `sudo apt install libfuse2t64`).

**What's in it:** general, POTA and Field Day logging; rig control over USB (Icom, Yaesu, Kenwood/TX-500) or Hamlib/flrig; WSJT-X/JTDX auto-logging; HamQTH/QRZ lookup; uploads to QRZ Logbook, Club Log and LoTW; offline contact map with WAS/DXCC/grid stats; ADIF import/export. No helper program to run, everything is built in.

Moving from the web version? Export ADIF there and import it here.
