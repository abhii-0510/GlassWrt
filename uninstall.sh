#!/bin/sh
set -e

echo "Uninstalling iOS Theme & restoring LuCI Bootstrap theme..."

if command -v uci >/dev/null 2>&1; then
	uci delete luci.themes.iOS 2>/dev/null || true
	uci set luci.main.mediaurlbase='/luci-static/bootstrap'
	uci commit luci
fi

rm -f \
	/usr/share/luci/menu.d/luci-app-ios.json \
	/usr/share/rpcd/acl.d/luci-app-ios.json \
	/usr/share/rpcd/ucode/luci.ios \
	/www/luci-static/resources/iosCharts.js \
	/www/luci-static/resources/menu-ios.js

rm -rf \
	/usr/share/ucode/luci/template/themes/ios \
	/www/luci-static/ios \
	/www/luci-static/resources/view/ios

rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache/*
/etc/init.d/rpcd restart
/etc/init.d/uhttpd restart 2>/dev/null || true

echo "Restored default LuCI Bootstrap theme."
