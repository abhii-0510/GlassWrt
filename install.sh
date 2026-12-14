#!/bin/sh
set -e

REPO_TAR_URL="${GLASSWRT_TAR_URL:-https://codeload.github.com/abhii-0510/GlassWrt/tar.gz/refs/heads/main}"
TMP_DIR=""
SCRIPT_DIR=""

if [ -n "$0" ] && [ -f "$0" ]; then
	SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
fi

if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/menu.d/luci-app-ios.json" ]; then
	SRC_DIR="$SCRIPT_DIR"
else
	TMP_DIR="/tmp/glasswrt-install.$$"
	TAR_FILE="$TMP_DIR/glasswrt.tar.gz"
	trap 'rm -rf "$TMP_DIR"' EXIT HUP INT TERM
	mkdir -p "$TMP_DIR"
	echo "Downloading GlassWrt from GitHub..."
	if command -v uclient-fetch >/dev/null 2>&1; then
		uclient-fetch -qO "$TAR_FILE" "$REPO_TAR_URL"
	elif command -v wget >/dev/null 2>&1; then
		wget -qO "$TAR_FILE" "$REPO_TAR_URL"
	elif command -v curl >/dev/null 2>&1; then
		curl -fsSL "$REPO_TAR_URL" -o "$TAR_FILE"
	else
		echo "Error: need uclient-fetch, wget, or curl to download GlassWrt." >&2
		exit 1
	fi
	gzip -dc "$TAR_FILE" | tar -xf - -C "$TMP_DIR"
	SRC_DIR="$(find "$TMP_DIR" -maxdepth 2 -name 'install.sh' -exec dirname {} \; | head -n 1)"
	if [ -z "$SRC_DIR" ] || [ ! -f "$SRC_DIR/menu.d/luci-app-ios.json" ]; then
		echo "Error: failed to extract GlassWrt archive." >&2
		exit 1
	fi
fi

echo "Installing GlassWrt (luci-theme-glasswrt) for OpenWrt LuCI..."

mkdir -p \
	/usr/share/luci/menu.d \
	/usr/share/rpcd/acl.d \
	/usr/share/rpcd/ucode \
	/usr/share/ucode/luci/template/themes/ios \
	/www/luci-static/ios/images \
	/www/luci-static/resources/view/ios \
	/www/luci-static/resources/icons

# Inherit LuCI bootstrap base layout CSS if present
if [ -f /www/luci-static/bootstrap/cascade.css ]; then
	cp -f /www/luci-static/bootstrap/cascade.css /www/luci-static/ios/base.css
fi

cp -f "$SRC_DIR/menu.d/luci-app-ios.json" /usr/share/luci/menu.d/luci-app-ios.json
cp -f "$SRC_DIR/rpcd/luci-app-ios.json" /usr/share/rpcd/acl.d/luci-app-ios.json
cp -f "$SRC_DIR/rpcd/luci.ios" /usr/share/rpcd/ucode/luci.ios
chmod 755 /usr/share/rpcd/ucode/luci.ios

cp -f "$SRC_DIR"/templates/*.ut /usr/share/ucode/luci/template/themes/ios/
cp -f "$SRC_DIR/resources/iosCharts.js" /www/luci-static/resources/iosCharts.js
cp -f "$SRC_DIR/resources/menu-ios.js" /www/luci-static/resources/menu-ios.js
cp -f "$SRC_DIR"/resources/view/ios/*.js /www/luci-static/resources/view/ios/

cp -f "$SRC_DIR"/static/*.css /www/luci-static/ios/
cp -f "$SRC_DIR"/static/images/* /www/luci-static/ios/images/
cp -f "$SRC_DIR"/static/icons/* /www/luci-static/resources/icons/

if command -v ucode >/dev/null 2>&1; then
	ucode -c /usr/share/rpcd/ucode/luci.ios
fi

# Register and activate theme in LuCI
if command -v uci >/dev/null 2>&1; then
	uci set luci.themes.iOS='/luci-static/ios'
	uci set luci.main.mediaurlbase='/luci-static/ios'
	uci commit luci
fi

rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache/*
/etc/init.d/rpcd restart
/etc/init.d/uhttpd restart 2>/dev/null || true

echo "Done! Hard-refresh your router UI (Ctrl+Shift+R)."
