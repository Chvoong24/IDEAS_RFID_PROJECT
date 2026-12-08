/**
 * Makerspace Reporting - Google-hosted version (Apps Script web app). Server side.
 * Lives in the same Apps Script project as Code.gs (the Asset List "Publish" script), bound to the Asset List sheet.
 *
 * Deploy: Deploy > New deployment > Web app; Execute as: Me; Who has access: Anyone within Wesleyan.
 * Update later: Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy  (keeps the same URL).
 * First time: in the sheet, Makerspace > Set up reporting. See docs/GOOGLE_SETUP.md.
 *
 * Data: the Asset List is read live (what items ARE). Everything that happens (reports, statuses, history) goes into a
 * separate private spreadsheet "Makerspace Reports". Photos go into a private Drive folder.
 * History tabs are append-only: nothing is ever deleted.
 */

var RPT_TABS = {
  'Reports': ['ID', 'Ref', 'Time', 'Type', 'Item ID', 'Item Name', 'Item Kind', 'Station ID', 'Summary', 'Details', 'Photo File', 'Anonymous', 'Reporter Email', 'Reporter ID', 'Status', 'Updated', 'Common Report', 'Flagged Items'],
  'History': ['Time', 'Report ID', 'By', 'Kind', 'From', 'To', 'Text'],
  'Items': ['Item ID', 'Status', 'Damaged', 'Expires', 'Expires Set', 'Sheet Expires', 'Updated', 'Updated By'],
  'Item History': ['Time', 'Item ID', 'By', 'Change', 'From', 'To', 'Note'],
  'Staff': ['Email', 'Name', 'Role', 'Trainer For', 'Initials', 'Maintains'],
  'Settings': ['Key', 'Value', 'Notes'],
  'Notes': ['ID', 'Target', 'Text', 'Audience', 'Posted', 'By', 'Expires', 'Updated', 'Updated By', 'Removed'],
  'Profiles': ['Email', 'Name', 'Pronouns', 'Affiliation', 'Class Year', 'Major', 'Student ID', 'Courses Taken', 'Current Courses',
    'Confirmed For', 'Created', 'Updated', 'First Name', 'Last Name', 'Other Emails', 'Hide From Badge Lists',
    'Preferred Name', 'Thesis', 'Department', 'Teaching', 'Other Courses'],
  'Profile Links': ['ID', 'Time', 'Email', 'Other Email', 'Answer', 'Kept', 'Name'],
  'Cards': ['Card Hash', 'Last 4', 'Email', 'Linked', 'Status', 'By', 'Replaced'],
  'Card Setups': ['ID', 'Time', 'Card Hash', 'Last 4', 'Email', 'Data', 'Token Hash', 'Status', 'Confirmed'],
  'Visits': ['Time', 'Email'],
  'Awards': ['ID', 'Email', 'Badge ID', 'Badge', 'Awarded', 'By', 'Expires', 'Status', 'Note', 'Updated', 'Updated By', 'Reminded'],
  'Photos': ['Target', 'File ID', 'Updated', 'Updated By'],
  'Maintenance Log': ['ID', 'Time', 'Task ID', 'Task', 'Item ID', 'Machine', 'Station ID', 'Initials', 'Email', 'Notes', 'Status', 'Updated', 'Updated By'],
};
var RPT_KINDS = {
  equipment: ['operational', 'reported', 'out_of_service', 'missing'],
  tool: ['excess', 'sufficient', 'low', 'out'],
  consumable: ['excess', 'sufficient', 'low', 'out'],
};
var RPT_DEFAULT = { equipment: 'operational', tool: 'sufficient', consumable: 'sufficient' };
var RPT_TYPES = {
  problem: { sets: 'reported', label: 'Problem' }, missing: { sets: 'missing', label: 'Missing' }, damaged: { sets: 'damaged', label: 'Damaged' },
  tooldamaged: { flag: 'damaged', label: 'Damaged' }, low: { sets: 'low', label: 'Low' }, out: { sets: 'out', label: 'Out' },
  request: { label: 'Request' }, comment: { label: 'Comment' }, incident: { label: 'Incident' },
};
var RPT_TYPES_FOR = {
  equipment: ['problem', 'missing', 'request', 'comment'],
  tool: ['low', 'out', 'tooldamaged', 'request', 'comment'],
  consumable: ['low', 'out', 'request', 'comment'],
  general: ['problem', 'request', 'comment', 'incident'],
};
var RPT_ISSUES = ['problem', 'missing', 'damaged', 'tooldamaged', 'low', 'out'];
var RPT_REPORT_STATUSES = ['open', 'in_progress', 'resolved', 'wont_fix'];
var RPT_ROLES = ['manager', 'admin', 'owner'];
var RPT_PIN_ITER = 2000;
var RPT_TOKEN_SECONDS = 300;        // podium staff session ends after 5 idle minutes
var RPT_ASSET_CACHE_SECONDS = 120;  // sheet changes show up within 2 minutes
var RPT_PUBLIC_CLOSED_DAYS = 7;    // "Recently closed reports" on machine cards (the past week)
var RPT_CLOSED_KEEP = 300;          // closed reports sent to staff screens (all open ones are always sent)
var RPT_REPORTS_PER_HOUR = 30;         // per person (or per ID typed at the podium); staff and incident reports are exempt
var RPT_INCIDENT_MAILS_PER_HOUR = 10;  // incident emails at most this many an hour, all together

/* ---------------- web app entry ---------------- */

// The page lives in its own file, Index.html (so it can later be hosted elsewhere, e.g. the podium Raspberry Pi).
function doGet(e) {
  var page;
  try { page = HtmlService.createHtmlOutputFromFile('Index'); }
  catch (err) {
    return HtmlService.createHtmlOutput('<p style="font:16px sans-serif;max-width:560px;margin:40px auto">The IDEAS Lab app is missing its page. ' +
      'In Apps Script, add an HTML file named <b>Index</b> (File + &gt; HTML) and paste the <b>Index.html</b> file from the dist/google folder into it, then deploy a new version.</p>');
  }
  // Guard: the server code pasted into Index.html by mistake would otherwise show up as a page full of code.
  var head = ''; try { head = String(page.getContent()).slice(0, 400); } catch (err) { /* fine */ }
  if (head && !/<!DOCTYPE\s+html|<html[\s>]/i.test(head)) {
    return HtmlService.createHtmlOutput('<p style="font:16px sans-serif;max-width:560px;margin:40px auto">The IDEAS Lab app\'s <b>Index.html</b> file holds the wrong text ' +
      '(probably the server code). In Apps Script, open <b>Index.html</b>, replace everything with the <b>Index.html</b> file from the dist/google folder, save, then deploy a new version.</p>');
  }
    return page.setTitle('IDEAS Lab Reporting').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------------- small helpers ---------------- */

function rptProps_() { return PropertiesService.getScriptProperties(); }
function rptBook_() {
  var id = rptProps_().getProperty('REPORTS_ID');
  if (!id) throw new Error('Reporting is not set up yet. In the Asset List sheet: Makerspace > Set up reporting.');
  return SpreadsheetApp.openById(id);
}
function rptAssetBook_() { return SpreadsheetApp.openById(rptProps_().getProperty('ASSET_ID')); }
function rptNow_() { return new Date().toISOString(); }
function rptStr_(v) { return String(v == null ? '' : v).trim(); }

// A tab as a list of objects keyed by header; each object remembers its sheet row.
function rptTable_(book, name) {
  var sh = book.getSheetByName(name);
  if (!sh) throw new Error('The Makerspace Reports spreadsheet is missing its "' + name + '" tab.');
  var v = sh.getDataRange().getDisplayValues(), head = v[0] || [], rows = [];
  for (var r = 1; r < v.length; r++) {
    var o = { _row: r + 1 }, any = false;
    for (var c = 0; c < head.length; c++) { o[head[c]] = v[r][c]; if (v[r][c] !== '') any = true; }
    if (any) rows.push(o);
  }
  return { sheet: sh, head: head, rows: rows };
}
// Adds a missing tab (for spreadsheets set up before that tab existed), then any missing columns.
function rptEnsureTab_(book, name) {
  if (!book.getSheetByName(name)) {
    var sh = book.insertSheet(name), head = RPT_TABS[name];
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat('@');
    sh.setFrozenRows(1);
  }
  rptEnsureCols_(book, name);
}
// Adds any missing header columns to an existing tab (for spreadsheets set up before a column existed).
function rptEnsureCols_(book, name) {
  var sh = book.getSheetByName(name), want = RPT_TABS[name];
  var have = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getDisplayValues()[0];
  want.forEach(function (h) {
    if (have.indexOf(h) >= 0) return;
    var col = have.filter(String).length + 1;
    sh.getRange(1, col).setValue(h).setFontWeight('bold');
    sh.getRange(1, col, sh.getMaxRows(), 1).setNumberFormat('@');
    have = have.filter(String).concat([h]);
  });
}
function rptAppend_(t, obj) {
  t.sheet.appendRow(t.head.map(function (h) { return obj[h] == null ? '' : String(obj[h]); }));
}
function rptAppendMany_(t, objs) {   // many rows in one write (fast for imports)
  if (!objs.length) return;
  t.sheet.getRange(t.sheet.getLastRow() + 1, 1, objs.length, t.head.length).setValues(objs.map(function (o) { return t.head.map(function (h) { return o[h] == null ? '' : String(o[h]); }); }));
}
function rptUpdate_(t, row, obj) {
  t.head.forEach(function (h, i) { if (h in obj) t.sheet.getRange(row._row, i + 1).setValue(obj[h] == null ? '' : String(obj[h])); });
}
function rptSettings_(book) {
  var s = {};
  rptTable_(book, 'Settings').rows.forEach(function (r) { s[r.Key] = r.Value; });
  return s;
}
function rptLocked_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ---------------- the Asset List, read live ---------------- */

// MSDS rows whose Link is a PDF file name (from LAB OPERATIONS/Safety/MSDS): find that PDF in Drive and link to it.
function rptMsdsFiles_(list) {
  (list.msds || []).forEach(function (d) {
    if (!d.file || d.link) return;
    try {
      var it = DriveApp.getFilesByName(d.file), found = null;
      while (it.hasNext() && !found) { var f = it.next(); if (!f.isTrashed || !f.isTrashed()) found = f; }
      if (found) d.link = 'https://drive.google.com/file/d/' + found.getId() + '/view';
      else list.warnings.push(d.id + ': no file named "' + d.file + '" was found in Google Drive.');
    } catch (e) { list.warnings.push(d.id + ': could not look up "' + d.file + '" in Drive (' + (e.message || e) + ').'); }
  });
}

function rptAssets_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('assets:v3');
  if (hit) return JSON.parse(hit);
  var book = rptAssetBook_(), read = function () {
    var tables = {};
    tables = assetTables_(book);
    var res = buildAssetList(tables, { now: rptNow_(), sheetId: book.getId(), sheetName: book.getName() });
    rptMsdsFiles_(res.list);
    return res;
  };
  var res = read();
  if (res.assignments.length) {          // new rows: give them their permanent IDs now
    rptLocked_(function () { res.assignments.forEach(function (a) { book.getSheetByName(a.tab).getRange(a.row + 1, a.col + 1).setValue(a.id); }); });
    res = read();
  }
  try { cache.put('assets:v3', JSON.stringify(res.list), RPT_ASSET_CACHE_SECONDS); } catch (e) { /* too big to cache: fine */ }
  return res.list;
}

// Any edit to the Asset List clears the saved copy, so the next page load reads the sheet fresh.
// (A "simple trigger": Google runs it automatically on every edit; no setup needed.)
function onEdit(e) {
  // This script lives inside the Asset List, so only edits there run this.
  try { CacheService.getScriptCache().remove('assets:v3'); } catch (err) { /* never block an edit */ }
}

/* ---------------- who is calling ---------------- */

function rptWho_(token, book, settings) {
  var email = rptStr_(Session.getActiveUser().getEmail()).toLowerCase();
  var staff = null;
  rptTable_(book, 'Staff').rows.forEach(function (r) { if (rptProfileEmail_(r.Email) === email && email) staff = r; });
  var podium = rptStr_(settings.PodiumAccounts).toLowerCase().split(/[,;\s]+/).filter(String).indexOf(email) >= 0;
  var role = staff ? rptStr_(staff.Role).toLowerCase() : '';
  if (RPT_ROLES.indexOf(role) < 0) role = '';
  var me = { email: email, name: staff ? (staff.Name || email) : '', role: role, isPodium: podium, needsId: podium || !email, viaPin: false, staff: false, by: email || 'podium' };
  if (role && !podium) { me.staff = true; me.by = email; }
  if (token) {
    var t = CacheService.getScriptCache().get('tok:' + token);
    if (t) {
      t = JSON.parse(t);
      if (t.email === email) {
        CacheService.getScriptCache().put('tok:' + token, JSON.stringify(t), RPT_TOKEN_SECONDS);   // still active: extend
        me.staff = true; me.viaPin = true; me.by = t.initials; me.name = t.name || t.initials; if (!me.role) me.role = 'manager';
      }
    }
  }
  return me;
}
function rptNeedStaff_(me) { if (!me.staff) throw new Error('Staff only. Unlock the staff area first.'); }

/* ---------------- state sent to the screens ---------------- */

function rptState_(me, book, settings) {
  var assets = rptAssets_();
  // Staff-only stations (Stations tab "Staff Only", e.g. In-House) and everything that lives only there are left out for students.
  var hiddenSt = {}, hiddenItem = {};
  if (!me.staff) {
    (assets.stations || []).forEach(function (st) { if (st.staffOnly) hiddenSt[st.id] = 1; });
    assets.items.forEach(function (it) {
      var ids = it.stationIds && it.stationIds.length ? it.stationIds : (it.stationId ? [it.stationId] : []);
      if (ids.length && ids.every(function (x) { return hiddenSt[x]; })) hiddenItem[it.id] = 1;
    });
  }
  var itemRows = {}; rptTable_(book, 'Items').rows.forEach(function (r) { itemRows[r['Item ID']] = r; });
  var ih = {};
  if (me.staff) rptTable_(book, 'Item History').rows.forEach(function (r) {
    var e = { id: r._row, ts: r.Time, by: r.By, note: r.Note };
    if (r.Change === 'damaged') { e.flag = 'damaged'; e.on = r.To === 'TRUE'; }
    else if (r.Change === 'expires') { e.field = 'expires'; e.fromValue = r.From; e.toValue = r.To; }
    else { e.from = r.From; e.to = r.To; }
    (ih[r['Item ID']] = ih[r['Item ID']] || []).push(e);
  });
  var items = assets.items.filter(function (it) { return !hiddenItem[it.id]; }).map(function (it, i) {
    var s = itemRows[it.id], o = JSON.parse(JSON.stringify(it));
    o.sheetOrder = assets.items.indexOf(it) + 1;
    o.status = s && RPT_KINDS[it.kind].indexOf(s.Status) >= 0 ? s.Status : RPT_DEFAULT[it.kind];
    o.damaged = !!(s && s.Damaged === 'TRUE');
    var sheetExp = it.expires || '';
    // most recent change wins: the tablet's date is kept until the sheet's date changes
    o.expires = s && s['Expires Set'] === 'TRUE' && s['Sheet Expires'] === sheetExp ? s.Expires : sheetExp;
    o.statusHistory = (ih[it.id] || []).slice(-10);
    if (!me.staff && (it.kind === 'tool' || it.kind === 'consumable')) delete o.link;   // the purchase link ([link] column) is for staff only
    o.retired = false;
    return o;
  });
  var hist = {};
  if (me.staff) rptTable_(book, 'History').rows.forEach(function (r) {
    (hist[r['Report ID']] = hist[r['Report ID']] || []).push({ id: r._row, ts: r.Time, by: r.By, kind: r.Kind, from: r.From, to: r.To, text: r.Text });
  });
  var rows = rptTable_(book, 'Reports').rows, reports = [];
  rows.forEach(function (r) {
    var open = r.Status === 'open' || r.Status === 'in_progress';
    // Students see open issues, and issues closed in the last RPT_PUBLIC_CLOSED_DAYS days (summary only).
    var recentClosed = !open && rptStr_(r.Updated || r.Time) >= new Date(Date.now() - RPT_PUBLIC_CLOSED_DAYS * 864e5).toISOString();
    if (!me.staff && !((open || recentClosed) && RPT_ISSUES.indexOf(r.Type) >= 0)) return;
    if (!me.staff && (hiddenItem[r['Item ID']] || hiddenSt[r['Station ID']])) return;
    var o = { id: r.ID, ref: r.Ref, ts: r.Time, type: r.Type, itemId: r['Item ID'] || null, itemName: r['Item Name'], itemKind: r['Item Kind'] || null,
      stationId: r['Station ID'] || null, summary: r.Summary, status: r.Status, updated: rptStr_(r.Updated || ''), history: [],
      commonId: r['Common Report'] || null, flagged: r['Flagged Items'] ? String(r['Flagged Items']).split(',') : [] };
    if (me.staff) {
      o.details = r.Details; o.hasPhoto = !!r['Photo File']; o.anonymous = r.Anonymous === 'TRUE';
      o.reporterEmail = o.anonymous ? '' : r['Reporter Email']; o.reporterId = o.anonymous ? '' : r['Reporter ID'];
      o.history = hist[r.ID] || [];
    }
    reports.push(o);
  });
  // Staff notes: students get the ones showing now (for everyone); staff get all, minus old ended ones.
  var notes = [], cutoff = new Date(Date.now() - 36e5 * 24).toISOString().slice(0, 10), oldKeep = 60;
  if (book.getSheetByName('Notes')) rptTable_(book, 'Notes').rows.forEach(function (r) {
    var n = { id: r.ID, target: r.Target, text: r.Text, audience: r.Audience === 'staff' ? 'staff' : 'everyone', ts: r.Posted, by: r.By,
      expires: r.Expires || '', updated: r.Updated || '', updatedBy: r['Updated By'] || '', removed: r.Removed === 'TRUE' };
    var live = !n.removed && (!n.expires || n.expires >= cutoff);
    if (!me.staff) { if (!live || n.audience === 'staff' || hiddenItem[n.target] || hiddenSt[String(n.target).replace(/^station:/, '')]) return; delete n.by; delete n.updatedBy; }
    notes.push(n);
  });
  if (me.staff && notes.length > oldKeep) notes = notes.filter(function (n, i) { return (!n.removed && (!n.expires || n.expires >= cutoff)) || i >= notes.length - oldKeep; });
  // Your own profile (never anyone else's), plus the course and semester lists for the profile form.
  var profile = null;
  var sameName = [];
  if (me.email && !me.isPodium && book.getSheetByName('Profiles')) {
    var pr = rptFindProfile_(book, me.email); if (pr) { profile = rptProfileOut_(pr, true); sameName = rptMyDupes_(book, me); }
  }
  // Badges: your own awards; for each badge, how many hold it and their first names (public, as agreed).
  var badgeInfo = rptBadgeInfo_(book, me);
  if (me.staff) {
    rptEnsureCols_(book, 'Staff');
    me.canAward = (assets.badges || []).filter(function (b) { return rptCanAward_(me, b, book); }).map(function (b) { return b.id; });
  }
  var maint = me.staff ? rptMaintState_(book, assets) : null;
  if (me.staff) {   // keep the payload small: every open report, plus the most recent closed ones
    var closed = reports.filter(function (o) { return !(o.status === 'open' || o.status === 'in_progress'); });
    if (closed.length > RPT_CLOSED_KEEP) {
      var keep = {}; closed.slice(-RPT_CLOSED_KEEP).forEach(function (o) { keep[o.id] = 1; });
      reports = reports.filter(function (o) { return o.status === 'open' || o.status === 'in_progress' || keep[o.id]; });
    }
  }
  return {
    me: me, schedule: assets.schedule || [], stations: (assets.stations || []).filter(function (st) { return !hiddenSt[st.id]; }), categories: assets.categories, locations: assets.locations, items: items, reports: reports,
    commonReports: assets.commonReports || [], notes: notes,
    profile: profile, sameName: sameName, courses: assets.courses || [], semesters: assets.semesters || [],
    photos: rptPhotoIndex_(book, hiddenItem, hiddenSt),
    msds: rptMsdsList_(assets, hiddenItem),
    badges: assets.badges || [], myAwards: badgeInfo.mine, badgeHolders: badgeInfo.holders, maintenance: maint, calendly: rptCalState_(me, assets),
    warnings: me.staff ? assets.warnings : [], publishedAt: assets.publishedAt,
    settings: { expiryWarnDays: parseInt(settings.ExpiryWarnDays, 10) || 30,
      reportsUrl: me.staff && me.role !== 'manager' ? book.getUrl() : '', assetUrl: me.staff ? rptAssetBook_().getUrl() : '' },
  };
}

// Safety data sheets everyone may see. A sheet linked only from staff-only items is left out for students.
function rptMsdsList_(assets, hiddenItem) {
  var used = {}, seen = {};
  assets.items.forEach(function (it) { (it.msds || []).forEach(function (id) { used[id] = 1; if (!hiddenItem[it.id]) seen[id] = 1; }); });
  return (assets.msds || []).filter(function (d) { return seen[d.id] || !used[d.id]; });
}

function api_getState(token) {
  var book = rptBook_(), settings = rptSettings_(book);
  return rptState_(rptWho_(token, book, settings), book, settings);
}
function api_refresh(token) {
  CacheService.getScriptCache().remove('assets:v3');
  return api_getState(token);
}

/* ---------------- item state changes ---------------- */

function rptSetItem_(book, item, changes, by, note) {
  var t = rptTable_(book, 'Items'), row = null;
  t.rows.forEach(function (r) { if (r['Item ID'] === item.id) row = r; });
  var cur = { Status: row && RPT_KINDS[item.kind].indexOf(row.Status) >= 0 ? row.Status : RPT_DEFAULT[item.kind], Damaged: row ? row.Damaged || 'FALSE' : 'FALSE' };
  var h = rptTable_(book, 'Item History'), now = rptNow_(), changed = false, upd = { Updated: now, 'Updated By': by };
  if (changes.status != null && changes.status !== cur.Status) {
    if (RPT_KINDS[item.kind].indexOf(changes.status) < 0) throw new Error('Status "' + changes.status + '" does not apply to this item.');
    upd.Status = changes.status; changed = true;
    rptAppend_(h, { Time: now, 'Item ID': item.id, By: by, Change: 'status', From: cur.Status, To: changes.status, Note: note || '' });
  }
  if (changes.damaged != null && (changes.damaged ? 'TRUE' : 'FALSE') !== cur.Damaged) {
    upd.Damaged = changes.damaged ? 'TRUE' : 'FALSE'; changed = true;
    rptAppend_(h, { Time: now, 'Item ID': item.id, By: by, Change: 'damaged', From: cur.Damaged, To: upd.Damaged, Note: note || '' });
  }
  if (changes.expires != null) {
    upd.Expires = changes.expires; upd['Expires Set'] = 'TRUE'; upd['Sheet Expires'] = item.expires || ''; changed = true;
    rptAppend_(h, { Time: now, 'Item ID': item.id, By: by, Change: 'expires', From: changes.fromExpires || '', To: changes.expires, Note: note || '' });
  }
  if (!changed) return false;
  if (!row) { upd['Item ID'] = item.id; if (!upd.Status) upd.Status = cur.Status; if (!upd.Damaged) upd.Damaged = cur.Damaged; rptAppend_(t, upd); }
  else rptUpdate_(t, row, upd);
  return true;
}
function rptItem_(id) {
  var it = null; rptAssets_().items.forEach(function (x) { if (x.id === id) it = x; });
  if (!it) throw new Error('No item ' + id + ' in the Asset List.');
  return it;
}
function rptCurrentStatus_(book, item) {
  var s = null; rptTable_(book, 'Items').rows.forEach(function (r) { if (r['Item ID'] === item.id) s = r; });
  return s && RPT_KINDS[item.kind].indexOf(s.Status) >= 0 ? s.Status : RPT_DEFAULT[item.kind];
}

/* ---------------- reports ---------------- */

function api_createReport(input, token) {
  input = input || {};
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  var type = rptStr_(input.type), T = RPT_TYPES[type];
  if (!T) throw new Error('Unknown kind of report.');
  var item = input.itemId ? rptItem_(rptStr_(input.itemId)) : null;
  if (RPT_TYPES_FOR[item ? item.kind : 'general'].indexOf(type) < 0) throw new Error('That kind of report does not apply here.');
  if (item && type === 'low') {   // same rule as the page: no Low level written = no "Running low" (straight to none left / missing)
    var lv = item.levels || {}, anyLv = Object.keys(lv).some(function (k) { return lv[k]; });
    if (anyLv && !lv.low) throw new Error('That kind of report does not apply here.');
  }
  var summary = rptStr_(input.summary).slice(0, 120), details = rptStr_(input.details).slice(0, 2000);
  if (!summary) throw new Error('Please say briefly what is going on.');
  var rid = rptStr_(input.reporterId), swiped = me.needsId ? rptSwipeWho_(input.swipe) : '';   // swiped in at the podium: tied to that person
  if (me.needsId && !swiped && !/^[A-Za-z0-9-]{3,32}$/.test(rid)) throw new Error('Please enter your ID number (3 to 32 letters or digits), or scan your card.');
  if (!me.needsId || swiped) rid = '';
  var stationId = item ? (item.stationId || '') : rptStr_(input.stationId);
  if (type === 'incident') {   // any number of stations (or none), only real ones
    var known = {}; (rptAssets_().stations || []).forEach(function (st) { known[st.id] = st.name; });
    stationId = rptList_(stationId).filter(function (x, i, a) { return known[x] && a.indexOf(x) === i; }).join(',');
    details = rptStr_(input.details).slice(0, 4000);
  }
  // A common report (Common Reports tab) must be a Problem and belong where it was sent from.
  var cr = null;
  if (input.commonId) {
    (rptAssets_().commonReports || []).forEach(function (c) { if (c.id === rptStr_(input.commonId)) cr = c; });
    var fits = cr && type === 'problem' && (cr.on === 'machine' ? !!item && cr.itemIds.indexOf(item.id) >= 0 : !item && cr.stationId === stationId);
    if (!fits) throw new Error('That report is no longer offered here. Please go back and try again.');
  }
  var flagged = cr && cr.on === 'station' ? cr.itemIds.slice() : [];
  rptRateLimit_(swiped ? { email: swiped } : me, rid, type);
  return rptLocked_(function () {
    if (cr) rptEnsureCols_(book, 'Reports');
    var id = Utilities.getUuid(), ref = id.replace(/-/g, '').slice(0, 6).toUpperCase(), now = rptNow_();
    var photoId = '';
    if (input.photo) {
      var m = /^data:(image\/[a-z]+);base64,(.+)$/.exec(String(input.photo));
      if (!m || m[2].length > 3000000) throw new Error('That photo could not be used.');
      var folder = DriveApp.getFolderById(rptProps_().getProperty('PHOTOS_ID'));
      photoId = folder.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], ref + '.jpg')).getId();
    }
    rptAppend_(rptTable_(book, 'Reports'), { ID: id, Ref: ref, Time: now, Type: type, 'Item ID': item ? item.id : '', 'Item Name': item ? item.name : '',
      'Item Kind': item ? item.kind : '', 'Station ID': stationId, Summary: summary, Details: details, 'Photo File': photoId,
      Anonymous: input.anonymous ? 'TRUE' : 'FALSE', 'Reporter Email': swiped || me.email, 'Reporter ID': rid, Status: 'open', Updated: now,
      'Common Report': cr ? cr.id : '', 'Flagged Items': flagged.join(',') });
    rptAppend_(rptTable_(book, 'History'), { Time: now, 'Report ID': id, By: me.isPodium ? 'podium' : 'reporter', Kind: 'created' });
    // Issue reports change the item right away, only ever toward "worse". Staff set it back.
    var why = T.label + ' reported (' + ref + ')';
    if (item && T.sets) {
      var order = RPT_KINDS[item.kind], cur = rptCurrentStatus_(book, item);
      if (order.indexOf(T.sets) > order.indexOf(cur)) rptSetItem_(book, item, { status: T.sets }, 'system', why);
    }
    if (item && T.flag === 'damaged') rptSetItem_(book, item, { damaged: true }, 'system', why);
    flagged.forEach(function (x) {   // a station-wide common report flags its machines
      var m = rptItem_(x);
      if (rptCurrentStatus_(book, m) === 'operational') rptSetItem_(book, m, { status: 'reported' }, 'system', 'Station report: ' + summary + ' (' + ref + ')');
    });
    if (type === 'incident') rptIncidentEmail_(book, settings, { id: id, ref: ref, summary: summary, details: details, stationId: stationId,
      anonymous: !!input.anonymous, email: me.email, rid: rid, photo: !!photoId });
    return { id: id, ref: ref, state: rptState_(me, book, settings) };
  });
}

// At most RPT_REPORTS_PER_HOUR reports in any hour from one person: by account, or at the shared podium by the ID typed.
// Staff are not limited, and incident reports are never refused (safety comes first).
function rptRateLimit_(me, rid, type) {
  if (me.staff || type === 'incident') return;
  var key = 'rl:' + (me.needsId ? 'id:' + String(rid).toLowerCase() : 'em:' + me.email), cache = CacheService.getScriptCache(), now = Date.now();
  var times = []; try { times = JSON.parse(cache.get(key) || '[]'); } catch (e) { times = []; }
  times = times.filter(function (t) { return now - t < 3600 * 1000; });
  if (times.length >= RPT_REPORTS_PER_HOUR) throw new Error('You have sent ' + RPT_REPORTS_PER_HOUR + ' reports in the last hour, the most allowed. Please wait a while, or tell a staff member in person.');
  times.push(now);
  cache.put(key, JSON.stringify(times), 3600);
}

// Emails a new incident report to the Settings "IncidentEmail" addresses, or to everyone with the Owner role on the
// Staff tab. Anonymous reports say "Anonymous" and nothing else about the reporter. A failed email never loses the report.
function rptIncidentEmail_(book, settings, r) {
  try {
    var to = rptList_(String(settings.IncidentEmail || '').replace(/;/g, ','));
    if (!to.length) rptTable_(book, 'Staff').rows.forEach(function (x) { if (rptStr_(x.Role).toLowerCase() === 'owner' && x.Email) to.push(rptStr_(x.Email)); });
    if (!to.length) return;
    var names = {}; (rptAssets_().stations || []).forEach(function (st) { names[st.id] = st.name; });
    var stations = rptList_(r.stationId).map(function (x) { return names[x] || x; }).join(', ') || 'Not at a station';
    var url = ScriptApp.getService().getUrl();
    // Privacy: no details, injury information or reporter in the email, only where and a link (sign-in required).
    var cache = CacheService.getScriptCache(), sent = parseInt(cache.get('incmail:count'), 10) || 0;
    if (sent >= RPT_INCIDENT_MAILS_PER_HOUR) return;   // stops an email flood; reports are still saved and shown on the Dashboard
    cache.put('incmail:count', String(sent + 1), 3600);
    MailApp.sendEmail({ to: to.join(','), subject: 'IDEAS Lab: new incident report (' + r.ref + ')',
      body: 'A new incident report was filed (ref ' + r.ref + ', station: ' + stations + ').\n\n' +
        'For privacy, the details are only in the app.' + (url ? ' Open it (Wesleyan sign-in needed):\n' + url + '?r=' + r.id : ' Open the staff area to read it.') });
  } catch (e) { console.error('Incident email failed: ' + e); }
}

function api_updateReport(reportId, change, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me); change = change || {};
  return rptLocked_(function () {
    var t = rptTable_(book, 'Reports'), row = null;
    t.rows.forEach(function (r) { if (r.ID === reportId) row = r; });
    if (!row) throw new Error('Report not found.');
    var now = rptNow_(), text = rptStr_(change.text).slice(0, 2000), changed = false, h = rptTable_(book, 'History');
    if (change.status && change.status !== row.Status) {
      if (RPT_REPORT_STATUSES.indexOf(change.status) < 0) throw new Error('Unknown report status.');
      rptAppend_(h, { Time: now, 'Report ID': reportId, By: me.by, Kind: 'status', From: row.Status, To: change.status, Text: text });
      rptUpdate_(t, row, { Status: change.status, Updated: now }); changed = true;
    } else if (text) {
      rptAppend_(h, { Time: now, 'Report ID': reportId, By: me.by, Kind: 'note', Text: text });
      rptUpdate_(t, row, { Updated: now }); changed = true;
    }
    return { changed: changed, state: rptState_(me, book, settings) };
  });
}

function api_setStatus(itemId, status, note, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  var item = rptItem_(itemId);
  return rptLocked_(function () {
    var changed = rptSetItem_(book, item, { status: status }, me.by, rptStr_(note).slice(0, 300));
    return { changed: changed, state: rptState_(me, book, settings) };
  });
}
// Station-wide report fixed: set its flagged machines back to Operational. Skips machines staff set to something else,
// and machines that have another open problem report of their own.
function api_clearFlagged(reportId, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  return rptLocked_(function () {
    var rows = rptTable_(book, 'Reports').rows, rep = null;
    rows.forEach(function (r) { if (r.ID === reportId) rep = r; });
    if (!rep) throw new Error('Report not found.');
    var flagged = rep['Flagged Items'] ? String(rep['Flagged Items']).split(',') : [], result = { cleared: [], kept: [] };
    var touches = function (r, x) { return r['Item ID'] === x || (r['Flagged Items'] ? String(r['Flagged Items']).split(',') : []).indexOf(x) >= 0; };
    flagged.forEach(function (x) {
      var m = null; rptAssets_().items.forEach(function (it) { if (it.id === x) m = it; });
      if (!m) return;
      var cur = rptCurrentStatus_(book, m);
      var other = rows.some(function (r) { return r.ID !== reportId && (r.Status === 'open' || r.Status === 'in_progress') && RPT_ISSUES.indexOf(r.Type) >= 0 && touches(r, x); });
      if (cur !== 'reported') result.kept.push({ name: m.name, why: cur === 'operational' ? 'already Operational' : 'it is ' + cur.replace(/_/g, ' ') });
      else if (other) result.kept.push({ name: m.name, why: 'it has its own open report' });
      else { rptSetItem_(book, m, { status: 'operational' }, me.by, 'Cleared with station report ' + rep.Ref); result.cleared.push(m.name); }
    });
    return { result: result, state: rptState_(me, book, settings) };
  });
}
/* ---------------- profiles ---------------- */
var RPT_AFFILIATIONS = ['Student', 'Faculty', 'Staff', 'Not affiliated'];
var RPT_ADMINS = ['admin', 'owner'];
function rptList_(v) { return rptStr_(v).split(',').map(function (x) { return x.trim(); }).filter(String); }
// A student whose class year has ended (after that spring's last day, or May 31) counts as graduated. Worked out, not stored.
function rptGraduated_(r, assets) {
  var y = rptStr_(r['Class Year']); if (rptStr_(r.Affiliation) !== 'Student' || !/^\d{4}$/.test(y)) return false;
  var end = y + '-05-31'; (((assets || (rptGraduated_.memo = rptGraduated_.memo || rptAssets_())).semesters) || []).forEach(function (s) { if (/spring/i.test(s.name) && s.end.slice(0, 4) === y) end = s.end; });
  return rptToday_() > end;
}
function rptProfileOut_(r, withId) {
  var first = r['First Name'] || r.Name || '', last = r['First Name'] ? (r['Last Name'] || '') : '';   // older rows: only Name
  var o = { email: rptProfileEmail_(r.Email), firstName: first, lastName: last, name: (first + ' ' + last).trim(),
    pronouns: r.Pronouns, affiliation: r.Affiliation === 'Other' ? 'Not affiliated' : r.Affiliation, classYear: r['Class Year'],
    major: r.Major, coursesTaken: rptList_(r['Courses Taken']), coursesCurrent: rptList_(r['Current Courses']),
    confirmedFor: r['Confirmed For'] || '', created: r.Created, updated: r.Updated, otherEmails: rptOtherEmails_(r),
    hideFromBadges: rptStr_(r['Hide From Badge Lists']).toUpperCase() === 'TRUE', graduated: rptGraduated_(r),
    preferred: rptStr_(r['Preferred Name']), thesis: rptStr_(r.Thesis).toUpperCase() === 'TRUE', department: rptStr_(r.Department),
    teaching: rptList_(r.Teaching), otherCourses: rptStr_(r['Other Courses']) };
  if (withId) o.studentId = r['Student ID'] || '';
  return o;
}
// The semester we are in (or the last one that started), by the Semesters tab; null if none has started.
function rptCurrentSemester_(assets) {
  var d = new Date(), today = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2), cur = null;
  (assets.semesters || []).forEach(function (s) { if (s.start <= today) cur = s; });
  return cur;
}
// Year in school, stored as the graduation year so it moves up by itself. The school year ends with the spring
// semester (its End date on the Semesters tab), or May 31 if there is none for that year.
var RPT_STANDINGS = ['Freshman', 'Sophomore', 'Junior', 'Senior'];
function rptSchoolYearEnd_(assets, today) {
  var y = +today.slice(0, 4), roll = y + '-05-31';
  (assets.semesters || []).forEach(function (s) { if (/spring/i.test(s.name) && s.end.slice(0, 4) === String(y)) roll = s.end; });
  return today > roll ? y + 1 : y;
}
function rptToday_() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
// One profile per email. If the Profiles tab ends up with two rows for the same email (different capitals or spaces,
// "mailto:", or a row pasted by hand), merge them into the first row: the newest non-blank value wins for each field,
// course lists are combined, Created is the earliest. Writes only when there is something to merge or tidy.
// Several rows for one person -> one row: the newest non-blank value per field (by Updated, then row order),
// the earliest Created, course lists and Other Emails combined.
function rptMergeRowValues_(head, rows) {
  var ui = head.indexOf('Updated'), ci = head.indexOf('Created');
  var time = function (x) { if (x instanceof Date) return x.getTime(); var t = Date.parse(rptStr_(x)); return isNaN(t) ? 0 : t; };
  var g = rows.map(function (r, i) { return { row: r, i: i }; }).sort(function (a, b) { return (ui >= 0 ? time(a.row[ui]) - time(b.row[ui]) : 0) || a.i - b.i; });
  var out = head.map(function (h, c) { var val = ''; g.forEach(function (x) { if (rptStr_(x.row[c]) !== '') val = x.row[c]; }); return val; });
  if (ci >= 0) { var cs = g.map(function (x) { return x.row[ci]; }).filter(function (x) { return rptStr_(x) !== ''; }).sort(function (a, b) { return time(a) - time(b); }); if (cs.length) out[ci] = cs[0]; }
  ['Courses Taken', 'Other Emails'].forEach(function (name) { var k = head.indexOf(name); if (k < 0) return;
    var all = []; g.forEach(function (x) { rptStr_(x.row[k]).split(/[,;]\s*/).map(rptStr_).filter(String).forEach(function (c) { if (all.indexOf(c) < 0) all.push(c); }); }); out[k] = all.join(','); });
  return out;
}
function rptProfileEmail_(v) { return rptStr_(v).replace(/^mailto:/i, '').replace(/\s+/g, '').toLowerCase(); }
function rptMergeProfiles_(book) {
  var sh = book.getSheetByName('Profiles'); if (!sh) return 0;
  var v = sh.getDataRange().getValues(), head = v[0] || [], rest = v.slice(1), ei = head.indexOf('Email');
  if (ei < 0 || !rest.length) return 0;
  var col = function (n) { return head.indexOf(n); }, ui = col('Updated'), ci = col('Created');
  var time = function (x) { if (x instanceof Date) return x.getTime(); var t = Date.parse(rptStr_(x)); return isNaN(t) ? 0 : t; };
  var groups = {}, order = [], blank = [], tidy = false;
  rest.forEach(function (row, i) {
    if (row.every(function (x) { return rptStr_(x) === ''; })) return;
    var e = rptProfileEmail_(row[ei]);
    if (!e) { blank.push(row); return; }
    if (e !== row[ei]) tidy = true;
    if (!groups[e]) { groups[e] = []; order.push(e); }
    groups[e].push({ row: row, i: i });
  });
  var dupes = order.filter(function (e) { return groups[e].length > 1; }).length;
  if (!dupes && !tidy) return 0;
  var merged = order.map(function (e) {
    var out = rptMergeRowValues_(head, groups[e].map(function (x) { return x.row; }));
    out[ei] = e;
    return out;
  }).concat(blank);
  sh.getRange(2, 1, rest.length, head.length).clearContent();
  if (merged.length) sh.getRange(2, 1, merged.length, head.length).setValues(merged);
  return dupes;
}
// ---------- Same name, different email: ask the person, and merge if they say it's them ----------
// Profiles can carry extra sign-in emails in "Other Emails" (comma-separated): signing in with any of them opens the same
// profile, and badges awarded to any of them count. Answers are kept on the "Profile Links" tab, so nobody is asked twice.
// Merges are trusted (no approval step); the Owner gets an email afterwards to check.
function rptNameKey_(r) {
  var f = rptStr_(r['First Name'] || r.Name), l = rptStr_(r['First Name']) ? rptStr_(r['Last Name']) : '';
  return (f + ' ' + l).toLowerCase().replace(/\s+/g, ' ').trim();
}
function rptOtherEmails_(r) { return rptStr_(r['Other Emails']).split(/[,;\s]+/).map(rptProfileEmail_).filter(String); }
function rptEmailsOf_(r) { return [rptProfileEmail_(r.Email)].concat(rptOtherEmails_(r)); }
function rptFindProfile_(book, email) {   // the profile row for this sign-in email (its own row, or a row listing it in Other Emails)
  if (!email || !book.getSheetByName('Profiles')) return null;
  var t = rptTable_(book, 'Profiles'), own = null, alias = null;
  t.rows.forEach(function (r) { if (rptProfileEmail_(r.Email) === email) own = r; else if (rptOtherEmails_(r).indexOf(email) >= 0) alias = r; });
  return own || alias;
}
function rptAliasMap_(book) {   // other email -> main email
  var m = {}; if (!book.getSheetByName('Profiles')) return m;
  rptTable_(book, 'Profiles').rows.forEach(function (r) { var main = rptProfileEmail_(r.Email); rptOtherEmails_(r).forEach(function (e) { m[e] = main; }); });
  return m;
}
function rptMask_(email) { var p = String(email).split('@'), u = p[0] || ''; return (u.length > 4 ? u.slice(0, 2) + '•••' + u.slice(-2) : u.slice(0, 1) + '•••') + '@' + (p[1] || ''); }
function rptPairKey_(a, b) { return [a, b].sort().join('|'); }
function rptLinkAnswers_(book) {
  var done = {}; if (!book.getSheetByName('Profile Links')) return done;
  rptTable_(book, 'Profile Links').rows.forEach(function (r) { done[rptPairKey_(rptProfileEmail_(r.Email), rptProfileEmail_(r['Other Email']))] = r.Answer; });
  return done;
}
// Every same-name pair nobody has answered yet (for the staff People page, and for asking each person).
function rptDupePairs_(book) {
  if (!book.getSheetByName('Profiles')) return [];
  var byName = {}, done = rptLinkAnswers_(book), out = [];
  rptTable_(book, 'Profiles').rows.forEach(function (r) { var k = rptNameKey_(r), e = rptProfileEmail_(r.Email);
    if (k.indexOf(' ') < 0 || !e) return;   // needs a first and last name
    (byName[k] = byName[k] || []).push({ email: e, name: (rptStr_(r['First Name'] || r.Name) + ' ' + rptStr_(r['First Name'] ? r['Last Name'] : '')).trim(), row: r }); });
  Object.keys(byName).forEach(function (k) { var g = byName[k];
    for (var i = 0; i < g.length; i++) for (var j = i + 1; j < g.length; j++) if (!done[rptPairKey_(g[i].email, g[j].email)]) out.push([g[i], g[j]]); });
  return out;
}
function rptMyDupes_(book, me) {   // for the signed-in person: the other profiles with their name (email masked)
  var row = rptFindProfile_(book, me.email); if (!row) return [];
  var mine = rptProfileEmail_(row.Email);
  return rptDupePairs_(book).filter(function (p) { return p[0].email === mine || p[1].email === mine; })
    .map(function (p) { var o = p[0].email === mine ? p[1] : p[0]; return { name: o.name, email: rptMask_(o.email) }; });
}
// Rewrites the whole Profiles tab after fn(head, rows) changes the rows (arrays). Used for merges.
function rptRewriteTab_(book, tab, fn) {
  var sh = book.getSheetByName(tab), v = sh.getDataRange().getValues(), head = v[0] || [], rest = v.slice(1), out = fn(head, rest.slice());
  sh.getRange(2, 1, Math.max(1, rest.length), head.length).clearContent();
  if (out.length) sh.getRange(2, 1, out.length, head.length).setValues(out);
}
function rptOwnerEmails_(book) {
  var to = []; rptTable_(book, 'Staff').rows.forEach(function (x) { if (rptStr_(x.Role).toLowerCase() === 'owner' && x.Email) to.push(rptStr_(x.Email)); }); return to;
}
// answer: 'both' (merge, keep both emails), 'this' (merge, keep only the email I'm signed in with),
// 'other' (merge, keep only the other email), 'not_me'
function api_profileSameName(input, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  if (!me.email || me.isPodium) throw new Error('Sign in with your own account.');
  input = input || {};
  var answer = rptStr_(input.answer); if (['both', 'this', 'other', 'not_me'].indexOf(answer) < 0) throw new Error('Choose an answer.');
  return rptLocked_(function () {
    var mineRow = rptFindProfile_(book, me.email); if (!mineRow) throw new Error('Make your profile first.');
    var mine = rptProfileEmail_(mineRow.Email), pick = null;
    rptDupePairs_(book).forEach(function (p) { if (p[0].email !== mine && p[1].email !== mine) return;
      var o = p[0].email === mine ? p[1] : p[0]; if (rptMask_(o.email) === rptStr_(input.email)) pick = o; });
    if (!pick) throw new Error('That profile has already been sorted out. Reload the page.');
    var other = pick.email, now = new Date().toISOString();
    rptEnsureTab_(book, 'Profile Links');
    rptAppend_(rptTable_(book, 'Profile Links'), { ID: 'PL-' + Utilities.getUuid().slice(0, 8), Time: now, Email: mine, 'Other Email': other,
      Answer: answer === 'not_me' ? 'not me' : 'merged', Kept: answer === 'both' ? 'both' : answer === 'this' ? mine : answer === 'other' ? other : '', Name: pick.name });
    if (answer === 'not_me') return { state: rptState_(me, book, settings) };
    rptEnsureCols_(book, 'Profiles');
    var keep = answer === 'other' ? other : mine, drop = keep === mine ? other : mine;
    rptRewriteTab_(book, 'Profiles', function (head, rows) {
      var ei = head.indexOf('Email'), oi = head.indexOf('Other Emails');
      var pair = rows.filter(function (r) { var e = rptProfileEmail_(r[ei]); return e === mine || e === other; });
      var merged = rptMergeRowValues_(head, pair);
      var extra = []; pair.forEach(function (r) { rptOtherEmails_({ 'Other Emails': r[oi] }).forEach(function (e) { if (extra.indexOf(e) < 0) extra.push(e); }); });
      if (answer === 'both' && extra.indexOf(drop) < 0) extra.push(drop);
      merged[ei] = keep; merged[oi] = extra.filter(function (e) { return e !== keep && (answer === 'both' || e !== drop); }).join(',');
      var first = true;
      return rows.map(function (r) { var e = rptProfileEmail_(r[ei]); if (e !== mine && e !== other) return r; if (first) { first = false; return merged; } return null; })
        .filter(function (r) { return r; });
    });
    if (answer !== 'both' && book.getSheetByName('Awards')) {   // badges move to the email that's kept
      var at = rptTable_(book, 'Awards'); at.rows.forEach(function (r) { if (rptProfileEmail_(r.Email) === drop) rptUpdate_(at, r, { Email: keep }); });
    }
    try {
      var to = rptOwnerEmails_(book), cache = CacheService.getScriptCache(), sent = parseInt(cache.get('mergemail:count'), 10) || 0;
      if (to.length && sent < 20) {
        cache.put('mergemail:count', String(sent + 1), 3600);
        var url = ScriptApp.getService().getUrl();
        MailApp.sendEmail({ to: to.join(','), subject: 'IDEAS Lab: two profiles merged (' + pick.name + ')',
          body: pick.name + ', signed in as ' + me.email + ', said the profile for ' + other + ' is also them, and the two were merged.\n\n' +
            (answer === 'both' ? 'Both emails now open the same profile.' : 'Kept only ' + keep + '; badges from ' + drop + ' were moved to it.') +
            '\n\nNothing to do if that is right. If not, check People in the staff area' + (url ? ' (' + url + '#/staff/people)' : '') + ' and the "Profile Links" tab of the Reports spreadsheet.' });
      }
    } catch (e) { console.error('Merge email failed: ' + e); }
    return { state: rptState_(me, book, settings) };
  });
}
// "Delete my profile": removes the person's Profiles row (all their emails). Badges stay on the lab's records,
// so they are still there if the person makes a new profile. Logged on the Profile Links tab.
function api_deleteProfile(token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  if (!me.email || me.isPodium) throw new Error('Sign in with your own account.');
  return rptLocked_(function () {
    var row = rptFindProfile_(book, me.email); if (!row) return { state: rptState_(me, book, settings) };
    var main = rptProfileEmail_(row.Email), name = (rptStr_(row['First Name'] || row.Name) + ' ' + rptStr_(row['First Name'] ? row['Last Name'] : '')).trim();
    rptRewriteTab_(book, 'Profiles', function (head, rows) { var ei = head.indexOf('Email');
      return rows.filter(function (r) { return rptProfileEmail_(r[ei]) !== main; }); });
    var mine = rptEmailsOf_(row);
    if (book.getSheetByName('Cards')) { var ct = rptTable_(book, 'Cards');   // their card stops working too
      ct.rows.forEach(function (r) { if (rptStr_(r.Status) === 'active' && mine.indexOf(rptProfileEmail_(r.Email)) >= 0) rptUpdate_(ct, r, { Status: 'removed', Replaced: new Date().toISOString() }); }); }
    rptEnsureTab_(book, 'Profile Links');
    rptAppend_(rptTable_(book, 'Profile Links'), { ID: 'PL-' + Utilities.getUuid().slice(0, 8), Time: new Date().toISOString(), Email: main,
      'Other Email': '', Answer: 'deleted profile', Kept: '', Name: name });
    return { state: rptState_(me, book, settings) };
  });
}

// ---------- Badge renewal reminders ----------
// Badges only expire when their row on the Badges tab has an "Expires" value (e.g. 12m, or "graduation"); blank = never.
// Once a day (after Makerspace -> "Turn on badge renewal reminders"), anyone whose badge expires within
// RPT_REMIND_DAYS days gets one email, and the Owner gets a list. The Awards row's "Reminded" cell stops repeats.
var RPT_REMIND_DAYS = 14;
function rptBadgeReminders_() {
  var book = rptBook_(); if (!book.getSheetByName('Awards')) return { sent: 0, due: [] };
  rptEnsureCols_(book, 'Awards');
  var assets = rptAssets_(), badges = {}, today = rptToday_(), soon = new Date(Date.now() + RPT_REMIND_DAYS * 864e5);
  var until = soon.getFullYear() + '-' + ('0' + (soon.getMonth() + 1)).slice(-2) + '-' + ('0' + soon.getDate()).slice(-2);
  (assets.badges || []).forEach(function (b) { badges[b.id] = b; });
  var ws = {}; (assets.workshops || []).forEach(function (w) { (w.leadsTo || []).forEach(function (id) { if (!ws[id] && w.link) ws[id] = w; }); });
  var names = {}; if (book.getSheetByName('Profiles')) rptTable_(book, 'Profiles').rows.forEach(function (r) { rptEmailsOf_(r).forEach(function (e) { names[e] = rptStr_(r['First Name'] || r.Name); }); });
  var t = rptTable_(book, 'Awards'), due = [], sent = 0;
  t.rows.forEach(function (r) {
    var ex = rptStr_(r.Expires), email = rptProfileEmail_(r.Email);
    if (rptStr_(r.Status) !== 'active' || !ex || ex < today || ex > until || rptStr_(r.Reminded) || !/@/.test(email)) return;
    var b = badges[r['Badge ID']] || { name: r.Badge }, w = ws[r['Badge ID']];
    due.push((names[email] || email) + ' (' + email + '): ' + b.name + ', expires ' + ex);
    try {
      MailApp.sendEmail({ to: email, subject: 'IDEAS Lab: your ' + b.name + ' badge expires ' + ex,
        body: 'Hi' + (names[email] ? ' ' + names[email] : '') + ',\n\nYour "' + b.name + '" badge for the IDEAS Lab expires on ' + ex + '. ' +
          'To keep using that equipment, renew it before then' + (w ? ': sign up here ' + w.link : ' (ask lab staff how)') + '.\n\nIDEAS Lab' });
      sent++; rptUpdate_(t, r, { Reminded: new Date().toISOString() });
    } catch (e) { console.error('Reminder email failed: ' + e); }
  });
  if (due.length) try { var to = rptOwnerEmails_(book);
    if (to.length) MailApp.sendEmail({ to: to.join(','), subject: 'IDEAS Lab: ' + due.length + ' badge' + (due.length === 1 ? '' : 's') + ' expiring soon',
      body: 'These badges expire within ' + RPT_REMIND_DAYS + ' days; each person was emailed a reminder:\n\n' + due.join('\n') }); } catch (e) { console.error(e); }
  return { sent: sent, due: due };
}
function badgeRenewalReminders() { rptBadgeReminders_(); }   // run by the daily trigger
function turnOnBadgeReminders() {
  var ui = SpreadsheetApp.getUi();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'badgeRenewalReminders') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('badgeRenewalReminders').timeBased().everyDays(1).atHour(8).create();
  ui.alert('Badge renewal reminders are on', 'Every morning around 8, anyone whose badge expires within ' + RPT_REMIND_DAYS + ' days gets one email, and you get a list.\n\n' +
    'Badges only expire if their row on the Badges tab has an "Expires" value (for example 12m for a year, or graduation). Blank means never.', ui.ButtonSet.OK);
}
function turnOffBadgeReminders() {
  var n = 0; ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'badgeRenewalReminders') { ScriptApp.deleteTrigger(t); n++; } });
  SpreadsheetApp.getUi().alert(n ? 'Badge renewal reminders are off.' : 'Badge renewal reminders were not on.');
}
/* ---------------- RFID cards: first-time setup at the podium, swipe-in ---------------- */
// Card numbers are never stored: only a keyed hash (secret in Script Properties) and the last 4 digits (Admins only).
// A Wesleyan person's card is linked only after they tap the link emailed to them (signed in as that email);
// someone not affiliated with Wesleyan is approved on the spot by staff with the podium PIN.
var RPT_CARD_CONFIRM_HOURS = 48;
var RPT_SWIPE_SECONDS = 600;        // reports made within 10 minutes of a swipe are tied to that person
var RPT_DEPARTMENTS = ['CoDES', 'CiS', 'Physics', 'Studio'];
function rptCardNorm_(card) { var c = rptStr_(card).replace(/[^0-9A-Za-z]/g, ''); if (c.length < 4 || c.length > 40) throw new Error('That card could not be read. Try again.'); return c.toUpperCase(); }
function rptCardHash_(card) {
  var p = rptProps_(), salt = p.getProperty('CARD_SALT');
  if (!salt) { salt = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('CARD_SALT', salt); }
  return Utilities.base64Encode(Utilities.computeHmacSha256Signature(card, salt));
}
function rptTokenHash_(t) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'cardconfirm:' + t)); }
function rptActiveCard_(book, hash) {
  if (!book.getSheetByName('Cards')) return null; var hit = null;
  rptTable_(book, 'Cards').rows.forEach(function (r) { if (r['Card Hash'] === hash && rptStr_(r.Status) === 'active') hit = r; });
  return hit;
}
function rptLinkCard_(book, hash, last4, email, by) {
  rptEnsureTab_(book, 'Cards');
  var t = rptTable_(book, 'Cards'), now = new Date().toISOString();
  t.rows.forEach(function (r) { if (rptStr_(r.Status) === 'active' && (r['Card Hash'] === hash || rptProfileEmail_(r.Email) === email)) rptUpdate_(t, r, { Status: 'replaced', Replaced: now }); });
  rptAppend_(t, { 'Card Hash': hash, 'Last 4': last4, Email: email, Linked: now, Status: 'active', By: by || '' });
}
// Profile values from a form (phone or podium). Shared by api_saveProfile and card setup.
function rptProfileValues_(input, assets) {
  input = input || {};
  var first = rptStr_(input.firstName), last = rptStr_(input.lastName), aff = rptStr_(input.affiliation), sid = rptStr_(input.studentId);
  if (aff === 'Other') aff = 'Not affiliated';
  var standing = rptStr_(input.standing), year = '';
  if (!first) throw new Error('Enter your first name as it is on Wesleyan records.');
  if (first.length > 50 || last.length > 50) throw new Error('Keep names under 50 characters.');
  if (RPT_AFFILIATIONS.indexOf(aff) < 0) throw new Error('Choose student, faculty, staff or not affiliated with Wesleyan.');
  if (aff === 'Student' && standing) {
    if (standing === 'Graduate') year = 'Grad';
    else if (RPT_STANDINGS.indexOf(standing) >= 0) year = String(rptSchoolYearEnd_(assets, rptToday_()) + 3 - RPT_STANDINGS.indexOf(standing));
    else throw new Error('Choose your year, or leave it blank.');
  }
  if (sid && !/^[A-Za-z0-9-]{3,20}$/.test(sid)) throw new Error('Student ID: letters and numbers only.');
  var known = {}; (assets.courses || []).forEach(function (c) { known[c.id] = true; });
  var courses = function (v) { return (Array.isArray(v) ? v : []).map(rptStr_).filter(function (x) { return known[x]; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(','); };
  var dept = rptStr_(input.department).slice(0, 80);
  if (aff === 'Staff' && dept === 'Other') dept = rptStr_(input.departmentOther).slice(0, 80);
  var cur = rptCurrentSemester_(assets);
  return { Name: (first + ' ' + last).trim(), 'First Name': first, 'Last Name': last, 'Preferred Name': rptStr_(input.preferred).slice(0, 80),
    Pronouns: rptStr_(input.pronouns).slice(0, 40), Affiliation: aff, 'Class Year': aff === 'Student' ? year : '',
    Major: aff === 'Student' || aff === 'Faculty' ? rptStr_(input.major).slice(0, 150) : '', 'Student ID': aff === 'Student' ? sid : '',
    'Courses Taken': courses(input.coursesTaken), 'Current Courses': aff === 'Student' ? courses(input.coursesCurrent) : '',
    Thesis: aff === 'Student' && input.thesis ? 'TRUE' : '', Department: aff === 'Staff' ? dept : '',
    Teaching: aff === 'Faculty' ? courses(input.teaching) : '',
    'Other Courses': aff === 'Student' || aff === 'Faculty' ? rptStr_(input.otherCourses).replace(/\s+/g, ' ').slice(0, 200) : '',
    'Confirmed For': cur ? cur.id : '', Updated: new Date().toISOString(), 'Hide From Badge Lists': input.hideFromBadges ? 'TRUE' : '' };
}
// Create or update a profile from card setup: the form's values win; blanks keep what was there.
function rptUpsertProfile_(book, email, v) {
  rptEnsureTab_(book, 'Profiles'); rptEnsureCols_(book, 'Profiles');
  var t = rptTable_(book, 'Profiles'), found = rptFindProfile_(book, email), row = null;
  if (found) t.rows.forEach(function (r) { if (r._row === found._row) row = r; });
  if (row) { var u = {}; Object.keys(v).forEach(function (k) { if (rptStr_(v[k]) !== '' || k === 'Hide From Badge Lists') u[k] = v[k]; }); rptUpdate_(t, row, u); return rptProfileEmail_(row.Email); }
  var add = Object.assign({}, v, { Email: email, Created: new Date().toISOString() }); rptAppend_(t, add); return email;
}
function rptNeedPodium_(me) { if (!me.isPodium && !me.staff) throw new Error('Cards are swiped at the lab podium.'); }
// Swipe: a known card logs a visit and returns the welcome panel; an unknown one returns a setup ticket.
function api_cardSwipe(card, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedPodium_(me);
  var c = rptCardNorm_(card), hash = rptCardHash_(c), row = rptActiveCard_(book, hash), cache = CacheService.getScriptCache();
  if (!row) {
    var ticket = Utilities.getUuid(); cache.put('cardset:' + ticket, JSON.stringify({ hash: hash, last4: c.slice(-4) }), 1800);
    return { known: false, ticket: ticket };
  }
  var email = rptProfileEmail_(row.Email), p = rptFindProfile_(book, email);
  rptEnsureTab_(book, 'Visits');
  rptAppend_(rptTable_(book, 'Visits'), { Time: new Date().toISOString(), Email: email });
  var emails = p ? rptEmailsOf_(p) : [email], badges = [], names = {};
  (rptAssets_().badges || []).forEach(function (b) { names[b.id] = b.name; });
  rptAwards_(book).forEach(function (a) { if (a.status === 'active' && emails.indexOf(a.email) >= 0 && badges.indexOf(names[a.badgeId] || a.badgeId) < 0) badges.push(names[a.badgeId] || a.badgeId); });
  var swipe = Utilities.getUuid(); cache.put('swipe:' + swipe, JSON.stringify({ email: email }), RPT_SWIPE_SECONDS);
  var first = p ? rptStr_(p['First Name'] || p.Name) : '', pref = p ? rptStr_(p['Preferred Name']).split(',')[0].trim() : '';
  return { known: true, swipe: swipe, person: { name: pref || first || email.split('@')[0], fullName: p ? (first + ' ' + rptStr_(p['Last Name'])).trim() : '',
    pronouns: p ? rptStr_(p.Pronouns) : '', badges: badges.sort(), profile: !!p } };
}
function rptSwipeWho_(swipe) {
  if (!swipe) return ''; var v = CacheService.getScriptCache().get('swipe:' + rptStr_(swipe)); if (!v) return '';
  try { return JSON.parse(v).email || ''; } catch (e) { return ''; }
}
// Podium setup form: the name on record for a Wesleyan email we already know (to fill the form in), nothing more.
function api_cardPrefill(ticket, email) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_('', book, settings);
  rptNeedPodium_(me);
  var cache = CacheService.getScriptCache(), key = 'cardset:' + rptStr_(ticket);
  if (!cache.get(key)) throw new Error('That took too long. Swipe your card again.');
  var n = (parseInt(cache.get('cardpre:' + ticket), 10) || 0) + 1;   // a few lookups per swipe, so the podium can't be used to look people up
  if (n > 3) return { known: false };
  cache.put('cardpre:' + ticket, String(n), 1800);
  var e = rptProfileEmail_(email), p = /@wesleyan\.edu$/.test(e) ? rptFindProfile_(book, e) : null;
  return p ? { known: true, firstName: rptStr_(p['First Name'] || p.Name), lastName: rptStr_(p['First Name'] ? p['Last Name'] : '') } : { known: false };
}
function api_cardSetup(ticket, input, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings), assets = rptAssets_(), cache = CacheService.getScriptCache();
  rptNeedPodium_(me);
  var tk = cache.get('cardset:' + rptStr_(ticket)); if (!tk) throw new Error('That took too long. Swipe your card again.');
  tk = JSON.parse(tk);
  var email = rptProfileEmail_(input && input.email), v = rptProfileValues_(input, assets);
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) throw new Error('Enter your email address.');
  var wes = /@wesleyan\.edu$/.test(email);
  if (v.Affiliation !== 'Not affiliated' && !wes) throw new Error('Use your @wesleyan.edu email. (Not affiliated with Wesleyan? Choose that instead.)');
  if (!wes || v.Affiliation === 'Not affiliated') {   // no Wesleyan account to confirm with: staff approve with the PIN
    if (!me.staff) return { needPin: true };
    rptLocked_(function () { var main = rptUpsertProfile_(book, email, v); rptLinkCard_(book, tk.hash, tk.last4, main, me.by); });
    cache.remove('cardset:' + ticket);
    return { done: true, name: rptStr_(v['Preferred Name']).split(',')[0].trim() || v['First Name'] };
  }
  var cnt = parseInt(cache.get('cardmail:count'), 10) || 0;
  if (cnt >= 60) throw new Error('Too many setup emails this hour. Ask a staff member, or try again later.');
  var raw = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  rptLocked_(function () {
    rptEnsureTab_(book, 'Card Setups');
    var t = rptTable_(book, 'Card Setups');
    t.rows.forEach(function (r) { if (rptStr_(r.Status) === 'pending' && rptProfileEmail_(r.Email) === email) rptUpdate_(t, r, { Status: 'replaced' }); });
    rptAppend_(t, { ID: 'CS-' + Utilities.getUuid().slice(0, 8), Time: new Date().toISOString(), 'Card Hash': tk.hash, 'Last 4': tk.last4, Email: email,
      Data: JSON.stringify(v), 'Token Hash': rptTokenHash_(raw), Status: 'pending' });
  });
  cache.put('cardmail:count', String(cnt + 1), 3600); cache.remove('cardset:' + ticket);
  var url = ScriptApp.getService().getUrl() + '?cardconfirm=' + raw;
  MailApp.sendEmail({ to: email, subject: 'IDEAS Lab: finish setting up your card',
    body: 'Hi ' + (rptStr_(v['Preferred Name']).split(',')[0].trim() || v['First Name']) + ',\n\nTo finish linking your card to the IDEAS Lab, open this link on your phone or computer (signed in with ' + email + '):\n\n' + url +
      '\n\nThe link works for ' + RPT_CARD_CONFIRM_HOURS + ' hours. If you did not just swipe a card at the IDEAS Lab podium, ignore this email; nothing will be linked.\n\nIDEAS Lab' });
  return { pending: true, email: rptMask_(email) };
}
// The emailed link: must be opened signed in as that email. Saves the profile and links the card.
function api_cardConfirm(raw, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings), assets = rptAssets_();
  if (!me.email || me.isPodium) throw new Error('Open this link on your own phone or computer, signed in with your Wesleyan account.');
  if (!book.getSheetByName('Card Setups')) throw new Error('That link is not valid.');
  return rptLocked_(function () {
    var t = rptTable_(book, 'Card Setups'), h = rptTokenHash_(rptStr_(raw)), row = null;
    t.rows.forEach(function (r) { if (r['Token Hash'] === h) row = r; });
    if (!row) throw new Error('That link is not valid.');
    if (rptStr_(row.Status) === 'confirmed') return { ok: true, already: true, state: rptState_(me, book, settings) };
    if (rptStr_(row.Status) !== 'pending') throw new Error('That link was replaced by a newer one. Use the latest email, or swipe your card again.');
    if (Date.now() - Date.parse(row.Time) > RPT_CARD_CONFIRM_HOURS * 3600e3) { rptUpdate_(t, row, { Status: 'expired' }); throw new Error('That link has expired. Swipe your card at the podium again.'); }
    var email = rptProfileEmail_(row.Email), mine = rptFindProfile_(book, me.email);
    var ok = me.email === email || (mine && rptEmailsOf_(mine).indexOf(email) >= 0);
    if (!ok) throw new Error('This link is for ' + rptMask_(email) + ', but you are signed in as ' + me.email + '. Sign in with that account and open the link again.');
    var v = JSON.parse(row.Data || '{}');
    var main = rptUpsertProfile_(book, email, v);
    rptLinkCard_(book, row['Card Hash'], row['Last 4'], main, me.email);
    rptUpdate_(t, row, { Status: 'confirmed', Confirmed: new Date().toISOString() });
    return { ok: true, state: rptState_(me, book, settings) };
  });
}
function api_saveProfile(input, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings), assets = rptAssets_();
  if (!me.email || me.isPodium) throw new Error('Profiles are made on your own Wesleyan account, not the podium.');
  var v = rptProfileValues_(input, assets); v.Email = me.email;
  var now = v.Updated;
  return rptLocked_(function () {
    rptEnsureTab_(book, 'Profiles'); rptEnsureCols_(book, 'Profiles');
    rptMergeProfiles_(book);
    var t = rptTable_(book, 'Profiles'), row = null, found = rptFindProfile_(book, me.email);
    if (found) t.rows.forEach(function (r) { if (r._row === found._row) row = r; });
    if (row) { v.Email = rptProfileEmail_(row.Email); rptUpdate_(t, row, v); } else { v.Created = now; rptAppend_(t, v); }
    return { state: rptState_(me, book, settings) };
  });
}
// Staff: everyone's profile and badge awards (people awarded a badge before making a profile are included too).
// Student IDs only for Admins and the Owner.
function api_people(token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  var ids = RPT_ADMINS.indexOf(me.role) >= 0 && !me.viaPin, byEmail = {}, out = [];
  if (book.getSheetByName('Profiles')) rptLocked_(function () { rptMergeProfiles_(book); });
  if (book.getSheetByName('Profiles')) rptTable_(book, 'Profiles').rows.forEach(function (r) {
    if (!r.Email) return; var p = rptProfileOut_(r, ids); p.awards = []; byEmail[p.email] = p; out.push(p);
  });
  var alias = rptAliasMap_(book);
  rptAwards_(book).forEach(function (a) {
    var p = byEmail[alias[a.email] || a.email];
    if (!p) { p = byEmail[a.email] = { email: a.email, name: '', firstName: '', noProfile: true, awards: [] }; out.push(p); }
    p.awards.push(a);
  });
  if (book.getSheetByName('Staff')) rptTable_(book, 'Staff').rows.forEach(function (r) { var p = byEmail[rptProfileEmail_(r.Email)]; if (p && r.Role) p.staffRole = rptStr_(r.Role); });
  if (book.getSheetByName('Visits')) rptTable_(book, 'Visits').rows.forEach(function (r) {   // card swipes: last seen + count
    var e = rptProfileEmail_(r.Email), p = byEmail[alias[e] || e]; if (!p) return;
    p.visits = (p.visits || 0) + 1; if (!p.lastSeen || r.Time > p.lastSeen) p.lastSeen = r.Time;
  });
  if (book.getSheetByName('Cards')) rptTable_(book, 'Cards').rows.forEach(function (r) {
    if (rptStr_(r.Status) !== 'active') return; var e = rptProfileEmail_(r.Email), p = byEmail[alias[e] || e];
    if (p) { p.card = true; if (ids) p.cardLast4 = rptStr_(r['Last 4']); }   // last 4 digits: Admins only
  });
  rptDupePairs_(book).forEach(function (pair) {   // same name, different email, not answered yet: flag both
    [[0, 1], [1, 0]].forEach(function (ij) { var p = byEmail[pair[ij[0]].email]; if (p) (p.sameName = p.sameName || []).push(pair[ij[1]].email); });
  });
  return out;
}

/* ---------------- badges ---------------- */
function rptAwards_(book) {   // every award row, newest last, with its current status (active / expired / revoked / renewed)
  if (!book.getSheetByName('Awards')) return [];
  var today = rptToday_(), staffNames = {};
  rptTable_(book, 'Staff').rows.forEach(function (r) { staffNames[rptProfileEmail_(r.Email)] = r.Name; });
  return rptTable_(book, 'Awards').rows.filter(function (r) { return r.ID; }).map(function (r) {
    var st = r.Status || 'active';
    if (st === 'active' && r.Expires && r.Expires < today) st = 'expired';
    return { id: r.ID, email: rptProfileEmail_(r.Email), badgeId: r['Badge ID'], awarded: r.Awarded, by: r.By,
      byName: staffNames[rptStr_(r.By).toLowerCase()] || r.By, expires: r.Expires || '', status: st, note: r.Note || '' };
  });
}
function rptBadgeInfo_(book, me) {
  var awards = rptAwards_(book), first = {}, holders = {}, mine = [];
  var myEmails = [me.email], seeAll = me.staff && !me.viaPin;   // staff signed in with their own account see every name
  if (awards.length && book.getSheetByName('Profiles')) rptTable_(book, 'Profiles').rows.forEach(function (r) {
    var fn = r['First Name'] || rptStr_(r.Name).split(' ')[0], es = rptEmailsOf_(r);
    var hide = !seeAll && rptStr_(r['Hide From Badge Lists']).toUpperCase() === 'TRUE';   // still counted, name left out
    es.forEach(function (e) { first[e] = hide ? '' : fn; });
    if (me.email && es.indexOf(me.email) >= 0) myEmails = es;
  });
  awards.forEach(function (a) {
    if (me.email && myEmails.indexOf(a.email) >= 0 && !me.isPodium) mine.push({ id: a.id, badgeId: a.badgeId, awarded: a.awarded, byName: a.byName, expires: a.expires, status: a.status });
    if (a.status !== 'active') return;
    var h = holders[a.badgeId] = holders[a.badgeId] || { count: 0, names: [] };
    h.count++; if (first[a.email]) h.names.push(first[a.email]);
  });
  Object.keys(holders).forEach(function (k) { holders[k].names.sort(); });
  return { mine: mine, holders: holders };
}
// Admins and the Owner (signed in with their own account) can award any badge; a Manager only badges of the stations
// listed in their "Trainer For" cell on the Staff tab. Podium PIN sessions cannot award.
function rptCanAward_(me, badge, book) {
  if (!me.staff || me.viaPin || !badge) return false;
  if (RPT_ADMINS.indexOf(me.role) >= 0) return true;
  if (me.role !== 'manager' || !badge.stationIds.length) return false;
  var row = null; rptTable_(book, 'Staff').rows.forEach(function (r) { if (rptProfileEmail_(r.Email) === me.email) row = r; });
  var names = rptStr_(row && row['Trainer For']).toLowerCase().split(/\s*[,;\n]\s*/).filter(String), assets = rptAssets_();
  return badge.stationIds.some(function (id) {
    var st = null; assets.stations.forEach(function (x) { if (x.id === id) st = x; });
    return st && names.indexOf(st.name.toLowerCase()) >= 0;
  });
}
function rptAwardExpiry_(badge, awarded, profileRow, assets) {
  if (/^\d+m$/.test(badge.expires)) {
    var d = new Date(awarded + 'T12:00:00'); d.setMonth(d.getMonth() + parseInt(badge.expires, 10));
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  if (badge.expires === 'graduation' && profileRow && /^\d{4}$/.test(rptStr_(profileRow['Class Year']))) {
    var y = rptStr_(profileRow['Class Year']), end = y + '-05-31';
    (assets.semesters || []).forEach(function (s) { if (/spring/i.test(s.name) && s.end.slice(0, 4) === y) end = s.end; });
    return end;
  }
  return '';
}
function api_awardBadge(input, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings), assets = rptAssets_();
  rptNeedStaff_(me);
  input = input || {};
  var email = rptStr_(input.email).toLowerCase(), badge = null;
  (assets.badges || []).forEach(function (b) { if (b.id === rptStr_(input.badgeId)) badge = b; });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter the person\'s email address.');
  if (!badge) throw new Error('That badge is not active on the Badges tab.');
  if (!rptCanAward_(me, badge, book)) throw new Error('You are not set up to award ' + badge.name + '. Admins can add the station to your "Trainer For" cell on the Staff tab.');
  var held = {};
  rptAwards_(book).forEach(function (a) { if (a.email === email && a.status === 'active') held[a.badgeId] = true; });
  var missing = badge.requires.filter(function (id) { return !held[id]; }).map(function (id) {
    var n = id; assets.badges.forEach(function (b) { if (b.id === id) n = b.name; }); return n;
  });
  if (missing.length && !input.confirm) return { needsConfirm: true, missing: missing };
  var profileRow = null;
  if (book.getSheetByName('Profiles')) rptTable_(book, 'Profiles').rows.forEach(function (r) { if (rptProfileEmail_(r.Email) === email) profileRow = r; });
  var today = rptToday_(), now = new Date().toISOString();
  return rptLocked_(function () {
    rptEnsureTab_(book, 'Awards');
    var t = rptTable_(book, 'Awards');
    t.rows.forEach(function (r) {   // an award of the same badge replaces the old one (renewal)
      if (rptProfileEmail_(r.Email) === email && r['Badge ID'] === badge.id && (r.Status || 'active') === 'active')
        rptUpdate_(t, r, { Status: 'renewed', Updated: now, 'Updated By': me.by });
    });
    rptAppend_(t, { ID: 'AW-' + Utilities.getUuid().slice(0, 8), Email: email, 'Badge ID': badge.id, Badge: badge.name, Awarded: today,
      By: me.by, Expires: rptAwardExpiry_(badge, today, profileRow, assets), Status: 'active',
      Note: rptStr_(input.note).slice(0, 300) + (missing.length ? (input.note ? ' ' : '') + '[awarded without: ' + missing.join(', ') + ']' : ''),
      Updated: now, 'Updated By': me.by });
    return { ok: true, state: rptState_(me, book, settings) };
  });
}
// One-time import of badges awarded in Moodle (Admins and the Owner). rows: [{ email, badgeId, awarded: 'YYYY-MM-DD',
// expires: 'YYYY-MM-DD' or '', name? }]. Skips rows already recorded (same person + badge, same or later date).
function api_importAwards(rows, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings), assets = rptAssets_();
  rptNeedStaff_(me);
  if (RPT_ADMINS.indexOf(me.role) < 0 || me.viaPin) throw new Error('Only Admins and the Owner can import badges.');
  if (!Array.isArray(rows) || !rows.length) throw new Error('Nothing to import.');
  if (rows.length > 3000) throw new Error('Import at most 3000 rows at a time.');
  var badges = {}; (assets.badges || []).forEach(function (b) { badges[b.id] = b; });
  var profiles = {};
  if (book.getSheetByName('Profiles')) rptTable_(book, 'Profiles').rows.forEach(function (r) { profiles[rptProfileEmail_(r.Email)] = r; });
  var ymd = /^\d{4}-\d{2}-\d{2}$/, now = new Date().toISOString(), result = { added: 0, skipped: [] };
  return rptLocked_(function () {
    rptEnsureTab_(book, 'Awards');
    var t = rptTable_(book, 'Awards'), latest = {}, add = [];
    t.rows.forEach(function (r) {
      if ((r.Status || 'active') === 'revoked') return;
      var k = rptProfileEmail_(r.Email) + '|' + r['Badge ID'];
      if (!latest[k] || r.Awarded > latest[k]) latest[k] = r.Awarded;
    });
    rows.forEach(function (x, i) {
      var email = rptStr_(x.email).toLowerCase(), b = badges[rptStr_(x.badgeId)], on = rptStr_(x.awarded), ex = rptStr_(x.expires);
      var skip = function (why) { result.skipped.push({ row: i + 1, email: email, why: why }); };
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return skip('no valid email');
      if (!b) return skip('badge not active');
      if (!ymd.test(on)) return skip('no valid date');
      if (ex && !ymd.test(ex)) ex = '';
      var k = email + '|' + b.id;
      if (latest[k] && latest[k] >= on) return skip('already recorded');
      latest[k] = on;
      add.push({ ID: 'AW-' + Utilities.getUuid().slice(0, 8), Email: email, 'Badge ID': b.id, Badge: b.name, Awarded: on, By: me.by,
        Expires: ex || rptAwardExpiry_(b, on, profiles[email], assets), Status: 'active',
        Note: 'Imported from Moodle' + (x.name ? ' (' + rptStr_(x.name).slice(0, 80) + ')' : ''), Updated: now, 'Updated By': me.by });
    });
    // a newer imported award replaces an older one still marked active
    t.rows.forEach(function (r) {
      if ((r.Status || 'active') !== 'active') return;
      var k = rptProfileEmail_(r.Email) + '|' + r['Badge ID'];
      if (add.some(function (a) { return a.Email + '|' + a['Badge ID'] === k && a.Awarded > r.Awarded; })) rptUpdate_(t, r, { Status: 'renewed', Updated: now, 'Updated By': me.by });
    });
    // keep only the latest row per person + badge from this file
    var keep = {}; add.forEach(function (a) { var k = a.Email + '|' + a['Badge ID']; if (!keep[k] || a.Awarded > keep[k].Awarded) keep[k] = a; });
    add = add.filter(function (a) { return keep[a.Email + '|' + a['Badge ID']] === a; });
    if (add.length) {
      var start = t.sheet.getLastRow() + 1;
      t.sheet.getRange(start, 1, add.length, t.head.length).setValues(add.map(function (a) { return t.head.map(function (h) { return a[h] == null ? '' : String(a[h]); }); }));
    }
    result.added = add.length;
    return { result: result, state: rptState_(me, book, settings) };
  });
}
function api_revokeAward(awardId, note, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings), assets = rptAssets_();
  rptNeedStaff_(me);
  return rptLocked_(function () {
    rptEnsureTab_(book, 'Awards');
    var t = rptTable_(book, 'Awards'), row = null, badge = null;
    t.rows.forEach(function (r) { if (r.ID === awardId) row = r; });
    if (!row) throw new Error('That award no longer exists.');
    (assets.badges || []).forEach(function (b) { if (b.id === row['Badge ID']) badge = b; });
    if (!rptCanAward_(me, badge, book)) throw new Error('You are not set up to change this badge.');
    rptUpdate_(t, row, { Status: 'revoked', Note: (row.Note ? row.Note + ' | ' : '') + 'Revoked: ' + rptStr_(note).slice(0, 200),
      Updated: new Date().toISOString(), 'Updated By': me.by });
    return { ok: true, state: rptState_(me, book, settings) };
  });
}

// Award one or more badges to a group of people at once. input: { emails: [...], badgeIds: [...], note, renew, withoutPrereqs, confirm }.
// Without confirm it only returns a preview (nothing is saved). Badges are handled lowest tier first, so a prerequisite
// awarded in the same batch counts. People who already hold a badge are skipped unless renew is set; people missing a
// prerequisite are skipped unless withoutPrereqs is set (then the award notes what was missing).
function api_awardBatch(input, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings), assets = rptAssets_();
  rptNeedStaff_(me);
  input = input || {};
  var byId = {}; (assets.badges || []).forEach(function (b) { byId[b.id] = b; });
  var badges = [], emails = [];
  (Array.isArray(input.badgeIds) ? input.badgeIds : []).forEach(function (id) {
    var b = byId[rptStr_(id)];
    if (!b) throw new Error('A chosen badge is not active on the Badges tab.');
    if (!rptCanAward_(me, b, book)) throw new Error('You are not set up to award ' + b.name + '.');
    if (badges.indexOf(b) < 0) badges.push(b);
  });
  (Array.isArray(input.emails) ? input.emails : []).forEach(function (e) {
    e = rptStr_(e).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('"' + e + '" is not an email address.');
    if (emails.indexOf(e) < 0) emails.push(e);
  });
  if (!badges.length) throw new Error('Choose at least one badge.');
  if (!emails.length) throw new Error('Choose at least one person.');
  if (badges.length * emails.length > 2000) throw new Error('That is more than 2000 awards at once. Split it into smaller groups.');
  // prerequisites first: a badge goes after every chosen badge it requires (directly or not)
  var order = [], seen = {};
  var visit = function (b) { if (seen[b.id]) return; seen[b.id] = true; b.requires.forEach(function (r) { badges.forEach(function (x) { if (x.id === r) visit(x); }); }); order.push(b); };
  badges.forEach(visit);
  var held = {};
  rptAwards_(book).forEach(function (a) { if (a.status === 'active') held[a.email + '|' + a.badgeId] = true; });
  var name = function (id) { return byId[id] ? byId[id].name : id; };
  var plan = [], counts = { award: 0, renew: 0, held: 0, missing: 0 };
  emails.forEach(function (e) {
    order.forEach(function (b) {
      var has = held[e + '|' + b.id], missing = b.requires.filter(function (r) { return !held[e + '|' + r]; }).map(name);
      var act = has ? (input.renew ? 'renew' : 'held') : missing.length && !input.withoutPrereqs ? 'missing' : 'award';
      counts[act]++;
      plan.push({ email: e, badgeId: b.id, action: act, missing: missing });
      if (act === 'award' || act === 'renew') held[e + '|' + b.id] = true;   // counts as held for later badges in this batch
    });
  });
  if (!input.confirm) return { preview: plan, counts: counts };
  var go = plan.filter(function (x) { return x.action === 'award' || x.action === 'renew'; });
  if (!go.length) return { result: { added: 0, counts: counts }, state: rptState_(me, book, settings) };
  var profiles = {};
  if (book.getSheetByName('Profiles')) rptTable_(book, 'Profiles').rows.forEach(function (r) { profiles[rptProfileEmail_(r.Email)] = r; });
  var today = rptToday_(), now = new Date().toISOString(), note = rptStr_(input.note).slice(0, 300);
  return rptLocked_(function () {
    rptEnsureTab_(book, 'Awards');
    var t = rptTable_(book, 'Awards'), keys = {};
    go.forEach(function (x) { keys[x.email + '|' + x.badgeId] = true; });
    t.rows.forEach(function (r) {   // the new award replaces any active one (renewal)
      if ((r.Status || 'active') === 'active' && keys[rptProfileEmail_(r.Email) + '|' + r['Badge ID']]) rptUpdate_(t, r, { Status: 'renewed', Updated: now, 'Updated By': me.by });
    });
    var add = go.map(function (x) {
      var b = byId[x.badgeId];
      return { ID: 'AW-' + Utilities.getUuid().slice(0, 8), Email: x.email, 'Badge ID': b.id, Badge: b.name, Awarded: today, By: me.by,
        Expires: rptAwardExpiry_(b, today, profiles[x.email], assets), Status: 'active',
        Note: note + (x.missing.length && x.action === 'award' ? (note ? ' ' : '') + '[awarded without: ' + x.missing.join(', ') + ']' : ''), Updated: now, 'Updated By': me.by };
    });
    t.sheet.getRange(t.sheet.getLastRow() + 1, 1, add.length, t.head.length).setValues(add.map(function (a) { return t.head.map(function (h) { return a[h] == null ? '' : String(a[h]); }); }));
    return { result: { added: add.length, counts: counts }, state: rptState_(me, book, settings) };
  });
}

/* ---------------- maintenance ---------------- */
// Staff with their initials (the Initials cell, or the first letters of their Name) and what they maintain.
function rptStaffDir_(book) {
  return rptTable_(book, 'Staff').rows.filter(function (r) { return r.Email && RPT_ROLES.indexOf(rptStr_(r.Role).toLowerCase()) >= 0; }).map(function (r) {
    var name = rptStr_(r.Name).replace(/\s*\(.*?\)\s*/g, ' ').trim();
    var ini = rptStr_(r.Initials) || name.split(/\s+/).filter(String).map(function (w) { return w[0]; }).join('');
    return { email: rptProfileEmail_(r.Email), name: rptStr_(r.Name) || r.Email, role: rptStr_(r.Role).toLowerCase(), initials: ini.toUpperCase(), typed: !!rptStr_(r.Initials), plainName: name,
      maintains: rptList_(String(r.Maintains || '').replace(/[;\n]/g, ',')) };
  });
}
function rptNorm_(v) { return rptStr_(v).toLowerCase().replace(/[^a-z0-9]/g, ''); }
// Who looks after each check ("<task id>|<item id or blank>"): the task's Assigned To cell (names, initials or emails),
// or else everyone whose Staff "Maintains" cell names its station or machine.
function rptMaintAssign_(assets, dir) {
  var out = {}, stName = {}, itName = {};
  assets.stations.forEach(function (x) { stName[x.id] = rptNorm_(x.name); });
  assets.items.forEach(function (x) { itName[x.id] = [rptNorm_(x.name), rptNorm_(x.commonName), rptNorm_(x.id)]; });
  (assets.maintenance || []).forEach(function (t) {
    (t.itemIds.length ? t.itemIds : ['']).forEach(function (iid) {
      var who = [];
      if (t.assignedTo.length) t.assignedTo.forEach(function (tok) {
        var k = rptNorm_(tok);
        dir.forEach(function (p) { if ((rptNorm_(p.email) === k || rptNorm_(p.name) === k || rptNorm_(p.plainName) === k || rptNorm_(p.initials) === k) && who.indexOf(p.email) < 0) who.push(p.email); });
      });
      else dir.forEach(function (p) {
        var hit = p.maintains.some(function (m) { var k = rptNorm_(m); return k && ((t.stationId && stName[t.stationId] === k) || (iid && itName[iid].indexOf(k) >= 0)); });
        if (hit) who.push(p.email);
      });
      out[t.id + '|' + iid] = who;
    });
  });
  return out;
}
function rptMaintState_(book, assets) {
  var dir = rptStaffDir_(book), log = [];
  if (book.getSheetByName('Maintenance Log')) log = rptTable_(book, 'Maintenance Log').rows.filter(function (r) { return r.ID; }).map(function (r) {
    return { id: r.ID, ts: r.Time, taskId: r['Task ID'], itemId: r['Item ID'] || '', initials: r.Initials, email: rptProfileEmail_(r.Email),
      notes: r.Notes || '', status: r.Status || 'done', updatedBy: r['Updated By'] || '' };
  });
  if (log.length > 600) {   // keep the latest per check, plus recent history
    var latest = {}; log.forEach(function (e) { if (e.status !== 'undone') latest[e.taskId + '|' + e.itemId] = e; });
    var keep = {}; Object.keys(latest).forEach(function (k) { keep[latest[k].id] = 1; });
    log = log.filter(function (e, i) { return keep[e.id] || i >= log.length - 400; });
  }
  return { tasks: assets.maintenance || [], log: log, assign: rptMaintAssign_(assets, dir),
    staff: dir.map(function (p) { return { email: p.email, name: p.name, initials: p.initials }; }) };
}
// Tick a check done. Any Manager/Admin/Owner. Initials are required and must be the signed-in person's own (or, on the
// podium PIN, match one person on the Staff tab, who is then recorded).
function api_completeTask(input, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings), assets = rptAssets_();
  rptNeedStaff_(me);
  input = input || {};
  var task = null; (assets.maintenance || []).forEach(function (t) { if (t.id === rptStr_(input.taskId)) task = t; });
  if (!task) throw new Error('That task is no longer on the Maintenance tab.');
  var itemId = rptStr_(input.itemId);
  if (task.itemIds.length ? task.itemIds.indexOf(itemId) < 0 : itemId) throw new Error('That machine is not part of this task.');
  var ini = rptStr_(input.initials).toUpperCase().replace(/[^A-Z]/g, '');
  if (!ini) throw new Error('Enter your initials.');
  var dir = rptStaffDir_(book), who = null, hits = dir.filter(function (p) { return p.initials === ini; });
  var shared = function (list) { return list.map(function (p) { return p.plainName || p.email; }).join(', '); };
  if (me.viaPin) {
    if (!hits.length) throw new Error('No one on the Staff tab has the initials ' + ini + '. Ask an Admin to add them in the Initials column.');
    if (hits.length > 1) throw new Error(ini + ' is shared by ' + shared(hits) + ', so it can\'t say who you are. Each of you can set 3-4 letter initials (with a middle initial) on the Maintenance page, signed in on your own account.');
    who = hits[0];
  } else {
    dir.forEach(function (p) { if (p.email === me.email) who = p; });
    if (!who) throw new Error('Your account is not on the Staff tab.');
    if (who.initials !== ini) throw new Error('Those are not your initials. The Staff tab has ' + who.initials + ' for you' +
      (who.typed ? '.' : ' (made from the Name "' + who.name + '"). Use "Change my initials" at the top of the Maintenance page to set them.'));
    if (hits.length > 1) throw new Error('Your initials ' + ini + ' are also used by ' + shared(hits.filter(function (p) { return p !== who; })) +
      '. Use "Change my initials" at the top of the Maintenance page to add a middle initial (3-4 letters).');
  }
  var item = null; if (itemId) assets.items.forEach(function (x) { if (x.id === itemId) item = x; });
  var now = rptNow_();
  return rptLocked_(function () {
    rptEnsureTab_(book, 'Maintenance Log');
    rptAppend_(rptTable_(book, 'Maintenance Log'), { ID: 'MX-' + Utilities.getUuid().slice(0, 8), Time: now, 'Task ID': task.id, Task: task.task,
      'Item ID': itemId, Machine: item ? item.name : '', 'Station ID': task.stationId || '', Initials: ini, Email: who.email,
      Notes: rptStr_(input.notes).slice(0, 500), Status: 'done', Updated: now, 'Updated By': ini });
    return { ok: true, state: rptState_(me, book, settings) };
  });
}
// Set your own initials (2 to 4 letters, so a middle initial can tell two people apart). Signed in on your own
// account only. Initials already used by someone else on the Staff tab are refused.
function api_setInitials(value, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  if (me.viaPin) throw new Error('Set your initials signed in on your own account, not the podium.');
  var ini = rptStr_(value).toUpperCase();
  if (!/^[A-Z]{2,4}$/.test(ini)) throw new Error('Initials are 2 to 4 letters, e.g. BP or BDP.');
  return rptLocked_(function () {
    rptEnsureCols_(book, 'Staff');
    var taken = rptStaffDir_(book).filter(function (p) { return p.initials === ini && p.email !== me.email; });
    if (taken.length) throw new Error('Initials already taken by ' + taken.map(function (p) { return p.plainName || p.email; }).join(', ') + '. Add a middle initial (3-4 letters).');
    var t = rptTable_(book, 'Staff'), row = null;
    t.rows.forEach(function (r) { if (rptProfileEmail_(r.Email) === me.email) row = r; });
    if (!row) throw new Error('Your account is not on the Staff tab.');
    rptUpdate_(t, row, { Initials: ini });
    return { ok: true, state: rptState_(me, book, settings) };
  });
}
// Undo a tick: the person who made it within 10 minutes, or an Admin/the Owner any time. The row stays, marked "undone".
function api_undoTask(logId, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  return rptLocked_(function () {
    rptEnsureTab_(book, 'Maintenance Log');
    var t = rptTable_(book, 'Maintenance Log'), row = null;
    t.rows.forEach(function (r) { if (r.ID === rptStr_(logId)) row = r; });
    if (!row || row.Status === 'undone') throw new Error('That check is not on the log.');
    var admin = RPT_ADMINS.indexOf(me.role) >= 0 && !me.viaPin;
    var mine = me.viaPin ? rptStr_(row.Initials).toUpperCase() === rptStr_(me.by).toUpperCase() : rptStr_(row.Email).toLowerCase() === me.email;
    var fresh = Date.now() - new Date(row.Time).getTime() < 10 * 60 * 1000;
    if (!admin && !(mine && fresh)) throw new Error('Only the person who ticked it (within 10 minutes) or an Admin can undo this.');
    rptUpdate_(t, row, { Status: 'undone', Updated: rptNow_(), 'Updated By': me.by });
    return { ok: true, state: rptState_(me, book, settings) };
  });
}

// Staff notes on a station ("station:ST-01"), an item ("EQ-0016") or a place ("place:LOC-003").
function rptCheckNote_(input) {
  var text = rptStr_(input.text).trim(), target = rptStr_(input.target), exp = rptStr_(input.expires).trim(), assets = rptAssets_();
  if (!text) throw new Error('Write the note first.');
  if (text.length > 1000) throw new Error('Keep notes under 1000 characters.');
  var ok = target === 'lab' || target === 'room13' ? true : target.indexOf('station:') === 0 ? assets.stations.some(function (s) { return 'station:' + s.id === target; })
    : target.indexOf('place:') === 0 ? target.length > 6 && target.length < 80
    : assets.items.some(function (it) { return it.id === target; });
  if (!ok) throw new Error('Pick what the note is about.');
  if (exp && !/^\d{4}-\d{2}-\d{2}$/.test(exp)) throw new Error('Expiry must be a date, or choose "Doesn\'t expire".');
  return { Target: target, Text: text, Expires: exp, Audience: input.audience === 'staff' ? 'staff' : 'everyone' };
}
function api_saveNote(input, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  var v = rptCheckNote_(input || {}), now = new Date().toISOString();
  return rptLocked_(function () {
    rptEnsureTab_(book, 'Notes');
    var t = rptTable_(book, 'Notes');
    if (input.id) {
      var row = null; t.rows.forEach(function (r) { if (r.ID === input.id) row = r; });
      if (!row) throw new Error('That note no longer exists.');
      v.Updated = now; v['Updated By'] = me.by; v.Removed = 'FALSE';
      rptUpdate_(t, row, v);
    } else {
      v.ID = 'N-' + Utilities.getUuid().slice(0, 8); v.Posted = now; v.By = me.by; v.Removed = 'FALSE';
      rptAppend_(t, v);
    }
    return { state: rptState_(me, book, settings) };
  });
}
function api_removeNote(id, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  return rptLocked_(function () {
    rptEnsureTab_(book, 'Notes');
    var t = rptTable_(book, 'Notes'), row = null;
    t.rows.forEach(function (r) { if (r.ID === id) row = r; });
    if (row) rptUpdate_(t, row, { Removed: 'TRUE', Updated: new Date().toISOString(), 'Updated By': me.by });
    return { state: rptState_(me, book, settings) };
  });
}
function api_setDamaged(itemId, on, note, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  var item = rptItem_(itemId);
  if (item.kind !== 'tool') throw new Error('Only tools have a damaged flag.');
  return rptLocked_(function () {
    var changed = rptSetItem_(book, item, { damaged: !!on }, me.by, rptStr_(note).slice(0, 300));
    return { changed: changed, state: rptState_(me, book, settings) };
  });
}
function api_setExpires(itemId, value, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  var item = rptItem_(itemId);
  if (item.kind !== 'consumable') throw new Error('Only consumables have an expiry date.');
  value = rptStr_(value);
  if (/^n\/?a$/i.test(value)) value = 'N/A';
  if (value && value !== 'N/A' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use a date or N/A.');
  return rptLocked_(function () {
    var cur = rptState_(me, book, settings).items.filter(function (i) { return i.id === itemId; })[0];
    if (cur && cur.expires === value) return { changed: false, state: rptState_(me, book, settings) };
    rptSetItem_(book, item, { expires: value, fromExpires: cur ? cur.expires : '' }, me.by, '');
    return { changed: true, state: rptState_(me, book, settings) };
  });
}

function api_getPhoto(reportId, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  var row = null; rptTable_(book, 'Reports').rows.forEach(function (r) { if (r.ID === reportId) row = r; });
  if (!row || !row['Photo File']) return '';
  var blob = DriveApp.getFileById(row['Photo File']).getBlob();
  return 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

// Anonymous reports: only Admins and the Owner may see who sent one, and every look is written to the History tab.
function api_reveal(reportId, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  rptNeedStaff_(me);
  if (me.viaPin || (me.role !== 'admin' && me.role !== 'owner')) throw new Error('Only an Admin or the Owner can see who sent an anonymous report.');
  return rptLocked_(function () {
    var row = null; rptTable_(book, 'Reports').rows.forEach(function (r) { if (r.ID === reportId) row = r; });
    if (!row) throw new Error('Report not found.');
    rptAppend_(rptTable_(book, 'History'), { Time: rptNow_(), 'Report ID': reportId, By: me.by, Kind: 'revealed', Text: 'Identity viewed' });
    return { email: row['Reporter Email'], reporterId: row['Reporter ID'] };
  });
}

/* ---------------- podium staff PIN (shared podium account only) ---------------- */

function rptPinHash_(pin, salt, iter) {
  var s = salt + pin;
  for (var i = 0; i < iter; i++) s = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s + salt));
  return s;
}
function api_staffPin(entry) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_('', book, settings);
  if (me.staff) return { ok: true, token: '', state: rptState_(me, book, settings) };
  if (!me.isPodium) return { ok: false, message: 'The staff PIN works on the podium tablet only. Staff use their own Wesleyan account elsewhere.' };
  var cache = CacheService.getScriptCache(), lockKey = 'pinlock:' + me.email;
  if (cache.get(lockKey)) return { ok: false, message: 'Too many tries. Wait a minute.' };
  var cfg = null; try { cfg = JSON.parse(settings.PodiumPin || ''); } catch (e) { cfg = null; }
  if (!cfg || !cfg.hash) return { ok: false, message: 'No podium PIN has been set. In the Asset List: Makerspace > Set podium staff PIN.' };
  entry = rptStr_(entry);
  var base = entry.slice(0, cfg.length), initials = entry.slice(cfg.length).toLowerCase();
  var good = /^[a-z]{2,4}$/.test(initials) && rptPinHash_(base, cfg.salt, cfg.iter) === cfg.hash;
  if (!good) {
    var n = (parseInt(cache.get('pinfail:' + me.email), 10) || 0) + 1;
    if (n >= 5) { cache.put(lockKey, '1', 60); cache.remove('pinfail:' + me.email); return { ok: false, message: 'Too many tries. Wait 60 seconds.' }; }
    cache.put('pinfail:' + me.email, String(n), 600);
    return { ok: false, message: "That PIN didn't work. Type the PIN followed by your initials (2 to 4 letters)." };
  }
  cache.remove('pinfail:' + me.email);
  var token = Utilities.getUuid();
  cache.put('tok:' + token, JSON.stringify({ email: me.email, initials: initials, name: initials }), RPT_TOKEN_SECONDS);
  return { ok: true, token: token, state: rptState_(rptWho_(token, book, settings), book, settings) };
}
function api_lockStaff(token) { if (token) CacheService.getScriptCache().remove('tok:' + token); return true; }

/* ---------------- one-time setup (run from the sheet's Makerspace menu) ---------------- */

function rptSetup_(assetId, ownerEmail) {
  var props = rptProps_();
  if (props.getProperty('REPORTS_ID')) return { already: true, url: SpreadsheetApp.openById(props.getProperty('REPORTS_ID')).getUrl() };
  var book = SpreadsheetApp.create('Makerspace Reports (private)');
  Object.keys(RPT_TABS).forEach(function (name, i) {
    var sh = i === 0 ? book.getSheets()[0].setName(name) : book.insertSheet(name);
    var head = RPT_TABS[name];
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat('@');   // keep everything as plain text
    sh.setFrozenRows(1);
  });
  book.getSheetByName('Staff').appendRow([ownerEmail, 'Owner', 'Owner']);
  var st = book.getSheetByName('Settings');
  st.appendRow(['IncidentEmail', '', 'Who gets an email for each incident report (comma-separated). Blank = everyone with the Owner role on the Staff tab.']);
  st.appendRow(['PodiumAccounts', '', 'Email(s) of the shared account(s) the podium tablet is signed in with. Those ask for a student ID and use the staff PIN.']);
  st.appendRow(['PodiumPin', '', 'Set with Makerspace > Set podium staff PIN (stored as a salted hash).']);
  st.appendRow(['ExpiryWarnDays', '30', 'Dashboard lists consumables expiring within this many days.']);
  var folder = DriveApp.createFolder('Makerspace Report Photos (private)');
  props.setProperty('REPORTS_ID', book.getId());
  props.setProperty('ASSET_ID', assetId);
  props.setProperty('PHOTOS_ID', folder.getId());
  return { already: false, url: book.getUrl(), folderUrl: folder.getUrl() };
}
function setupReporting() {
  var ss = SpreadsheetApp.getActive(), ui = SpreadsheetApp.getUi();
  var r = rptSetup_(ss.getId(), Session.getEffectiveUser().getEmail());
  ui.alert('Makerspace reporting', r.already ? 'Already set up. Reports spreadsheet:\n' + r.url :
    'Created (in your My Drive, private to you):\n- "Makerspace Reports (private)"\n- "Makerspace Report Photos (private)"\n\n' +
    'Next:\n1. Makerspace > Set podium staff PIN\n2. In the Reports spreadsheet, Staff tab: add staff emails with a role (Manager, Admin, Owner)\n' +
    '3. Settings tab: put the podium tablet\'s Google account in PodiumAccounts\n4. Deploy the web app (see docs/GOOGLE_SETUP.md)', ui.ButtonSet.OK);
}
function setPodiumPin() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Podium staff PIN', 'New base PIN (digits only, at least 6). Staff type it followed by their initials on the podium tablet.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var pin = rptStr_(r.getResponseText());
  if (!/^\d{6,}$/.test(pin)) { ui.alert('The PIN must be at least 6 digits, digits only. Nothing was changed.'); return; }
  rptSetPin_(pin);
  ui.alert('Podium staff PIN saved (only a salted hash is stored).');
}
function rptSetPin_(pin) {
  var salt = Utilities.getUuid();
  var t = rptTable_(rptBook_(), 'Settings'), row = null;
  t.rows.forEach(function (x) { if (x.Key === 'PodiumPin') row = x; });
  var v = JSON.stringify({ length: pin.length, salt: salt, iter: RPT_PIN_ITER, hash: rptPinHash_(pin, salt, RPT_PIN_ITER) });
  if (row) rptUpdate_(t, row, { Value: v }); else rptAppend_(t, { Key: 'PodiumPin', Value: v });
}
/* ---------------- Calendly (workshop sign-ups) ----------------
   Optional and easy to cut off. The access token lives only in Script Properties (never in a sheet or the page).
   Makerspace > Disconnect Calendly deletes it and switches the feature off: no more contact with Calendly, and every
   workshop button disappears. The app only READS from Calendly (event types, upcoming sessions, who signed up). */
var RPT_CAL_API = 'https://api.calendly.com';
var RPT_CAL_DAYS = 60;            // how far ahead to show sessions
var RPT_CAL_CACHE_SECONDS = 300;  // sessions are re-read at most every 5 minutes
var RPT_CAL_SCOPES = ['event_types:read', 'scheduled_events:read'];   // all the app needs (users:read is optional)
function rptCalProps_() { return PropertiesService.getScriptProperties(); }
function rptCalOn_() { var p = rptCalProps_(); return p.getProperty('CALENDLY_ON') === '1' && !!p.getProperty('CALENDLY_TOKEN'); }
function rptCalGet_(path, token) {
  token = token || rptCalProps_().getProperty('CALENDLY_TOKEN');
  if (!token) throw new Error('Calendly is not connected.');
  var url = /^https:\/\/api\.calendly\.com\//.test(path) ? path : RPT_CAL_API + path;
  var res = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token } });
  var code = res.getResponseCode(), said = '';
  if (code >= 300) { try { var b = JSON.parse(res.getContentText()); said = [b.title, b.message].filter(String).join(': '); } catch (e) { said = ''; } }
  if (code === 401) throw new Error('Calendly refused the token (it may have been revoked or copied incompletely). Use Makerspace > Connect Calendly with a new one.');
  if (code === 403) throw new Error('Calendly says this token is not allowed to read ' + path.split('?')[0] + (said ? ' (' + said + ')' : '') +
    '. Make a token that includes the scopes ' + RPT_CAL_SCOPES.join(' and ') + '.');
  if (code >= 300) throw new Error('Calendly answered with error ' + code + (said ? ' (' + said + ')' : '') + '.');
  return JSON.parse(res.getContentText());
}
function rptCalAll_(path, token) {   // follows Calendly's pages (up to 10)
  var out = [], next = path;
  for (var i = 0; next && i < 10; i++) { var j = rptCalGet_(next, token); out = out.concat(j.collection || []); next = j.pagination && j.pagination.next_page; }
  return out;
}
var rptUuid_ = function (uri) { return String(uri || '').split('/').pop(); };
// Fill or update the Workshops tab of the Asset List from the Calendly event types. Names and links come from Calendly;
// Station, Machines, Leads To, Requires, Description and Active are yours and are never overwritten.
function rptCalRefresh_(assetBook) {
  var user = rptCalProps_().getProperty('CALENDLY_USER');
  var types = rptCalAll_('/event_types?user=' + encodeURIComponent(user) + '&count=100').filter(function (t) { return t.active !== false; });
  var head = ['ID', 'Workshop', 'Calendly Link', 'Calendly ID', 'Station', 'Machines', 'Leads To', 'Requires', 'Description', 'Active'];
  var sh = assetBook.getSheetByName('Workshops');
  if (!sh) { sh = assetBook.insertSheet('Workshops'); sh.getRange(1, 1, 1, head.length).setValues([head]); try { sh.setFrozenRows(1); } catch (e) { /* fine */ } }
  var v = sh.getDataRange().getValues(), h = v[0].map(function (x) { return rptNorm_(x); });
  var col = function (n) { return h.indexOf(rptNorm_(n)); };
  var cId = col('Calendly ID'), cName = col('Workshop'), cLink = col('Calendly Link'), cWs = col('ID'), cAct = col('Active');
  if (cId < 0 || cName < 0 || cLink < 0) throw new Error('The Workshops tab needs the columns Workshop, Calendly Link and Calendly ID.');
  var byId = {}, used = {}, added = 0, updated = 0;
  v.slice(1).forEach(function (r, i) { if (r[cId]) byId[r[cId]] = i + 2; if (cWs >= 0) used[r[cWs]] = true; });
  var n = 1, newId = function () { while (used['WS-' + ('0' + n).slice(-2)]) n++; used['WS-' + ('0' + n).slice(-2)] = true; return 'WS-' + ('0' + n).slice(-2); };
  types.forEach(function (t) {
    var row = byId[t.uri];
    if (row) {
      if (rptStr_(v[row - 1][cName]) !== t.name || rptStr_(v[row - 1][cLink]) !== t.scheduling_url) {
        sh.getRange(row, cName + 1).setValue(t.name); sh.getRange(row, cLink + 1).setValue(t.scheduling_url); updated++;
      }
    } else {
      var line = v[0].map(function () { return ''; });
      if (cWs >= 0) line[cWs] = newId();
      line[cName] = t.name; line[cLink] = t.scheduling_url; line[cId] = t.uri; if (cAct >= 0) line[cAct] = true;
      sh.appendRow(line); added++;
    }
  });
  try {   // dropdowns for the columns you fill in
    var assets = rptAssets_(), rows = Math.max(sh.getMaxRows() - 1, 1);
    var stN = (assets.stations || []).map(function (x) { return x.name; }), bgN = (assets.badges || []).map(function (x) { return x.name; });
    if (stN.length && col('Station') >= 0) sh.getRange(2, col('Station') + 1, rows, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(stN, true).setAllowInvalid(true).build());
    if (bgN.length) ['Leads To', 'Requires'].forEach(function (c) { if (col(c) >= 0) sh.getRange(2, col(c) + 1, rows, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(bgN, true).setAllowInvalid(true).build()); });
    if (cAct >= 0) sh.getRange(2, cAct + 1, rows, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  } catch (e) { /* dropdowns are a nicety */ }
  CacheService.getScriptCache().removeAll(['assets:v3', 'cal:sessions']);
  return { types: types.length, added: added, updated: updated };
}
// Upcoming sessions of the workshops on the Workshops tab (cached 5 minutes). Only times and how full they are.
function rptCalSessions_(assets) {
  var cache = CacheService.getScriptCache(), hit = cache.get('cal:sessions');
  if (hit) return JSON.parse(hit);
  var byType = {}; (assets.workshops || []).forEach(function (w) { if (w.eventType) byType[w.eventType] = w.id; });
  var user = rptCalProps_().getProperty('CALENDLY_USER'), now = new Date(), until = new Date(now.getTime() + RPT_CAL_DAYS * 864e5);
  var evs = rptCalAll_('/scheduled_events?user=' + encodeURIComponent(user) + '&status=active&sort=start_time:asc&count=100' +
    '&min_start_time=' + encodeURIComponent(now.toISOString()) + '&max_start_time=' + encodeURIComponent(until.toISOString()));
  var out = evs.filter(function (e) { return byType[e.event_type]; }).map(function (e) {
    var c = e.invitees_counter || {};
    return { id: rptUuid_(e.uri), workshopId: byType[e.event_type], start: e.start_time, end: e.end_time, booked: c.active || 0, limit: c.limit || 0 };
  });
  try { cache.put('cal:sessions', JSON.stringify(out), RPT_CAL_CACHE_SECONDS); } catch (e) { /* too big to cache: fine */ }
  return out;
}
// What the page gets: null when Calendly is off (everything hidden). Errors are shown to staff only.
function rptCalState_(me, assets) {
  if (!rptCalOn_()) return null;
  var out = { on: true, sessions: [], error: '',
    workshops: (assets.workshops || []).map(function (w) { var o = JSON.parse(JSON.stringify(w)); if (!me.staff) delete o.eventType; return o; }) };
  try { out.sessions = rptCalSessions_(assets); } catch (e) { out.error = me.staff ? String(e.message || e) : 'Workshop times are not available right now.'; }
  return out;
}
// Staff: who signed up for one session, with whether each has the required badge and already has the one it leads to.
function api_workshopInvitees(sessionId, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings), assets = rptAssets_();
  rptNeedStaff_(me);
  if (!rptCalOn_()) throw new Error('Calendly is disconnected.');
  var sid = rptStr_(sessionId);
  if (!/^[A-Za-z0-9-]{1,64}$/.test(sid)) throw new Error('Unknown session.');
  var sess = null; rptCalSessions_(assets).forEach(function (x) { if (x.id === sid) sess = x; });
  if (!sess) throw new Error('That session is not one of the lab workshops.');
  var ws = null; (assets.workshops || []).forEach(function (w) { if (w.id === sess.workshopId) ws = w; });
  var held = {}; rptAwards_(book).forEach(function (a) { if (a.status === 'active') held[a.email + '|' + a.badgeId] = true; });
  var prof = {}; if (book.getSheetByName('Profiles')) rptTable_(book, 'Profiles').rows.forEach(function (r) { prof[rptProfileEmail_(r.Email)] = r; });
  var people = rptCalAll_('/scheduled_events/' + sid + '/invitees?status=active&count=100').map(function (i) {
    var e = rptStr_(i.email).toLowerCase(), p = prof[e];
    return { name: p ? (p['First Name'] ? p['First Name'] + ' ' + (p['Last Name'] || '') : p.Name).trim() : rptStr_(i.name), email: e, hasProfile: !!p,
      hasRequired: ws && ws.requires ? !!held[e + '|' + ws.requires] : null, hasLeadsTo: ws && ws.leadsTo ? !!held[e + '|' + ws.leadsTo] : null };
  });
  return { session: sess, workshopId: ws ? ws.id : '', people: people };
}
// Admin/Owner, on their own account: cut Calendly off from the app right away (same as the menu item).
function api_calendlyDisconnect(token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  if (RPT_ADMINS.indexOf(me.role) < 0 || me.viaPin) throw new Error('Only an Admin or the Owner can do that.');
  rptCalDisconnect_(me.by);
  return { ok: true, state: rptState_(me, book, settings) };
}
function rptCalDisconnect_(by) {
  var p = rptCalProps_();
  ['CALENDLY_TOKEN', 'CALENDLY_USER', 'CALENDLY_ON'].forEach(function (k) { p.deleteProperty(k); });
  p.setProperty('CALENDLY_OFF_AT', new Date().toISOString() + ' by ' + (by || 'menu'));
  CacheService.getScriptCache().removeAll(['cal:sessions']);
}
// What a Calendly personal access token says about itself (it is a signed JWT): the user and its scopes. Nothing is
// trusted from this except which Calendly user to ask about; Calendly still checks the token on every call.
function rptCalTokenInfo_(token) {
  var parts = String(token).split('.');
  if (parts.length !== 3) return null;
  try {
    var s = parts[1].replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
    var j = JSON.parse(Utilities.newBlob(Utilities.base64Decode(s)).getDataAsString());
    return { user: /^[A-Za-z0-9-]{6,64}$/.test(j.user_uuid || '') ? RPT_CAL_API + '/users/' + j.user_uuid : '', scopes: String(j.scope || '').split(/\s+/).filter(String) };
  } catch (e) { return null; }
}
// Check a token, store it, fill the Workshops tab. Returns what to tell the person. Throws with a plain reason if it can't.
function rptCalConnect_(token) {
  token = rptStr_(token).replace(/^Bearer\s+/i, '').replace(/\s+/g, '');
  if (token.length < 20) throw new Error('That does not look like a token.');
  var info = rptCalTokenInfo_(token);
  if (info && info.scopes.length) {
    var missing = RPT_CAL_SCOPES.filter(function (x) { return info.scopes.indexOf(x) < 0; });
    if (missing.length) throw new Error('This token is missing the scope' + (missing.length > 1 ? 's ' : ' ') + missing.join(' and ') + '. Make a new token that includes ' + RPT_CAL_SCOPES.join(' and ') + '.');
  }
  var user = info && info.user, name = '';
  try { var me = rptCalGet_('/users/me', token).resource; user = user || me.uri; name = me.name || ''; }   // needs users:read, which is optional
  catch (e) { if (!user) throw e; }
  rptCalAll_('/event_types?user=' + encodeURIComponent(user) + '&count=100', token);   // proves the token works for what the app needs
  var p = rptCalProps_();
  p.setProperty('CALENDLY_TOKEN', token); p.setProperty('CALENDLY_USER', user); p.setProperty('CALENDLY_ON', '1'); p.deleteProperty('CALENDLY_OFF_AT');
  var n = rptCalRefresh_(rptAssetBook_());
  n.name = name; n.extra = info ? info.scopes.filter(function (x) { return RPT_CAL_SCOPES.indexOf(x) < 0 && x !== 'users:read'; }) : [];
  return n;
}
function connectCalendly() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Connect Calendly', 'Paste a Calendly personal access token (Calendly > Integrations & apps > API & webhooks > ' +
    'create a token; read-only scopes if offered). It is stored only in this script\'s private settings, never in a sheet. ' +
    'Makerspace > Disconnect Calendly removes it.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var n; try { n = rptCalConnect_(r.getResponseText()); } catch (e) {
    var msg = String(e.message || e);
    if (/UrlFetchApp|external_request/i.test(msg)) ui.alert('Google has not yet allowed this script to contact outside services (this is not a problem with your token). ' +
      'Run Makerspace > Check permissions and allow "Connect to an external service" (if it does not ask, run checkMakerspacePermissions from Extensions > Apps Script instead). Then try Connect Calendly again.');
    else ui.alert('Calendly was not connected: ' + msg);
    return;
  }
  ui.alert('Calendly connected', 'Connected' + (n.name ? ' as ' + n.name : '') + '. ' + n.types + ' event types found (' + n.added + ' added to the Workshops tab).\n\n' +
    'Next: on the Workshops tab, pick a Station for each workshop (and optionally Machines, Leads To and Requires).' +
    (n.extra.length ? '\n\nNote: this token can also ' + n.extra.join(', ') + '. The app only reads; for safety, make a new token with just ' + RPT_CAL_SCOPES.join(' and ') +
      ', connect that one, and delete this one in Calendly.' : ''), ui.ButtonSet.OK);
}
function refreshCalendlyWorkshops() {
  var ui = SpreadsheetApp.getUi();
  if (!rptCalOn_()) { ui.alert('Calendly is not connected. Use Makerspace > Connect Calendly.'); return; }
  try { var n = rptCalRefresh_(rptAssetBook_()); ui.alert(n.types + ' event types: ' + n.added + ' added, ' + n.updated + ' renamed or re-linked.'); }
  catch (e) { ui.alert('Could not refresh: ' + e.message); }
}
function disconnectCalendly() {
  var ui = SpreadsheetApp.getUi();
  if (ui.alert('Disconnect Calendly', 'This deletes the stored Calendly token and hides every workshop button right away. The app will not contact ' +
    'Calendly again until you use Connect Calendly. (To be thorough, also delete the token in Calendly.)', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  rptCalDisconnect_(Session.getEffectiveUser().getEmail());
  ui.alert('Calendly disconnected. The Workshops tab is kept, so reconnecting is quick.');
}

/* ---------------- demo people (to try the app; Makerspace → Load / Remove demo people) ----------------
   Everyone made up here has an email at demo-ideaslab.test, a reserved ".test" name that can never be a real address,
   so nobody real can sign in as them or gain their access. Remove takes out exactly those rows and the DEMO courses. */
var RPT_DEMO_DOMAIN = 'demo-ideaslab.test';
var RPT_DEMO_FIRST = ['Ava', 'Liam', 'Maya', 'Noah', 'Zoe', 'Ethan', 'Priya', 'Mateo', 'Hana', 'Jonah', 'Leila', 'Owen', 'Sofia', 'Kai', 'Amara',
  'Diego', 'Nora', 'Theo', 'Imani', 'Felix', 'Iris', 'Rohan', 'Clara', 'Malik', 'Elena', 'Jasper', 'Yuki', 'Gabriel', 'Ruby', 'Samir',
  'Lucia', 'Miles', 'Anika', 'Wes', 'Tessa', 'Omar', 'June', 'Caleb', 'Mei', 'Dev', 'Hazel', 'Arjun', 'Willa', 'Tomas', 'Esme', 'Isaac',
  'Nadia', 'Reed', 'Lena', 'Victor', 'Freya', 'Andre', 'Talia', 'Simon', 'Ines'];
var RPT_DEMO_LAST = ['Okafor', 'Lindqvist', 'Moreno', 'Chen', 'Patel', 'Kowalski', 'Haddad', 'Nakamura', 'Brennan', 'Silva', 'Abebe', 'Fischer',
  'Delgado', 'Osei', 'Larsen', 'Kim', 'Romano', 'Achebe', 'Novak', 'Iyer', 'Bauer', 'Quinn', 'Mendez', 'Sato', 'Dubois', 'Afolabi', 'Park',
  'Rossi', 'Varga', 'Nguyen', 'Castillo', 'Holm', 'Mensah', 'Ortiz', 'Shah', 'Keller', 'Alvarez', 'Tanaka', 'Murphy', 'Costa', 'Weiss',
  'Rahman', 'Ferreira', 'Lund', 'Adeyemi', 'Hoffman', 'Reyes', 'Yilmaz', 'Grant', 'Marsh'];
var RPT_DEMO_MAJORS = ['Physics', 'Studio Art', 'Computer Science', 'Mathematics', 'Chemistry', 'Biology', 'Integrative Design, Engineering & Arts',
  'Earth & Environmental Sciences', 'Theater', 'Film Studies', 'Economics', 'Neuroscience & Behavior', 'Music', 'Psychology', 'Architecture (Art History)',
  'Physics; minor in Data Analysis', 'Studio Art; minor in Computer Science', 'Environmental Studies', 'Molecular Biology & Biochemistry', 'Dance'];
var RPT_DEMO_PROFS = [   // [first, last, affiliation, department, manager? (Trainer For)]
  ['Helen', 'Marrow', 'Faculty', 'Physics', 'Soldering'],
  ['Desmond', 'Achterberg', 'Faculty', 'Art & Art History (Studio Art)', 'Laser Cutting, Small Woodworking'],
  ['Rosa', 'Ingram', 'Faculty', 'College of Design & Engineering Studies', 'Laser Cutting, FDM 3D Printing, Small Woodworking'],
  ['Martin', 'Oduya', 'Faculty', 'Earth & Environmental Sciences', null],
  ['Clare', 'Bellweather', 'Faculty', 'Theater', null],
  ['Ken', 'Watanabe-Ross', 'Faculty', 'Mathematics & Computer Science', null],
  ['Patrice', 'Lemaire', 'Faculty', 'Chemistry', null],
  ['Gus', 'Halloran', 'Staff', 'Physical Plant (Facilities)', null],
  ['Shira', 'Benton', 'Staff', 'Library & Information Services', null],
  ['Owen', 'Castellano', 'Staff', 'Center for the Arts (Technical Director)', null]];
function rptDemoRand_(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function rptIsDemo_(email) { return rptStr_(email).toLowerCase().slice(-RPT_DEMO_DOMAIN.length - 1) === '@' + RPT_DEMO_DOMAIN; }
// Keeps only the rows (below the header) for which keep(rowObject) is true. Returns how many were removed.
function rptKeepRows_(sh, keep) {
  var v = sh.getDataRange().getValues(), head = v[0] || [], rest = v.slice(1);
  var kept = rest.filter(function (row) { var o = {}; head.forEach(function (h, i) { o[h] = row[i]; }); return keep(o); });
  if (kept.length === rest.length) return 0;
  sh.getRange(2, 1, rest.length, head.length).clearContent();
  if (kept.length) sh.getRange(2, 1, kept.length, head.length).setValues(kept);
  return rest.length - kept.length;
}
function rptRemoveDemo_(assetBook, book) {
  var n = { people: 0, courses: 0 };
  ['Profiles', 'Staff', 'Awards'].forEach(function (tab) {
    var sh = book.getSheetByName(tab); if (!sh) return;
    var gone = rptKeepRows_(sh, function (o) { return !rptIsDemo_(o.Email); });
    if (tab === 'Profiles') n.people = gone;
  });
  var cs = assetBook.getSheetByName('Courses');
  if (cs) n.courses = rptKeepRows_(cs, function (o) { return !/^DEMO-/i.test(rptStr_(o.Code)); });
  try { CacheService.getScriptCache().remove('assets:v3'); } catch (e) { /* fine */ }
  return n;
}
// 3 courses × 15 students (5 of them studio monitors with Manager access) and 10 faculty/staff (3 Managers), with badges:
// Advanced: Laser Tier 0 + 1, 3D Printer Tier 0 + 1, Power Tools Tier 1 (Small Woodworking); Electronics: Soldering Tier 1.
// The same people every time (fixed random seed). Loading again replaces the earlier demo rows.
function rptLoadDemo_(assetBook, book, byEmail) {
  rptRemoveDemo_(assetBook, book);
  ['Profiles', 'Awards', 'Staff'].forEach(function (t) { rptEnsureTab_(book, t); });
  var rand = rptDemoRand_(20261120), pick = function (a) { return a[Math.floor(rand() * a.length)]; };
  // courses on the Asset List
  var cs = assetBook.getSheetByName('Courses');
  if (!cs) { cs = assetBook.insertSheet('Courses'); cs.getRange(1, 1, 1, 3).setValues([['ID', 'Code', 'Course Name']]); }
  var cHead = cs.getRange(1, 1, 1, Math.max(1, cs.getLastColumn())).getDisplayValues()[0].map(function (x) { return x.toLowerCase().replace(/[^a-z]/g, ''); });
  var used = {}; cs.getDataRange().getDisplayValues().forEach(function (r) { used[r[cHead.indexOf('id')]] = true; });
  var nextId = 90, newId = function () { while (used['CO-' + nextId]) nextId++; used['CO-' + nextId] = true; return 'CO-' + nextId; };
  var courses = [['DEMO-INTRO', 'Intro Course'], ['DEMO-ELEC', 'Electronics Course'], ['DEMO-ADV', 'Advanced Course']].map(function (c) {
    var id = newId(), row = cHead.map(function (h) { return h === 'id' ? id : h === 'code' || h === 'coursecode' ? c[0] : /name|title/.test(h) ? c[1] : ''; });
    cs.appendRow(row); return { id: id, code: c[0], name: c[1] };
  });
  try { CacheService.getScriptCache().remove('assets:v3'); } catch (e) { /* fine */ }
  var assets = rptAssets_(), badgeByName = {};
  (assets.badges || []).forEach(function (b) { badgeByName[b.name.toLowerCase()] = b; });
  var cur = rptCurrentSemester_(assets), endYear = rptSchoolYearEnd_(assets, rptToday_()), now = new Date().toISOString();
  var firsts = RPT_DEMO_FIRST.filter(function (f) { return !RPT_DEMO_PROFS.some(function (p) { return p[0] === f; }); }), taken = {}, people = [], uniq = function () {
    for (;;) { var f = firsts.length ? firsts.splice(Math.floor(rand() * firsts.length), 1)[0] : pick(RPT_DEMO_FIRST), l = pick(RPT_DEMO_LAST), e = (f + '.' + l).toLowerCase().replace(/[^a-z.]/g, '') + '@' + RPT_DEMO_DOMAIN; if (!taken[e]) { taken[e] = true; return [f, l, e]; } }
  };
  var sid = function () { return 'DEMO' + String(10000 + Math.floor(rand() * 89999)); };
  courses.forEach(function (c, ci) {
    for (var i = 0; i < 15; i++) {
      var n = uniq(), yearIdx = ci === 2 ? 2 + Math.floor(rand() * 2) : Math.floor(rand() * 4);   // advanced: juniors and seniors
      people.push({ first: n[0], last: n[1], email: n[2], aff: 'Student', year: String(endYear + 3 - yearIdx), major: pick(RPT_DEMO_MAJORS),
        current: c.id, taken: ci === 2 ? courses[0].id + (rand() < 0.5 ? ',' + courses[1].id : '') : '', course: c.code });
    }
  });
  RPT_DEMO_PROFS.forEach(function (p) {
    var e = (p[0] + '.' + p[1]).toLowerCase().replace(/[^a-z.]/g, '') + '@' + RPT_DEMO_DOMAIN; taken[e] = true;
    people.push({ first: p[0], last: p[1], email: e, aff: p[2], year: '', major: p[3], current: '', taken: '', trainer: p[4], prof: true });
  });
  // 5 random students are studio monitors (Managers); their Trainer For follows the course they are in
  var students = people.filter(function (p) { return !p.prof; }).slice();
  for (var k = 0; k < 5; k++) {
    var s = students.splice(Math.floor(rand() * students.length), 1)[0];
    s.monitor = true;
    s.trainer = s.course === 'DEMO-ADV' ? 'Laser Cutting, FDM 3D Printing, Small Woodworking' : s.course === 'DEMO-ELEC' ? 'Soldering' : '';
  }
  var put = function (name, list) {
    var sh = book.getSheetByName(name), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
    if (list.length) sh.getRange(sh.getLastRow() + 1, 1, list.length, head.length).setValues(list.map(function (o) { return head.map(function (h) { return o[h] == null ? '' : String(o[h]); }); }));
  };
  put('Profiles', people.map(function (p) {
    return { Email: p.email, Name: p.first + ' ' + p.last, 'First Name': p.first, 'Last Name': p.last, Pronouns: pick(['', '', 'she/her', 'he/him', 'they/them']),
      Affiliation: p.aff, 'Class Year': p.year, Major: p.major, 'Student ID': p.aff === 'Student' ? sid() : '', 'Courses Taken': p.taken,
      'Current Courses': p.current, 'Confirmed For': cur ? cur.id : '', Created: now, Updated: now };
  }));
  put('Staff', people.filter(function (p) { return p.monitor || p.trainer; }).map(function (p) {
    return { Email: p.email, Name: p.first + ' ' + p.last + (p.monitor ? ' (studio monitor)' : ''), Role: 'Manager', 'Trainer For': p.trainer || '' };
  }));
  // badges, awarded by the demo faculty who train those stations, on dates earlier this term
  var prof = function (last) { var x = null; people.forEach(function (p) { if (p.last === last) x = p.email; }); return x; };
  var plan = { 'DEMO-ADV': [['laser tier 0', 'Achterberg'], ['laser tier 1', 'Achterberg'], ['3d printer tier 0', 'Ingram'], ['3d printer tier 1', 'Ingram'], ['power tools tier 1', 'Achterberg']],
    'DEMO-ELEC': [['soldering tier 1', 'Marrow']] };
  var awards = [], skipped = {}, profiles = {};
  people.forEach(function (p) { profiles[p.email] = { 'Class Year': p.year }; });
  var day = function (back) { var d = new Date(); d.setDate(d.getDate() - back); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
  people.forEach(function (p) {
    var base = 20 + Math.floor(rand() * 40);
    (plan[p.course] || []).forEach(function (x, i) {
      var b = badgeByName[x[0]];
      if (!b) { skipped[x[0]] = true; return; }
      var on = day(Math.max(1, base - i * 3));
      awards.push({ ID: 'AW-' + Utilities.getUuid().slice(0, 8), Email: p.email, 'Badge ID': b.id, Badge: b.name, Awarded: on, By: prof(x[1]),
        Expires: rptAwardExpiry_(b, on, profiles[p.email], assets), Status: 'active', Note: 'Demo data', Updated: now, 'Updated By': byEmail });
    });
  });
  put('Awards', awards);
  return { people: people.length, students: people.length - RPT_DEMO_PROFS.length, managers: people.filter(function (p) { return p.monitor || p.trainer; }).length,
    awards: awards.length, missingBadges: Object.keys(skipped), courses: courses };
}
function loadDemoPeople() {
  var ui = SpreadsheetApp.getUi();
  if (ui.alert('Load demo people', 'Adds 3 demo courses (on the Courses tab) and 55 made-up people with profiles and badges to the Makerspace Reports ' +
    'spreadsheet, so you can try the app. 8 of them get Manager access. Their emails end in @' + RPT_DEMO_DOMAIN + ', which can never be a real ' +
    'address, so nobody can sign in as them.\n\nLoading again replaces the earlier demo rows. "Remove demo people" takes them all out.', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  var r = rptLocked_(function () { return rptLoadDemo_(rptAssetBook_(), rptBook_(), Session.getEffectiveUser().getEmail()); });
  ui.alert('Demo people loaded', r.people + ' people (' + r.students + ' students in ' + r.courses.map(function (c) { return c.name + ' ' + c.id; }).join(', ') + '), ' +
    r.managers + ' with Manager access, ' + r.awards + ' badge awards.' +
    (r.missingBadges.length ? '\n\nNot awarded, because these badges are not active on the Badges tab: ' + r.missingBadges.join(', ') + '. Tick Active, then load again.' : ''), ui.ButtonSet.OK);
}
/* ---------------- import participants from a Moodle participants CSV ---------------- */
// Columns: "First name", "Last name", "Email address", "Groups". Groups hold course sections ("Course Sp_2025 170 Chang-Davidson/Herning",
// "170 (Fa_2023)", "COMP 353 (Sp_2024)", "WesMass Su_2024 Erika Taylor"), plus lab groups:
//   Patron -> the IDEAS Lab Access badge (BG-01, or whatever badge RPT_IMPORT_PATRON_BADGE names)
//   IDEAS Core -> Admin on the Staff tab; IDEAS Studio Monitors -> Manager. People already on the Staff tab are never changed.
// Safe to run again: profiles are matched by email (only blanks are filled in, and courses are added), courses by code,
// badges only if not already held, staff only if not already listed.
var RPT_IMPORT_PATRON_BADGE = 'BG-01';
var RPT_IMPORT_GROUPS = { patron: /^patron$/i, core: /^ideas core$/i, monitor: /^ideas studio monitors?$/i };
function rptCsv_(text) {   // RFC 4180: quoted fields, "" inside quotes, commas and newlines inside quotes
  var rows = [], row = [], f = '', q = false, s = String(text || '').replace(/^﻿/, '');
  for (var i = 0; i < s.length; i++) {
    var ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(function (x) { return x.trim() !== ''; })) rows.push(row); row = []; }
    else f += ch;
  }
  row.push(f); if (row.some(function (x) { return x.trim() !== ''; })) rows.push(row);
  return rows;
}
// "Fa_2025" -> { term: 'Fa', year: 2025, key: '2025-3' } (Sp=1, Su=2, Fa=3, Wi=0)
function rptSemToken_(t) { var m = /^(Fa|Sp|Su|Wi)_?(\d{4})$/i.exec(t || ''); if (!m) return null; var term = m[1][0].toUpperCase() + m[1][1].toLowerCase();
  return { term: term, year: +m[2], key: m[2] + '-' + ({ Wi: 0, Sp: 1, Su: 2, Fa: 3 })[term] }; }
// One Moodle group -> { code, sem, instructors } for a course, or null for anything else.
function rptParseCourseGroup_(g) {
  var m, sem = null, rest = null;
  if ((m = /^Course\s+((?:Fa|Sp|Su|Wi)_\d{4})\s+(.+)$/i.exec(g))) { sem = rptSemToken_(m[1]); rest = m[2]; }
  else if ((m = /^(.+?)\s*\(((?:Fa|Sp|Su|Wi)_\d{4})\)$/i.exec(g))) { sem = rptSemToken_(m[2]); rest = m[1]; }
  else if ((m = /^WesMass\s+((?:Fa|Sp|Su|Wi)_\d{4})\s*(.*)$/i.exec(g))) return { code: 'WesMass', sem: rptSemToken_(m[1]), instructors: rptStr_(m[2]).split(/\s+/).slice(-1).filter(String) };
  if (!sem || !rest) return null;
  rest = rest.replace(/\b(?:Fa|Sp|Su|Wi)_\d{4}\b/g, ' ').replace(/\s+/g, ' ').trim();
  var instructors = [];
  var tail = /\s*\(?([A-Z][A-Za-z'-]+(?:\/[A-Z][A-Za-z'-]+)*)\)?$/.exec(rest);
  var num = /^((?:[A-Z]{2,5}\s+)?\d{3}[A-Z]?)(?:-\w+)?\b/.exec(rest);
  if (num) { if (tail && tail.index >= num[0].length) instructors = tail[1].split('/'); return { code: num[1], sem: sem, instructors: instructors }; }
  if (tail && tail.index > 0) { instructors = tail[1].split('/'); rest = rest.slice(0, tail.index).trim(); }
  return rest ? { code: rest, sem: sem, instructors: instructors } : null;
}
// The term we are in now, from the Semesters tab ("Fall 2026") if it names one, else by the calendar.
function rptNowTerm_(assets) {
  var cur = rptCurrentSemester_(assets), m = cur && /(fall|spring|summer|winter)\D*(\d{4})/i.exec(cur.name || '');
  if (m) return rptSemToken_(m[1].slice(0, 2) + '_' + m[2]);
  var d = new Date(), mo = d.getMonth() + 1;
  return rptSemToken_((mo <= 5 ? 'Sp' : mo <= 8 ? 'Su' : 'Fa') + '_' + d.getFullYear());
}
// Reads the file and works out what would change. Writes nothing unless o.apply is true.
function rptImportParticipants_(text, o) {
  o = o || {};
  var rows = rptCsv_(text); if (rows.length < 2) throw new Error('That file has no participants in it.');
  var head = rows[0].map(function (h) { return rptStr_(h).toLowerCase(); });
  var col = function (re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; };
  var cF = col(/^first/), cL = col(/^(last|surname)/), cE = col(/e-?mail/), cG = col(/^groups?$/);
  if (cE < 0 || cF < 0) throw new Error('This does not look like a Moodle participants file: it needs "First name", "Last name" and "Email address" columns.');
  var skip = {}; rptStr_(o.skip).split(/[\s,;]+/).filter(String).forEach(function (e) { skip[rptProfileEmail_(e)] = true; });
  var book = rptBook_(), assetBook = rptAssetBook_(), assets = rptAssets_(), now = rptNowTerm_(assets);
  var people = [], seen = {}, out = { people: 0, newProfiles: 0, updatedProfiles: 0, courses: [], newCourses: [], badges: 0, staff: [], skipped: [], notWesleyan: [], sameName: [], current: 0, past: 0 };
  rows.slice(1).forEach(function (r) {
    var email = rptProfileEmail_(r[cE]); if (!email || seen[email]) return; seen[email] = true;
    if (skip[email]) { out.skipped.push(email); return; }
    var groups = cG >= 0 ? rptStr_(r[cG]).split(',').map(rptStr_).filter(String) : [];
    var p = { email: email, first: rptStr_(r[cF]).slice(0, 50), last: cL >= 0 ? rptStr_(r[cL]).slice(0, 50) : '', courses: [], patron: false, core: false, monitor: false };
    groups.forEach(function (g) {
      if (RPT_IMPORT_GROUPS.patron.test(g)) p.patron = true; else if (RPT_IMPORT_GROUPS.core.test(g)) p.core = true; else if (RPT_IMPORT_GROUPS.monitor.test(g)) p.monitor = true;
      else { var c = rptParseCourseGroup_(g); if (c) p.courses.push(c); }
    });
    if (!/@wesleyan\.edu$/.test(email)) out.notWesleyan.push(email);
    people.push(p);
  });
  // same first + last name, different email: flagged for a person to check
  var byName = {};
  people.forEach(function (p) { var k = (p.first + ' ' + p.last).toLowerCase(); (byName[k] = byName[k] || []).push(p.email); });
  Object.keys(byName).forEach(function (k) { if (byName[k].length > 1) out.sameName.push(byName[k].join(' / ')); });
  // instructors named in course groups (to tell Faculty from Staff among IDEAS Core)
  var instructors = {};
  people.forEach(function (p) { p.courses.forEach(function (c) { c.instructors.forEach(function (n) { instructors[n.toLowerCase()] = true; }); }); });
  // courses: existing ones by code (Courses tab of the Asset List), new ones added
  var cs = assetBook.getSheetByName('Courses');
  if (!cs && o.apply) { cs = assetBook.insertSheet('Courses'); cs.getRange(1, 1, 1, 3).setValues([['ID', 'Code', 'Course Name']]); }
  var cv = cs ? cs.getDataRange().getDisplayValues() : [['ID', 'Code', 'Course Name']], ch = cv[0].map(function (x) { return x.toLowerCase().replace(/[^a-z]/g, ''); });
  var ci = ch.indexOf('id'), cc = ch.indexOf('code') >= 0 ? ch.indexOf('code') : ch.indexOf('coursecode');
  if (ci < 0 || cc < 0) throw new Error('The Courses tab of the Asset List needs "ID" and "Code" column headers in row 1.');
  var codeToId = {}, used = {};
  cv.slice(1).forEach(function (r) { if (r[ci]) used[r[ci]] = true; if (r[cc] && r[ci]) codeToId[r[cc].toLowerCase()] = r[ci]; });
  var n = 1, newId = function () { while (used['CO-' + ('0' + n).slice(-2)]) n++; var id = 'CO-' + ('0' + n).slice(-2); used[id] = true; return id; };
  people.forEach(function (p) { p.courses.forEach(function (c) {
    var k = c.code.toLowerCase();
    if (!codeToId[k]) { codeToId[k] = newId(); out.newCourses.push(c.code + ' (' + codeToId[k] + ')');
      if (o.apply) cs.appendRow(ch.map(function (h, i) { return i === ci ? codeToId[k] : i === cc ? c.code : /name|title/.test(h) ? c.code : ''; })); }
    c.id = codeToId[k]; if (out.courses.indexOf(c.code) < 0) out.courses.push(c.code);
  }); });
  if (o.apply) try { CacheService.getScriptCache().remove('assets:v3'); } catch (e) { /* fine */ }
  // profiles
  if (o.apply) { ['Profiles', 'Awards', 'Staff'].forEach(function (t) { rptEnsureTab_(book, t); }); rptMergeProfiles_(book); }
  var pt = book.getSheetByName('Profiles') ? rptTable_(book, 'Profiles') : { rows: [] }, have = {};
  pt.rows.forEach(function (r) { have[rptProfileEmail_(r.Email)] = r; });
  var stamp = new Date().toISOString(), addProfiles = [];
  people.forEach(function (p) {
    out.people++;
    var taken = [], current = [];
    p.courses.forEach(function (c) { var list = c.sem && c.sem.key >= now.key ? current : taken; if (list.indexOf(c.id) < 0) list.push(c.id); });
    if (current.length) out.current++; if (taken.length) out.past++;
    var aff = p.core ? (instructors[p.last.toLowerCase()] ? 'Faculty' : 'Staff') : (p.courses.length || p.monitor) && !instructors[p.last.toLowerCase()] ? 'Student' : '';
    var row = have[p.email];
    if (!row) {
      out.newProfiles++;
      if (o.apply) addProfiles.push({ Email: p.email, Name: (p.first + ' ' + p.last).trim(), 'First Name': p.first, 'Last Name': p.last, Affiliation: aff,
        'Courses Taken': taken.join(','), 'Current Courses': current.join(','), Created: stamp, Updated: '' });
      return;
    }
    // existing profile: fill blanks, add courses; a "current" course from an earlier term moves to Courses Taken
    var oldTaken = rptList_(row['Courses Taken']), oldCur = rptList_(row['Current Courses']);
    var nowIds = {}; current.forEach(function (id) { nowIds[id] = true; });
    var newCur = oldCur.filter(function (id) { return nowIds[id] || !taken.some(function (t) { return t === id; }); });
    oldCur.forEach(function (id) { if (newCur.indexOf(id) < 0 && oldTaken.indexOf(id) < 0) oldTaken.push(id); });
    taken.forEach(function (id) { if (oldTaken.indexOf(id) < 0) oldTaken.push(id); });
    current.forEach(function (id) { if (newCur.indexOf(id) < 0) newCur.push(id); });
    var v = { 'Courses Taken': oldTaken.join(','), 'Current Courses': newCur.join(',') };
    if (!rptStr_(row['First Name']) && !rptStr_(row.Name)) { v['First Name'] = p.first; v['Last Name'] = p.last; v.Name = (p.first + ' ' + p.last).trim(); }
    if (!rptStr_(row.Affiliation) && aff) v.Affiliation = aff;
    var changed = Object.keys(v).some(function (k) { return rptStr_(row[k]) !== rptStr_(v[k]); });
    if (changed) { out.updatedProfiles++; if (o.apply) rptUpdate_(pt, row, v); }
  });
  if (o.apply) rptAppendMany_(pt, addProfiles);
  // Patron -> lab access badge
  var badge = null; (assets.badges || []).forEach(function (b) { if (b.id === RPT_IMPORT_PATRON_BADGE) badge = b; });
  out.patronBadge = badge ? badge.name : '';
  var patrons = people.filter(function (p) { return p.patron; });
  out.patrons = patrons.length;
  if (badge) {
    var held = {}; rptAwards_(book).forEach(function (a) { if (a.status === 'active') held[a.email + '|' + a.badgeId] = true; });
    var at = o.apply ? rptTable_(book, 'Awards') : null, today = rptToday_(), addAwards = [];
    patrons.forEach(function (p) { if (held[p.email + '|' + badge.id]) return; out.badges++;
      if (o.apply) addAwards.push({ ID: 'AW-' + Utilities.getUuid().slice(0, 8), Email: p.email, 'Badge ID': badge.id, Badge: badge.name, Awarded: today, By: o.by || '', Status: 'active', Note: 'Imported from Moodle (Patron)' }); });
    if (o.apply) rptAppendMany_(at, addAwards);
  }
  // IDEAS Core -> Admin, Studio Monitors -> Manager (only people not already on the Staff tab)
  var st = book.getSheetByName('Staff') ? rptTable_(book, 'Staff') : null, onStaff = {};
  if (st) st.rows.forEach(function (r) { onStaff[rptProfileEmail_(r.Email)] = true; });
  people.forEach(function (p) {
    var role = p.core ? 'admin' : p.monitor ? 'manager' : ''; if (!role || onStaff[p.email]) return;
    out.staff.push((p.first + ' ' + p.last).trim() + ' (' + (role === 'admin' ? 'Admin' : 'Manager') + ')');
    if (o.apply) rptAppend_(st || (st = rptTable_(book, 'Staff')), { Email: p.email, Name: (p.first + ' ' + p.last).trim(), Role: role === 'admin' ? 'Admin' : 'Manager' });
  });
  out.nowTerm = ({ Fa: 'Fall', Sp: 'Spring', Su: 'Summer', Wi: 'Winter' })[now.term] + ' ' + now.year;
  return out;
}
function rptImportSummary_(r, done) {
  var L = [];
  L.push((done ? 'Imported ' : 'Ready to import ') + r.people + ' people: ' + r.newProfiles + ' new profiles, ' + r.updatedProfiles + ' existing profiles ' + (done ? 'updated' : 'to update') + '.');
  L.push(r.courses.length + ' courses (' + r.newCourses.length + ' new on the Courses tab' + (r.newCourses.length ? ': ' + r.newCourses.join(', ') : '') + ').');
  L.push('Courses before ' + r.nowTerm + ' go under Courses Taken; ' + r.current + ' people have a course this term.');
  L.push(r.patronBadge ? r.badges + ' "' + r.patronBadge + '" badges for Patrons (' + r.patrons + ' Patrons; the rest already hold it).' : 'Patron badge ' + RPT_IMPORT_PATRON_BADGE + ' is not active on the Badges tab, so no badges.');
  L.push(r.staff.length ? 'Added to the Staff tab: ' + r.staff.join(', ') + '.' : 'No one new on the Staff tab.');
  if (r.sameName.length) L.push('\nSame name, different emails (check by hand): ' + r.sameName.join('; ') + '.');
  if (r.notWesleyan.length) L.push('Not a Wesleyan email (they cannot sign in to the app with it): ' + r.notWesleyan.join(', ') + '.');
  if (r.skipped.length) L.push('Skipped: ' + r.skipped.join(', ') + '.');
  return L.join('\n');
}
// Makerspace menu: Import participants (Moodle CSV)
function importParticipants() {
  var ui = SpreadsheetApp.getUi();
  var a = ui.prompt('Import participants (Moodle CSV)', 'Upload the Moodle participants .csv to Google Drive, then paste its link (or file ID) here.\n\n' +
    'People are matched by email, so running it again with a newer file is safe: it only adds what is new.', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  var m = /[-\w]{25,}/.exec(a.getResponseText()); if (!m) { ui.alert('That is not a Google Drive link or file ID.'); return; }
  var text; try { text = DriveApp.getFileById(m[0]).getBlob().getDataAsString('UTF-8'); } catch (e) { ui.alert('Could not open that file: ' + e.message); return; }
  var preview = rptImportParticipants_(text, {});
  var b = ui.prompt('Check before importing', rptImportSummary_(preview, false) + '\n\nEmails to leave out (separated by commas), or leave blank. Press OK to import.', ui.ButtonSet.OK_CANCEL);
  if (b.getSelectedButton() !== ui.Button.OK) return;
  var done = rptLocked_(function () { return rptImportParticipants_(text, { apply: true, skip: b.getResponseText(), by: Session.getEffectiveUser().getEmail() }); });
  ui.alert('Participants imported', rptImportSummary_(done, true), ui.ButtonSet.OK);
}
function removeDemoPeople() {
  var ui = SpreadsheetApp.getUi();
  if (ui.alert('Remove demo people', 'Removes every person with an @' + RPT_DEMO_DOMAIN + ' email (profiles, Staff rows, badge awards) and the DEMO courses. Nothing else is touched.', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  var n = rptLocked_(function () { return rptRemoveDemo_(rptAssetBook_(), rptBook_()); });
  ui.alert('Demo people removed', n.people + ' demo profiles and ' + n.courses + ' demo courses removed.', ui.ButtonSet.OK);
}

function showWebAppLink() {
  var url = ScriptApp.getService().getUrl();
  SpreadsheetApp.getUi().alert('Web app link', url ? url + '\n\nStation QR codes add ?s=ST-01 (station) or ?i=EQ-0016 (item).' : 'Not deployed yet. See docs/GOOGLE_SETUP.md.', SpreadsheetApp.getUi().ButtonSet.OK);
}

/* ---------------- photos of machines, tools, consumables and storage locations ---------------- */
// Any staff member signed in with their own account can set one by tapping its photo spot. The picture (already shrunk on
// the phone) goes into the private report-photos folder; the Photos tab says which file belongs to what. Everyone signed
// in can see them (pages load them as they scroll into view).
var RPT_PHOTO_MAX_CHARS = 1500000;   // ~1.1 MB picture
function rptPhotoTargetOk_(target) {
  var a = rptAssets_(), m;
  if ((m = /^place:(.+)$/.exec(target))) return (a.locations || []).some(function (l) { return l.id === m[1]; });
  if ((m = /^station:(.+)$/.exec(target))) return (a.stations || []).some(function (x) { return x.id === m[1]; });
  return a.items.some(function (it) { return it.id === target; });
}
// target -> last-changed time (the page asks for the picture itself only when it is on screen)
function rptPhotoIndex_(book, hiddenItem, hiddenSt) {
  var out = {};
  if (!book.getSheetByName('Photos')) return out;
  rptTable_(book, 'Photos').rows.forEach(function (r) {
    var t = r.Target; if (!t || !r['File ID']) return;
    if ((hiddenItem && hiddenItem[t]) || (hiddenSt && hiddenSt[t.replace(/^station:/, '')])) return;
    out[t] = r.Updated || '1';
  });
  return out;
}
function api_setPhoto(target, dataUrl, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  if (!me.staff || me.viaPin || !me.email) throw new Error('Only staff signed in with their own account can set photos.');
  target = rptStr_(target);
  if (!rptPhotoTargetOk_(target)) throw new Error('That is not a machine, tool, consumable or location in the Asset List.');
  var m = dataUrl ? /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl)) : null;
  if (dataUrl && !m) throw new Error('That picture could not be read. Try a JPEG or PNG photo.');
  if (dataUrl && dataUrl.length > RPT_PHOTO_MAX_CHARS) throw new Error('That picture is too large.');
  return rptLocked_(function () {
    rptEnsureTab_(book, 'Photos');
    var t = rptTable_(book, 'Photos'), row = null, now = rptNow_();
    t.rows.forEach(function (r) { if (r.Target === target) row = r; });
    var fileId = '';
    if (m) {
      var folder = DriveApp.getFolderById(rptProps_().getProperty('PHOTOS_ID'));
      fileId = folder.createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], 'photo ' + target.replace(/[^A-Za-z0-9-]/g, '_') + (m[1] === 'image/png' ? '.png' : '.jpg'))).getId();
    }
    if (row && row['File ID']) { try { DriveApp.getFileById(row['File ID']).setTrashed(true); } catch (e) { /* already gone: fine */ } }
    if (row) rptUpdate_(t, row, { 'File ID': fileId, Updated: now, 'Updated By': me.email });
    else rptAppend_(t, { Target: target, 'File ID': fileId, Updated: now, 'Updated By': me.email });
    try { CacheService.getScriptCache().remove('ph:' + target); } catch (e) { /* fine */ }
    return { state: rptState_(me, book, settings) };
  });
}
// Pictures for up to 40 targets at once: { target: data URL }.
function api_photos(targets, token) {
  var book = rptBook_();
  if (!book.getSheetByName('Photos') || !Array.isArray(targets)) return {};
  var want = {}; targets.slice(0, 40).forEach(function (t) { want[rptStr_(t)] = 1; });
  var cache = CacheService.getScriptCache(), out = {};
  rptTable_(book, 'Photos').rows.forEach(function (r) {
    if (!want[r.Target] || !r['File ID']) return;
    var hit = null; try { hit = cache.get('ph:' + r.Target); } catch (e) { /* fine */ }
    if (hit) { out[r.Target] = hit; return; }
    try {
      var blob = DriveApp.getFileById(r['File ID']).getBlob();
      out[r.Target] = 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
      try { cache.put('ph:' + r.Target, out[r.Target], 21600); } catch (e) { /* too big to cache: fine */ }
    } catch (e) { /* file gone: no picture */ }
  });
  return out;
}

/* ---------------- MSDS: admins link safety data sheets to items (written into the Asset List's MSDS column) ---------------- */

var RPT_MSDS_TAB = { equipment: 'Equipment', tool: 'Tools', consumable: 'Consumables' };
function api_setMsds(itemId, sdIds, token) {
  var book = rptBook_(), settings = rptSettings_(book), me = rptWho_(token, book, settings);
  if (!me.staff || me.viaPin || (me.role !== 'admin' && me.role !== 'owner')) throw new Error('Only an Admin signed in with their own account can link safety data sheets.');
  var item = rptItem_(itemId), tabName = RPT_MSDS_TAB[item.kind];
  if (!tabName) throw new Error('Only machines, tools and consumables can have a safety data sheet.');
  var all = {}; (rptAssets_().msds || []).forEach(function (d) { all[d.id] = d; });
  var ids = (Array.isArray(sdIds) ? sdIds : []).map(rptStr_).filter(function (x, i, a) { return all[x] && a.indexOf(x) === i; });
  // Each entry reads "SD-004 · Name" (the same text as the sheet's dropdown), so the cell stays readable.
  var text = ids.map(function (x) { return x + ' \u00b7 ' + all[x].name; }).join(', ');
  return rptLocked_(function () {
    var assetBook = rptAssetBook_(), sh = assetBook.getSheetByName(tabName);
    if (!sh) throw new Error('The Asset List has no ' + tabName + ' tab.');
    var values = sh.getDataRange().getDisplayValues(), head = values[0].map(function (h) { return rptStr_(h).toLowerCase().replace(/[^a-z0-9]/g, ''); });
    var idCol = head.indexOf('id'), sdCol = -1;
    ['msds', 'sds', 'safetydata', 'safetydatasheet', 'safetydatasheets'].forEach(function (k) { if (sdCol < 0) sdCol = head.indexOf(k); });
    if (idCol < 0) throw new Error('The ' + tabName + ' tab has no ID column.');
    var row = -1;
    for (var r = 1; r < values.length; r++) if (rptStr_(values[r][idCol]) === itemId) { row = r; break; }
    if (row < 0) throw new Error(itemId + ' was not found on the ' + tabName + ' tab.');
    if (sdCol < 0) { sdCol = sh.getLastColumn(); sh.getRange(1, sdCol + 1).setValue('MSDS'); }   // no column yet: add one at the end
    sh.getRange(row + 1, sdCol + 1).setValue(text);
    try { CacheService.getScriptCache().remove('assets:v3'); } catch (e) { /* fine */ }
    return { state: rptState_(me, book, settings) };
  });
}
