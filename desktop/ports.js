// NEM Logger - Copyright (C) 2026 Nemury Valladares, W4NEM
// Free software under the GNU GPL v3 or later; see LICENSE. No warranty.
// Serial port list for the radio port chooser: real USB ports first with the chip maker's name,
// the computer's built-in ttyS/COM ports last, and a hint which of a radio's 2 ports is CAT.
// USB chip makers, by vendor ID (Electron may give the ID as decimal or hex text)
const USB_MAKERS = { 0x10c4: 'Silicon Labs', 0x0403: 'FTDI', 0x067b: 'Prolific', 0x1a86: 'WCH CH340/CH9102', 0x0c26: 'Icom', 0x04d8: 'Microchip', 0x2341: 'Arduino', 0x0d8c: 'C-Media (audio)', 0x16c0: 'Teensy/V-USB', 0x0483: 'STMicro', 0x303a: 'Espressif' };
function usbMaker(v) {
  if (v == null || v === '') return null;
  const t = String(v), cands = /^[0-9]+$/.test(t) ? [parseInt(t, 10), parseInt(t, 16)] : [parseInt(t, 16)];
  for (const n of cands) if (USB_MAKERS[n]) return USB_MAKERS[n];
  return 'USB';
}
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
// A Mac lists every serial device twice: /dev/tty.X (waits for a modem signal) and /dev/cu.X (the one to use).
// Keep only cu.X when both exist, and fold away the Mac's own ports that are never a radio.
const macName = (n) => String(n || '').replace(/^\/dev\//, '');
const MAC_SYSTEM = /^(tty|cu)\.(Bluetooth-Incoming-Port|debug-console|wlan-debug|MALS|SOC|BLTH|.*AirPods.*)$/i;
function macTidy(ports) {
  const names = new Set(ports.map((p) => macName(p.portName)));
  return ports.filter((p) => { const n = macName(p.portName); return !(n.startsWith('tty.') && names.has('cu.' + n.slice(4))); });
}
function describePorts(ports, last = {}) {
  ports = macTidy(ports);
  const list = ports.map((p) => {
    const usb = !MAC_SYSTEM.test(macName(p.portName)) && (!!(p.vendorId || p.productId) || /ttyUSB|ttyACM|usbserial|usbmodem|SLAB_USBtoUART|wchusbserial/i.test(p.portName || ''));
    const maker = usb ? usbMaker(p.vendorId) || 'USB' : null;
    const dn = p.displayName || '';
    return { id: p.portId, port: macName(p.portName) || p.portId, name: dn && dn !== p.portName ? dn : (maker ? `${maker} USB serial` : 'Built-in serial port'),
      maker, usb, serial: p.serialNumber || '', key: `${p.vendorId || ''}:${p.productId || ''}:${p.serialNumber || ''}`,
      last: !!(last.port && last.port === p.portName && (last.key || '') === `${p.vendorId || ''}:${p.productId || ''}:${p.serialNumber || ''}`) };
  });
  // radios with two USB ports (Yaesu Enhanced/Standard, Icom CI-V + second port): the first is usually CAT
  const groups = {};
  for (const x of list) if (x.usb && (x.serial || x.key !== '::')) (groups[x.key] ||= []).push(x);
  for (const g of Object.values(groups)) {
    if (g.length < 2) continue;
    g.sort((a, b) => natural(a.port, b.port));
    g.forEach((x, i) => { x.pair = i + 1; });
  }
  for (const x of list) {
    if (/enhanced/i.test(x.name)) x.hint = 'CAT port';
    else if (/standard/i.test(x.name)) x.hint = 'second port — usually PTT/CW, not CAT';
    else if (x.pair === 1) x.hint = 'first of 2 ports from this device — usually the CAT port';
    else if (x.pair) x.hint = `port ${x.pair} of this device — usually not CAT`;
  }
  list.sort((a, b) => (b.last - a.last) || (b.usb - a.usb) || natural(a.port, b.port));
  return list;
}
module.exports = { describePorts, usbMaker };
