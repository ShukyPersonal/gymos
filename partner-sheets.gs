// Bind to Partner's spreadsheet. The pairing token stays in Script Properties.
const WORKOUTS_SS_ID = 'YOUR.SPREADSHEET.ID';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Gymos').addItem('Show backup code', 'pairPhone').addToUi();
}

function pairPhone() {
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('pairing');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('pairing', token);
  }
  const url = ScriptApp.getService().getUrl();
  const id = url && url.match(/\/s\/([\w-]+)\/exec/);
  const ui = SpreadsheetApp.getUi();
  if (!id) return ui.alert('Deploy the Gymos web app first.');
  ui.showModalDialog(HtmlService.createHtmlOutput(
    '<p>Paste this private code in Gymos on Partner’s phone.</p><textarea readonly rows="5" style="width:98%" onclick="this.select()">' +
    id[1] + '.' + token + '</textarea>'), 'Backup code');
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    const key = PropertiesService.getScriptProperties().getProperty('pairing');
    if (!key || data.token !== key) return reply_({status:'denied'});
    const result = {status:'ok', profile:'partner'};
    const tab = SpreadsheetApp.openById(WORKOUTS_SS_ID).getSheetByName('Workouts');
    if (!tab || tab.getRange('L1').getValue() !== 'Time (s)') throw Error();
    if (data.action === 'check') return reply_(result);
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const rows = tab.getDataRange().getValues().slice(1);
      if (data.action === 'read') {
        const sessions = new Map();
        for (const r of rows) {
          const date = String(r[10]);
          if (!date || !r[1]) continue;
          if (!sessions.has(date)) sessions.set(date, {date, day:r[8], sets:[]});
          sessions.get(date).sets.push({
            exercise_id:r[1], set_num:r[2], weight:r[3] === '' ? null : r[3],
            reps:r[4] || null, skipped:r[7] === 'Yes', feel:r[9] || null, duration_sec:r[11] || null,
            ...(r[1] === 'walk' && r[12] ? { distance_km:r[12] } : {})
          });
        }
        result.sessions = Array.from(sessions.values());
      } else if (data.action === 'write') {
        const seen = new Set(rows.map(r => String(r[10])));
        const add = [];
        for (const session of data.sessions) {
          if (seen.has(session.id)) continue;
          if (new Date(session.id).toISOString() !== session.id) throw Error();
          for (const row of session.rows) {
            // Previous installs still send twelve columns.
            if (row.length === 12) row.push('');
            if (row.length !== 13 || row[10] !== session.id || row.some(v =>
              typeof v !== 'number' && (typeof v !== 'string' || /^\s*[=+@-]/.test(v)))) throw Error();
            add.push(row);
          }
          seen.add(session.id);
        }
        if (add.length) tab.getRange(rows.length+2, 1, add.length, 13).setValues(add);
        SpreadsheetApp.flush();
      } else throw Error();
      return reply_(result);
    } finally { lock.releaseLock(); }
  } catch (_) { return reply_({status:'error'}); }
}
