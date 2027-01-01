# Work Hours Tracker

A simple app for tracking daily work hours. Tap **Clock in** when you start, **Clock out** when you stop, and the app adds up your hours for the day and the week.

It's one web page made of three files. There's nothing to install, no account and no internet connection needed once the files are on your device.

## What it does

- **Clock in and clock out** with one big button, with a live timer while you work
- **Pick a project** for each work session, with suggestions from projects you've used before
- **Add a note** to each work session (what you worked on)
- **Today's total**, plus a list of today's sessions
- **This week**: a bar for each day, Monday to Sunday, with the week's total. Use the arrows to look at earlier weeks.
- **Past days**: earlier days with their sessions and totals, 30 days at a time
- **Edit or delete** any session, or **add one by hand** if you forgot to clock in
- **Export CSV** to open your hours in Excel or Google Sheets
- **Import CSV** to bring in hours from a spreadsheet
- **Save backup / Restore backup** to move your hours to another device

## How to open it

### On a computer

1. On this repository's page on GitHub, click the green **Code** button, then **Download ZIP**.
2. Unzip the folder.
3. Double-click `index.html`. It opens in your web browser and is ready to use.

### On a tablet or phone

The easiest way is to put the app online (see "Running it online" below) and open the link in your browser. On an iPad you can then tap Share > **Add to Home Screen** so it opens like an app.

## Where your hours are saved

Your hours are saved **in the browser you use the app in** (this is called localStorage). That means:

- Nothing is sent to the internet. Your hours stay on your device.
- Each browser and device keeps its own copy. Hours logged on your tablet won't show on your computer by themselves.
- To move your hours, tap **Save backup** on one device, then **Restore backup** on the other.
- Clearing your browser's history or site data can erase your hours, so export a CSV or save a backup now and then.

## Importing hours from a spreadsheet

Tap **Import CSV** and pick a CSV file. The first row must name the columns. The app looks for:

| Column  | Names it understands                              | Example values                 |
|---------|---------------------------------------------------|--------------------------------|
| Date    | Date, Day                                         | 2027-03-15, March 15, 2027      |
| Start   | Start, Start time, Clock in                       | 08:30, 8:30:15 AM              |
| End     | End, End time, Time Stop, Stop, Clock out         | 17:00, 5:00 PM                 |
| Project | Project, Project Name, Client (optional)          | Client website                 |
| Note    | Note, Notes, Description (optional)               | weekly report                  |

Other columns (like a Total column) are ignored. If the end time is earlier than the start time, the session is counted as going past midnight. Rows that start at the same minute as an entry you already have are skipped, so importing the same file twice won't double your hours.

From Google Sheets, use **File** > **Download** > **Comma-separated values (.csv)** to make a CSV of one tab.

## Running it online (optional)

GitHub can host the page for free with **GitHub Pages**, so you can open it from any device with a link:

1. In the repository, go to **Settings** > **Pages**.
2. Under "Build and deployment", pick the branch `main` and the folder `/ (root)`, then **Save**.
3. After a minute or two, GitHub shows the link to your app.

Note: on a free GitHub plan, Pages only works for **public** repositories. This repository is private, so you'd either make it public (the code holds no personal data, since your hours stay in your browser) or use a paid plan.

## Files

| File         | What it's for                                          |
|--------------|--------------------------------------------------------|
| `index.html` | The page itself: the layout and all the buttons        |
| `style.css`  | How it looks: colours, spacing, light and dark mode    |
| `app.js`     | How it works: clocking, totals, editing, export        |

Each file has comments explaining what every part does, so other developers can follow along and make changes.

## How the hours are counted

- A session counts toward the day it **started** on. A session from 11 PM to 1 AM counts fully toward the first day.
- Totals are rounded down to the minute. The CSV shows hours as decimals (for example, 2.50 = 2 hours 30 minutes).
- Only one session can run at a time.

## Changes

- **January 1, 2027**: Added projects (on the clock card, in each entry, in the edit box and in the CSV), Import CSV, and a "Show 30 more days" button on Past days. CSV export now uses 24-hour times with seconds so it can be imported back.
- **January 1, 2027**: First version. Clock in and out, notes, daily and weekly totals, past days, edit and delete, add by hand, CSV export, backup and restore.
