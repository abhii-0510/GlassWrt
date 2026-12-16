# GlassWrt (`luci-theme-glasswrt`)

> A sleek, Apple iOS-inspired OLED Dark & Light frosted-glass theme and real-time analytics suite for **OpenWrt LuCI (`ucode`)**.

![OpenWrt](https://img.shields.io/badge/OpenWrt-23.05%20%7C%2024.10%20%7C%2025.x-00B5E2?style=flat-square&logo=openwrt&logoColor=white)
![LuCI](https://img.shields.io/badge/LuCI-ucode-0A84FF?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-30D158?style=flat-square)

---

## Quick One-Line Install

SSH into your OpenWrt router and run:

```sh
wget -qO- https://raw.githubusercontent.com/abhii-0510/GlassWrt/main/install.sh | sh
```

Then hard-refresh your router web UI (`Ctrl+Shift+R`).

To uninstall and restore the stock Bootstrap theme at any time:

```sh
wget -qO- https://raw.githubusercontent.com/abhii-0510/GlassWrt/main/uninstall.sh | sh
```

---

## Screenshots

### Dashboard & AdGuard Control
![GlassWrt Dashboard](docs/screenshots/dashboard.png)

### Live Traffic, Throughput & Per-Device Usage
![GlassWrt Graphs and Stats](docs/screenshots/graphs.png)

### Interactive Network Topology
![GlassWrt Network Topology](docs/screenshots/topology.png)

### Built-In Speed Test & Latency Probes
![GlassWrt Speed Test](docs/screenshots/speedtest.png)

### Centered Frosted Login Card
![GlassWrt Login](docs/screenshots/login.png)

---

## Features

- **Apple iOS OLED Dark, Light & Auto Modes**: Smooth GPU-composited card animations, frosted-glass sticky navigation, hover-to-open desktop dropdowns, responsive mobile drawer, floating bottom iOS pill Quick Navigation Dock, iOS green toggles, inline `?` help tooltips, and PWA manifest (`app.webmanifest`).
- **Live Header Throughput Pill**: Real-time universal WAN `↓ / ↑` speed badge right in the header bar across every LuCI page (reusing active page telemetry to minimize RPC load).
- **Dashboard (`admin/ios/overview`)**:
  - One-tap **Quick Actions**: `Restart Wi-Fi`, `Reconnect Uplink`, `Flush DNS`, and `Run Speed Test`.
  - **Quick-Access Suite Strip**: Direct shortcuts to Devices, Parental Rules, VPN & Tailscale, SQM QoS, Network Doctor, and USB/Snapshots.
  - **AdGuard Home Integration**: Protection toggle switch, response latency sparkline, 14-hour DNS request histogram, top clients, and top blocked domains.
  - **Backup Hotspots & Quick Failover**: Scan nearby Wi-Fi networks (`iwinfo` + `iw scan dump` fallback), save backup hotspot profiles, and switch uplink SSIDs with one tap.
- **Traffic, Graphs & Usage History (`admin/ios/graphs`)**: Live SVG line charts with interactive hover crosshair & floating glass tooltips, universal `WAN / LAN / Wi-Fi` selector, protocol breakdown, per-device data usage, and persistent **Billing-Cycle Usage History** (`↓ RX / ↑ TX`, IPv4/IPv6).
- **Topology, Devices & Parental Controls (`admin/ios/topology`)**:
  - **Network Map**: Automatic WAN → Router → Switch Ports → Radio Bands → Client topology distinguishing wireless bands (`2.4 GHz` / `5 GHz` + signal bars) vs wired links.
  - **Devices Manager**: Reserve Static DHCP IP, **Block / Pause Internet** instantly (`fw4` + priority `-5` nftables hook + `conntrack` flush), and **Wake on LAN (`etherwake`)**.
  - **Parental Schedules**: Per-device weekday (`Mon`–`Sun`) & bedtime internet block schedules.
  - **Mesh Wi-Fi (`802.11r / k / v`)**: One-tap fast roaming & multi-AP guide.
- **Guest Pass (`admin/ios/guestpass`)**: Apple Wallet-style Wi-Fi QR cards (`luci-lib-uqr`), client isolation, and guest access duration timers.
- **Speed Test (`admin/ios/speedtest`)**: Dual-stack IPv4/IPv6 Cloudflare latency/jitter and throughput testing with history chart comparison.
- **VPN, QoS & Networking Hub (`admin/ios/untangled`)**:
  - **VPN**: Tailscale status & peers, WireGuard server/peers + **Add VPN Device (`.conf` & QR generator)**, and OpenVPN controls.
  - **QoS (`CAKE / SQM`)**: Download/upload Mbps bufferbloat limiter (`sqm-scripts`).
  - **DDNS & UPnP**: Dynamic DNS hostnames manager & UPnP (`miniupnpd` Secure Mode + active leases).
  - **Dual WAN & IPv6**: Route metric failover (`wan` vs `wwan` / `mwan3`) and WAN6 / DHCPv6 / custom DNS settings.
  - **Protection, DMZ & Guided Port Forwarding**: AdGuard Safe Browsing / Safe Search / Parental Control switches, DMZ host exposure, and 1-click Game/Camera/Web/RDP presets.
- **Doctor, Storage & System (`admin/ios/doctor`)**:
  - **Network Doctor**: Read-only router health check (WAN RTT, RAM %, AdGuard, Wi-Fi APs, Overlay Flash %, and syslog errors).
  - **USB Storage & Media**: Attached drives, **Samba (`SMB`)** file sharing, and **MiniDLNA** toggles.
  - **Admin & Config Snapshots**: Hostname, Timezone, Sunday auto-reboot, safe reboot dialog, and `/etc/glasswrt_snapshots/*.tar.gz` save/restore/delete.
  - **Severity-Filtered System Log** & **On-Device Software / Firmware Manager (`apk` / `opkg`)**.

---

## Requirements & Optional Integrations

- **Required**: OpenWrt 23.05+ / 24.10+ / 25.x with `ucode`-based LuCI.
- **Optional (auto-detected if present)**:
  - **AdGuard Home** web UI on port `3000` (auto-detected via `network.lan.ipaddr` / `127.0.0.1`).
  - **`nlbwmon`** (`apk add nlbwmon` or `opkg install nlbwmon`) for protocol & per-device traffic totals.
  - **`luci-lib-uqr`** (`apk add luci-lib-uqr` or `opkg install luci-lib-uqr`) for QR codes on Guest Pass.

---

## Manual / Git Clone Install

```sh
git clone https://github.com/abhii-0510/GlassWrt.git
cd GlassWrt
sh install.sh
```

Or deploy from your PC over SSH:

```sh
tar -cf - -C GlassWrt . | ssh root@192.168.1.1 "mkdir -p /tmp/glasswrt && tar -xf - -C /tmp/glasswrt && sh /tmp/glasswrt/install.sh && rm -rf /tmp/glasswrt"
```

---

## Customization

- **Router Hardware Image**: Replace `static/images/router-jio.png` with your own transparent PNG (or overwrite `/www/luci-static/ios/images/router-jio.png` on the router).
- **Theme Mode**: Use the `Dark | Light | Auto` pill switch in the footer to switch instantly.

---

## License

Released under the [MIT License](LICENSE).
