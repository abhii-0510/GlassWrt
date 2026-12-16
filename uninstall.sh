#!/bin/sh
set -e

echo "Uninstalling Vanta & restoring LuCI Bootstrap theme..."

if command -v uci >/dev/null 2>&1; then
	uci delete luci.themes.Vanta 2>/dev/null || true
	uci delete luci.themes.iOS 2>/dev/null || true
	uci set luci.main.mediaurlbase='/luci-static/bootstrap'
	uci commit luci
fi

rm -f \
	/usr/share/luci/menu.d/luci-app-ios.json \
	/usr/share/rpcd/acl.d/luci-app-ios.json \
	/usr/share/rpcd/ucode/luci.ios \
	/etc/init.d/ios-usage \
	/www/luci-static/resources/iosCharts.js \
	/www/luci-static/resources/menu-ios.js

if [ -f /etc/crontabs/root ]; then
	grep -v 'luci\.ios usage_checkpoint' /etc/crontabs/root > /tmp/.ios_cron.tmp 2>/dev/null || true
	mv -f /tmp/.ios_cron.tmp /etc/crontabs/root
	/etc/init.d/cron reload 2>/dev/null || true
fi

rm -rf \
	/usr/share/ucode/luci/template/themes/ios \
	/www/luci-static/ios \
	/www/luci-static/resources/view/ios

rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache/*
/etc/init.d/rpcd restart
/etc/init.d/uhttpd restart 2>/dev/null || true

echo "Restored default LuCI Bootstrap theme."
