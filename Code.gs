/**
 * Makerspace Suite - "Publish to podium" for the Asset List Google Sheet.   (asset-list format version 2)
 *
 * Install: in the sheet, Extensions > Apps Script, replace everything in Code.gs with this file, Save.
 * Reload the sheet; a "Makerspace" menu appears. See docs/SHEET_SETUP.md.
 *
 * What Publish does:
 * Station items: fill in the Station column (any tab). Older way still works: Category = STATION (tools, consumables) or the
 *   Station Consumable box, with the station's name in Loc 1.
 *   1. Gives every new row a permanent ID (EQ-0048, TL-0009, AC-0001, CS-0002, ST-20, CT-12, LOC-024).
 *      IDs are never changed or reused. A copied row's repeated ID is replaced with a new one.
 *   2. Writes podium-data/asset-list.json next to this sheet in Google Drive.
 *      The podium tablet reads that file when staff tap "Update from sheet".
 * Columns are found by their header text, so you can reorder columns and add new ones freely.
 * Tabs not listed in TABS below (Clients, Lists, future pages) are ignored.
 */

var TABS = {
  Stations:    { kind: 'station',    prefix: 'ST-',  width: 2 },
  Categories:  { kind: 'category',   prefix: 'CT-',  width: 2 },
  Equipment:   { kind: 'equipment',  prefix: 'EQ-',  width: 4 },
  Tools:       { kind: 'tool',       prefix: 'TL-',  width: 4 },
  Accessories: { kind: 'accessory',  prefix: 'AC-',  width: 4 },
  Consumables: { kind: 'consumable', prefix: 'CS-',  width: 4 },
  Locations:   { kind: 'location',   prefix: 'LOC-', width: 3 },
  'Common Reports': { kind: 'common', prefix: 'CR-', width: 2, optional: true },
  Courses:     { kind: 'course',     prefix: 'CO-',  width: 2, optional: true },
  Semesters:   { kind: 'semester',   prefix: 'SM-',  width: 2, optional: true },
  Badges:      { kind: 'badge',      prefix: 'BG-',  width: 2, optional: true },
  Maintenance: { kind: 'maintenance', prefix: 'MT-', width: 2, optional: true },
  Workshops:   { kind: 'workshop',    prefix: 'WS-', width: 2, optional: true },
  Schedule:    { kind: 'schedule',    prefix: 'SC-', width: 2, optional: true },
};
var OUTPUT_FOLDER = 'podium-data';
var OUTPUT_FILE = 'asset-list.json';
var FORMAT_VERSION = 2;

// Header aliases (compared lower-case with spaces/punctuation removed). First match wins.
var COLS = {
  id: ['id'],
  name: ['name', 'stationname', 'categoryname', 'locname', 'coursename', 'coursetitle', 'semestername', 'semester', 'badge', 'badgename', 'task', 'taskname', 'workshop', 'workshopname'],
  code: ['code', 'coursecode', 'coursenumber'],
  start: ['start', 'startdate', 'starts', 'firstday'], end: ['end', 'enddate', 'ends', 'lastday'],
  common: ['commonname'],
  station: ['station'],
  category: ['category'],
  brand: ['brand'],
  model: ['modelname', 'model'],
  currentLocation: ['currentlocation'],
  loc1: ['loc1', 'loc'], loc2: ['loc2'], loc3: ['loc3'],
  overflow: ['overflowloc'], deepStorage: ['deepstorageloc'],
  subloc: ['subloc'],
  room: ['room'],
  notes: ['notes'], order: ['order', 'homeorder'], bannerColor: ['bannercolor', 'banner'], day: ['day', 'days', 'when'], hours: ['hours', 'time', 'times', 'open'],
  linkedTo: ['linkedto'],
  requiredFor: ['requiredfor'],
  excessWhen: ['excesswhen'], sufficientWhen: ['sufficientwhen'], lowWhen: ['lowwhen'],
  expires: ['expires'],
  stationCentered: ['stationcentered'],
  stationConsumable: ['stationconsumable'],
  link: ['link'],
  symbol: ['symbol'],
  color: ['color'],
  report: ['report'], showsOn: ['showson'], machines: ['machines'], hint: ['hint'],
  active: ['active'], tier: ['tier'], useAlone: ['usealone', 'unsupervised'], image: ['image', 'graphic'],
  link: ['calendlylink', 'link', 'bookinglink', 'url'], calendlyId: ['calendlyid', 'eventtype', 'calendlyuri'], leadsTo: ['leadsto', 'earns', 'givesbadge'],
  frequency: ['frequency', 'howoften', 'every'], assignedTo: ['assignedto', 'assigned', 'owners', 'owner'], instructions: ['instructions', 'steps', 'how'],
  description: ['description'], certifies: ['certifies', 'skills', 'youlllearn'], requires: ['requires', 'prerequisites', 'prereqs'],
};
// Checkbox columns: an unticked box reads "FALSE" on every row, so they never count as row content.
var CHECKBOX_COLS = ['stationcentered', 'stationconsumable', 'active', 'usealone'];
// Never copied into an item's "fields": row counters and pictures.
var SKIP_FIELDS = ['', '1', 'photo', 'order'];

function norm_(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
function str_(s) { return String(s == null ? '' : s).trim(); }
function yes_(s) { return /^(true|yes|y|x|1)$/i.test(str_(s)); }
function pad_(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }

/** Pure function: sheet values in, asset list out. No Google APIs here (so it can be tested anywhere). */
function buildAssetList(tables, opts) {
  opts = opts || {};
  var warnings = [], assignments = [], rows = {}, seen = {};

  // ---- pass 1: read every tab, give IDs to new rows ----
  Object.keys(TABS).forEach(function (tab) {
    var cfg = TABS[tab], values = tables[tab];
    rows[tab] = [];
    if (!values) { if (!cfg.optional) warnings.push('Tab "' + tab + '" was not found, so nothing was read from it.'); return; }
    if (!values.length) return;
    var head = values[0].map(function (h) { return str_(h) === '#' ? 'order' : norm_(h); }), col = {};   // '#' = display order
    Object.keys(COLS).forEach(function (k) {
      for (var i = 0; i < COLS[k].length; i++) { var at = head.indexOf(COLS[k][i]); if (at >= 0) { col[k] = at; break; } }
    });
    if (col.id == null) { warnings.push('Tab "' + tab + '" has no "ID" column; add one as the first column.'); return; }
    var notContent = {}, skipField = {};
    head.forEach(function (h, i) {
      if (SKIP_FIELDS.indexOf(h) >= 0) { notContent[i] = true; skipField[i] = true; }
      if (CHECKBOX_COLS.indexOf(h) >= 0) notContent[i] = true;
    });
    notContent[col.id] = skipField[col.id] = true;

    var idRe = new RegExp('^' + cfg.prefix + '(\\d+)$'), max = 0;
    for (var r = 1; r < values.length; r++) {
      var m = str_(values[r][col.id]).match(idRe);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    for (var r2 = 1; r2 < values.length; r2++) {
      var row = values[r2], has = false;
      for (var c = 0; c < row.length; c++) if (!notContent[c] && str_(row[c])) { has = true; break; }
      if (!has) continue;   // empty row (an ID left on an empty row is ignored too)
      var id = str_(row[col.id]);
      if (!idRe.test(id) || seen[id]) {
        if (id && seen[id]) warnings.push(tab + ' row ' + (r2 + 1) + ': ID ' + id + ' was already used (copied row?), so it got a new ID.');
        else if (id) warnings.push(tab + ' row ' + (r2 + 1) + ': "' + id + '" is not a valid ' + tab + ' ID, so it got a new one.');
        max += 1; id = cfg.prefix + pad_(max, cfg.width);
        assignments.push({ tab: tab, row: r2, col: col.id, id: id });
      }
      seen[id] = true;
      var get = (function (rw) { return function (k) { return col[k] == null ? '' : str_(rw[col[k]]); }; })(row);
      var fields = {};
      values[0].forEach(function (h, i) { var v = str_(row[i]); if (!skipField[i] && v && !(CHECKBOX_COLS.indexOf(norm_(h)) >= 0 && v === 'FALSE')) fields[str_(h)] = v; });
      rows[tab].push({ id: id, get: get, fields: fields, sheetRow: r2 + 1 });
    }
  });

  // ---- pass 2: lookup lists ----
  // The "#" column sets the order on the home page; stations with no number are left off the home grid (still reachable by
  // their QR code and everywhere else). With no numbers at all, every station shows, in row order.
  var stations = rows.Stations.map(function (r, i) {
    var n = parseFloat(r.get('order'));
    return { id: r.id, name: r.get('name') || ('Station ' + r.id), order: isFinite(n) ? n : 1000 + i, numbered: isFinite(n), symbol: r.get('symbol'), color: r.get('color'), bannerColor: r.get('bannerColor') };
  });
  var anyNumbered = stations.some(function (x) { return x.numbered; });
  stations.forEach(function (x) { x.home = anyNumbered ? x.numbered : true; delete x.numbered; });
  stations.sort(function (a, b) { return a.order - b.order; });
  var categories = rows.Categories.map(function (r, i) {
    return { id: r.id, name: r.get('name') || ('Category ' + r.id), order: i + 1, symbol: r.get('symbol'), color: r.get('color') };
  });
  var locations = rows.Locations.map(function (r) { return { id: r.id, name: r.get('name'), room: r.get('room'), fields: r.fields }; });
  var stByName = {}, stById = {}, catByName = {}, locByName = {}, rooms = {};
  stations.forEach(function (s) { stByName[norm_(s.name)] = s; stById[s.id] = s; });
  categories.forEach(function (c) { catByName[norm_(c.name)] = c; });
  locations.forEach(function (l) { if (l.name) locByName[norm_(l.name)] = l; if (l.room) rooms[norm_(l.room)] = l.room; });

  // A place (Loc 1 etc.) can be a storage location, a room, or a station.
  function place(name) {
    if (!name) return null;
    var k = norm_(name);
    if (locByName[k]) return { type: 'location', id: locByName[k].id, name: locByName[k].name };
    if (rooms[k]) return { type: 'room', id: 'room:' + rooms[k], name: rooms[k] };
    if (stByName[k]) return { type: 'station', id: stByName[k].id, name: stByName[k].name };
    return { type: 'unknown', id: 'place:' + name, name: name };
  }
  function expires(raw, id) {
    if (!raw) return '';
    if (/^n\/?a$/i.test(raw)) return 'N/A';
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    var d = new Date(raw);
    if (!isNaN(d)) return d.getFullYear() + '-' + pad_(d.getMonth() + 1, 2) + '-' + pad_(d.getDate(), 2);
    warnings.push(id + ': Expires "' + raw + '" is not a date or N/A, so it was left out.');
    return '';
  }

  // ---- pass 3: items ----
  var items = [], noHome = {};
  function base(r, kind) {
    var places = [r.get('loc1'), r.get('loc2'), r.get('loc3')].filter(String);
    return {
      id: r.id, kind: kind, sheetName: r.get('name'), commonName: r.get('common'),
      brand: r.get('brand'), model: r.get('model'), notes: r.get('notes'), link: r.get('link'),
      location: r.get('currentLocation') || r.get('loc1'), subloc: r.get('subloc'),
      places: places, overflowLoc: r.get('overflow'), deepStorageLoc: r.get('deepStorage'),
      stationId: null, stationName: '', categoryId: null, categoryName: '', place: null,
      fields: r.fields,
    };
  }
  function setStation(it, name) {
    it.stationName = name;
    var s = name ? stByName[norm_(name)] : null;
    it.stationId = s ? s.id : null;
    if (name && !s) warnings.push(it.id + ': station "' + name + '" is not on the Stations tab.');
  }
  function setCategory(it, name) {
    it.categoryName = name;
    var c = name ? catByName[norm_(name)] : null;
    it.categoryId = c ? c.id : null;
    if (name && !c) warnings.push(it.id + ': category "' + name + '" is not on the Categories tab.');
  }
  function levels(r) { return { excess: r.get('excessWhen'), sufficient: r.get('sufficientWhen'), low: r.get('lowWhen') }; }

  rows.Equipment.forEach(function (r) {
    var it = base(r, 'equipment');
    setStation(it, r.get('station'));
    it.stationCentered = yes_(r.get('stationCentered'));
    it.linkedTo = r.get('linkedTo');
    if (!it.stationId) noHome.equipment = (noHome.equipment || 0) + 1;
    items.push(it);
  });
  rows.Accessories.forEach(function (r) {
    var it = base(r, 'accessory');
    setStation(it, r.get('station'));
    it.requiredFor = r.get('requiredFor').split(/[,;\s]+/).filter(String);
    if (!it.stationId) noHome.accessory = (noHome.accessory || 0) + 1;
    items.push(it);
  });
  // Where a tool / consumable shows up. Station and Loc 1 may each hold several names, comma-separated
  // (the sheet's multi-select dropdown writes them that way).
  //  - Station column filled in: shown on each of those stations; Loc 1 is where it is stored (each place listed too).
  //  - Older way (Category STATION or the Station Consumable box): station names written in Loc 1.
  //  - Otherwise: listed by where it is kept (Loc 1).
  var split_ = function (v) { return String(v || '').split(/\s*[,;\n]\s*/).filter(String); };
  function stationOrPlace(it, tied, label, stationCol) {
    var locs = split_(it.places[0]), ids = [], used = {};
    split_(stationCol).forEach(function (t) {
      var sc = stByName[norm_(t)];
      if (!sc) warnings.push(it.id + ': Station "' + t + '" is not on the Stations tab.');
      else if (ids.indexOf(sc.id) < 0) ids.push(sc.id);
    });
    if (!ids.length && tied) {
      locs.forEach(function (t) { var sc = stByName[norm_(t)]; if (sc) { if (ids.indexOf(sc.id) < 0) ids.push(sc.id); used[t] = 1; } });
      if (!ids.length) warnings.push(it.id + ': marked as ' + label + ' but Loc ' + (locs.length ? '("' + locs.join(', ') + '") is not a station name.' : 'is empty.') + ' It is listed by location instead.');
    }
    it.stationTied = tied || ids.length > 0;
    it.stationIds = ids; it.stationId = ids[0] || null;
    it.stationName = ids.length ? ids.map(function (x) { return stById[x].name; }).join(', ') : '';
    it.placeList = [];
    locs.forEach(function (t) {
      if (used[t]) return;
      var p = place(t);
      if (p.type === 'station' && ids.indexOf(p.id) >= 0) return;   // already shown on that station
      if (!it.placeList.some(function (q) { return q.id === p.id; })) it.placeList.push(p);
    });
    it.place = it.placeList[0] || null;
    if (!ids.length && !it.place) noHome[it.kind] = (noHome[it.kind] || 0) + 1;
  }
  var isStationCat = function (name) { return norm_(name) === 'station'; };

  rows.Tools.forEach(function (r) {
    var it = base(r, 'tool');
    setCategory(it, r.get('category'));
    it.levels = levels(r);
    stationOrPlace(it, isStationCat(it.categoryName), 'a STATION tool', r.get('station'));
    items.push(it);
  });
  rows.Consumables.forEach(function (r) {
    var it = base(r, 'consumable');
    setCategory(it, r.get('category'));
    it.levels = levels(r);
    it.expires = expires(r.get('expires'), r.id);
    it.stationConsumable = yes_(r.get('stationConsumable'));
    stationOrPlace(it, it.stationConsumable || isStationCat(it.categoryName), 'a station consumable', r.get('station'));
    items.push(it);
  });

  // links between items
  var ids = {}; items.forEach(function (it) { ids[it.id] = it; });
  items.forEach(function (it) {
    if (it.linkedTo && !(ids[it.linkedTo] && ids[it.linkedTo].kind === 'equipment')) {
      warnings.push(it.id + ': "Linked To" ' + it.linkedTo + ' is not an equipment ID.'); it.linkedTo = '';
    }
    if (it.requiredFor) it.requiredFor = it.requiredFor.filter(function (x) {
      var ok = ids[x] && ids[x].kind === 'equipment';
      if (!ok) warnings.push(it.id + ': "Required For" ' + x + ' is not an equipment ID.');
      return ok;
    });
  });
  var NOHOME = {
    equipment: ['equipment item has', 'equipment items have', 'no station'],
    accessory: ['accessory has', 'accessories have', 'no station'],
    tool: ['tool has', 'tools have', 'no Loc (location)'],
    consumable: ['consumable has', 'consumables have', 'no Loc (location)'],
  };
  Object.keys(noHome).forEach(function (k) {
    var n = noHome[k], w = NOHOME[k];
    warnings.push(n + ' ' + (n === 1 ? w[0] : w[1]) + ' ' + w[2] + ' yet; ' + (n === 1 ? 'it appears' : 'they appear') + ' under "General Tools and Consumables".');
  });

  // Display names: Name, else Common Name, else station/category name. Repeats in the same group get #1, #2...
  var groups = {};
  items.forEach(function (it) {
    it.name = it.sheetName || it.commonName || it.stationName || it.categoryName || 'Unnamed item';
    var home = it.stationId || (it.place && it.place.id) || '';
    var key = it.kind + '|' + home + '|' + it.name.toLowerCase();
    (groups[key] = groups[key] || []).push(it);
  });
  Object.keys(groups).forEach(function (k) {
    var g = groups[k]; if (g.length > 1) g.forEach(function (it, i) { it.name = it.name + ' #' + (i + 1); });
  });

  // ---- Common Reports: ready-made reports for a station page, or for some/all machines at a station ----
  // Machines: blank = every machine at the station; otherwise machine types (Common Name), names or IDs, comma-separated.
  var commonReports = [];
  rows['Common Reports'].forEach(function (r) {
    var label = r.get('report');
    if (!label) { warnings.push(r.id + ': no Report text, so it was left out.'); return; }
    var stName = r.get('station'), st = stName ? stByName[norm_(stName)] : null;
    if (stName && !st) { warnings.push(r.id + ': station "' + stName + '" is not on the Stations tab, so it was left out.'); return; }
    var how = norm_(r.get('showsOn')), toks = r.get('machines').split(/\s*[,;\n]\s*/).filter(String);
    var on = how.indexOf('machine') === 0 ? 'machine' : how.indexOf('station') === 0 ? 'station' : (toks.length ? 'machine' : 'station');
    if (on === 'station' && !st) { warnings.push(r.id + ': shows on the station page but has no Station, so it was left out.'); return; }
    var pool = items.filter(function (it) { return it.kind === 'equipment' && (!st || it.stationId === st.id); });
    var picked = toks.length ? [] : pool.map(function (it) { return it.id; });
    toks.forEach(function (t) {
      var k = norm_(t), hit = pool.filter(function (it) {
        return it.id === t.toUpperCase() || norm_(it.commonName) === k || norm_(it.sheetName) === k || norm_(it.name) === k;
      });
      if (!hit.length) warnings.push(r.id + ': "' + t + '" is not a machine' + (st ? ' at ' + st.name : '') + '.');
      hit.forEach(function (it) { if (picked.indexOf(it.id) < 0) picked.push(it.id); });
    });
    if (on === 'machine' && !picked.length) { warnings.push(r.id + ': no machines match, so it does not appear anywhere.'); return; }
    commonReports.push({ id: r.id, label: label, hint: r.get('hint'), on: on, stationId: st ? st.id : null, itemIds: picked });
  });

  // ---- Courses and Semesters (for profiles) ----
  var courses = rows.Courses.map(function (r) {
    var code = r.get('code'), name = r.get('name');
    if (!code && !name) return null;
    return { id: r.id, code: code, name: name || code };
  }).filter(Boolean);
  function ymd(raw, id, what) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    var d = raw ? new Date(raw) : null;
    if (d && !isNaN(d)) return d.getFullYear() + '-' + pad_(d.getMonth() + 1, 2) + '-' + pad_(d.getDate(), 2);
    warnings.push(id + ': ' + what + ' "' + raw + '" is not a date, so this semester was left out.');
    return '';
  }
  var semesters = rows.Semesters.map(function (r) {
    var start = ymd(r.get('start'), r.id, 'Start'), end = start ? ymd(r.get('end'), r.id, 'End') : '';
    if (!start || !end) return null;
    if (end < start) { warnings.push(r.id + ': End is before Start, so this semester was left out.'); return null; }
    return { id: r.id, name: r.get('name') || r.id, start: start, end: end };
  }).filter(Boolean).sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });

  // ---- Badges: only rows ticked Active. Station(s) + Machines (blank = every machine at those stations) say what a
  // badge covers; Use Alone = holders may use those machines without supervision. Requires = other badges' names.
  var badges = [], badgeByName = {};
  rows.Badges.forEach(function (r) {
    if (!yes_(r.get('active'))) return;
    var name = r.get('name');
    if (!name) { warnings.push(r.id + ': no Badge name, so it was left out.'); return; }
    var stIds = [];
    split_(r.get('station')).forEach(function (t) {
      var sc = stByName[norm_(t)];
      if (!sc) warnings.push(r.id + ': Station "' + t + '" is not on the Stations tab.'); else if (stIds.indexOf(sc.id) < 0) stIds.push(sc.id);
    });
    var pool = items.filter(function (it) { return it.kind === 'equipment' && (!stIds.length || stIds.indexOf(it.stationId) >= 0); });
    // blank Machines = every machine at the station(s), except support units linked to another machine (e.g. chillers)
    var toks = split_(r.get('machines')), itemIds = toks.length ? [] : (stIds.length ? pool.filter(function (it) { return !it.linkedTo; }).map(function (it) { return it.id; }) : []);
    toks.forEach(function (t) {
      var k = norm_(t), hit = pool.filter(function (it) {
        return it.id === t.toUpperCase() || norm_(it.commonName) === k || norm_(it.sheetName) === k || norm_(it.name) === k;
      });
      if (!hit.length) warnings.push(r.id + ': "' + t + '" is not a machine' + (stIds.length ? ' at that station' : '') + '.');
      hit.forEach(function (it) { if (itemIds.indexOf(it.id) < 0) itemIds.push(it.id); });
    });
    var tierRaw = r.get('tier'), tier = /^\d$/.test(tierRaw) ? +tierRaw : null;
    if (tierRaw && tier === null) warnings.push(r.id + ': Tier "' + tierRaw + '" should be 0, 1 or 2.');
    var exRaw = r.get('expires'), ex = '', m;
    if (exRaw) {
      if ((m = exRaw.match(/^(\d+)\s*(months?|mo)$/i))) ex = +m[1] + 'm';
      else if ((m = exRaw.match(/^(\d+)\s*(years?|yrs?)$/i))) ex = (+m[1] * 12) + 'm';
      else if (/^grad/i.test(exRaw)) ex = 'graduation';
      else warnings.push(r.id + ': Expires "' + exRaw + '" should be blank, "12 months", "2 years" or "Graduation".');
    }
    var b = { id: r.id, name: name, stationIds: stIds, itemIds: itemIds, tier: tier, useAlone: yes_(r.get('useAlone')),
      image: r.get('image'), description: r.get('description'),
      certifies: r.get('certifies').split(/\n/).map(function (x) { return x.replace(/^[-\u2022*\s]+/, '').trim(); }).filter(String),
      requiresNames: split_(r.get('requires')), requires: [], expires: ex };
    badges.push(b); badgeByName[norm_(name)] = b;
  });
  badges.forEach(function (b) {
    b.requiresNames.forEach(function (n) {
      var x = badgeByName[norm_(n)];
      if (!x) warnings.push(b.id + ': requires "' + n + '", which is not an active badge.'); else if (x !== b) b.requires.push(x.id);
    });
    delete b.requiresNames;
  });

  // ---- Maintenance: tasks staff tick off. Station and/or Machines (each machine listed is its own check);
  // Frequency: Continuous, Weekly, Monthly, Semesterly or Yearly; Assigned To: names, initials or emails (blank = whoever
  // "Maintains" that station/machine on the Staff tab). An unticked Active box hides a task; a blank one does not.
  var FREQ = { continuous: 'continuous', ongoing: 'continuous', asneeded: 'continuous', anytime: 'continuous', weekly: 'weekly', week: 'weekly',
    monthly: 'monthly', month: 'monthly', semesterly: 'semesterly', semester: 'semesterly', persemester: 'semesterly', eachsemester: 'semesterly',
    yearly: 'yearly', year: 'yearly', annual: 'yearly', annually: 'yearly' };
  var maintenance = [];
  rows.Maintenance.forEach(function (r) {
    var act = r.get('active');
    if (act && !yes_(act)) return;
    var task = r.get('name');
    if (!task) { warnings.push(r.id + ': no Task, so it was left out.'); return; }
    var freq = FREQ[norm_(r.get('frequency'))];
    if (!freq) { warnings.push(r.id + ': Frequency "' + r.get('frequency') + '" should be Continuous, Weekly, Monthly, Semesterly or Yearly.'); return; }
    var stTok = r.get('station'), sc = stTok ? stByName[norm_(stTok)] : null;
    if (stTok && !sc) { warnings.push(r.id + ': Station "' + stTok + '" is not on the Stations tab.'); return; }
    var pool = items.filter(function (it) { return it.kind === 'equipment' && (!sc || it.stationId === sc.id); }), itemIds = [];
    split_(r.get('machines')).forEach(function (t) {
      var k = norm_(t), hit = pool.filter(function (it) { return it.id === t.toUpperCase() || norm_(it.commonName) === k || norm_(it.sheetName) === k || norm_(it.name) === k; });
      if (!hit.length) warnings.push(r.id + ': "' + t + '" is not a machine' + (sc ? ' at that station' : '') + '.');
      hit.forEach(function (it) { if (itemIds.indexOf(it.id) < 0) itemIds.push(it.id); });
    });
    var stationId = sc ? sc.id : null;
    if (!stationId && itemIds.length) items.forEach(function (it) { if (it.id === itemIds[0]) stationId = it.stationId || null; });
    maintenance.push({ id: r.id, task: task, stationId: stationId, itemIds: itemIds, frequency: freq,
      assignedTo: split_(r.get('assignedTo')), instructions: r.get('instructions') });
  });

  // ---- Workshops (Calendly): filled from your Calendly event types by Makerspace > Refresh Calendly workshops;
  // you add the Station (and optionally Machines), the badge it Leads To and the one it Requires.
  var workshops = [];
  rows.Workshops.forEach(function (r) {
    var act = r.get('active');
    if (act && !yes_(act)) return;
    var name = r.get('name'), link = r.get('link');
    if (!name || !/^https:\/\/calendly\.com\//i.test(link)) { if (name || link) warnings.push(r.id + ': needs a Workshop name and a https://calendly.com/ link.'); return; }
    var stTok = r.get('station'), sc = stTok ? stByName[norm_(stTok)] : null;
    if (stTok && !sc) warnings.push(r.id + ': Station "' + stTok + '" is not on the Stations tab.');
    var pool = items.filter(function (it) { return it.kind === 'equipment' && (!sc || it.stationId === sc.id); }), itemIds = [];
    split_(r.get('machines')).forEach(function (t) {
      var k = norm_(t), hit = pool.filter(function (it) { return it.id === t.toUpperCase() || norm_(it.commonName) === k || norm_(it.sheetName) === k || norm_(it.name) === k; });
      if (!hit.length) warnings.push(r.id + ': "' + t + '" is not a machine' + (sc ? ' at that station' : '') + '.');
      hit.forEach(function (it) { if (itemIds.indexOf(it.id) < 0) itemIds.push(it.id); });
    });
    var badgeOf = function (col) {
      var t = r.get(col); if (!t) return null;
      var b = null; badges.forEach(function (x) { if (x.id === t.toUpperCase() || norm_(x.name) === norm_(t)) b = x; });
      if (!b) warnings.push(r.id + ': "' + t + '" is not an active badge.');
      return b ? b.id : null;
    };
    var stationId = sc ? sc.id : null;
    if (!stationId && itemIds.length) items.forEach(function (it) { if (it.id === itemIds[0]) stationId = it.stationId || null; });
    workshops.push({ id: r.id, name: name, link: link.split('?')[0], eventType: r.get('calendlyId'), stationId: stationId, itemIds: itemIds,
      leadsTo: badgeOf('leadsTo'), requires: badgeOf('requires'), description: r.get('description') });
  });

  // ---- Schedule: the IDEAS Lab schedule page (Day, Hours, Notes), in row order.
  var schedule = rows.Schedule.map(function (r) { return { id: r.id, day: r.get('day'), hours: r.get('hours'), notes: r.get('notes') }; })
    .filter(function (x) { return x.day || x.hours || x.notes; });

  return {
    list: {
      format: 'makerspace-asset-list', version: FORMAT_VERSION,
      publishedAt: opts.now || new Date().toISOString(), source: { sheetId: opts.sheetId || '', sheetName: opts.sheetName || '' },
      stations: stations, categories: categories, locations: locations,
      rooms: Object.keys(rooms).map(function (k) { return rooms[k]; }),
      items: items, commonReports: commonReports, courses: courses, semesters: semesters, badges: badges, maintenance: maintenance, workshops: workshops, schedule: schedule, warnings: warnings,
    },
    assignments: assignments,
  };
}

/* ---------------- Google Sheets glue (only runs inside Apps Script) ---------------- */

function onOpen() {
  var menu = SpreadsheetApp.getUi().createMenu('Makerspace')
    .addItem('Publish to podium (offline tablet version)', 'publishToPodium');
  // Google-hosted version (Server.gs in this same project), if present
  if (typeof setupReporting === 'function') {
    menu.addSeparator()
      .addItem('Set up reporting (first time)', 'setupReporting')
      .addItem('Set podium staff PIN', 'setPodiumPin')
      .addItem('Show web app link', 'showWebAppLink')
      .addItem('Check permissions', 'checkMakerspacePermissions')
      .addSeparator()
      .addItem('Import participants (Moodle CSV)', 'importParticipants')
      .addItem('Turn on badge renewal reminders', 'turnOnBadgeReminders')
      .addItem('Turn off badge renewal reminders', 'turnOffBadgeReminders')
      .addItem('Load demo people (for trying it out)', 'loadDemoPeople')
      .addItem('Remove demo people', 'removeDemoPeople')
      .addSeparator()
      .addItem('Connect Calendly', 'connectCalendly')
      .addItem('Refresh Calendly workshops', 'refreshCalendlyWorkshops')
      .addItem('Disconnect Calendly (stop all contact)', 'disconnectCalendly');
  }
  menu.addToUi();
}

function publishToPodium() {
  var ss = SpreadsheetApp.getActive(), ui = SpreadsheetApp.getUi(), tables = {};
  Object.keys(TABS).forEach(function (tab) {
    var sh = ss.getSheetByName(tab);
    if (sh) tables[tab] = sh.getDataRange().getDisplayValues();
  });
  var res = buildAssetList(tables, { now: new Date().toISOString(), sheetId: ss.getId(), sheetName: ss.getName() });

  // write new IDs back into the sheet
  res.assignments.forEach(function (a) { ss.getSheetByName(a.tab).getRange(a.row + 1, a.col + 1).setValue(a.id); });
  SpreadsheetApp.flush();

  // podium-data/asset-list.json next to the sheet
  var parents = DriveApp.getFileById(ss.getId()).getParents();
  var parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  var folders = parent.getFoldersByName(OUTPUT_FOLDER);
  var folder = folders.hasNext() ? folders.next() : parent.createFolder(OUTPUT_FOLDER);
  var text = JSON.stringify(res.list, null, 1);
  var files = folder.getFilesByName(OUTPUT_FILE);
  if (files.hasNext()) files.next().setContent(text); else folder.createFile(OUTPUT_FILE, text, 'application/json');

  var L = res.list, count = {};
  L.items.forEach(function (it) { count[it.kind] = (count[it.kind] || 0) + 1; });
  var msg = 'Published to "' + OUTPUT_FOLDER + '/' + OUTPUT_FILE + '":\n' +
    (count.equipment || 0) + ' equipment, ' + (count.tool || 0) + ' tools, ' + (count.accessory || 0) + ' accessories, ' +
    (count.consumable || 0) + ' consumables; ' + L.stations.length + ' stations, ' + L.categories.length + ' categories.\n' +
    (res.assignments.length ? res.assignments.length + ' new ID(s) were added.\n' : '') +
    '\nOn the tablet: Staff > Data > Update from sheet (after Google Drive has synced).';
  if (L.warnings.length) msg += '\n\nPlease check:\n- ' + L.warnings.join('\n- ');
  ui.alert('Makerspace: published', msg, ui.ButtonSet.OK);
}
