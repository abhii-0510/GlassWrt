#!/bin/sh
set -e

REPO_TAR_URL="${VANTA_TAR_URL:-https://codeload.github.com/abhii-0510/Vanta/tar.gz/refs/heads/main}"
TMP_DIR=""
SCRIPT_DIR=""

if [ -n "$0" ] && [ -f "$0" ]; then
	SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
fi

if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/menu.d/luci-app-ios.json" ]; then
	SRC_DIR="$SCRIPT_DIR"
else
	TMP_DIR="/tmp/vanta-install.$$"
	TAR_FILE="$TMP_DIR/vanta.tar.gz"
	trap 'rm -rf "$TMP_DIR"' EXIT HUP INT TERM
	mkdir -p "$TMP_DIR"
	echo "Downloading Vanta from GitHub..."
	if command -v uclient-fetch >/dev/null 2>&1; then
		uclient-fetch -qO "$TAR_FILE" "$REPO_TAR_URL"
	elif command -v wget >/dev/null 2>&1; then
		wget -qO "$TAR_FILE" "$REPO_TAR_URL"
	elif command -v curl >/dev/null 2>&1; then
		curl -fsSL "$REPO_TAR_URL" -o "$TAR_FILE"
	else
		echo "Error: need uclient-fetch, wget, or curl to download Vanta." >&2
		exit 1
	fi
	gzip -dc "$TAR_FILE" | tar -xf - -C "$TMP_DIR"
	SRC_DIR="$(find "$TMP_DIR" -maxdepth 2 -name 'install.sh' -exec dirname {} \; | head -n 1)"
	if [ -z "$SRC_DIR" ] || [ ! -f "$SRC_DIR/menu.d/luci-app-ios.json" ]; then
		echo "Error: failed to extract Vanta archive." >&2
		exit 1
	fi
fi

echo "Installing Vanta (luci-theme-vanta) for OpenWrt LuCI..."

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
cp -f "$SRC_DIR"/static/images/favicon.ico /www/favicon.ico 2>/dev/null || true
cp -f "$SRC_DIR"/static/icons/* /www/luci-static/resources/icons/

if command -v ucode >/dev/null 2>&1; then
	ucode -c /usr/share/rpcd/ucode/luci.ios
fi

# Ensure etherwake & conntrack utilities are available for WoL & instant Pause Internet
if command -v apk >/dev/null 2>&1; then
	command -v etherwake >/dev/null 2>&1 || apk add etherwake >/dev/null 2>&1 || true
	command -v conntrack >/dev/null 2>&1 || apk add conntrack >/dev/null 2>&1 || true
elif command -v opkg >/dev/null 2>&1; then
	if ! command -v etherwake >/dev/null 2>&1 || ! command -v conntrack >/dev/null 2>&1; then
		opkg update >/dev/null 2>&1 || true
		command -v etherwake >/dev/null 2>&1 || opkg install etherwake >/dev/null 2>&1 || true
		command -v conntrack >/dev/null 2>&1 || opkg install conntrack >/dev/null 2>&1 || true
	fi
fi

# Register and activate Vanta theme in LuCI
if command -v uci >/dev/null 2>&1; then
	uci -q delete luci.themes.iOS || true
	uci set luci.themes.Vanta='/luci-static/ios'
	uci set luci.main.mediaurlbase='/luci-static/ios'
	uci commit luci

	# Make nlbwmon per-device/protocol traffic survive reboots and reset monthly
	if uci -q get nlbwmon.@nlbwmon[0] >/dev/null 2>&1; then
		mkdir -p /etc/nlbwmon
		command -v nlbw >/dev/null 2>&1 && nlbw -c commit >/dev/null 2>&1 || true
		if [ -d /var/lib/nlbwmon ]; then
			for f in /var/lib/nlbwmon/*.db*; do
				[ -f "$f" ] && cp -n "$f" /etc/nlbwmon/ 2>/dev/null || true
			done
		fi
		uci set nlbwmon.@nlbwmon[0].database_directory='/etc/nlbwmon'
		uci set nlbwmon.@nlbwmon[0].commit_interval='1h'
		uci set nlbwmon.@nlbwmon[0].database_compress='1'
		if [ -z "$(uci -q get nlbwmon.@nlbwmon[0].database_interval)" ]; then
			uci set nlbwmon.@nlbwmon[0].database_interval='1'
		fi
		uci commit nlbwmon
	fi
fi

# Install reboot-persistence checkpoint init script + 30-min cron sync
cat << 'EOF' > /etc/init.d/ios-usage
#!/bin/sh /etc/rc.common
START=99
STOP=10

start() {
	return 0
}

stop() {
	ubus call luci.ios usage_checkpoint >/dev/null 2>&1 || true
	command -v nlbw >/dev/null 2>&1 && nlbw -c commit >/dev/null 2>&1 || true
}
EOF
chmod +x /etc/init.d/ios-usage
/etc/init.d/ios-usage enable 2>/dev/null || true

mkdir -p /etc/crontabs
touch /etc/crontabs/root
grep -v 'luci\.ios usage_checkpoint' /etc/crontabs/root > /tmp/.ios_cron.tmp 2>/dev/null || true
echo '*/30 * * * * ubus call luci.ios usage_checkpoint >/dev/null 2>&1; /usr/sbin/nlbw -c commit >/dev/null 2>&1' >> /tmp/.ios_cron.tmp
mv -f /tmp/.ios_cron.tmp /etc/crontabs/root
/etc/init.d/cron reload 2>/dev/null || /etc/init.d/cron restart 2>/dev/null || true

rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache/*
/etc/init.d/rpcd restart
[ -x /etc/init.d/nlbwmon ] && /etc/init.d/nlbwmon restart 2>/dev/null || true
/etc/init.d/uhttpd restart 2>/dev/null || true

echo "Done! Hard-refresh your router UI (Ctrl+Shift+R)."
