'use strict';
'require view';
'require rpc';
'require ui';
'require iosCharts as charts';

const callDoctor = rpc.declare({ object: 'luci.ios', method: 'network_doctor', expect: {} });
const callUsbStorage = rpc.declare({ object: 'luci.ios', method: 'usb_storage', expect: {} });
const callStorageSave = rpc.declare({ object: 'luci.ios', method: 'storage_save', params: ['kind', 'enabled', 'path'], expect: {} });
const callAdminState = rpc.declare({ object: 'luci.ios', method: 'admin_state', expect: {} });
const callAdminSave = rpc.declare({ object: 'luci.ios', method: 'admin_save', params: ['hostname', 'zonename', 'auto_reboot'], expect: {} });
const callSnapAction = rpc.declare({ object: 'luci.ios', method: 'snapshot_action', params: ['action', 'name', 'path'], expect: {} });
const callLogs = rpc.declare({ object: 'luci.ios', method: 'system_logs', params: ['kernel'], expect: {} });
const callPkgList = rpc.declare({ object: 'luci.ios', method: 'pkg_list', params: ['query'], expect: {} });
const callPkgAction = rpc.declare({ object: 'luci.ios', method: 'pkg_action', params: ['action', 'name'], expect: {} });
const callBoard = rpc.declare({ object: 'system', method: 'board', expect: {} });
const callReboot = rpc.declare({ object: 'luci.ios', method: 'system_reboot', expect: {} });

return view.extend({
	activeTab: 'doctor',

	load() {
		const h = (window.location.hash || '').replace('#', '');
		if (['doctor', 'usb', 'admin', 'logs', 'software'].includes(h))
			this.activeTab = h;
		return Promise.all([
			callDoctor().catch(() => ({ checks: [] })),
			callUsbStorage().catch(() => ({ mounts: [], smb: {}, dlna: {} })),
			callAdminState().catch(() => ({ snapshots: [] })),
			callBoard().catch(() => ({}))
		]);
	},

	render([docRes, usbRes, adminRes, board]) {
		const root = E('div', { class: 'ios-page' });
		const seg = E('div', { class: 'ios-seg' });
		const tabs = [
			['doctor', 'Network Doctor'],
			['usb', 'USB & Media'],
			['admin', 'Admin & Snapshots'],
			['logs', 'System Log'],
			['software', 'Software & Firmware']
		];

		root.appendChild(E('div', { class: 'ios-page-head' }, [
			E('div', {}, [
				E('h2', { class: 'ios-page-title' }, ['Doctor, Storage & System']),
				E('p', { class: 'ios-page-sub' }, ['One-tap diagnostics, USB SMB/DLNA sharing, config snapshots, live logs & packages'])
			]),
			seg
		]));

		const body = E('div', { style: 'display:flex;flex-direction:column;gap:14px' });
		root.appendChild(body);

		const switchTo = (tabId) => {
			this.activeTab = tabId;
			seg.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabId));
			renderActive();
		};

		// 1) Network Doctor
		const renderDoctor = () => {
			let curChecks = docRes?.checks || [];
			const sumCard = E('div', { class: 'ios-card' });
			const listCard = E('div', { class: 'ios-card' });

			const draw = (checks) => {
				const okCnt = checks.filter((c) => c.status === 'ok').length;
				const warnCnt = checks.length - okCnt;
				sumCard.innerHTML = '';
				sumCard.appendChild(E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap' }, [
					E('div', {}, [
						E('div', { class: 'ios-card-title', style: 'margin:0' }, [
							warnCnt === 0 ? 'All systems healthy' : `${warnCnt} item(s) worth a look`
						]),
						E('div', { class: 'ios-list-sub' }, [`${okCnt} of ${checks.length} read-only checks passed`])
					]),
					(() => {
						const b = E('button', { type: 'button', class: 'btn primary' }, ['Re-run Doctor']);
						b.addEventListener('click', () => {
							b.disabled = true;
							b.textContent = 'Scanning…';
							callDoctor().then((r) => {
								curChecks = r?.checks || [];
								draw(curChecks);
							}).finally(() => { b.disabled = false; b.textContent = 'Re-run Doctor'; });
						});
						return b;
					})()
				]));

				listCard.innerHTML = '';
				const list = E('div', { class: 'ios-list' });
				checks.forEach((c) => {
					const badgeCls = c.status === 'ok' ? 'success' : (c.status === 'warn' ? 'warn' : 'danger');
					const badgeTxt = c.status === 'ok' ? 'Healthy' : (c.status === 'warn' ? 'Warning' : 'Issue');
					const right = [E('span', { class: `badge ${badgeCls}` }, [badgeTxt])];
					if (c.log_shortcut) {
						const logBtn = E('button', { type: 'button', class: 'btn', style: 'padding:4px 10px;font-size:12px' }, ['Open Log']);
						logBtn.addEventListener('click', () => switchTo('logs'));
						right.unshift(logBtn);
					}
					list.appendChild(E('div', { class: 'ios-list-row' }, [
						E('div', {}, [
							E('strong', {}, [c.title]),
							E('div', { class: 'ios-list-sub' }, [c.detail])
						]),
						E('div', { style: 'display:flex;align-items:center;gap:8px;flex-shrink:0' }, right)
					]));
				});
				listCard.appendChild(list);
				listCard.appendChild(charts.advancedDetails('About Network Doctor checks', [
					'Runs lightweight read-only probes for default route, 1.1.1.1 RTT, /proc/meminfo headroom, AdGuard API, iwinfo AP health, /overlay df, and recent logread errors.'
				]));
			};

			draw(curChecks);
			body.appendChild(sumCard);
			body.appendChild(listCard);
		};

		// 2) USB Storage & Media
		const renderUsb = () => {
			const mounts = usbRes?.mounts || [];
			const smb = usbRes?.smb || {};
			const dlna = usbRes?.dlna || {};

			const driveCard = E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-header' }, [
					E('span', { class: 'ios-card-title' }, [`Attached USB Storage (${mounts.length} mounted)`])
				])
			]);
			if (!mounts.length) {
				driveCard.appendChild(E('div', { class: 'ios-empty-note' }, ['No USB drives detected under /mnt or /dev/sd*. Plug in an ext4/exfat/ntfs drive to share files or stream media.']));
			} else {
				const ul = E('div', { class: 'ios-list' });
				mounts.forEach((m) => {
					ul.appendChild(E('div', { class: 'ios-list-row' }, [
						E('div', {}, [E('strong', {}, [m.mount]), E('div', { class: 'ios-list-sub' }, [`${m.device} · ${m.used} used of ${m.size}`])]),
						E('span', { class: 'badge info' }, [m.pct])
					]));
				});
				driveCard.appendChild(ul);
			}

			const smbPath = E('input', { type: 'text', value: smb.path || '/mnt/sda1', style: 'margin-top:8px' });
			let smbOn = !!smb.enabled;
			const smbSave = E('button', { type: 'button', class: 'btn primary' }, ['Apply Share']);
			smbSave.addEventListener('click', () => {
				callStorageSave('smb', smbOn, smbPath.value.trim()).then((r) => r?.ok ? charts.toast('Samba share updated', 'ok') : charts.toast(r?.error || 'Install samba4-server', 'err'));
			});
			const smbCard = E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-header' }, [
					E('span', { class: 'ios-card-title' }, ['Network File Sharing (SMB)']),
					charts.iosSwitch(smbOn, (v) => { smbOn = v; }, !smb.installed)
				]),
				E('div', { class: 'ios-list-sub' }, [smb.installed ? 'Share USB folders over LAN (\\\\router\\BlackBox-USB)' : 'samba4-server not installed (install in Software tab)']),
				smbPath,
				E('div', { class: 'right', style: 'margin-top:10px' }, [smbSave])
			]);

			const dlnaPath = E('input', { type: 'text', value: dlna.path || '/mnt/sda1/Media', style: 'margin-top:8px' });
			let dlnaOn = !!dlna.enabled;
			const dlnaSave = E('button', { type: 'button', class: 'btn primary' }, ['Apply DLNA']);
			dlnaSave.addEventListener('click', () => {
				callStorageSave('dlna', dlnaOn, dlnaPath.value.trim()).then((r) => r?.ok ? charts.toast('MiniDLNA updated', 'ok') : charts.toast(r?.error || 'Install minidlna', 'err'));
			});
			const dlnaCard = E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-header' }, [
					E('span', { class: 'ios-card-title' }, ['Media Server (MiniDLNA)']),
					charts.iosSwitch(dlnaOn, (v) => { dlnaOn = v; }, !dlna.installed)
				]),
				E('div', { class: 'ios-list-sub' }, [dlna.installed ? 'Stream movies & music to smart TVs and phones' : 'minidlna not installed (install in Software tab)']),
				dlnaPath,
				E('div', { class: 'right', style: 'margin-top:10px' }, [dlnaSave])
			]);

			body.appendChild(driveCard);
			body.appendChild(E('div', { class: 'ios-grid-2' }, [smbCard, dlnaCard]));
		};

		// 3) Administration & Config Snapshots
		const renderAdmin = () => {
			const hostIn = E('input', { type: 'text', value: adminRes?.hostname || board?.hostname || 'OpenWrt' });
			const zones = ['Asia/Kolkata', 'UTC', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Singapore', 'Australia/Sydney'];
			const curZ = adminRes?.zonename || 'Asia/Kolkata';
			if (!zones.includes(curZ)) zones.unshift(curZ);
			const tzSel = E('select', {}, zones.map((z) => E('option', { value: z, ...(z === curZ ? { selected: 'selected' } : {}) }, [z])));
			let autoReb = !!adminRes?.auto_reboot;

			const genCard = E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-header' }, [
					E('span', { class: 'ios-card-title' }, ['General & Scheduled Reboot']),
					charts.helpTip('Router Identity & Schedule', 'Set the router display hostname, timezone for schedules & logs, or optional Sunday 4:00 AM maintenance reboot.')
				]),
				E('div', { class: 'ios-list' }, [
					E('div', { class: 'ios-list-row' }, [E('span', {}, ['Router Name']), hostIn]),
					E('div', { class: 'ios-list-row' }, [E('span', {}, ['Time Zone']), tzSel]),
					E('div', { class: 'ios-list-row' }, [E('span', {}, ['Scheduled Weekly Reboot (Sun 4:00 AM)']), charts.iosSwitch(autoReb, (v) => { autoReb = v; })])
				]),
				E('div', { style: 'display:flex;justify-content:space-between;gap:8px;margin-top:12px;flex-wrap:wrap' }, [
					E('div', { style: 'display:flex;gap:8px' }, [
						E('a', { class: 'btn', href: L.url('admin/system/admin') }, ['Change Password']),
						(() => {
							const rb = E('button', { type: 'button', class: 'btn cbi-button-negative' }, ['Reboot Router']);
							rb.addEventListener('click', () => {
								ui.showModal('Reboot router?', [
									E('p', { style: 'margin:0 0 14px' }, ['All Wi-Fi & internet traffic will interrupt briefly (~60s).']),
									E('div', { style: 'display:flex;justify-content:flex-end;gap:8px' }, [
										E('button', { class: 'btn', click: ui.hideModal }, ['Cancel']),
										E('button', { class: 'btn primary', click: () => { ui.hideModal(); callReboot(); charts.toast('Rebooting…', 'warn'); } }, ['Reboot now'])
									])
								]);
							});
							return rb;
						})()
					]),
					(() => {
						const sb = E('button', { type: 'button', class: 'btn primary' }, ['Apply Settings']);
						sb.addEventListener('click', () => callAdminSave(hostIn.value.trim(), tzSel.value, autoReb).then(() => {
							charts.toast('Router identity & schedule saved', 'ok');
							setTimeout(() => window.location.reload(), 600);
						}));
						return sb;
					})()
				])
			]);

			const snapNameIn = E('input', { type: 'text', placeholder: 'Snapshot name (e.g. before-sqm)' });
			const snapBtn = E('button', { type: 'button', class: 'btn primary' }, ['Save Current Config']);
			snapBtn.addEventListener('click', () => {
				callSnapAction('create', snapNameIn.value.trim() || 'snapshot', '').then((r) => {
					if (r?.ok) {
						charts.toast('Snapshot saved', 'ok');
						setTimeout(() => window.location.reload(), 600);
					} else charts.toast(r?.output || 'Snapshot error', 'err');
				});
			});

			const snapCard = E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-header' }, [
					E('span', { class: 'ios-card-title' }, [`Configuration Profiles (${(adminRes?.snapshots || []).length} saved)`]),
					E('a', { class: 'btn', style: 'padding:5px 12px;font-size:12px', href: L.url('admin/system/flash') }, ['Download / Upload .tar.gz'])
				]),
				E('div', { style: 'display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap' }, [snapNameIn, snapBtn])
			]);

			const snaps = adminRes?.snapshots || [];
			if (!snaps.length) {
				snapCard.appendChild(E('div', { class: 'ios-empty-note' }, ['No snapshots saved yet. Save one above before testing risky firewall or QoS tweaks.']));
			} else {
				const sl = E('div', { class: 'ios-list' });
				snaps.forEach((s) => {
					const restBtn = E('button', { type: 'button', class: 'btn', style: 'padding:4px 10px;font-size:12px' }, ['Restore']);
					const delBtn = E('button', { type: 'button', class: 'btn cbi-button-negative', style: 'padding:4px 10px;font-size:12px' }, ['Delete']);
					restBtn.addEventListener('click', () => {
						ui.showModal('Restore Configuration Snapshot?', [
							E('p', {}, [`Overwrite /etc/config with ${s.name}?`]),
							E('div', { style: 'display:flex;justify-content:flex-end;gap:8px;margin-top:12px' }, [
								E('button', { class: 'btn', click: ui.hideModal }, ['Cancel']),
								E('button', { class: 'btn primary', click: () => {
									ui.hideModal();
									callSnapAction('restore', '', s.path).then((r) => charts.toast(r?.output || 'Restored', 'ok'));
								} }, ['Restore Now'])
							])
						]);
					});
					delBtn.addEventListener('click', () => {
						callSnapAction('delete', '', s.path).then(() => {
							charts.toast('Snapshot deleted', 'ok');
							setTimeout(() => window.location.reload(), 500);
						});
					});
					sl.appendChild(E('div', { class: 'ios-list-row' }, [
						E('div', {}, [E('strong', {}, [s.name]), E('div', { class: 'ios-list-sub' }, [`${s.size} · ${s.date}`])]),
						E('div', { style: 'display:flex;gap:6px' }, [restBtn, delBtn])
					]));
				});
				snapCard.appendChild(sl);
			}

			body.appendChild(genCard);
			body.appendChild(snapCard);
		};

		// 4) Live Severity-Filtered System Logs
		const renderLogs = () => {
			let kernelMode = false;
			let sevMode = 'all';
			let qText = '';
			let allLines = [];

			const filterIn = E('input', { type: 'search', placeholder: 'Filter log messages…', style: 'flex:1;min-width:180px' });
			const sevSel = E('select', {}, [
				E('option', { value: 'all' }, ['All Levels']),
				E('option', { value: 'warn' }, ['Warnings & Errors']),
				E('option', { value: 'err' }, ['Errors Only'])
			]);
			const srcSel = E('select', {}, [
				E('option', { value: 'sys' }, ['System Log (logread)']),
				E('option', { value: 'kern' }, ['Kernel Ring (dmesg)'])
			]);
			const logBox = E('div', { class: 'ios-log-terminal' }, ['Loading logs…']);

			const drawLines = () => {
				const q = qText.toLowerCase();
				const list = allLines.filter((l) => {
					if (sevMode === 'warn' && l.sev !== 'warn' && l.sev !== 'err') return false;
					if (sevMode === 'err' && l.sev !== 'err') return false;
					if (q && !l.text.toLowerCase().includes(q)) return false;
					return true;
				});
				logBox.innerHTML = '';
				if (!list.length) {
					logBox.textContent = 'No matching log events.';
					return;
				}
				list.slice().reverse().forEach((l) => {
					logBox.appendChild(E('div', { class: `ios-log-line is-${l.sev}` }, [l.text]));
				});
			};

			const fetchLogs = () => {
				callLogs(kernelMode).then((res) => {
					allLines = res?.lines || [];
					drawLines();
				});
			};

			const refBtn = E('button', { type: 'button', class: 'btn primary' }, ['Refresh']);
			srcSel.addEventListener('change', () => { kernelMode = srcSel.value === 'kern'; fetchLogs(); });
			sevSel.addEventListener('change', () => { sevMode = sevSel.value; drawLines(); });
			filterIn.addEventListener('input', () => { qText = filterIn.value; drawLines(); });
			refBtn.addEventListener('click', fetchLogs);

			const card = E('div', { class: 'ios-card' }, [
				E('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px' }, [srcSel, sevSel, filterIn, refBtn]),
				logBox
			]);
			body.appendChild(card);
			fetchLogs();
		};

		// 5) Software & Firmware Info
		const renderSoftware = () => {
			const ovUsed = (adminRes?.overlay_used_kb || 0) / 1024;
			const ovFree = (adminRes?.overlay_free_kb || 0) / 1024;
			const ovTotal = Math.max(0.1, ovUsed + ovFree);
			const pct = Math.round((ovUsed / ovTotal) * 100);

			const fwCard = E('div', { class: 'ios-card' }, [
				E('div', { class: 'ios-card-header' }, [
					E('div', {}, [
						E('div', { class: 'ios-card-title', style: 'margin:0' }, [board?.model || 'OpenWrt Router']),
						E('div', { class: 'ios-list-sub' }, [
							`${board?.release?.description || 'OpenWrt'} · Target ${board?.release?.target || '—'} · Kernel ${board?.kernel || adminRes?.kernel || '—'}`
						])
					]),
					E('a', { class: 'btn primary', href: L.url('admin/system/flash') }, ['Upgrade Firmware Image'])
				]),
				E('div', { style: 'margin-top:8px' }, [
					E('div', { style: 'display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:4px' }, [
						E('span', { class: 'ios-list-sub' }, ['Overlay Package Flash']),
						E('strong', {}, [`${ovUsed.toFixed(1)} MB used · ${ovFree.toFixed(1)} MB free (${pct}%)`])
					]),
					E('div', { class: 'ios-progress-track' }, [
						E('div', { class: 'ios-progress-fill', style: `width:${pct}%;background:var(--ios-blue)` })
					])
				])
			]);

			const pkgCard = E('div', { class: 'ios-card' });
			const searchIn = E('input', { type: 'search', placeholder: 'Search packages (e.g. wireguard, tailscale, sqm, htop)…', style: 'flex:1;min-width:200px' });
			const pkgListEl = E('div', { class: 'ios-list', style: 'margin-top:10px' });
			let curQuery = '';

			const loadPkgs = (q) => {
				curQuery = q;
				pkgListEl.innerHTML = '<div class="ios-list-sub" style="padding:10px">Loading router packages…</div>';
				callPkgList(q).then((res) => {
					const items = res?.items || [];
					pkgListEl.innerHTML = '';
					if (!items.length) {
						pkgListEl.appendChild(E('div', { class: 'ios-empty-note' }, [
							q === '__UPDATES__' ? 'All installed packages are up to date (or run Refresh Repo Index first).' : 'No matching packages found.'
						]));
						return;
					}
					items.forEach((p) => {
						const btn = E('button', {
							type: 'button',
							class: `btn ${p.installed && !p.update ? 'cbi-button-negative' : 'primary'}`,
							style: 'padding:4px 12px;font-size:12px'
						}, [p.update ? 'Update' : (p.installed ? 'Remove' : 'Install')]);
						btn.addEventListener('click', () => {
							btn.disabled = true;
							btn.textContent = 'Running…';
							const act = (p.installed && !p.update) ? 'remove' : 'install';
							callPkgAction(act, p.name).then((r) => {
								charts.toast(r?.ok ? `${p.name} ${act}ed` : (r?.output || 'Failed'), r?.ok ? 'ok' : 'err');
								loadPkgs(curQuery);
							});
						});
						pkgListEl.appendChild(E('div', { class: 'ios-list-row' }, [
							E('div', {}, [E('strong', {}, [p.name]), E('div', { class: 'ios-list-sub' }, [`${p.version} · ${res.mgr?.toUpperCase()}`])]),
							btn
						]));
					});
				});
			};

			const installedBtn = E('button', { type: 'button', class: 'btn' }, ['Installed']);
			const updatesBtn = E('button', { type: 'button', class: 'btn' }, ['Updates']);
			const searchBtn = E('button', { type: 'button', class: 'btn primary' }, ['Search']);
			const refreshRepoBtn = E('button', { type: 'button', class: 'btn' }, ['Refresh Repo Index']);
			installedBtn.addEventListener('click', () => { searchIn.value = ''; loadPkgs(''); });
			updatesBtn.addEventListener('click', () => loadPkgs('__UPDATES__'));
			searchBtn.addEventListener('click', () => loadPkgs(searchIn.value.trim()));
			searchIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') loadPkgs(searchIn.value.trim()); });
			refreshRepoBtn.addEventListener('click', () => {
				refreshRepoBtn.disabled = true;
				refreshRepoBtn.textContent = 'Updating index…';
				callPkgAction('update', '').then((r) => {
					charts.toast(r?.ok ? 'Package index updated' : (r?.output || 'Failed'), r?.ok ? 'ok' : 'err');
				}).finally(() => { refreshRepoBtn.disabled = false; refreshRepoBtn.textContent = 'Refresh Repo Index'; });
			});

			pkgCard.appendChild(E('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [searchIn, searchBtn, installedBtn, updatesBtn, refreshRepoBtn]));
			pkgCard.appendChild(pkgListEl);

			body.appendChild(fwCard);
			body.appendChild(pkgCard);
			loadPkgs('');
		};

		const renderActive = () => {
			body.innerHTML = '';
			window.location.hash = '#' + this.activeTab;
			if (this.activeTab === 'doctor') renderDoctor();
			else if (this.activeTab === 'usb') renderUsb();
			else if (this.activeTab === 'admin') renderAdmin();
			else if (this.activeTab === 'logs') renderLogs();
			else renderSoftware();
		};

		tabs.forEach(([id, lbl]) => {
			const b = E('button', { type: 'button', 'data-tab': id, class: id === this.activeTab ? 'active' : '' }, [lbl]);
			b.addEventListener('click', () => switchTo(id));
			seg.appendChild(b);
		});

		renderActive();
		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
