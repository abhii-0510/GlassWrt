# GlassWrt (`luci-theme-glasswrt`)

A modern Apple iOS OLED Dark & Light frosted-glass theme paired with a lightweight live dashboard suite for **OpenWrt LuCI (`ucode`-based LuCI)**.

## Features
- **iOS OLED Dark & Light UI**: Frosted-glass cards, iOS pill switches, segmented controls, hover-to-open desktop nav, mobile slide-out sheet, centered frosted login card, and PWA standalone support (`app.webmanifest`).
- **Dashboard (`admin/ios/overview`)**: Live CPU, RAM, temperature, conntrack, universal WAN throughput & total data counter, quick actions (`Restart Wi-Fi`, `Reconnect Uplink`, `Flush DNS`), optional AdGuard Home stats/toggle, and **Backup Hotspots & Quick Failover** with nearby Wi-Fi scanning.
- **Traffic & Graphs (`admin/ios/graphs`)**: Live SVG line/sparkline charts with interactive hover crosshair & floating tooltips, universal WAN/LAN/WWAN selector, traffic by protocol, and per-device data usage (via `nlbwmon` if installed).
- **Network Topology (`admin/ios/topology`)**: Visual WAN → Router → Radio → Client map distinguishing wired vs Wi-Fi bands and signal strength.
- **Guest Pass (`admin/ios/guestpass`)**: One-tap Wi-Fi QR cards (`luci-lib-uqr`) and guest Wi-Fi setup.
- **Speed Test (`admin/ios/speedtest`)**: Latency/jitter probing, download/upload throughput tests, and local history comparison.

## Requirements
- OpenWrt 23.05+ / 24.10+ / 25.x with `ucode`-based LuCI
- Optional integrations:
  - **AdGuard Home** on port `3000` (auto-detected on LAN IP / `127.0.0.1`)
  - **`nlbwmon`** for per-device and protocol traffic breakdowns
  - **`luci-lib-uqr`** for Wi-Fi QR code rendering

## Installation
Clone or copy GlassWrt to your OpenWrt router and run `install.sh`:

```sh
git clone <YOUR_REPO_URL> luci-theme-glasswrt
cd luci-theme-glasswrt
sh install.sh
```

Or copy from a computer via `tar` + `ssh`:

```sh
tar -cf - -C luci-theme-glasswrt . | ssh root@192.168.1.1 "mkdir -p /tmp/glasswrt && tar -xf - -C /tmp/glasswrt && sh /tmp/glasswrt/install.sh && rm -rf /tmp/glasswrt"
```

After installation, hard-refresh your browser (`Ctrl+Shift+R`).

## Uninstall
```sh
sh uninstall.sh
```

## Customization
- Replace `static/images/router-jio.png` with your own transparent PNG if you use different router hardware.
- Switch between **Dark**, **Light**, and **Auto** themes using the pill toggle in the footer.
