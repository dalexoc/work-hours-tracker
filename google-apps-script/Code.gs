/*
  Work Hours Tracker: sync script for Google Apps Script
  ------------------------------------------------------
  This small script runs in YOUR Google account and keeps your hours in a Google Sheet,
  so the app shows the same hours on every device (tablet, phone, computer).

  How it works:
    - The app sends its changes (new, edited or deleted entries) to this script.
    - The script saves them in a sheet called "Work Hours Tracker data" in your Google Drive,
      then sends back the full list of entries.
    - Every device does the same, so they all end up with the same list.

  Setup (one time) is in the README, under "Syncing between devices".

  Security:
    - Set PASSPHRASE below to a long phrase only you know. The app must send the same phrase,
      or the script refuses the request.
    - Don't share your web app link or passphrase. Anyone with both could read and change your hours.
    - The copy of this file in the public GitHub repo has no real passphrase in it, and should never have one.

  Each row in the sheet is one entry. The first 7 columns are what the app uses;
  the last 4 are filled in for you to read in Sheets (local date, times and hours).
*/

// ---- Change this before you deploy. Use something long, e.g. four random words. ----
const PASSPHRASE = "CHANGE-ME";

const SPREADSHEET_NAME = "Work Hours Tracker data";
const SHEET_NAME = "Entries";
const HEADERS = ["id", "start", "end", "project", "note", "updated", "deleted",
                 "Date", "Start", "End", "Hours"];

/**
 * Run this once from the Apps Script editor (select "setup", then Run).
 * It asks for permission, creates the sheet and prints its link in the log.
 */
function setup() {
  const sheet = getSheet_();
  Logger.log("Your hours sheet: " + sheet.getParent().getUrl());
  if (PASSPHRASE === "CHANGE-ME") {
    Logger.log("Remember to change PASSPHRASE at the top of the script before you deploy.");
  }
}

/** Opening the web app link in a browser just shows that it's running. */
function doGet() {
  return json_({ ok: true, message: "Work Hours Tracker sync is running." });
}

/**
 * The app talks to the script here.
 * Request body (JSON): { passphrase: "...", changes: [ entry, entry, ... ] }
 *   entry: { id, start, end, project, note, updated, deleted }
 * Reply (JSON): { ok: true, entries: [ every entry that isn't deleted ] }
 */
function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: "The request couldn't be read." });
  }

  if (PASSPHRASE === "CHANGE-ME") {
    return json_({ ok: false, error: "Set a passphrase in the Google script first." });
  }
  if (body.passphrase !== PASSPHRASE) {
    return json_({ ok: false, error: "Wrong passphrase." });
  }

  // Only one request changes the sheet at a time, so two devices can't overwrite each other.
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = getSheet_();
    const rows = readRows_(sheet);
    const changed = applyChanges_(rows, Array.isArray(body.changes) ? body.changes : []);
    if (changed) writeRows_(sheet, rows);
    const live = rows.filter((r) => !r.deleted).map((r) => ({
      id: r.id, start: r.start, end: r.end || null, project: r.project, note: r.note, updated: r.updated,
    }));
    return json_({ ok: true, entries: live });
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- Helpers (names end in _ so they can't be run from outside) ---------------- */

/** Finds the data sheet, creating the spreadsheet the first time. Its id is remembered. */
function getSheet_() {
  const props = PropertiesService.getScriptProperties();
  let spreadsheet = null;
  const savedId = props.getProperty("SPREADSHEET_ID");
  if (savedId) {
    try { spreadsheet = SpreadsheetApp.openById(savedId); } catch (err) { spreadsheet = null; }
  }
  if (!spreadsheet) {
    spreadsheet = SpreadsheetApp.create(SPREADSHEET_NAME);
    props.setProperty("SPREADSHEET_ID", spreadsheet.getId());
  }

  let sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.getSheets()[0];
    sheet.setName(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  // Store everything as plain text, so Sheets doesn't turn the ISO dates into its own date format.
  sheet.getRange(1, 1, sheet.getMaxRows(), 7).setNumberFormat("@");
  return sheet;
}

/** Reads every entry row into a list of objects. */
function readRows_(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, 7).getValues()
    .filter((v) => v[0])
    .map((v) => ({
      id: String(v[0]), start: String(v[1]), end: String(v[2] || ""), project: String(v[3] || ""),
      note: String(v[4] || ""), updated: String(v[5] || ""), deleted: v[6] === true || v[6] === "TRUE",
    }));
}

/**
 * Applies the app's changes to the rows. The newest change to an entry wins (by "updated" time).
 * A brand-new entry that starts in the same minute as an entry already saved is skipped, so the
 * same hours imported on two devices aren't counted twice. Returns true if anything changed.
 */
function applyChanges_(rows, changes) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const startMinutes = new Set(rows.filter((r) => !r.deleted).map((r) => r.start.slice(0, 16)));
  let changed = false;

  for (const c of changes) {
    const clean = cleanEntry_(c);
    if (!clean) continue;
    const existing = byId.get(clean.id);

    if (existing) {
      if (clean.updated >= existing.updated) {
        if (clean.deleted) {
          // Keep the old times and text in the sheet, just mark the row as deleted.
          existing.deleted = true;
          existing.updated = clean.updated;
        } else {
          Object.assign(existing, clean);
        }
        changed = true;
      }
    } else if (!clean.deleted) {
      const minute = clean.start.slice(0, 16);
      if (startMinutes.has(minute)) continue; // same hours already saved under another id
      startMinutes.add(minute);
      rows.push(clean);
      byId.set(clean.id, clean);
      changed = true;
    }
  }
  return changed;
}

/** Checks one incoming entry and trims it to safe values. Returns null if it isn't usable. */
function cleanEntry_(c) {
  if (!c || typeof c.id !== "string" || !c.id || c.id.length > 40) return null;
  const isDate = (s) => typeof s === "string" && !isNaN(Date.parse(s));
  const updated = isDate(c.updated) ? new Date(c.updated).toISOString() : new Date().toISOString();
  if (c.deleted) {
    return { id: c.id, start: isDate(c.start) ? c.start : "", end: "", project: "", note: "", updated, deleted: true };
  }
  if (!isDate(c.start)) return null;
  return {
    id: c.id,
    start: new Date(c.start).toISOString(),
    end: isDate(c.end) ? new Date(c.end).toISOString() : "",
    project: String(c.project || "").slice(0, 80),
    note: String(c.note || "").slice(0, 200),
    updated,
    deleted: false,
  };
}

/** Writes all rows back, oldest first, with the easy-to-read columns filled in. */
function writeRows_(sheet, rows) {
  rows.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const tz = Session.getScriptTimeZone();
  const values = rows.map((r) => {
    const start = r.start ? new Date(r.start) : null;
    const end = r.end ? new Date(r.end) : null;
    return [
      r.id, r.start, r.end, r.project, r.note, r.updated, r.deleted,
      start ? Utilities.formatDate(start, tz, "yyyy-MM-dd") : "",
      start ? Utilities.formatDate(start, tz, "HH:mm:ss") : "",
      r.deleted ? "deleted" : end ? Utilities.formatDate(end, tz, "HH:mm:ss") : "running",
      start && end && !r.deleted ? Math.round(((end - start) / 3600000) * 100) / 100 : "",
    ];
  });

  // Clear old rows, then write everything in one go (fast even with thousands of entries).
  const last = sheet.getLastRow();
  if (last > 1) sheet.getRange(2, 1, last - 1, HEADERS.length).clearContent();
  if (values.length) sheet.getRange(2, 1, values.length, HEADERS.length).setValues(values);
}

/** Sends a JSON reply. */
function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
