# My Health Tracker

A personal health record app that runs entirely in your web browser. It keeps your lab reports, prescriptions, medicines, doctor appointments and doctors' details in one place.

- **Scan instead of typing:** upload a photo or PDF of a lab report or prescription. The app reads it, and you check the details before saving.
- **See what matters:** the dashboard shows upcoming appointments, current medicines (with `1-0-1` style dosage and food instructions) and lab results marked High or Low.
- **Track over time:** compare your latest lab report with earlier results on the dashboard, and follow a test such as HbA1c across reports.
- **Private by design:** all data stays in your browser on your own computer. Nothing is uploaded, and there's no account or server.
- **Share when you choose:** send a read-only summary file to family or a doctor, print it, or download a backup.

No installation needed: open `index.html` in Chrome or Edge.

## What it does

| Page | What you can do |
|---|---|
| **Dashboard** | See your next appointments, latest lab report (High/Low results highlighted), **how it compares with your previous results** (back to normal, newly out of range, closer to or further from range, with the change and %), current medicines, doctors and allergies. After you upload a new lab report, the app takes you straight to this comparison |
| **Lab reports** | Upload a photo or PDF, then **check and confirm** what was read before it's saved. Results are colour-coded against the normal range. Edit or delete any report, and track one test (e.g. HbA1c) over time |
| **Prescriptions** | Upload or add prescriptions and mark them current or stopped. Set when and how each medicine is taken (see below). If a "review after 1 month" note is found, it offers to add the appointment |
| **Appointments** | Add, edit or mark as done. **Monthly** appointments add the next month's visit automatically |
| **Doctors** | Two doctors are set up already: click **Edit** to fill in their details. You can also add or remove doctors |
| **Profile & sharing** | Your details, a shareable summary, print, backup and restore, and an option to delete all data |

## Medicine timing and food

Each medicine in a prescription has:

- **Dosage:** written as Morning-Afternoon-Night, e.g. `1-0-1`, `2-0-1` or `½-0-1`. Type it, or tap the three circles under it to switch each time on or off.
- **Food:** After food, Before food, With food or Empty stomach.
- **How long:** e.g. `30 days`.

When a prescription is scanned, these are filled in from what's written on it, for example:

| Written on prescription | Filled in as |
|---|---|
| `1-0-1`, `BD`, `twice daily` | `1-0-1` |
| `TDS`, `thrice daily` | `1-1-1` |
| `HS`, `at bedtime` | `0-0-1` |
| `OD`, `once daily` | `1-0-0` |
| `AC` / `PC` | Before food / After food |

Always check these on the review screen before saving. Unusual instructions (e.g. `SOS`, `once a week`, `with milk`) are kept as text so nothing is lost.

The current medicines table (Dashboard, Prescriptions page and shareable summary) shows a serial number, the medicine with its dose underneath, the dosage pattern with three circles below it (● filled = taken at that time: Morning, Afternoon, Night; ○ hollow = not taken), food, how long and the prescribing doctor.

## Scanning photos & PDFs

- Reading happens **on your computer**, so the file isn't uploaded anywhere.
- It needs internet the first time (it downloads the reading tool, about 10 MB). The first scan takes 20–40 seconds; later scans are faster.
- Clear, straight, well-lit photos work best. PDFs that labs email you are read almost perfectly.
- You always get a screen to **check and edit** the details before they're saved.

## Where is my data?

Your data is saved **inside your browser on this computer**. Nothing goes to the internet, and **nothing is stored in this GitHub repository**: it only holds the app's code.

- ⚠️ If you clear your browser's "site data", or use a different browser or computer, you won't see your data there. Use **Profile & sharing → Download backup** regularly (keep it in Google Drive, for example), and **Restore from backup** on a new device. A backup includes your uploaded files.
- Never commit backups, reports or photos to Git. The `.gitignore` already blocks `.json`, `.pdf`, image and `.zip` files.

## Showing it to others

- **Download shareable summary:** creates one `.html` file with your details, medicines, appointments and lab results. Send it on WhatsApp or email and the other person can open it on any phone or computer. It's a read-only snapshot, so send a new one after updates.
- **Print / save as PDF:** prints the dashboard. Choose "Save as PDF" in the print window.

## Files

- `index.html`: the page layout
- `style.css`: colours and look
- `app.js`: all the logic, split into numbered sections (storage, scanning, forms, pages…)
- `.gitignore`: keeps personal files (backups, PDFs, photos) out of Git

Small tweaks to try: change colours at the top of `style.css` (`--primary`), the default appointment purpose ("Monthly check-up") in `openApptForm` in `app.js`, or the food choices in `FOOD_OPTIONS` in `app.js`.

## Saving changes to GitHub

After editing, run these in the VS Code terminal (or use the **Source Control** tab: **Commit**, then **Sync Changes**):

```
git add .
git commit -m "Describe what you changed"
git push
```

*This app helps you keep records. It is not medical advice, so always discuss your results with your doctor.*
