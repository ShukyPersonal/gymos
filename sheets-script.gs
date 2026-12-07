// Gym Coach → Google Sheets sync
// Deploy as: Web app, Execute as: Me, Who has access: Anyone
//
// Optional. The app dedupes on the phone and posts the same `{ rows }` body
// the currently deployed web app already accepts, so syncing does not require
// a redeploy. Pasting this version later adds a lock, skips a workout id the
// sheet already has, and writes each workout with one setValues. Rows saved
// before the Session Id column are left as they are. Skip rules match
// src/sheetSync.js (planSheetAppends).

// Hardcoded so the script works no matter which Apps Script editor it was
// pasted into. Get the ID from the spreadsheet URL between /d/ and /edit.
const WORKOUTS_SS_ID = 'YOUR.SPREADSHEET.ID';

function _ss() {
  return SpreadsheetApp.openById(WORKOUTS_SS_ID);
}

function getOrCreateSheet(name, headers) {
  const ss = _ss();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sheet;
}

// Read the Workouts tab and return it grouped as sessions, so the app can
// restore local history after a reinstall (AsyncStorage is wiped on uninstall).
// Hit this with a GET on the deployed web-app URL.
function doGet(e) {
  try {
    const ss = _ss();
    const sheet = ss.getSheetByName('Workouts');
    if (!sheet) return ok({ sessions: [], debug: { ssName: ss.getName(), sheetNames: ss.getSheets().map(function(s){return s.getName();}) } });
    const data = sheet.getDataRange().getValues();
    if (data.length < 2) return ok({ sessions: [] });

    const byDate = {};
    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      const dateVal = row[0];
      if (!dateVal) continue;

      let key;
      if (dateVal instanceof Date) {
        key = Utilities.formatDate(dateVal, Session.getScriptTimeZone(), 'yyyy-MM-dd');
      } else if (typeof dateVal === 'string' && /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(dateVal)) {
        const parts = dateVal.split('/').map(Number);
        key = parts[2] + '-' + String(parts[1]).padStart(2, '0') + '-' + String(parts[0]).padStart(2, '0');
      } else {
        continue;
      }

      if (!byDate[key]) byDate[key] = [];
      byDate[key].push({
        exercise_id: String(row[1] || ''),
        set_num: Number(row[2]) || 0,
        weight: row[3] === '' || row[3] == null ? null : Number(row[3]),
        reps: row[4] === '' || row[4] == null ? null : Number(row[4]),
        target_reps: row[5] === '' || row[5] == null ? null : Number(row[5]),
        skipped: row[7] === 'Yes',
        feel: row[9] ? String(row[9]) : null,
      });
    }

    const sessions = Object.keys(byDate).sort().map(function(key) {
      return {
        date: key + 'T12:00:00.000Z',
        duration_min: 0,
        sets: byDate[key],
      };
    });

    return ok({ sessions: sessions });
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'error', message: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return writePost_(e);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'error', message: err && err.message ? err.message : String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function writePost_(e) {
  var data = JSON.parse(e.postData.contents);

  if (data.type === 'crash') {
    var crashSheet = getOrCreateSheet('Crashes', ['Timestamp', 'Error', 'Stack', 'Context']);
    crashSheet.appendRow([data.timestamp, data.error, data.stack, data.context]);
    return ok({ rows: 1 });
  }

  var sheet = getOrCreateSheet('Workouts', ['Date', 'Exercise', 'Set #', 'Weight (kg)', 'Reps', 'Target Reps', 'Hit Target', 'Skipped', 'Day', 'Feel', 'Session Id']);
  ensureSessionIdHeader_(sheet);

  var sessions = sessionsFromPayload_(data);
  var existing = loadExistingWorkouts_(sheet);
  var written = 0;
  var skipped = 0;

  sessions.forEach(function(session) {
    var id = session.id ? String(session.id) : '';
    var rows = session.rows || [];
    if (!rows.length) {
      skipped++;
      return;
    }
    if (id && existing.ids[id]) {
      skipped++;
      return;
    }
    var fingerprints = rows.map(fingerprintRow_).filter(Boolean);
    if (fingerprints.length && fingerprints.every(function(fp) { return existing.fps[fp]; })) {
      skipped++;
      return;
    }
    appendSessionBatch_(sheet, rows);
    written += rows.length;
    if (id) existing.ids[id] = true;
    fingerprints.forEach(function(fp) { existing.fps[fp] = true; });
  });

  return ok({ rows: written, skippedSessions: skipped });
}

function ensureSessionIdHeader_(sheet) {
  var cell = sheet.getRange(1, 11);
  if (!cell.getValue()) {
    cell.setValue('Session Id');
    cell.setFontWeight('bold');
  }
}

function sessionsFromPayload_(data) {
  if (Array.isArray(data.sessions) && data.sessions.length) {
    return data.sessions.map(function(session) {
      return {
        id: session && session.id ? String(session.id) : '',
        rows: session && Array.isArray(session.rows) ? session.rows : [],
      };
    });
  }
  var rows = Array.isArray(data.rows) ? data.rows : [];
  var groups = [];
  var byId = {};
  var anonymous = [];
  rows.forEach(function(row) {
    var id = row && row.length > 10 && row[10] ? String(row[10]) : '';
    if (!id) {
      anonymous.push(row);
      return;
    }
    if (!byId[id]) {
      byId[id] = { id: id, rows: [] };
      groups.push(byId[id]);
    }
    byId[id].rows.push(row);
  });
  if (anonymous.length) groups.push({ id: '', rows: anonymous });
  return groups;
}

function loadExistingWorkouts_(sheet) {
  var ids = {};
  var fps = {};
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (row[10]) ids[String(row[10])] = true;
    var fp = fingerprintRow_(row);
    if (fp) fps[fp] = true;
  }
  return { ids: ids, fps: fps };
}

function appendSessionBatch_(sheet, rows) {
  var values = rows.map(function(row) {
    var out = [];
    for (var c = 0; c < 11; c++) {
      var value = row && row.length > c ? row[c] : '';
      out.push(value == null ? '' : value);
    }
    return out;
  });
  var start = sheet.getLastRow() + 1;
  sheet.getRange(start, 1, values.length, 11).setValues(values);
}

function normalizeDateKey_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  var text = String(value || '').trim();
  var dmy = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    return dmy[3] + '-' + ('0' + dmy[2]).slice(-2) + '-' + ('0' + dmy[1]).slice(-2);
  }
  var ymd = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return ymd[1] + '-' + ymd[2] + '-' + ymd[3];
  return '';
}

function fingerprintRow_(row) {
  if (!row) return '';
  var date = normalizeDateKey_(row[0]);
  if (!date) return '';
  return [
    date,
    String(row[1] == null ? '' : row[1]),
    String(row[2] == null ? '' : row[2]),
    String(row[3] == null ? '' : row[3]),
    String(row[4] == null ? '' : row[4]),
  ].join('|');
}

function ok(extra) {
  return ContentService
    .createTextOutput(JSON.stringify({ status: 'ok', ...extra }))
    .setMimeType(ContentService.MimeType.JSON);
}
