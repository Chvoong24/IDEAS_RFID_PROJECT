/* Exports, restore, automatic backup into a folder the staff picks (Google Drive for desktop: the
   "podium-data" folder), and reading the asset list that the sheet's "Publish to podium" writes there. */
(function () {
  const B = MS.backup = { lastError: '', lastAt: null };
  const FORMAT = 'makerspace-reporting-backup', VERSION = 3;
  B.ASSET_FILE = 'asset-list.json';
  let timer = null;

  B.snapshot = function () {
    const a = MS.domain.all;
    return { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(),
      app: { name: MS.config.appName, version: MS.config.appVersion },
      stations: a.stations, categories: a.categories, items: a.items, locations: a.locations, reports: a.reports, notes: a.notes || [] };
  };

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = MS.h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const stamp = () => new Date().toISOString().slice(0, 10);
  B.downloadJson = () => download(`reporting-backup-${stamp()}.json`, JSON.stringify(B.snapshot()), 'application/json');

  // Spreadsheet-safe: text that starts with = + - @ could run as a formula when opened in Excel/Sheets.
  const cell = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  B.csv = function () {
    const D = MS.domain;
    const head = ['ref', 'created', 'type', 'item_kind', 'station', 'item', 'item_id', 'summary', 'details', 'status', 'reporter_id', 'anonymous', 'has_photo', 'last_update'];
    const rows = D.all.reports.slice().sort((a, b) => a.ts.localeCompare(b.ts)).map(r => {
      const it = r.itemId && D.item(r.itemId), st = r.stationId && D.station(r.stationId);
      return [r.ref, r.ts, r.type, r.itemKind || '', st ? st.name : '(general)', it ? it.name : '(general)', r.itemId || '',
        r.summary, r.details, r.status, r.anonymous ? '(anonymous)' : (r.reporterId || ''), r.anonymous ? 'yes' : 'no',
        r.photo ? 'yes' : 'no', r.history[r.history.length - 1].ts].map(cell).join(',');
    });
    return [head.join(',')].concat(rows).join('\r\n');
  };
  B.downloadCsv = () => download(`reports-${stamp()}.csv`, B.csv(), 'text/csv');

  B.parseAndValidate = function (text) {
    let d; try { d = JSON.parse(text); } catch (e) { throw new Error('That file is not a valid backup.'); }
    if (d && d.format === 'makerspace-asset-list') throw new Error('That is the asset list from the sheet, not a backup. Use "Update from sheet" instead.');
    if (!d || d.format !== FORMAT || d.version !== VERSION) throw new Error('That file is not a Reporting backup (or is from a different version).');
    for (const k of MS.store.DATA) if (!Array.isArray(d[k])) throw new Error('Backup is missing "' + k + '".');
    return d;
  };
  B.restore = async function (data) { await MS.store.replaceAll(data); await MS.store.setMeta('notes', Array.isArray(data.notes) ? data.notes : []); await MS.domain.load(); B.schedule(); };

  // ---- folder (Chrome / Edge on Windows) ----
  B.folderSupported = () => typeof window.showDirectoryPicker === 'function';
  B.folderName = async () => { const h = await MS.store.getMeta('backupDir'); return h ? h.name : null; };
  B.chooseFolder = async function () {
    const h = await window.showDirectoryPicker({ id: 'podium-data', mode: 'readwrite' });
    await MS.store.setMeta('backupDir', h);
    await B.writeNow(true);
    return h.name;
  };
  B.permission = async function (ask) {
    const h = await MS.store.getMeta('backupDir'); if (!h) return 'none';
    let p = await h.queryPermission({ mode: 'readwrite' });
    if (p !== 'granted' && ask) p = await h.requestPermission({ mode: 'readwrite' });
    return p;
  };
  B.writeNow = async function (userGesture) {
    try {
      const h = await MS.store.getMeta('backupDir'); if (!h) return false;
      if ((await B.permission(userGesture)) !== 'granted') { B.lastError = 'The backup folder needs permission again. Open Staff > Data and tap Reconnect.'; return false; }
      const text = JSON.stringify(B.snapshot());
      for (const name of ['reporting-latest.json', `reporting-${stamp()}.json`]) {
        const f = await h.getFileHandle(name, { create: true }); const w = await f.createWritable(); await w.write(text); await w.close();
      }
      B.lastAt = new Date().toISOString(); B.lastError = '';
      await MS.store.setMeta('lastBackupAt', B.lastAt);
      return true;
    } catch (e) { B.lastError = 'Backup failed: ' + (e && e.message || e); return false; }
  };
  // Called after every change; writes once things go quiet.
  B.schedule = function () {
    clearTimeout(timer);
    timer = setTimeout(() => B.writeNow(false), MS.config.autoBackupDelaySeconds * 1000);
  };
  // Read asset-list.json from the same folder (written there by the sheet's "Publish to podium").
  B.readAssetListFromFolder = async function () {
    const h = await MS.store.getMeta('backupDir');
    if (!h) throw new Error('Choose the podium-data folder first (Backup folder, above).');
    if ((await B.permission(true)) !== 'granted') throw new Error('The folder needs permission. Tap Reconnect, then try again.');
    let f;
    try { f = await (await h.getFileHandle(B.ASSET_FILE)).getFile(); }
    catch (e) { throw new Error('No ' + B.ASSET_FILE + ' in "' + h.name + '" yet. In the sheet use Makerspace > Publish to podium, and let Google Drive sync.'); }
    return B.parseAssetList(await f.text());
  };
  B.parseAssetList = function (text) {
    let d; try { d = JSON.parse(text); } catch (e) { throw new Error('That file is not valid JSON.'); }
    return MS.domain.validateAssetList(d);
  };
})();
