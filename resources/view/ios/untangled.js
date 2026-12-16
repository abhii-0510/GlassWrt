'use strict';
'require view';
'require rpc';
'require ui';
'require iosCharts as charts';

const callNetExtras = rpc.declare({ object: 'luci.ios', method: 'net_extras', expect: {} });
const callDevicesList = rpc.declare({ object: 'luci.ios', method: 'devices_list', expect: {} });
const callVpnAction = rpc.declare({ object: 'luci.ios', method: 'vpn_action', params: ['kind', 'action', 'iface', 'peer_name'], expect: {} });
const callSqmSave = rpc.declare({ object: 'luci.ios', method: 'sqm_save', params: ['enabled', 'iface', 'down_mbps', 'up_mbps', 'qdisc'], expect: {} });
const callDdnsSave = rpc.declare({ object: 'luci.ios', method: 'ddns_save', params: ['action', 'section', 'service_name', 'domain', 'username', 'password', 'enabled'], expect: {} });
const callDualWanSave = rpc.declare({ object: 'luci.ios', method: 'dualwan_save', params: ['mode', 'wan_metric', 'wwan_metric'], expect: {} });
const callUpnpSave = rpc.declare({ object: 'luci.ios', method: 'upnp_save', params: ['enabled', 'secure_mode'], expect: {} });
const callIpv6Save = rpc.declare({ object: 'luci.ios', method: 'ipv6_save', params: ['wan6_enabled', 'dhcpv6_mode', 'dns_servers'], expect: {} });
const callProtectSave = rpc.declare({ object: 'luci.ios', method: 'protection_save', params: ['feature', 'enabled'], expect: {} });
const callDmzSave = rpc.declare({ object: 'luci.ios', method: 'dmz_save', params: ['ip'], expect: {} });
const callFwdSave = rpc.declare({ object: 'luci.ios', method: 'port_forward_save', params: ['action', 'section', 'name', 'proto', 'src_dport', 'dest_ip', 'dest_port', 'enabled'], expect: {} });
const callPkgAction = rpc.declare({ object: 'luci.ios', method: 'pkg_action', params: ['action', 'name'], expect: {} });

function cardHead(iconBg, title, subtitle, helpTitle, helpText, badgeEl) {
	return E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;flex-wrap:wrap' }, [
		E('div', { style: 'display:flex;align-items:center;gap:11px;min-width:0' }, [
			E('span', {
				style: `width:34px;height:34px;border-radius:10px;background:${iconBg};display:inline-flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:15px;flex-shrink:0`
			}, [title.slice(0, 1)]),
			E('div', { style: 'min-width:0' }, [
				E('div', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap' }, [
					E('span', { class: 'ios-card-title', style: 'margin:0;font-size:16px' }, [title]),
					helpTitle ? charts.helpTip(helpTitle, helpText) : null
				].filter(Boolean)),
				subtitle ? E('div', { class: 'ios-list-sub' }, [subtitle]) : null
			].filter(Boolean))
		]),
		badgeEl || null
	].filter(Boolean));
}

function installPluginBox(pkgName, desc) {
	const btn = E('button', { type: 'button', class: 'btn primary' }, [`Install ${pkgName}`]);
	btn.addEventListener('click', () => {
		btn.disabled = true;
		btn.textContent = 'Installing…';
		callPkgAction('install', pkgName).then((res) => {
			if (res?.ok) {
				charts.toast(`${pkgName} installed! Refreshing…`, 'ok');
				setTimeout(() => window.location.reload(), 900);
			} else {
				btn.disabled = false;
				btn.textContent = `Install ${pkgName}`;
				charts.toast(res?.output || `Install failed — open Software tab`, 'err');
			}
		}).catch(() => {
			btn.disabled = false;
			btn.textContent = `Install ${pkgName}`;
		});
	});
	return E('div', { class: 'ios-empty-note' }, [
		E('div', { style: 'margin-bottom:8px' }, [desc]),
		btn
	]);
}

return view.extend({
	activeTab: 'vpn',

	load() {
		const h = (window.location.hash || '').replace('#', '');
		if (['vpn', 'sqm', 'ddns', 'wan', 'protect'].includes(h))
			this.activeTab = h;
		return Promise.all([
			callNetExtras(),
			callDevicesList().catch(() => ({ devices: [] }))
		]);
	},

	render([extras, devData]) {
		const root = E('div', { class: 'ios-page' });
		const devices = devData?.devices || [];
		const reloadAfter = (msg) => {
			charts.toast(msg || 'Saved', 'ok');
			setTimeout(() => window.location.reload(), 550);
		};

		const seg = E('div', { class: 'ios-seg' });
		const tabs = [
			['vpn', 'VPN & Remote'],
			['sqm', 'QoS (SQM)'],
			['ddns', 'DDNS & UPnP'],
			['wan', 'Dual WAN & IPv6'],
			['protect', 'Protection, DMZ & Ports']
		];

		const head = E('div', { class: 'ios-page-head' }, [
			E('div', {}, [
				E('h2', { class: 'ios-page-title' }, ['VPN, QoS & Networking Hub']),
				E('p', { class: 'ios-page-sub' }, ['Tailscale, WireGuard, Bufferbloat SQM, DDNS, UPnP, Multi-WAN, IPv6, Protection & Port Forwarding'])
			]),
			seg
		]);
		root.appendChild(head);

		const body = E('div', { style: 'display:flex;flex-direction:column;gap:14px' });
		root.appendChild(body);

		const renderVpn = () => {
			const ts = extras.tailscale || {};
			const wg = extras.wireguard || {};
			const ov = extras.openvpn || {};

			// 1) Tailscale card
			const tsCard = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-blue)',
					'Tailscale Mesh VPN',
					ts.installed ? (ts.logged_in ? `${ts.self_ip} · ${ts.domain}` : 'Installed · Ready to sign in') : 'Private mesh network across all your devices',
					'Tailscale Zero-Config VPN',
					'Links your OpenWrt router to your personal Tailnet so you can reach LAN devices remotely without opening firewall ports or configuring DDNS.',
					E('span', { class: `badge ${ts.logged_in ? 'success' : (ts.installed ? 'warn' : '')}` }, [ts.installed ? (ts.logged_in ? 'Connected' : 'Disconnected') : 'Not Installed'])
				)
			]);
			if (!ts.installed) {
				tsCard.appendChild(installPluginBox('tailscale', 'Install Tailscale on your router to access home LAN devices from anywhere.'));
			} else {
				const tsBtn = E('button', { type: 'button', class: `btn ${ts.logged_in ? '' : 'primary'}` }, [ts.logged_in ? 'Disconnect Tailscale' : 'Connect Tailscale']);
				tsBtn.addEventListener('click', () => {
					callVpnAction('tailscale', ts.logged_in ? 'down' : 'up', '', '').then((r) => reloadAfter(r?.message));
				});
				tsCard.appendChild(E('div', { style: 'margin-bottom:10px' }, [tsBtn]));
				if (Array.isArray(ts.peers) && ts.peers.length) {
					const list = E('div', { class: 'ios-list' });
					ts.peers.forEach((p) => {
						list.appendChild(E('div', { class: 'ios-list-row' }, [
							E('div', {}, [
								E('strong', {}, [p.is_self ? `${p.name} (this router)` : p.name]),
								E('div', { class: 'ios-list-sub' }, [`${p.ip} · ${p.os}`])
							]),
							E('span', { class: `badge ${p.online ? 'success' : ''}` }, [p.online ? 'Online' : 'Idle'])
						]));
					});
					tsCard.appendChild(list);
				}
			}

			// 2) WireGuard card
			const wgCard = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-green)',
					`WireGuard (${wg.iface || 'wg0'})`,
					wg.installed ? `UDP Port ${wg.port || 51820} · ${(wg.peers || []).length} peers configured` : 'Fast modern VPN server & client tunnels',
					'WireGuard Server & Client QR',
					'Lightweight kernel-space VPN. Add a phone or laptop below to auto-generate keys and a scannable WireGuard QR configuration.',
					wg.installed
						? charts.iosSwitch(!!wg.up, (en) => callVpnAction('wireguard', en ? 'up' : 'down', wg.iface || 'wg0', '').then((r) => reloadAfter(r?.message)))
						: E('span', { class: 'badge' }, ['Not Installed'])
				)
			]);
			if (!wg.installed) {
				wgCard.appendChild(installPluginBox('wireguard-tools', 'Install wireguard-tools to host or connect WireGuard tunnels.'));
			} else {
				if (wg.public_key) {
					wgCard.appendChild(E('div', { class: 'ios-list-sub', style: 'margin-bottom:10px' }, [
						'Server Public Key: ', E('code', {}, [wg.public_key])
					]));
				}
				const peerNameIn = E('input', { type: 'text', placeholder: 'New device name (e.g. Abhi iPhone)', style: 'flex:1;min-width:180px' });
				const addPeerBtn = E('button', { type: 'button', class: 'btn primary' }, ['+ Add VPN Device & QR']);
				const peerResult = E('div', { style: 'margin-top:10px' });
				addPeerBtn.addEventListener('click', () => {
					const name = peerNameIn.value.trim() || 'Phone';
					callVpnAction('wireguard', 'add_peer', wg.iface || 'wg0', name).then((r) => {
						if (!r?.ok) {
							charts.toast(r?.error || 'Failed to add peer', 'err');
							return;
						}
						peerResult.innerHTML = '';
						const pre = E('pre', { style: 'background:var(--ios-bg);padding:12px;border-radius:12px;overflow:auto;font-size:12px' }, [r.config]);
						const dlBtn = E('button', { type: 'button', class: 'btn primary', style: 'margin-top:8px' }, ['Download .conf']);
						dlBtn.addEventListener('click', () => {
							const blob = new Blob([r.config], { type: 'text/plain' });
							const a = E('a', { href: URL.createObjectURL(blob), download: `${name.replace(/[^a-z0-9]/gi, '_')}.conf` });
							a.click();
						});
						peerResult.appendChild(E('div', { class: 'badge success', style: 'margin-bottom:8px' }, [`Added peer for ${name}`]));
						peerResult.appendChild(pre);
						peerResult.appendChild(dlBtn);
						// Optionally show QR if luci-lib-uqr is installed
						L.require('uqr').then((uqr) => {
							if (uqr && uqr.renderSVG) {
								const qrBox = E('div', { class: 'ios-qr-frame', style: 'margin-top:10px;display:inline-block' });
								qrBox.innerHTML = uqr.renderSVG(r.config, { pixelSize: 4, border: 2 });
								peerResult.appendChild(qrBox);
							}
						}).catch(() => {});
					});
				});
				wgCard.appendChild(E('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px' }, [peerNameIn, addPeerBtn]));
				wgCard.appendChild(peerResult);
				if (Array.isArray(wg.peers) && wg.peers.length) {
					const pl = E('div', { class: 'ios-list', style: 'margin-top:10px' });
					wg.peers.forEach((p) => {
						pl.appendChild(E('div', { class: 'ios-list-row' }, [
							E('div', {}, [
								E('strong', {}, [p.endpoint || p.public_key.slice(0, 18) + '…']),
								E('div', { class: 'ios-list-sub' }, [`Handshake: ${p.handshake}`])
							]),
							E('code', {}, [p.transfer || '0 B'])
						]));
					});
					wgCard.appendChild(pl);
				}
			}

			// 3) OpenVPN card
			const ovCard = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-orange)',
					'OpenVPN',
					ov.installed ? `${(ov.instances || []).length} configured profile(s)` : 'Legacy SSL/TLS tunnel support',
					'OpenVPN Daemon',
					'Start or stop OpenVPN client/server profiles configured in /etc/config/openvpn.',
					ov.installed
						? charts.iosSwitch(!!ov.running, (en) => callVpnAction('openvpn', en ? 'up' : 'down', '', '').then((r) => reloadAfter(r?.message)))
						: E('span', { class: 'badge' }, ['Not Installed'])
				)
			]);
			if (!ov.installed) {
				ovCard.appendChild(installPluginBox('openvpn-openssl', 'Install openvpn-openssl to run OpenVPN client or server tunnels.'));
			} else if ((ov.instances || []).length) {
				ovCard.appendChild(E('div', { class: 'ios-list-sub' }, [
					'Instances: ' + ov.instances.map((i) => `${i.name} (${i.enabled ? 'enabled' : 'disabled'})`).join(', ')
				]));
			}

			body.appendChild(E('div', { class: 'ios-grid-2' }, [tsCard, wgCard]));
			body.appendChild(ovCard);
		};

		const renderSqm = () => {
			const sqm = extras.sqm || {};
			const card = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-green)',
					'Smart Queue Management (CAKE / SQM)',
					'Eliminate bufferbloat so calls and games stay snappy under load',
					'How SQM Works',
					'Shapes download and upload speeds to ~90–95% of your true ISP line rate using Linux CAKE or fq_codel queueing so large downloads never stall low-latency packets.',
					sqm.installed
						? E('span', { class: `badge ${sqm.enabled ? 'success' : ''}` }, [sqm.enabled ? 'Active' : 'Off'])
						: E('span', { class: 'badge warn' }, ['Not Installed'])
				)
			]);

			if (!sqm.installed) {
				card.appendChild(installPluginBox('sqm-scripts', 'Install sqm-scripts to enable CAKE anti-bufferbloat traffic shaping.'));
			}

			const downIn = E('input', { type: 'number', value: String(Math.max(1, Math.round((sqm.down_kbps || 100000) / 1000))) });
			const upIn = E('input', { type: 'number', value: String(Math.max(1, Math.round((sqm.up_kbps || 50000) / 1000))) });
			const ifaceIn = E('input', { type: 'text', value: sqm.iface || 'wan' });
			const qdiscSel = E('select', {}, [
				E('option', { value: 'cake', ...(sqm.qdisc !== 'fq_codel' ? { selected: 'selected' } : {}) }, ['CAKE (Recommended — fair & low-latency)']),
				E('option', { value: 'fq_codel', ...(sqm.qdisc === 'fq_codel' ? { selected: 'selected' } : {}) }, ['fq_codel (Lightweight)'])
			]);
			let curEnabled = !!sqm.enabled;
			const enSw = charts.iosSwitch(curEnabled, (v) => { curEnabled = v; });

			const saveBtn = E('button', { type: 'button', class: 'btn primary' }, ['Apply Smart Queue']);
			saveBtn.addEventListener('click', () => {
				callSqmSave(curEnabled, ifaceIn.value.trim() || 'wan', Number(downIn.value) || 100, Number(upIn.value) || 50, qdiscSel.value)
					.then((r) => r?.ok ? reloadAfter('SQM QoS applied') : charts.toast(r?.error || 'Failed', 'err'));
			});

			card.appendChild(E('div', { class: 'ios-list' }, [
				E('div', { class: 'ios-list-row' }, [E('span', {}, ['Enable Smart Queue']), enSw]),
				E('div', { class: 'ios-list-row' }, [E('span', {}, ['Download Limit (Mbps)']), downIn]),
				E('div', { class: 'ios-list-row' }, [E('span', {}, ['Upload Limit (Mbps)']), upIn]),
				E('div', { class: 'ios-list-row' }, [E('span', {}, ['Queue Discipline']), qdiscSel]),
				E('div', { class: 'ios-list-row' }, [E('span', {}, ['Target Interface']), ifaceIn])
			]));
			card.appendChild(E('div', { class: 'right', style: 'margin-top:12px' }, [saveBtn]));
			card.appendChild(charts.advancedDetails('Advanced UCI details', [
				'Writes /etc/config/sqm with piece_of_cake.qos and sets 95% ceiling in kbps.',
				'Tip: Run a Cloudflare Speed Test first to measure your baseline line rate.'
			]));
			body.appendChild(card);
		};

		const renderDdnsUpnp = () => {
			const ddns = extras.ddns || { entries: [] };
			const ddnsCard = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-blue)',
					'Dynamic DNS (DDNS)',
					'Reach your home IP by a steady domain name',
					'Dynamic DNS',
					'Periodically updates a DNS A/AAAA record with Cloudflare, DuckDNS, or No-IP whenever your ISP changes your public IP.'
				)
			]);
			if (!ddns.installed) {
				ddnsCard.appendChild(installPluginBox('ddns-scripts', 'Optional: install ddns-scripts for background IP synchronization.'));
			}
			if ((ddns.entries || []).length) {
				const list = E('div', { class: 'ios-list', style: 'margin-bottom:12px' });
				ddns.entries.forEach((d) => {
					const delBtn = E('button', { type: 'button', class: 'btn cbi-button-negative', style: 'padding:4px 10px;font-size:12px' }, ['Remove']);
					delBtn.addEventListener('click', () => {
						callDdnsSave('delete', d.section, '', '', '', '', false).then(() => reloadAfter('DDNS removed'));
					});
					list.appendChild(E('div', { class: 'ios-list-row' }, [
						E('div', {}, [
							E('strong', {}, [d.domain]),
							E('div', { class: 'ios-list-sub' }, [`${d.service_name} · ${d.iface}`])
						]),
						E('div', { style: 'display:flex;align-items:center;gap:8px' }, [
							charts.iosSwitch(d.enabled, (en) => callDdnsSave('toggle', d.section, '', '', '', '', en).then(() => charts.toast('DDNS updated', 'ok'))),
							delBtn
						])
					]));
				});
				ddnsCard.appendChild(list);
			} else {
				ddnsCard.appendChild(E('div', { class: 'ios-list-sub', style: 'margin-bottom:10px' }, ['No DDNS hostnames added yet.']));
			}

			const provSel = E('select', {}, ['duckdns.org', 'cloudflare.com-v4', 'no-ip.com', 'dynv6.com', 'freedns.afraid.org'].map((p) => E('option', { value: p }, [p])));
			const domIn = E('input', { type: 'text', placeholder: 'Hostname (e.g. myhome.duckdns.org)' });
			const userIn = E('input', { type: 'text', placeholder: 'Username / Email' });
			const passIn = E('input', { type: 'password', placeholder: 'Token / Password' });
			const addBtn = E('button', { type: 'button', class: 'btn primary' }, ['Add Hostname']);
			addBtn.addEventListener('click', () => {
				if (!domIn.value.trim()) { charts.toast('Enter a hostname first', 'warn'); return; }
				callDdnsSave('add', '', provSel.value, domIn.value.trim(), userIn.value.trim(), passIn.value, true)
					.then((r) => r?.ok ? reloadAfter('DDNS hostname added') : charts.toast(r?.error || 'Error', 'err'));
			});
			ddnsCard.appendChild(E('div', { class: 'ios-grid-2', style: 'margin-top:8px' }, [provSel, domIn, userIn, passIn]));
			ddnsCard.appendChild(E('div', { class: 'right', style: 'margin-top:10px' }, [addBtn]));

			// UPnP Card
			const up = extras.upnp || {};
			const upCard = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-cyan)',
					'UPnP & NAT-PMP',
					up.installed ? `${(up.leases || []).length} active automatic port lease(s)` : 'Automatic console & app port mapping',
					'UPnP Security',
					'Lets PlayStation, Xbox, and trusted apps open temporary ports automatically. Keep Secure Mode ON so devices can only forward ports to themselves.'
				)
			]);
			if (!up.installed) {
				upCard.appendChild(installPluginBox('miniupnpd', 'Install miniupnpd to enable UPnP & NAT-PMP port requests.'));
			} else {
				let upEn = !!up.enabled, upSec = up.secure_mode !== false;
				const applyUpnp = () => callUpnpSave(upEn, upSec).then((r) => r?.ok ? charts.toast('UPnP settings saved', 'ok') : charts.toast(r?.error || 'Error', 'err'));
				upCard.appendChild(E('div', { class: 'ios-list' }, [
					E('div', { class: 'ios-list-row' }, [E('span', {}, ['Allow automatic port opening']), charts.iosSwitch(upEn, (v) => { upEn = v; applyUpnp(); })]),
					E('div', { class: 'ios-list-row' }, [E('span', {}, ['Secure Mode (recommended)']), charts.iosSwitch(upSec, (v) => { upSec = v; applyUpnp(); })])
				]));
				if ((up.leases || []).length) {
					upCard.appendChild(E('pre', { style: 'margin-top:10px;background:var(--ios-bg);padding:10px;border-radius:10px;font-size:11.5px;overflow:auto' }, [
						up.leases.join('\n')
					]));
				}
			}

			body.appendChild(E('div', { class: 'ios-grid-2' }, [ddnsCard, upCard]));
		};

		const renderDualWanIpv6 = () => {
			const dw = extras.dualwan || {};
			const dwCard = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-purple)',
					'Dual WAN & Failover Priority',
					dw.installed ? 'mwan3 multi-WAN engine detected' : 'Route metric priority between Fiber WAN & Wi-Fi WWAN',
					'Multi-WAN Failover',
					'Lower route metric means higher priority. Set WAN to 10 and WWAN to 20 so fiber is primary and hotspot WWAN automatically takes over if fiber drops.'
				)
			]);
			const wmIn = E('input', { type: 'number', value: String(dw.wan_metric ?? 10) });
			const wwmIn = E('input', { type: 'number', value: String(dw.wwan_metric ?? 20) });
			const dwBtn = E('button', { type: 'button', class: 'btn primary' }, ['Save Failover Priority']);
			dwBtn.addEventListener('click', () => {
				callDualWanSave('failover', Number(wmIn.value) || 10, Number(wwmIn.value) || 20)
					.then(() => reloadAfter('WAN / WWAN metrics saved'));
			});
			dwCard.appendChild(E('div', { class: 'ios-list' }, [
				E('div', { class: 'ios-list-row' }, [E('span', {}, ['Primary WAN Route Metric (wan)']), wmIn]),
				E('div', { class: 'ios-list-row' }, [E('span', {}, ['Backup Hotspot Metric (wwan)']), wwmIn])
			]));
			if (!dw.installed) {
				dwCard.appendChild(E('div', { style: 'margin-top:10px' }, [
					installPluginBox('mwan3', 'Optional: install mwan3 for active packet-loss ping health checks across dual WANs.')
				]));
			}
			dwCard.appendChild(E('div', { class: 'right', style: 'margin-top:10px' }, [dwBtn]));

			// IPv6 Card
			const v6 = extras.ipv6 || {};
			const v6Card = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-indigo)',
					'IPv6 & Custom Upstream DNS',
					'Control WAN6 prefix delegation & LAN DHCPv6 mode',
					'IPv6 Addressing',
					'Server mode delegates IPv6 /64 prefixes to LAN clients; Relay shares ISP IPv6 addresses directly.'
				)
			]);
			let w6 = v6.wan6_enabled !== false;
			const modeSel = E('select', {}, [
				E('option', { value: 'server', ...(v6.dhcpv6_mode === 'server' ? { selected: 'selected' } : {}) }, ['Server (recommended)']),
				E('option', { value: 'relay', ...(v6.dhcpv6_mode === 'relay' ? { selected: 'selected' } : {}) }, ['Relay']),
				E('option', { value: 'disabled', ...(v6.dhcpv6_mode === 'disabled' ? { selected: 'selected' } : {}) }, ['Disabled (Off)'])
			]);
			const dnsIn = E('input', { type: 'text', value: (v6.custom_dns || []).join(', '), placeholder: 'e.g. 2606:4700:4700::1111, 2001:4860:4860::8888' });
			const v6Btn = E('button', { type: 'button', class: 'btn primary' }, ['Apply IPv6']);
			v6Btn.addEventListener('click', () => {
				const list = dnsIn.value.split(',').map((s) => s.trim()).filter(Boolean);
				callIpv6Save(w6, modeSel.value, list).then(() => reloadAfter('IPv6 settings saved'));
			});
			v6Card.appendChild(E('div', { class: 'ios-list' }, [
				E('div', { class: 'ios-list-row' }, [E('span', {}, ['IPv6 on WAN (wan6)']), charts.iosSwitch(w6, (v) => { w6 = v; })]),
				E('div', { class: 'ios-list-row' }, [E('span', {}, ['LAN DHCPv6 / RA Mode']), modeSel]),
				E('div', { class: 'ios-list-row' }, [E('span', {}, ['Custom DNS Resolvers']), dnsIn])
			]));
			v6Card.appendChild(E('div', { class: 'right', style: 'margin-top:10px' }, [v6Btn]));

			body.appendChild(E('div', { class: 'ios-grid-2' }, [dwCard, v6Card]));
		};

		const renderProtectDmzPorts = () => {
			const pr = extras.protection || {};
			// 1) Protection switches
			const prCard = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-green)',
					'Network Protection',
					pr.reachable ? 'Backed directly by local AdGuard Home filtering on your router' : 'Enable AdGuard Home for network-wide protection',
					'Zero-Cloud DNS Shield',
					'Filters ads, phishing domains, Safe Search, and adult sites at the DNS layer for every phone, TV, and PC on Wi-Fi.'
				)
			]);
			const makeProtRow = (title, sub, feat, val) => {
				return E('div', { class: 'ios-list-row' }, [
					E('div', {}, [E('strong', {}, [title]), E('div', { class: 'ios-list-sub' }, [sub])]),
					charts.iosSwitch(!!val, (en) => callProtectSave(feat, en).then(() => charts.toast(`${title}: ${en ? 'ON' : 'OFF'}`, 'ok')), !pr.reachable)
				]);
			};
			prCard.appendChild(E('div', { class: 'ios-list' }, [
				makeProtRow('Block ads & trackers', 'AdGuard Home DNS blocklists', 'ads', pr.ads),
				makeProtRow('Block dangerous & phishing sites', 'AdGuard Safe Browsing check', 'safebrowsing', pr.safebrowsing),
				makeProtRow('Enforce Safe Search', 'Google, Bing & YouTube Safe Search', 'safesearch', pr.safesearch),
				makeProtRow('Block adult content', 'AdGuard Parental Control filter', 'parental', pr.parental)
			]));

			// 2) DMZ Host
			const dmzCard = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-red)',
					'DMZ Host Exposure',
					extras.dmz_ip ? `Exposed device: ${extras.dmz_ip}` : 'No device exposed (recommended)',
					'DMZ Risk Warning',
					'Forwards all incoming unsolicited ports from WAN directly to one LAN device. Prefer specific Port Forwarding rules whenever possible.'
				)
			]);
			const dmzSel = E('select', {}, [
				E('option', { value: '' }, ['Select device or enter custom IP…']),
				...devices.filter((d) => d.ip && d.ip !== '—').map((d) =>
					E('option', { value: d.ip, ...(d.ip === extras.dmz_ip ? { selected: 'selected' } : {}) }, [`${d.name} (${d.ip})`])
				)
			]);
			const dmzIpIn = E('input', { type: 'text', value: extras.dmz_ip || '', placeholder: '10.0.0.x (leave blank to disable DMZ)' });
			dmzSel.addEventListener('change', () => { if (dmzSel.value) dmzIpIn.value = dmzSel.value; });
			const dmzSave = E('button', { type: 'button', class: 'btn primary' }, ['Apply DMZ']);
			const dmzOff = E('button', { type: 'button', class: 'btn' }, ['Disable DMZ']);
			dmzSave.addEventListener('click', () => callDmzSave(dmzIpIn.value.trim()).then((r) => r?.ok ? reloadAfter('DMZ updated') : charts.toast(r?.error || 'Invalid IP', 'err')));
			dmzOff.addEventListener('click', () => callDmzSave('').then(() => reloadAfter('DMZ disabled')));
			dmzCard.appendChild(E('div', { style: 'display:flex;flex-direction:column;gap:8px' }, [
				dmzSel,
				dmzIpIn,
				E('div', { style: 'display:flex;justify-content:flex-end;gap:8px' }, [dmzOff, dmzSave])
			]));

			// 3) Port Forwarding + Guided Presets
			const fwdCard = E('div', { class: 'ios-card' }, [
				cardHead(
					'var(--ios-purple)',
					'Port Forwarding (Open Access)',
					`${(extras.port_forwards || []).length} active rule(s)`,
					'Port Forwarding (DNAT)',
					'Pick a preset below or enter a custom port so outside traffic reaches a specific home server, game console, or security camera.'
				)
			]);
			const presets = [
				['Game Console (3074)', 'Game Console', 'tcp udp', '3074', '3074'],
				['Security Camera (554)', 'Camera RTSP', 'tcp', '554', '554'],
				['Web Server (80/443)', 'Web HTTP', 'tcp', '80', '80'],
				['Remote Desktop (3389)', 'RDP', 'tcp', '3389', '3389']
			];
			const nameIn = E('input', { type: 'text', placeholder: 'Rule name' });
			const devSel = E('select', {}, [
				...devices.filter((d) => d.ip && d.ip !== '—').map((d) => E('option', { value: d.ip }, [`${d.name} (${d.ip})`]))
			]);
			const customIpIn = E('input', { type: 'text', placeholder: 'Device IP (e.g. 10.0.0.100)', value: devices[0]?.ip !== '—' ? (devices[0]?.ip || '') : '' });
			devSel.addEventListener('change', () => { if (devSel.value) customIpIn.value = devSel.value; });
			const portIn = E('input', { type: 'text', placeholder: 'External port (e.g. 8080)' });
			const protoSel = E('select', {}, [
				E('option', { value: 'tcp' }, ['TCP']),
				E('option', { value: 'udp' }, ['UDP']),
				E('option', { value: 'tcp udp' }, ['TCP / UDP'])
			]);
			const presetBar = E('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px' },
				presets.map(([lbl, n, prt, ep]) => {
					const b = E('button', { type: 'button', class: 'btn', style: 'padding:5px 10px;font-size:12px' }, [lbl]);
					b.addEventListener('click', () => { nameIn.value = n; protoSel.value = prt; portIn.value = ep; });
					return b;
				})
			);
			const addFwdBtn = E('button', { type: 'button', class: 'btn primary' }, ['Open Access (Add Rule)']);
			addFwdBtn.addEventListener('click', () => {
				callFwdSave('add', '', nameIn.value.trim() || 'App', protoSel.value, portIn.value.trim(), customIpIn.value.trim(), portIn.value.trim(), true)
					.then((r) => r?.ok ? reloadAfter('Port forward opened') : charts.toast(r?.error || 'Check IP & port', 'err'));
			});
			fwdCard.appendChild(presetBar);
			fwdCard.appendChild(E('div', { class: 'ios-grid-2', style: 'margin-bottom:8px' }, [nameIn, portIn, devSel, customIpIn, protoSel]));
			fwdCard.appendChild(E('div', { class: 'right', style: 'margin-bottom:12px' }, [addFwdBtn]));

			if ((extras.port_forwards || []).length) {
				const fl = E('div', { class: 'ios-list' });
				extras.port_forwards.forEach((f) => {
					const delB = E('button', { type: 'button', class: 'btn cbi-button-negative', style: 'padding:4px 10px;font-size:12px' }, ['Remove']);
					delB.addEventListener('click', () => callFwdSave('delete', f.section, '', '', '', '', '', false).then(() => reloadAfter('Rule deleted')));
					fl.appendChild(E('div', { class: 'ios-list-row' }, [
						E('div', {}, [
							E('strong', {}, [f.name]),
							E('div', { class: 'ios-list-sub' }, [`${f.proto.toUpperCase()} :${f.src_dport} → ${f.dest_ip}:${f.dest_port}`])
						]),
						E('div', { style: 'display:flex;align-items:center;gap:8px' }, [
							charts.iosSwitch(f.enabled, (en) => callFwdSave('toggle', f.section, '', '', '', '', '', en).then(() => charts.toast('Forward toggled', 'ok'))),
							delB
						])
					]));
				});
				fwdCard.appendChild(fl);
			}

			body.appendChild(E('div', { class: 'ios-grid-2' }, [prCard, dmzCard]));
			body.appendChild(fwdCard);
		};

		const renderActive = () => {
			body.innerHTML = '';
			window.location.hash = '#' + this.activeTab;
			if (this.activeTab === 'vpn') renderVpn();
			else if (this.activeTab === 'sqm') renderSqm();
			else if (this.activeTab === 'ddns') renderDdnsUpnp();
			else if (this.activeTab === 'wan') renderDualWanIpv6();
			else renderProtectDmzPorts();
		};

		tabs.forEach(([id, lbl]) => {
			const b = E('button', { type: 'button', class: id === this.activeTab ? 'active' : '' }, [lbl]);
			b.addEventListener('click', () => {
				this.activeTab = id;
				seg.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
				renderActive();
			});
			seg.appendChild(b);
		});

		renderActive();
		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
