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
- **Sync between devices** so your tablet, phone and computer show the same hours (optional, needs a one-time setup)
- **Save backup / Restore backup** to keep a copy of your hours in a file

## How to open it

### On a computer

1. On this repository's page on GitHub, click the green **Code** button, then **Download ZIP**.
2. Unzip the folder.
3. Double-click `index.html`. It opens in your web browser and is ready to use.

### On a tablet or phone

The easiest way is to put the app online (see "Running it online" below) and open the link in your browser. On an iPad you can then tap Share > **Add to Home Screen** so it opens like an app.

## Where your hours are saved

Your hours are always saved **in the browser you use the app in** (this is called localStorage).

- **Without sync:** nothing is sent to the internet. Each browser and device keeps its own copy, so hours logged on your tablet won't show on your computer.
- **With sync turned on:** the app also sends your hours to a Google Sheet in your own Google account, and every connected device reads them from there. See "Syncing between devices" below.
- Clearing your browser's history or site data can erase the copy in that browser, so export a CSV or save a backup now and then (or use sync, which keeps a copy in your sheet).

## Syncing between devices

Sync uses a small script that runs in your own Google account (`google-apps-script/Code.gs` in this repo) and keeps your hours in a Google Sheet called "Work Hours Tracker data". Your hours never go to GitHub or anyone else. Setup takes about 10 minutes and is easiest on a computer.

### Step 1: Make the script (once)

1. Go to [script.google.com](https://script.google.com), signed in to your Google account, and click **New project**.
2. Delete the sample code. Open `google-apps-script/Code.gs` in this repo, click **Raw**, copy everything and paste it in.
3. Near the top, change `CHANGE-ME` to your own passphrase, for example four random words. Keep it private.
4. Click **Save**. Name the project "Work Hours Tracker sync".
5. In the toolbar, pick **setup** in the function list, then click **Run**. Google asks for permission:
   click **Review permissions**, pick your account, then **Advanced** > **Go to Work Hours Tracker sync** > **Allow**.
   (Google shows a warning because the script is yours and hasn't been reviewed by Google. That's expected for your own script.)
   The log then shows the link to your new hours sheet.

### Step 2: Publish the script as a web app (once)

1. Click **Deploy** > **New deployment**. Next to "Select type", click the gear and pick **Web app**.
2. Set **Execute as** to **Me** and **Who has access** to **Anyone**. ("Anyone" lets the app reach the script without a Google sign-in; your passphrase is what keeps others out.)
3. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

If you change the script later, use **Deploy** > **Manage deployments** > edit (pencil) > Version: **New version** > **Deploy**. The link stays the same.

### Step 3: Connect your devices

1. In the app, go to **Sync between devices**, paste the Web app URL and your passphrase, and tap **Connect**. Hours already on that device are uploaded.
2. Tap **Copy setup link**, send it to yourself (for example by email or AirDrop), and open it once on each of your other devices, including the Home Screen app. Each opens connected. The setup link works like a key, so keep it private.

After that, each device syncs when you open the app, a moment after every change, and once a minute while the app is open. You can clock in on your tablet and clock out on your computer. The sheet's last four columns show each entry's date, times and hours for easy reading.

To stop syncing on one device, tap **Disconnect**. Your hours stay on that device and in the sheet.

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
| `app.js`     | How it works: clocking, totals, editing, import, export, sync |
| `google-apps-script/Code.gs` | The sync script you copy into your Google account (optional) |

Each file has comments explaining what every part does, so other developers can follow along and make changes.

## How the hours are counted

- A session counts toward the day it **started** on. A session from 11 PM to 1 AM counts fully toward the first day.
- Totals are rounded down to the minute. The CSV shows hours as decimals (for example, 2.50 = 2 hours 30 minutes).
- Only one session can run at a time.

## Changes

- **January 1, 2027**: Added sync between devices through a Google Apps Script and a Google Sheet in your own account (`google-apps-script/Code.gs`), with a setup link to connect other devices in one tap.
- **January 1, 2027**: Added projects (on the clock card, in each entry, in the edit box and in the CSV), Import CSV, and a "Show 30 more days" button on Past days. CSV export now uses 24-hour times with seconds so it can be imported back.
- **January 1, 2027**: First version. Clock in and out, notes, daily and weekly totals, past days, edit and delete, add by hand, CSV export, backup and restore.
