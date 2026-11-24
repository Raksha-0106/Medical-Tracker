# My Health Tracker

A simple personal health app that runs in your web browser. You don't need to install anything except VS Code.

## Start it (2 minutes)

1. Unzip the folder somewhere, e.g. `Documents/health-tracker`.
2. Open VS Code, go to **File → Open Folder…** and choose the `health-tracker` folder.
3. Use either of these:
   - **Easiest:** double-click `index.html` in your file explorer and it opens in Chrome or Edge.
   - **Nicer while editing:** in VS Code, open the Extensions panel (Ctrl+Shift+X), install **Live Server**, then right-click `index.html` and choose **Open with Live Server**. The page reloads automatically every time you save a change.

Use Chrome or Edge.

## What it does

| Page | What you can do |
|---|---|
| **Dashboard** | See your next appointments, latest lab report (High/Low results highlighted), current medicines, doctors and allergies |
| **Lab reports** | Upload a photo or PDF, then **check and confirm** what was read before it's saved. Edit or delete any report, compare each result with your previous report, and track one test (e.g. HbA1c) over time |
| **Prescriptions** | Upload or add prescriptions and mark them current or stopped. If a "review after 1 month" note is found, it offers to add the appointment |
| **Appointments** | Add, edit or mark as done. **Monthly** appointments add the next month's visit automatically |
| **Doctors** | Two doctors are set up already: click **Edit** to fill in their details. You can also add or remove doctors |
| **Profile & sharing** | Your details, a shareable summary, print, backup and restore |

## Scanning photos & PDFs

- Reading happens **on your computer**, so the file isn't uploaded anywhere.
- It needs internet the first time (it downloads the reading tool, about 10 MB). The first scan takes 20–40 seconds; later scans are faster.
- Clear, straight, well-lit photos work best. PDFs that labs email you are read almost perfectly.
- You always get a screen to **check and edit** the details before they're saved.

## Where is my data?

Your data is saved **inside your browser on this computer**. Nothing goes to the internet.

- ⚠️ If you clear your browser's "site data", or use a different browser or computer, you won't see your data there. Use **Profile & sharing → Download backup** regularly (keep it in Google Drive, for example), and **Restore from backup** on a new device.

## Showing it to others

- **Download shareable summary:** creates one `.html` file with your details, medicines, appointments and lab results. Send it on WhatsApp or email and the other person can open it on any phone or computer. It's a read-only snapshot, so send a new one after updates.
- **Print / save as PDF:** prints the dashboard. Choose "Save as PDF" in the print window.

## Files

- `index.html`: the page layout
- `style.css`: colours and look
- `app.js`: all the logic, split into numbered sections (storage, scanning, forms, pages…)

Small tweaks to try: change colours at the top of `style.css` (`--primary`), or the default appointment purpose ("Monthly check-up") in `openApptForm` in `app.js`.

*This app helps you keep records. It is not medical advice, so always discuss your results with your doctor.*
