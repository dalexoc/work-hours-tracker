/*
  Work Hours Tracker: app logic
  -----------------------------
  Plain JavaScript, no libraries. Sections:
    1. Storage      – load and save entries in the browser (localStorage)
    2. Time helpers – date keys, formatting, durations
    3. Clock in/out – start and stop a session
    4. Rendering    – draw Today, This week and Past days
    5. Edit dialog  – edit an entry or add one by hand
    6. Export and backup – CSV export, JSON backup and restore
    7. Import CSV   – bring in hours from a spreadsheet export
    8. Sync         – keep the same hours on every device through a Google Sheet
    9. Start-up     – wire up buttons and draw the page

  Data model: a single array of "entries". Each entry looks like:
    {
      id:    "k2x9...",               // unique id, used for edit and delete
      start: "2027-01-01T13:00:00.000Z", // ISO date/time when work started
      end:   "2027-01-01T15:30:00.000Z", // ISO date/time when work ended, or null while running
      project: "Client website",        // optional project or client name (added Jan 1, 2027)
      note:  "Client call",             // optional text
      updated: "2027-01-01T15:31:00.000Z" // when this entry last changed (used by sync)
    }
  Entries saved before the project field existed simply have no project; that's fine.
  An entry counts toward the day it STARTED on (in the device's local time).
  Only one entry can be running (end: null) at a time.
*/

"use strict";

/* ===================== 1. Storage ===================== */

// Key used in localStorage. The ".v1" lets a future version change the format safely.
const STORAGE_KEY = "workHoursTracker.v1";

/** Reads all entries from the browser. Returns [] if nothing is saved or data is broken. */
function loadEntries() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isValidEntry) : [];
  } catch (err) {
    console.error("Could not read saved hours:", err);
    return [];
  }
}

/** Saves all entries to the browser. */
function saveEntries() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

/** Basic check that an object looks like an entry (used on load and on restore). */
function isValidEntry(e) {
  return e && typeof e.id === "string" &&
    typeof e.start === "string" && !isNaN(Date.parse(e.start)) &&
    (e.end === null || (typeof e.end === "string" && !isNaN(Date.parse(e.end))));
}

/** Makes a short unique id for a new entry. */
function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// All entries live in this array while the page is open.
let entries = loadEntries();

/*
  Changes waiting to be sent to the sync sheet, keyed by entry id.
  Each value is a copy of the entry, or { id, deleted: true, updated } for a delete.
  Kept in localStorage so nothing is lost if the page closes before it syncs.
*/
const PENDING_KEY = "workHoursTracker.pending.v1";
let pending = loadPending();

function loadPending() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PENDING_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    return {};
  }
}

function savePending() {
  localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
}

/** Call after changing an entry: stamps the time and queues it for the next sync. */
function markChanged(entry) {
  entry.updated = new Date().toISOString();
  pending[entry.id] = { ...entry };
  savePending();
  scheduleSync();
}

/** Call after deleting an entry: queues the delete so other devices remove it too. */
function markDeleted(id) {
  pending[id] = { id, deleted: true, updated: new Date().toISOString() };
  savePending();
  scheduleSync();
}

// Which week the "This week" card shows: 0 = this week, -1 = last week, and so on.
let weekOffset = 0;

// Id of the entry being edited in the dialog, or null when adding a new one.
let editingId = null;

// How many past days the "Past days" card lists. "Show 30 more days" raises it.
const HISTORY_PAGE = 30;
let historyLimit = HISTORY_PAGE;

/* ===================== 2. Time helpers ===================== */

/** Returns a "YYYY-MM-DD" key for a date in LOCAL time (used to group entries by day). */
function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Turns a "YYYY-MM-DD" key back into a Date at local midnight. */
function keyToDate(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Length of an entry in milliseconds. A running entry counts up to "now". */
function entryMs(entry, now = new Date()) {
  const end = entry.end ? new Date(entry.end) : now;
  return Math.max(0, end - new Date(entry.start));
}

/** Formats milliseconds as "2h 05m" (used for totals). */
function formatHM(ms) {
  const totalMinutes = Math.floor(ms / 60000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/** Formats milliseconds as "1:02:03" (used for the live timer). */
function formatHMS(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Formats a time of day using the device's own 12 or 24-hour setting, e.g. "9:05 a.m.". */
function formatTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Formats a day key as e.g. "Friday, January 1, 2027". */
function formatLongDay(key) {
  return keyToDate(key).toLocaleDateString([], {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  });
}

/** Converts an ISO string to the "YYYY-MM-DDTHH:MM" format a datetime-local input needs. */
function toInputValue(iso) {
  const d = new Date(iso);
  return `${dayKey(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Returns the Monday (local midnight) of the week containing `date`. Weeks run Monday to Sunday. */
function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const daysSinceMonday = (d.getDay() + 6) % 7; // getDay(): Sunday = 0, so shift to Monday = 0
  d.setDate(d.getDate() - daysSinceMonday);
  return d;
}

/** Total milliseconds worked on a given day key. */
function totalForDay(key, now = new Date()) {
  return entries
    .filter((e) => dayKey(new Date(e.start)) === key)
    .reduce((sum, e) => sum + entryMs(e, now), 0);
}

/** Entries for one day, oldest first. */
function entriesForDay(key) {
  return entries
    .filter((e) => dayKey(new Date(e.start)) === key)
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** The entry that is currently running (clocked in), or undefined. */
function runningEntry() {
  return entries.find((e) => e.end === null);
}

/* ===================== 3. Clock in / out ===================== */

/** Clock in if not running; clock out if running. Called by the big button. */
function toggleClock() {
  const running = runningEntry();
  const noteInput = document.getElementById("note-input");
  const projectInput = document.getElementById("project-input");

  if (running) {
    // Clock out: close the open entry, keeping any project and note typed while it ran.
    running.end = new Date().toISOString();
    running.project = projectInput.value.trim();
    running.note = noteInput.value.trim();
    noteInput.value = "";
    projectInput.value = "";
    markChanged(running);
  } else {
    // Clock in: start a new open entry.
    const entry = {
      id: makeId(),
      start: new Date().toISOString(),
      end: null,
      project: projectInput.value.trim(),
      note: noteInput.value.trim(),
    };
    entries.push(entry);
    markChanged(entry);
  }
  saveEntries();
  render();
}

/* ===================== 4. Rendering ===================== */

/** Redraws every part of the page from the `entries` array. */
function render() {
  renderProjectList();
  renderClock();
  renderToday();
  renderWeek();
  renderHistory();
}

/** Updates the clock card: status text, live timer and button label. */
function renderClock() {
  const running = runningEntry();
  const card = document.querySelector(".clock-card");
  const button = document.getElementById("clock-button");
  const status = document.getElementById("clock-status");
  const timer = document.getElementById("clock-timer");
  const noteInput = document.getElementById("note-input");
  const projectInput = document.getElementById("project-input");

  card.classList.toggle("is-running", Boolean(running));
  button.classList.toggle("is-stop", Boolean(running));

  if (running) {
    status.textContent = `Clocked in since ${formatTime(running.start)}`;
    timer.textContent = formatHMS(entryMs(running));
    button.textContent = "Clock out";
    // Show the running entry's note, unless the user is typing in the box right now.
    if (document.activeElement !== noteInput && !noteInput.value) {
      noteInput.value = running.note || "";
    }
    // Same for the running entry's project.
    if (document.activeElement !== projectInput && !projectInput.value) {
      projectInput.value = running.project || "";
    }
  } else {
    status.textContent = "Not clocked in";
    timer.textContent = "0:00:00";
    button.textContent = "Clock in";
  }

  document.getElementById("today-label").textContent = formatLongDay(dayKey(new Date()));
}

/**
 * Builds one <li> row for an entry, with Edit and Delete buttons.
 * Text is set with textContent (never innerHTML) so a note can't inject HTML.
 */
function buildEntryRow(entry) {
  const li = document.createElement("li");
  li.className = "entry";

  const main = document.createElement("div");
  main.className = "entry-main";

  const times = document.createElement("div");
  times.className = "entry-times";
  times.textContent = `${formatTime(entry.start)} – ${entry.end ? formatTime(entry.end) : "now"}`;
  main.appendChild(times);

  // Project and note on one line, e.g. "Client website · weekly report"
  if (entry.project || entry.note) {
    const note = document.createElement("div");
    note.className = "entry-note";
    if (entry.project) {
      const project = document.createElement("span");
      project.className = "entry-project";
      project.textContent = entry.project;
      note.appendChild(project);
    }
    if (entry.project && entry.note) note.append(" · ");
    if (entry.note) note.append(entry.note);
    main.appendChild(note);
  }

  const duration = document.createElement("span");
  duration.className = "entry-duration";
  duration.textContent = formatHM(entryMs(entry));

  const actions = document.createElement("div");
  actions.className = "entry-actions";

  // Editing a running entry would be confusing, so only finished entries get Edit.
  if (entry.end) {
    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-small";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => openEditDialog(entry.id));
    actions.appendChild(editBtn);
  }

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "btn btn-small btn-danger";
  delBtn.textContent = "Delete";
  delBtn.setAttribute("aria-label", `Delete entry starting ${formatTime(entry.start)}`);
  delBtn.addEventListener("click", () => deleteEntry(entry.id));
  actions.appendChild(delBtn);

  li.append(main, duration, actions);
  return li;
}

/** Fills the Project suggestions list with every project used so far, A to Z. */
function renderProjectList() {
  const names = [...new Set(entries.map((e) => (e.project || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const options = names.map((name) => {
    const option = document.createElement("option");
    option.value = name;
    return option;
  });
  document.getElementById("project-list").replaceChildren(...options);
}

/** Shows "No entries yet" style text inside a list. */
function buildEmptyRow(text) {
  const li = document.createElement("li");
  li.className = "empty";
  li.textContent = text;
  return li;
}

/** Draws the Today card: list of today's entries and the total. */
function renderToday() {
  const key = dayKey(new Date());
  const list = document.getElementById("today-list");
  const todays = entriesForDay(key);

  list.replaceChildren(
    ...(todays.length ? todays.map(buildEntryRow) : [buildEmptyRow("No hours logged today yet.")])
  );
  document.getElementById("today-total").textContent = formatHM(totalForDay(key));
}

/** Draws the This week card: one bar per day, Monday to Sunday, scaled to the longest day. */
function renderWeek() {
  const monday = mondayOf(new Date());
  monday.setDate(monday.getDate() + weekOffset * 7);

  // Build the 7 days of the chosen week with their totals.
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = dayKey(d);
    days.push({ key, date: d, ms: totalForDay(key) });
  }

  const longest = Math.max(...days.map((d) => d.ms), 1); // avoid dividing by zero
  const weekTotal = days.reduce((sum, d) => sum + d.ms, 0);
  const todayKey = dayKey(new Date());

  const bars = days.map((day) => {
    const li = document.createElement("li");
    li.className = "week-bar" + (day.key === todayKey ? " is-today" : "");

    const name = document.createElement("span");
    name.className = "week-day";
    name.textContent = day.date.toLocaleDateString([], { weekday: "short" });

    const track = document.createElement("div");
    track.className = "week-track";
    const fill = document.createElement("div");
    fill.className = "week-fill";
    fill.style.width = `${(day.ms / longest) * 100}%`;
    track.appendChild(fill);

    const hours = document.createElement("span");
    hours.className = "week-hours";
    hours.textContent = formatHM(day.ms);

    li.append(name, track, hours);
    return li;
  });

  document.getElementById("week-bars").replaceChildren(...bars);
  document.getElementById("week-total").textContent = formatHM(weekTotal);

  // Label like "Dec 28 – Jan 3"
  const sunday = days[6].date;
  const fmt = { month: "short", day: "numeric" };
  document.getElementById("week-range").textContent =
    `${monday.toLocaleDateString([], fmt)} – ${sunday.toLocaleDateString([], fmt)}`;

  // Don't let the user step into future weeks.
  document.getElementById("next-week").disabled = weekOffset >= 0;
}

/** Draws the Past days card: every day before today that has entries, newest first. */
function renderHistory() {
  const container = document.getElementById("history");
  const todayKey = dayKey(new Date());

  // Collect the unique day keys that have entries, excluding today.
  const keys = [...new Set(entries.map((e) => dayKey(new Date(e.start))))]
    .filter((k) => k !== todayKey)
    .sort()
    .reverse();

  // Only list the newest `historyLimit` days; the button shows more.
  const moreButton = document.getElementById("history-more");
  moreButton.hidden = keys.length <= historyLimit;

  if (!keys.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = "Past days will show here.";
    container.replaceChildren(p);
    return;
  }

  const blocks = keys.slice(0, historyLimit).map((key) => {
    const block = document.createElement("div");
    block.className = "history-day";

    const heading = document.createElement("h3");
    const label = document.createElement("span");
    label.textContent = formatLongDay(key);
    const total = document.createElement("span");
    total.textContent = formatHM(totalForDay(key));
    heading.append(label, total);

    const list = document.createElement("ul");
    list.className = "entry-list";
    list.append(...entriesForDay(key).map(buildEntryRow));

    block.append(heading, list);
    return block;
  });

  container.replaceChildren(...blocks);
}

/** Deletes an entry after asking the user to confirm. */
function deleteEntry(id) {
  if (!confirm("Delete this entry? This can't be undone.")) return;
  entries = entries.filter((e) => e.id !== id);
  markDeleted(id);
  saveEntries();
  render();
}

/* ===================== 5. Edit dialog ===================== */

/**
 * Opens the dialog.
 * - With an id: edit that entry.
 * - Without an id: add a new entry by hand (defaults to the last hour).
 */
function openEditDialog(id = null) {
  editingId = id;
  const dialog = document.getElementById("edit-dialog");
  const errorBox = document.getElementById("edit-error");
  errorBox.hidden = true;

  if (id) {
    const entry = entries.find((e) => e.id === id);
    if (!entry) return;
    document.getElementById("edit-title").textContent = "Edit entry";
    document.getElementById("edit-start").value = toInputValue(entry.start);
    document.getElementById("edit-end").value = toInputValue(entry.end);
    document.getElementById("edit-project").value = entry.project || "";
    document.getElementById("edit-note").value = entry.note || "";
  } else {
    const now = new Date();
    const anHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    document.getElementById("edit-title").textContent = "Add entry";
    document.getElementById("edit-start").value = toInputValue(anHourAgo.toISOString());
    document.getElementById("edit-end").value = toInputValue(now.toISOString());
    document.getElementById("edit-project").value = "";
    document.getElementById("edit-note").value = "";
  }

  dialog.showModal();
}

/** Checks the dialog's values and saves them. Keeps the dialog open if something is wrong. */
function saveEditDialog(event) {
  event.preventDefault(); // we close the dialog ourselves after checking the values

  const startValue = document.getElementById("edit-start").value;
  const endValue = document.getElementById("edit-end").value;
  const note = document.getElementById("edit-note").value.trim();
  const project = document.getElementById("edit-project").value.trim();
  const errorBox = document.getElementById("edit-error");

  // A datetime-local value has no time zone, so new Date() reads it as local time.
  const start = new Date(startValue);
  const end = new Date(endValue);

  let problem = "";
  if (!startValue || !endValue || isNaN(start) || isNaN(end)) problem = "Please fill in both times.";
  else if (end <= start) problem = "The end time must be after the start time.";
  else if (end - start > 24 * 60 * 60 * 1000) problem = "An entry can't be longer than 24 hours.";

  if (problem) {
    errorBox.textContent = problem;
    errorBox.hidden = false;
    return;
  }

  if (editingId) {
    // Update the existing entry in place.
    const entry = entries.find((e) => e.id === editingId);
    if (entry) {
      entry.start = start.toISOString();
      entry.end = end.toISOString();
      entry.project = project;
      entry.note = note;
      markChanged(entry);
    }
  } else {
    // Add a brand-new finished entry.
    const entry = { id: makeId(), start: start.toISOString(), end: end.toISOString(), project, note };
    entries.push(entry);
    markChanged(entry);
  }

  saveEntries();
  document.getElementById("edit-dialog").close();
  render();
}

/* ===================== 6. Export and backup ===================== */

/** Starts a download of `text` as a file named `filename`. */
function downloadFile(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Formats a time as 24-hour "HH:MM:SS" in local time, e.g. "14:05:09" (used in CSV export). */
function format24(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Wraps a value in quotes for CSV and doubles any quotes inside it. */
function csvCell(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

/**
 * Exports finished entries as a CSV file that opens in Excel or Google Sheets.
 * Columns: Date, Start, End, Hours (decimal, e.g. 2.50), Project, Note.
 * Times are 24-hour with seconds (e.g. 14:05:09) so the file can be imported back exactly.
 */
function exportCsv() {
  const finished = entries
    .filter((e) => e.end)
    .sort((a, b) => a.start.localeCompare(b.start));

  if (!finished.length) {
    alert("There are no finished entries to export yet.");
    return;
  }

  const rows = [["Date", "Start", "End", "Hours", "Project", "Note"]];
  for (const e of finished) {
    rows.push([
      dayKey(new Date(e.start)),
      format24(e.start),
      format24(e.end),
      (entryMs(e) / 3600000).toFixed(2),
      e.project || "",
      e.note || "",
    ]);
  }

  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  downloadFile(`work-hours-${dayKey(new Date())}.csv`, csv, "text/csv");
}

/** Saves every entry (including a running one) to a JSON backup file. */
function backupJson() {
  const data = { app: "work-hours-tracker", version: 1, exported: new Date().toISOString(), entries };
  downloadFile(`work-hours-backup-${dayKey(new Date())}.json`, JSON.stringify(data, null, 2), "application/json");
}

/** Reads a backup file chosen by the user and replaces the current entries with it. */
function restoreJson(event) {
  const file = event.target.files[0];
  event.target.value = ""; // reset so the same file can be picked again later
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      const incoming = Array.isArray(data) ? data : data.entries;
      if (!Array.isArray(incoming)) throw new Error("No entries found in the file.");

      const valid = incoming.filter(isValidEntry);
      if (!confirm(`Replace your current hours with ${valid.length} entries from this backup?`)) return;

      // Tell sync about the swap: entries not in the backup are deleted, the backup's are saved.
      const keep = new Set(valid.map((e) => e.id));
      entries.filter((e) => !keep.has(e.id)).forEach((e) => markDeleted(e.id));
      entries = valid;
      entries.forEach(markChanged);
      saveEntries();
      render();
    } catch (err) {
      alert("That file couldn't be read as a Work Hours backup.");
      console.error(err);
    }
  };
  reader.readAsText(file);
}

/* ===================== 7. Import CSV ===================== */

/*
  Import reads a CSV file and adds its rows as finished entries.
  It understands:
    - this app's own export (Date, Start, End, Hours, Project, Note)
    - spreadsheet exports with headers such as "Date", "Start time", "End time" or
      "Time Stop", "Project" or "Project Name", "Description" or "Note"
  Dates can be "2027-03-15", "March 15, 2027" or "Mar 15, 2027".
  Times can be "14:05", "14:05:30", "2:05 PM" or "2:05:30 PM".
  Rows whose start time (to the minute) already exists are skipped, so importing the
  same file twice doesn't create doubles. Other rows that can't be read are counted and skipped.
*/

/** Splits CSV text into rows of cells. Handles quoted cells with commas, quotes and line breaks. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;
  text = text.replace(/^\uFEFF/, ""); // drop the invisible "byte order mark" some apps add

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } // "" inside quotes = one quote
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++; // treat \r\n as one line break
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== "")); // drop blank lines
}

// Month names for reading dates like "March 15, 2027"
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Reads a date cell. Returns [year, monthIndex, day] or null. */
function parseDateCell(text) {
  const t = text.trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); // 2027-03-15
  if (m) return [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  m = t.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/); // March 15, 2027 / Mar 15 2027
  if (m) {
    const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    if (month >= 0) return [Number(m[3]), month, Number(m[2])];
  }
  return null;
}

/** Reads a time cell. Returns [hours, minutes, seconds] in 24-hour time, or null. */
function parseTimeCell(text) {
  const m = text.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AaPp])?\.?\s*[Mm]?\.?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const sec = Number(m[3] || 0);
  const ampm = m[4] ? m[4].toLowerCase() : null;
  if (ampm === "p" && h < 12) h += 12; // 2 PM -> 14
  if (ampm === "a" && h === 12) h = 0; // 12 AM -> 0
  if (h > 23 || min > 59 || sec > 59) return null;
  return [h, min, sec];
}

/** Finds which column holds each field by looking at the header row's names. */
function findColumns(header) {
  const names = header.map((h) => h.trim().toLowerCase());
  const find = (...options) => names.findIndex((n) => options.includes(n));
  return {
    date: find("date", "day"),
    start: find("start", "start time", "time start", "clock in"),
    end: find("end", "end time", "time stop", "stop", "stop time", "clock out"),
    project: find("project", "project name", "client"),
    note: find("note", "notes", "description"),
  };
}

/** Turns CSV text into new entries. Returns { added, duplicates, unreadable }. */
function importCsvText(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("The file has no rows to import.");

  const cols = findColumns(rows[0]);
  if (cols.date < 0 || cols.start < 0 || cols.end < 0) {
    throw new Error("The file needs Date, Start and End columns.");
  }

  // Start times already in the app, to the minute, so repeats are skipped.
  const minuteKey = (d) => `${dayKey(d)}T${d.getHours()}:${d.getMinutes()}`;
  const existing = new Set(entries.map((e) => minuteKey(new Date(e.start))));

  const result = { added: 0, duplicates: 0, unreadable: 0 };
  const cellAt = (row, i) => (i >= 0 && row[i] !== undefined ? row[i].trim() : "");

  for (const row of rows.slice(1)) {
    const date = parseDateCell(cellAt(row, cols.date));
    const startTime = parseTimeCell(cellAt(row, cols.start));
    const endTime = parseTimeCell(cellAt(row, cols.end));
    if (!date || !startTime || !endTime) { result.unreadable++; continue; }

    // Build local date/times. If the end is earlier than the start, the work went past midnight.
    const start = new Date(date[0], date[1], date[2], ...startTime);
    const end = new Date(date[0], date[1], date[2], ...endTime);
    if (end < start) end.setDate(end.getDate() + 1);
    if (end - start <= 0 || end - start > 24 * 60 * 60 * 1000) { result.unreadable++; continue; }

    const key = minuteKey(start);
    if (existing.has(key)) { result.duplicates++; continue; }
    existing.add(key);

    const entry = {
      id: makeId(),
      start: start.toISOString(),
      end: end.toISOString(),
      project: cellAt(row, cols.project).slice(0, 80),
      note: cellAt(row, cols.note).slice(0, 200),
    };
    entries.push(entry);
    markChanged(entry);
    result.added++;
  }
  return result;
}

/** Shows a short result line under the data buttons. */
function showDataMessage(text) {
  const box = document.getElementById("data-message");
  box.textContent = text;
  box.hidden = false;
}

/** Reads the CSV file the user picked and imports it after they confirm. */
function importCsv(event) {
  const file = event.target.files[0];
  event.target.value = ""; // reset so the same file can be picked again later
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    if (!confirm(`Import hours from "${file.name}"? Entries you already have are kept.`)) return;
    try {
      const before = entries.length;
      const result = importCsvText(reader.result);
      if (entries.length !== before) saveEntries();
      historyLimit = HISTORY_PAGE;
      render();
      showDataMessage(
        `Imported ${result.added} entries.` +
        (result.duplicates ? ` Skipped ${result.duplicates} already in the app.` : "") +
        (result.unreadable ? ` Skipped ${result.unreadable} rows that couldn't be read.` : "")
      );
    } catch (err) {
      showDataMessage(`Nothing was imported: ${err.message}`);
      console.error(err);
    }
  };
  reader.readAsText(file);
}

/* ===================== 8. Sync ===================== */

/*
  Sync keeps the same hours on every device by sending them to a small Google Apps Script
  (google-apps-script/Code.gs in this repo) that saves them in the user's own Google Sheet.

  How a sync works:
    1. Send every change waiting in `pending` to the script.
    2. The script saves them (newest change wins) and replies with the full list of entries.
    3. Replace the local list with that reply, keeping any change made while the request ran.
  It runs when the page opens, when you come back to it, a moment after each change,
  and once a minute while the page is open. Without sync set up, the app works as before,
  with hours kept only in this browser.
*/

// The script link and passphrase for this device. Kept in this browser only, never in the code.
const SYNC_KEY = "workHoursTracker.sync.v1";
let syncSettings = loadSyncSettings();
let syncInFlight = false;   // true while a request is running
let syncAgain = false;      // a change came in during a request, so sync once more after it
let syncTimer = null;       // timer for the "moment after a change" sync

function loadSyncSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SYNC_KEY) || "null");
    return parsed && parsed.url && parsed.passphrase ? parsed : null;
  } catch (err) {
    return null;
  }
}

/** Only links to Google Apps Script web apps are accepted, so hours can't be sent anywhere else. */
function isScriptUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "script.google.com" && u.pathname.startsWith("/macros/");
  } catch (err) {
    return false;
  }
}

/** Shows the sync state in the card's corner. tone: "ok", "error" or "" (plain). */
function setSyncStatus(text, tone = "") {
  const status = document.getElementById("sync-status");
  status.textContent = text;
  status.classList.toggle("is-ok", tone === "ok");
  status.classList.toggle("is-error", tone === "error");
}

/** Shows or hides the connect form and the connected buttons to match this device's state. */
function renderSyncCard() {
  const connected = Boolean(syncSettings);
  document.getElementById("sync-form").hidden = connected;
  document.getElementById("sync-connected").hidden = !connected;
  if (!connected) setSyncStatus("Not set up on this device");
}

/** Short message under the sync buttons (e.g. "Setup link copied"). */
function showSyncMessage(text) {
  const box = document.getElementById("sync-message");
  box.textContent = text;
  box.hidden = !text;
}

/** Waits a moment after a change, then syncs (so typing a note doesn't send every letter). */
function scheduleSync() {
  if (!syncSettings) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, 1500);
}

/** Sends pending changes and pulls the full list. Safe to call any time. */
async function syncNow() {
  if (!syncSettings) return;
  if (syncInFlight) { syncAgain = true; return; }
  syncInFlight = true;
  setSyncStatus("Syncing…");

  const sent = { ...pending };
  try {
    // "text/plain" keeps this a simple request, which Google's script server accepts from a web page.
    const response = await fetch(syncSettings.url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ passphrase: syncSettings.passphrase, changes: Object.values(sent) }),
    });
    const data = await response.json();
    if (!data.ok) throw new Error(data.error || "The sync script said no.");

    // Changes that were sent and haven't changed since are done.
    for (const id of Object.keys(sent)) {
      if (pending[id] && pending[id].updated === sent[id].updated) delete pending[id];
    }
    savePending();

    // The script's list is now the truth, plus anything changed here while the request ran.
    const merged = new Map(data.entries.filter(isValidEntry).map((e) => [e.id, e]));
    for (const change of Object.values(pending)) {
      if (change.deleted) merged.delete(change.id);
      else merged.set(change.id, change);
    }
    entries = [...merged.values()];
    saveEntries();
    render();
    setSyncStatus(`Synced at ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`, "ok");
  } catch (err) {
    console.error("Sync failed:", err);
    const offline = !navigator.onLine;
    setSyncStatus(offline ? "Offline, will sync later" : "Sync problem", "error");
    if (!offline) showSyncMessage(`Couldn't sync: ${err.message}`);
  } finally {
    syncInFlight = false;
    if (syncAgain) { syncAgain = false; scheduleSync(); }
  }
}

/** Saves the link and passphrase for this device, then uploads what's here and pulls the rest. */
function connectSync(url, passphrase) {
  url = url.trim();
  if (!isScriptUrl(url)) {
    showSyncMessage("That doesn't look like a Google script web app link (https://script.google.com/macros/…).");
    return false;
  }
  syncSettings = { url, passphrase };
  localStorage.setItem(SYNC_KEY, JSON.stringify(syncSettings));

  // Queue everything on this device. Entries keep their own "updated" time (or a very old one),
  // so if the sheet already has a newer version of an entry, the sheet's version wins.
  for (const e of entries) {
    if (!pending[e.id]) pending[e.id] = { ...e, updated: e.updated || "1970-01-01T00:00:00.000Z" };
  }
  savePending();
  showSyncMessage("");
  renderSyncCard();
  syncNow();
  return true;
}

/** Forgets the link and passphrase on this device. Hours stay here and in the sheet. */
function disconnectSync() {
  if (!confirm("Stop syncing on this device? Your hours stay here and in your Google Sheet.")) return;
  syncSettings = null;
  localStorage.removeItem(SYNC_KEY);
  showSyncMessage("");
  renderSyncCard();
}

/*
  Setup link: a link to this app with the script link and passphrase after a "#".
  Opening it on another device connects that device in one tap. The part after "#" is never
  sent to GitHub's servers, but the link works like a key, so keep it private.
*/
function makeSetupLink() {
  const data = btoa(unescape(encodeURIComponent(JSON.stringify(syncSettings))));
  return `${location.origin}${location.pathname}#sync=${data}`;
}

async function copySetupLink() {
  const link = makeSetupLink();
  try {
    await navigator.clipboard.writeText(link);
    showSyncMessage("Setup link copied. Open it once on each of your other devices. Keep it private: it works like a key.");
  } catch (err) {
    // Clipboard blocked: show the link so it can be copied by hand.
    showSyncMessage(link);
  }
}

/** If the page was opened with a setup link, connect this device and tidy the address bar. */
function connectFromSetupLink() {
  const match = location.hash.match(/^#sync=(.+)$/);
  if (!match) return;
  history.replaceState(null, "", location.pathname); // remove the key from the address bar
  try {
    const settings = JSON.parse(decodeURIComponent(escape(atob(match[1]))));
    if (settings && settings.url && settings.passphrase && connectSync(settings.url, settings.passphrase)) {
      showSyncMessage("This device is now connected.");
    }
  } catch (err) {
    showSyncMessage("That setup link couldn't be read.");
  }
}

/* ===================== 9. Start-up ===================== */

document.getElementById("clock-button").addEventListener("click", toggleClock);
document.getElementById("add-entry-button").addEventListener("click", () => openEditDialog());
document.getElementById("edit-form").addEventListener("submit", saveEditDialog);
document.getElementById("edit-cancel").addEventListener("click", () => document.getElementById("edit-dialog").close());
document.getElementById("prev-week").addEventListener("click", () => { weekOffset--; renderWeek(); });
document.getElementById("next-week").addEventListener("click", () => { weekOffset = Math.min(0, weekOffset + 1); renderWeek(); });
document.getElementById("export-csv").addEventListener("click", exportCsv);
document.getElementById("backup-json").addEventListener("click", backupJson);
document.getElementById("restore-json").addEventListener("change", restoreJson);
document.getElementById("import-csv").addEventListener("change", importCsv);
document.getElementById("history-more").addEventListener("click", () => { historyLimit += HISTORY_PAGE; renderHistory(); });

// Sync card buttons
document.getElementById("sync-form").addEventListener("submit", (event) => {
  event.preventDefault();
  connectSync(document.getElementById("sync-url").value, document.getElementById("sync-pass").value);
  document.getElementById("sync-pass").value = "";
});
document.getElementById("sync-now").addEventListener("click", syncNow);
document.getElementById("sync-copy-link").addEventListener("click", copySetupLink);
document.getElementById("sync-disconnect").addEventListener("click", disconnectSync);

// Sync when coming back to the app (switching tabs or apps) and when the connection returns.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncNow(); });
window.addEventListener("online", syncNow);
// And once a minute while the app is open and showing, to pick up changes from other devices.
setInterval(() => { if (document.visibilityState === "visible") syncNow(); }, 60000);

// Save the note and project while a session is running, so they aren't lost if the page closes.
document.getElementById("note-input").addEventListener("input", (event) => {
  const running = runningEntry();
  if (running) {
    running.note = event.target.value.trim();
    saveEntries();
    markChanged(running);
  }
});
document.getElementById("project-input").addEventListener("input", (event) => {
  const running = runningEntry();
  if (running) {
    running.project = event.target.value.trim();
    saveEntries();
    markChanged(running);
  }
});

// If the app is open in two tabs, keep them in step when one of them saves.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY) {
    entries = loadEntries();
    render();
  }
  if (event.key === PENDING_KEY) pending = loadPending();
});

// Tick once a second while the page is open.
// - Every second while clocked in: update only the live timer and today's total (cheap,
//   and doesn't rebuild the lists, so it never swallows a tap on Edit or Delete).
// - Once a minute while clocked in, or when the date changes at midnight: redraw everything,
//   so the minute totals in the lists and week bars stay current.
let lastDay = dayKey(new Date());
let lastMinute = new Date().getMinutes();
setInterval(() => {
  const now = new Date();
  const nowDay = dayKey(now);
  const running = runningEntry();

  if (nowDay !== lastDay || (running && now.getMinutes() !== lastMinute)) {
    render();
  } else if (running) {
    renderClock();
    document.getElementById("today-total").textContent = formatHM(totalForDay(nowDay, now));
  }
  lastDay = nowDay;
  lastMinute = now.getMinutes();
}, 1000);

// First draw, then connect from a setup link if the page was opened with one, then sync.
render();
renderSyncCard();
connectFromSetupLink();
syncNow();
