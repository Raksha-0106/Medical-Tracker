/* =====================================================================
   MY HEALTH TRACKER
   Plain JavaScript, no frameworks. Everything is saved in this browser
   on this device (IndexedDB). Sections are marked with big headers so
   you can find your way around in VS Code.
   ===================================================================== */
'use strict';

/* =====================================================================
   1. SMALL HELPERS
   ===================================================================== */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Dates are stored as "YYYY-MM-DD" text
const todayISO = () => new Date().toLocaleDateString('en-CA');
const toDate = iso => new Date(iso + 'T00:00:00');
function fmtDate(iso) {
  if (!iso) return '—';
  const d = toDate(iso);
  return isNaN(d) ? iso : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
const daysUntil = iso => Math.round((toDate(iso) - toDate(todayISO())) / 86400000);
function addDays(iso, n) { const d = toDate(iso); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); }
function addMonths(iso, n) {
  const d = toDate(iso); const day = d.getDate();
  d.setMonth(d.getMonth() + n);
  if (d.getDate() < day) d.setDate(0); // e.g. 31 Jan + 1 month -> 28/29 Feb
  return d.toLocaleDateString('en-CA');
}
function whenLabel(iso) {
  const n = daysUntil(iso);
  if (n === 0) return '<span class="badge high">Today</span>';
  if (n === 1) return '<span class="badge low">Tomorrow</span>';
  if (n > 1) return `<span class="badge info">in ${n} days</span>`;
  return `<span class="badge grey">${-n} day${n === -1 ? '' : 's'} ago</span>`;
}
const byDateAsc = (a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''));
const byDateDesc = (a, b) => byDateAsc(b, a);

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 3000);
}

function download(filename, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* =====================================================================
   2. STORAGE (saved inside this browser, on this device)
   ===================================================================== */
const Store = {
  db: null,
  open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('myHealthTracker', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => { this.db = req.result; resolve(); };
      req.onerror = () => reject(req.error);
    });
  },
  _run(mode, fn) {
    return new Promise((resolve, reject) => {
      const store = this.db.transaction('kv', mode).objectStore('kv');
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  get(key) { return this._run('readonly', s => s.get(key)); },
  set(key, val) { return this._run('readwrite', s => s.put(val, key)); },
  del(key) { return this._run('readwrite', s => s.delete(key)); },
  keys() { return this._run('readonly', s => s.getAllKeys()); },
};

let state;          // all your data lives here while the app is open
let currentView = 'dashboard';

function defaultState() {
  return {
    profile: { name: '', dob: '', gender: '', bloodGroup: '', allergies: '', conditions: '', emergencyContact: '' },
    doctors: [
      { id: uid(), name: 'Doctor 1', specialty: '', hospital: '', phone: '', schedule: '', notes: 'Click Edit to add your doctor’s details' },
      { id: uid(), name: 'Doctor 2', specialty: '', hospital: '', phone: '', schedule: '', notes: 'Click Edit to add your doctor’s details' },
    ],
    labs: [],
    prescriptions: [],
    appointments: [],
    notes: '', // free-text notes shown on the dashboard
  };
}

async function save() { await Store.set('state', state); }

async function saveFile(file) {
  const id = 'file_' + uid();
  await Store.set(id, { name: file.name, type: file.type, blob: file });
  return id;
}

const doctorById = id => state.doctors.find(d => d.id === id);
const doctorName = id => (id ? (doctorById(id)?.name || '(removed doctor)') : '—');
function doctorOptions(selected) {
  return `<option value="">— Not linked to a doctor —</option>` +
    state.doctors.map(d => `<option value="${d.id}" ${d.id === selected ? 'selected' : ''}>${esc(d.name)}${d.specialty ? ' · ' + esc(d.specialty) : ''}</option>`).join('');
}

/* =====================================================================
   3. LAB RESULT FLAGS (High / Low / Normal)
   ===================================================================== */
// Lower / upper limit of a normal range such as "70-100", "<200" or ">40".
// Limits are kept as the text printed on the report, so no decimals are invented.
function rangeLimits(range) {
  // drop thousands commas ("1,50,000-4,50,000"), but leave a possible decimal comma ("4,5") alone
  const r = String(range || '').replace(/\d{1,3}(?:,\d{2})*,\d{3}/g, n => n.replace(/,/g, ''));
  if (/\d,\d/.test(r)) return null; // ambiguous – don't judge against it
  let m = r.match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/i);
  if (m) return { lo: m[1], hi: m[2] };
  m = r.match(/^\s*(?:<=?|up\s*to|upto|less than)\s*(\d+(?:\.\d+)?)/i);
  if (m) return { lo: null, hi: m[1] };
  m = r.match(/^\s*(?:>=?|more than|greater than)\s*(\d+(?:\.\d+)?)/i);
  if (m) return { lo: m[1], hi: null };
  return null;
}
function computeFlag(t) {
  const s = String(t.value ?? '').replace(/[<>=\s]/g, '');
  const v = s.includes(',') ? numVal(s) : parseFloat(s); // "2,10,000" is 210000, not 2
  const lim = rangeLimits(t.range);
  if (isNaN(v) || !lim) return '';
  if (lim.lo !== null && v < +lim.lo) return 'low';
  if (lim.hi !== null && v > +lim.hi) return 'high';
  return 'normal';
}
// How far a result is outside its normal range, e.g. "30 mg/dL above upper limit (100)".
// Empty when it is within range, or when the value is not a plain number (e.g. "<5").
function beyondRangeText(t) {
  const flag = computeFlag(t), v = numVal(t.value), lim = rangeLimits(t.range);
  if (!isOut(flag) || isNaN(v) || !lim) return '';
  const limit = flag === 'high' ? lim.hi : lim.lo;
  const diff = Math.abs(v - +limit).toFixed(Math.max(decimals(t.value), decimals(limit)));
  return `${diff}${t.unit ? ' ' + t.unit : ''} ${flag === 'high' ? 'above upper' : 'below lower'} limit (${limit})`;
}
function flagBadge(flag) {
  if (flag === 'high') return '<span class="badge high">↑ High</span>';
  if (flag === 'low') return '<span class="badge low">↓ Low</span>';
  if (flag === 'normal') return '<span class="badge normal">Normal</span>';
  return '';
}
const testKey = name => String(name || '').trim().toLowerCase();
function earlierResult(lab, test) {
  // the most recent earlier value of the same test, from any older report
  const key = testKey(test.name);
  for (const l of state.labs.filter(l => l.id !== lab.id && l.date < lab.date).sort(byDateDesc)) {
    const t = l.tests.find(x => testKey(x.name) === key);
    if (t) return { ...t, date: l.date, title: l.title };
  }
  return null;
}
// A result value coloured by where it sits against its normal range
// (red = high, amber = low, green = normal, plain = no range to judge).
function valueCell(t, flag) {
  const tip = flagWord(flag) ? ` title="${flagWord(flag)}"` : '';
  return `<span class="num val ${flag}"${tip}>${esc(t.value)}${flag === 'high' ? ' ↑' : flag === 'low' ? ' ↓' : ''}</span> <span class="muted">${esc(t.unit)}</span>`;
}
function testsTable(lab) {
  if (!lab.tests.length) return '<p class="empty">No test values recorded.</p>';
  return `<div class="table-wrap"><table>
    <thead><tr><th>Test</th><th>Result</th><th>Normal range</th></tr></thead>
    <tbody>${lab.tests.map(t => {
      const f = computeFlag(t);
      return `<tr class="${f}">
        <td>${esc(t.name)}</td>
        <td>${valueCell(t, f)}</td>
        <td class="muted">${esc(t.range) || '—'}</td>
      </tr>`;
    }).join('')}</tbody></table></div>`;
}

/* ---------- Comparing a report with earlier results ---------- */
// Only plain numbers are compared. Values like "<5", "Positive" or "4,5"
// (decimal comma?) are left alone rather than guessed at.
function numVal(v) {
  const s = String(v ?? '').trim();
  if (/^-?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  if (/^\d{1,3}(,\d{2})*,\d{3}(\.\d+)?$/.test(s)) return parseFloat(s.replace(/,/g, '')); // 1,200 or 2,50,000
  return NaN;
}
const decimals = v => (String(v).split('.')[1] || '').length;
const normUnit = u => String(u || '').toLowerCase().replace(/\s+/g, '');
const isOut = f => f === 'high' || f === 'low';
const flagWord = f => ({ high: 'High', low: 'Low', normal: 'Normal' }[f] || '');

function compareLab(lab) {
  return lab.tests.map(t => {
    const prev = earlierResult(lab, t);
    const row = { test: t, prev, now: computeFlag(t), was: prev ? computeFlag(prev) : '', change: null, kind: 'first' };
    if (!prev) return row;
    const a = numVal(prev.value), b = numVal(t.value);
    row.unitMismatch = normUnit(prev.unit) !== normUnit(t.unit);
    if (!row.unitMismatch && !isNaN(a) && !isNaN(b)) {
      row.change = +(b - a).toFixed(Math.max(decimals(prev.value), decimals(t.value)));
    }
    if (isOut(row.was) && row.now === 'normal') row.kind = 'back-normal';
    else if (row.was === 'normal' && isOut(row.now)) row.kind = 'now-out';
    else if (isOut(row.was) && isOut(row.now)) {
      if (row.was !== row.now) row.kind = 'flipped';
      else if (!row.change) row.kind = 'still-out';
      // still high and went down / still low and went up = moving towards the range
      else row.kind = (row.now === 'high') === (row.change < 0) ? 'closer' : 'further';
    } else if (row.was === 'normal' && row.now === 'normal') row.kind = 'in-range';
    else row.kind = 'unrated'; // no normal range, or not a number
    return row;
  });
}

function compareInsights(lab) {
  const rows = compareLab(lab);
  const compared = rows.filter(r => r.prev);
  if (!compared.length) {
    return '<p class="empty">Nothing to compare yet. When you add another report with the same tests, you’ll see here what went up, what went down and what is back in range.</p>';
  }
  const count = k => compared.filter(r => k.includes(r.kind)).length;
  const chips = [
    [count(['back-normal']), 'back to normal', 'normal'],
    [count(['now-out', 'flipped']), 'newly out of range', 'high'],
    [count(['closer']), 'closer to range', 'low'],
    [count(['further', 'still-out']), 'still out of range', 'high'],
    [count(['in-range']), 'steady in range', 'grey'],
    [count(['unrated']), 'changed, no range to judge', 'grey'],
  ].filter(c => c[0]);
  const earlierDates = [...new Set(compared.map(r => r.prev.date))].sort().reverse();
  const oneEarlier = earlierDates.length === 1; // all earlier values from one report -> date goes in the header

  return `
    <div class="small muted" style="margin-bottom:.6rem">Comparing <strong>${esc(lab.title)}</strong> (${fmtDate(lab.date)}) with earlier results from ${earlierDates.map(fmtDate).join(', ')}.
      ${compared.length} of ${rows.length} tests had an earlier value.</div>
    <div class="actions" style="margin-bottom:.75rem">${chips.map(([n, label, cls]) => `<span class="badge ${cls}">${n} ${label}</span>`).join('')}</div>
    <div class="table-wrap"><table class="compare">
      <thead><tr><th>Test</th><th>Reference range</th>
        <th>Earlier${oneEarlier ? `<div class="th-date">${fmtDate(earlierDates[0])}</div>` : ''}</th>
        <th>Latest<div class="th-date">${fmtDate(lab.date)}</div></th>
        <th>Remarks</th></tr></thead>
      <tbody>${rows.map((r, i) => {
        // a remark the owner typed (even if cleared) wins; otherwise suggest the out-of-range difference
        const remark = 'remark' in r.test ? r.test.remark : beyondRangeText(r.test);
        return `<tr class="${r.now}">
        <td>${esc(r.test.name)}</td>
        <td class="muted">${esc(r.test.range) || '—'}</td>
        <td>${r.prev ? `${valueCell(r.prev, r.was)}${oneEarlier ? '' : `<div class="small muted">${fmtDate(r.prev.date)}</div>`}` : '<span class="muted">—</span>'}</td>
        <td>${valueCell(r.test, r.now)}</td>
        <td class="remark-cell"><input class="remark" data-lab="${lab.id}" data-idx="${i}" value="${esc(remark)}" aria-label="Remark for ${esc(r.test.name)}"></td>
      </tr>`;
      }).join('')}</tbody></table></div>
    <p class="small muted">Worked out from the values you checked and saved. Tests are only compared when the units match, and each result is judged against the normal range printed on its own report. This is not medical advice – ask your doctor what these changes mean for you.</p>`;
}

/* =====================================================================
   4. READING TEXT FROM IMAGES AND PDFs
   ===================================================================== */
async function ocrImage(img, onProgress) {
  if (!window.Tesseract) throw new Error('The text reader could not load. Please check your internet connection (it is only needed for scanning), or add the details manually.');
  const result = await Tesseract.recognize(img, 'eng', {
    logger: m => { if (m.status === 'recognizing text') onProgress(m.progress); },
  });
  return result.data.text;
}

// Puts PDF text pieces back into lines, so table rows stay together
function pdfItemsToLines(items) {
  const rows = {};
  items.forEach(it => {
    if (!it.str || !it.str.trim()) return;
    const y = Math.round(it.transform[5] / 4);
    (rows[y] ||= []).push(it);
  });
  return Object.keys(rows).map(Number).sort((a, b) => b - a)
    .map(y => rows[y].sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str.trim()).join('  '))
    .join('\n');
}

async function extractText(file, progress) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (isPdf) {
    if (!window.pdfjsLib) throw new Error('The PDF reader could not load. Please check your internet connection, or add the details manually.');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    const pages = Math.min(pdf.numPages, 10);
    // 1) Try the text inside the PDF (works for PDFs emailed by labs)
    let text = '';
    for (let i = 1; i <= pages; i++) {
      progress(`Reading page ${i} of ${pages}…`, i / pages);
      const page = await pdf.getPage(i);
      text += pdfItemsToLines((await page.getTextContent()).items) + '\n';
    }
    if (text.replace(/\s/g, '').length > 60) return text;
    // 2) Scanned PDF: turn each page into a picture and read it
    text = '';
    for (let i = 1; i <= pages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      text += await ocrImage(canvas, p => progress(`Scanning page ${i} of ${pages}…`, (i - 1 + p) / pages)) + '\n';
    }
    return text;
  }
  if (file.type.startsWith('image/')) {
    return ocrImage(file, p => progress('Scanning image… (the first scan takes longer)', p));
  }
  throw new Error('Please choose a photo (JPG / PNG) or a PDF file.');
}

/* =====================================================================
   5. UNDERSTANDING THE TEXT (best guess, you confirm afterwards)
   ===================================================================== */
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function makeISO(y, m, d) {
  y = +y; m = +m; d = +d;
  if (y < 100) y += 2000;
  if (m > 12 && d <= 12) [m, d] = [d, m]; // handles US style mm/dd
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function findDates(str) {
  const found = [];
  const add = (idx, iso) => { if (iso) found.push({ idx, iso }); };
  let m;
  const r1 = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})\b/g;               // 12/11/2026 (Indian dd/mm/yyyy)
  while ((m = r1.exec(str))) add(m.index, makeISO(m[3], m[2], m[1]));
  const r2 = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g;                                   // 2026-11-12
  while ((m = r2.exec(str))) add(m.index, makeISO(m[1], m[2], m[3]));
  const r3 = /\b(\d{1,2})(?:st|nd|rd|th)?[\s\-\/.,]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s\-\/.,]*(\d{4}|\d{2})\b/gi; // 12 Nov 2026
  while ((m = r3.exec(str))) add(m.index, makeISO(m[3], MONTHS[m[2].toLowerCase()], m[1]));
  const r4 = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/gi;          // Nov 12, 2026
  while ((m = r4.exec(str))) add(m.index, makeISO(m[3], MONTHS[m[1].toLowerCase()], m[2]));
  return found.sort((a, b) => a.idx - b.idx).map(f => f.iso);
}
function guessDate(text) {
  const lines = text.split('\n').filter(l => !/(dob|birth)/i.test(l));
  const keyLines = lines.filter(l => /(report|collect|sample|date|receiv|visit|registered)/i.test(l));
  return findDates(keyLines.join('\n'))[0] || findDates(lines.join('\n'))[0] || todayISO();
}
function guessDoctor(text) {
  const generic = /^(dr|doctor|clinic|hospital|the|and|md|mbbs|consultant)$/i;
  for (const d of state.doctors) {
    const words = d.name.replace(/^dr\.?\s*/i, '').split(/\s+/).filter(w => w.length > 2 && !generic.test(w) && !/^\d+$/.test(w));
    if (words.length && words.some(w => new RegExp('\\b' + escRe(w) + '\\b', 'i').test(text))) return { id: d.id, seen: d.name };
  }
  const m = text.match(/\bDr\.?[ \t]+([A-Z][A-Za-z.]+(?:[ \t]+(?!Date\b|Reg|MBBS|MD\b)[A-Z][A-Za-z.]+){0,2})/);
  return { id: '', seen: m ? 'Dr. ' + m[1].trim() : '' };
}

// ---- Lab reports ----
const LAB_SKIP = /\b(age|sex|gender|date|dob|phone|mobile|tel|reg|regn|registration|page|sample|uhid|id|bill|invoice|ref|referred|patient|name|time|collected|reported|received|address|pin|lab no|signature|pathologist|printed|barcode|visit|years?|yrs)\b/i;
const UNIT_RE = /(g\/dl|gm\/dl|mg\/dl|mmol\/l|µmol\/l|umol\/l|m?[iu]u\/ml|µ?iu\/ml|u\/l|iu\/l|ng\/ml|ng\/dl|pg\/ml|µg\/dl|ug\/dl|mcg\/dl|mg\/l|meq\/l|mm\/hr|mm\/1st hr|fl|pg|%|cells\/cumm|\/cumm|cumm|lakhs?\/cumm|lakh\/µl|millions?\/cumm|mill\/cumm|10\^?\d+\/[uµ]l|thou\/[uµ]l|x10\^?\d+\/l|\/hpf|sec|seconds|ratio|kg\/m2|mmhg)/i;

function parseLab(text) {
  const tests = [];
  const seen = new Set();
  for (const raw of text.split('\n')) {
    const line = raw.replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim();
    const m = line.match(/^([A-Za-z][A-Za-z0-9 ()\/.,'+%-]*?[A-Za-z)%])\s*[:\-]?\s+([<>]?\s*\d+(?:[.,]\d+)?)(?:\s+(.*))?$/);
    if (!m) continue;
    const name = m[1].trim().replace(/\s*[:\-]$/, '');
    if (name.length < 2 || name.length > 45 || LAB_SKIP.test(name) || !/[a-z]{2}/i.test(name)) continue;
    const value = m[2].replace(/\s/g, '').replace(',', '.');
    const rest = m[3] || '';
    let range = '';
    const r1 = rest.match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/i);
    const r2 = !r1 && rest.match(/([<>]=?)\s*(\d+(?:\.\d+)?)/);
    if (r1) range = `${r1[1]} - ${r1[2]}`; else if (r2) range = `${r2[1]} ${r2[2]}`;
    let unit = (rest.match(UNIT_RE) || [''])[0];
    if (!unit) {
      const lead = rest.match(/^([a-zA-Zµ%][\w\/%.^µ]*)/);
      if (lead && !/^(high|low|h|l|normal|to|n|a)$/i.test(lead[1])) unit = lead[1];
    }
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tests.push({ name, value, unit, range });
  }

  const titles = [];
  const known = [
    [/complete blood count|\bcbc\b|haemogram|hemogram/i, 'CBC'], [/lipid/i, 'Lipid profile'], [/thyroid|\btsh\b/i, 'Thyroid'],
    [/liver function|\blft\b/i, 'LFT'], [/kidney function|renal function|\bkft\b|\brft\b/i, 'KFT'], [/hba1c|glycated/i, 'HbA1c'],
    [/blood sugar|glucose/i, 'Blood sugar'], [/urine/i, 'Urine'], [/vitamin\s*d/i, 'Vitamin D'], [/vitamin\s*b\s*12/i, 'Vitamin B12'],
    [/\biron\b|ferritin/i, 'Iron studies'], [/electrolyte/i, 'Electrolytes'],
  ];
  known.forEach(([re, label]) => { if (re.test(text)) titles.push(label); });

  const top = text.split('\n').slice(0, 10);
  const labName = (top.find(l => /(lab|diagnostic|patholog|hospital|clinic|healthcare|medical|scan)/i.test(l) && !/\bdr\b/i.test(l)) || '').trim().slice(0, 80);

  return { date: guessDate(text), title: titles.join(', ') || 'Lab report', labName, tests };
}

// ---- Prescriptions ----
const FORM_RE = /^(tab(?:let)?s?|cap(?:sule)?s?|syp|syrup|susp(?:ension)?|inj(?:ection)?|drops?|oint(?:ment)?|cream|gel|lotion|inhaler|sachet|powder|spray)\.?\s+/i;
const DOSE_RE = /\b\d+(?:\.\d+)?\s*(?:mg|mcg|µg|g|ml|iu|%)(?![a-z])/i;
const FREQ_RES = [
  /\b[0-2½](?:\s*-\s*[0-2½]){2,3}\b/,
  /\b(?:OD|BD|BID|TDS|TID|QID|HS|SOS|QHS|STAT|Q\d+H)\b/,
  /\b(?:once|twice|thrice|three times|four times)\s+(?:a\s+)?(?:daily|day)\b/i,
  /\b(?:daily|every\s+(?:day|morning|night)|at night|in the morning|weekly|once a week)\b/i,
];
const DUR_RE = /(?:x|for|×)?\s*\b(\d+)\s*(days?|d\b|weeks?|wks?|months?)/i;
const INSTR_RE = /(?:after|before|with)\s+(?:food|meals?|breakfast|lunch|dinner)|empty stomach|at bed ?time|bedtime/i;

function parseRx(text) {
  const medicines = [];
  for (const raw of text.split('\n')) {
    let line = raw.replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:\d+[.)]|[-•*])\s*/, '');
    if (!line || (!FORM_RE.test(line) && !DOSE_RE.test(line))) continue;
    if (/\b(dr|reg|phone|mobile|date|age|bp|pulse|weight|temp)\b[.:]/i.test(line)) continue;
    const parts = {};
    let cut = line.length;
    const take = (key, re) => {
      const m = line.match(re);
      if (m && m.index > 0) { parts[key] = m[0].trim(); cut = Math.min(cut, m.index); }
    };
    take('dose', DOSE_RE);
    for (const re of FREQ_RES) { if (!parts.frequency) take('frequency', re); }
    take('duration', DUR_RE);
    take('instructions', INSTR_RE);
    const name = line.slice(0, cut).replace(/[-:,;(]+\s*$/, '').trim();
    if (name.length < 2) continue;
    medicines.push(normalizeMed({
      name,
      dose: parts.dose || '',
      frequency: parts.frequency || '',
      duration: (parts.duration || '').replace(/^(x|for|×)\s*/i, ''),
      instructions: parts.instructions || '',
    }));
  }
  const date = guessDate(text);
  const diag = (text.match(/(?:diagnosis|dx|impression|c\/o|complaints?)\s*[:\-]\s*(.+)/i) || [])[1] || '';
  return { date, diagnosis: diag.trim().slice(0, 120), medicines, nextVisit: findNextVisit(text, date) };
}

// ---- Medicine timing (Morning / Afternoon / Night) and food ----
const TIMES = [['Morning'], ['Afternoon'], ['Night']];
const FOOD_OPTIONS = ['After food', 'Before food', 'With food', 'Empty stomach'];

// "1-0-1" style text from the chosen times, e.g. Morning + Night -> "1-0-1"
const timesPattern = times => (times.length ? TIMES.map(([t]) => (times.includes(t) ? '1' : '0')).join('-') : '');

// Dosage pattern Morning-Afternoon-Night as typed by the owner, e.g. "1-0-1", "2-0-1", "½-0-1".
// Returns the three parts, or null if it isn't in that shape.
function parsePattern(s) {
  const parts = String(s || '').split('-').map(x => x.trim());
  return parts.length === 3 && parts.every(x => /^(\d+(\.\d+)?|½|¼|¾|\d\/\d)$/.test(x)) ? parts : null;
}
const slotTaken = x => !/^0+(\.0+)?$/.test(x);
const timesFromPattern = parts => (parts ? TIMES.map(([t]) => t).filter((t, i) => slotTaken(parts[i])) : []);

// Three hollow circles under the pattern; a circle is filled when that dose is taken.
function dosageDots(freq, editable) {
  const parts = parsePattern(freq) || ['0', '0', '0'];
  return TIMES.map(([t], i) => {
    const on = slotTaken(parts[i]);
    return editable
      ? `<button type="button" class="dot${on ? ' on' : ''}" data-dot="${i}" title="${t}" aria-label="${t}" aria-pressed="${on}"></button>`
      : `<span class="dot${on ? ' on' : ''}" style="grid-column:${i * 2 + 1}" title="${t}${on ? '' : ' – not taken'}"></span>`;
  }).join('');
}
function dosageCell(m) {
  const parts = parsePattern(m.frequency);
  if (!parts) return '<span class="muted">—</span>';
  return `<div class="dosage">${parts.map((x, i) => `${i ? '<span class="sep">-</span>' : ''}<span>${esc(x)}</span>`).join('')}${dosageDots(m.frequency)}</div>`;
}
const medNameCell = m => `<strong>${esc(m.name)}</strong>${m.dose ? `<div class="small muted">${esc(m.dose)}</div>` : ''}`;
function refreshDots(wrap) {
  const inp = $('.m-freq', wrap);
  const parts = parsePattern(inp.value);
  inp.classList.toggle('invalid', !!inp.value.trim() && !parts);
  $$('.dot', wrap).forEach((d, i) => { const on = !!parts && slotTaken(parts[i]); d.classList.toggle('on', on); d.setAttribute('aria-pressed', on); });
}

// Works out the times of day from text like "1-0-1", "BD", "TDS", "at night"
function timesFromText(s) {
  s = String(s || '');
  const set = new Set();
  const pat = s.match(/([0-2½])\s*-\s*([0-2½])\s*-\s*([0-2½])(?:\s*-\s*([0-2½]))?/);
  if (pat) {
    const p = pat.slice(1).filter(x => x !== undefined).map(x => x !== '0');
    if (p[0]) set.add('Morning');
    if (p[1]) set.add('Afternoon');
    if (p.slice(2).some(Boolean)) set.add('Night');
  }
  if (/\b(BD|BID|twice)\b/i.test(s)) { set.add('Morning'); set.add('Night'); }
  if (/\b(TDS|TID|thrice|three times|QID|four times)\b/i.test(s)) TIMES.forEach(([t]) => set.add(t));
  if (/\b(HS|QHS|night|bed ?time|dinner)\b/i.test(s)) set.add('Night');
  if (/\b(morning|breakfast)\b/i.test(s)) set.add('Morning');
  if (/\b(afternoon|lunch)\b/i.test(s)) set.add('Afternoon');
  if (!set.size && /\b(OD|once\s+(?:a\s+)?(?:daily|day)|daily)\b/i.test(s)) set.add('Morning');
  return TIMES.map(([t]) => t).filter(t => set.has(t));
}

function foodFromText(s) {
  s = String(s || '');
  if (/empty stomach/i.test(s)) return 'Empty stomach';
  if (/before\s+(food|meals?|breakfast|lunch|dinner)/i.test(s) || /\bAC\b/.test(s)) return 'Before food';
  if (/after\s+(food|meals?|breakfast|lunch|dinner)/i.test(s) || /\bPC\b/.test(s)) return 'After food';
  if (/with\s+(food|meals?|breakfast|lunch|dinner)/i.test(s)) return 'With food';
  return '';
}

// Brings any medicine (scanned, typed, or from an older version) into one shape
function normalizeMed(m = {}) {
  if (Array.isArray(m.times)) {
    const parts = parsePattern(m.frequency);
    return { name: '', dose: '', food: '', duration: '', ...m, times: parts ? timesFromPattern(parts) : m.times, frequency: parts ? parts.join('-') : timesPattern(m.times) };
  }
  const freq = m.frequency || '';
  const instr = m.instructions || '';
  const times = timesFromText(`${freq} ${instr}`);
  let food = foodFromText(instr);
  if (!food && instr && !/bed ?time/i.test(instr)) food = instr; // keep unusual notes, e.g. "with milk"
  let duration = m.duration || '';
  if (freq && !times.length) duration = [freq, duration].filter(Boolean).join(', '); // e.g. "SOS", "once a week"
  const parts = parsePattern(freq); // keep "2-0-1" as written instead of turning it into 1-0-1
  return { name: m.name || '', dose: m.dose || '', times, food, duration, frequency: parts ? parts.join('-') : timesPattern(times) };
}

function findNextVisit(text, baseDate) {
  const lines = text.split('\n').filter(l => /(review|follow[\s-]?up|next visit|revisit|come back|f\/u)/i.test(l));
  for (const l of lines) {
    const d = findDates(l)[0];
    if (d) return d;
    const m = l.match(/(?:after|in)\s*(\d+)\s*(days?|weeks?|wks?|months?|mon)/i);
    if (m) {
      const n = +m[1], u = m[2].toLowerCase();
      return u.startsWith('d') ? addDays(baseDate, n) : u.startsWith('w') ? addDays(baseDate, n * 7) : addMonths(baseDate, n);
    }
  }
  return '';
}

/* =====================================================================
   6. POP-UP WINDOW (modal)
   ===================================================================== */
function openModal({ title, body, buttons = [] }) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = body;
  const foot = $('#modal-foot');
  foot.innerHTML = '';
  buttons.forEach(b => {
    const btn = document.createElement('button');
    btn.className = 'btn ' + (b.cls || '');
    btn.textContent = b.label;
    btn.onclick = async () => {
      if (b.onClick) { const keepOpen = await b.onClick($('#modal-body')); if (keepOpen === false) return; }
      closeModal();
    };
    foot.appendChild(btn);
  });
  $('#modal').classList.remove('hidden');
  const first = $('#modal-body input, #modal-body select');
  if (first) first.focus();
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-body').innerHTML = ''; }

const val = (body, name) => ($(`[name="${name}"]`, body)?.value || '').trim();
const checked = (body, name) => !!$(`[name="${name}"]`, body)?.checked;

/* =====================================================================
   7. FORMS
   ===================================================================== */
function testRow(t = {}) {
  return `<div class="row test-row">
    <input name="t_name" placeholder="Test e.g. Hemoglobin" value="${esc(t.name)}">
    <input name="t_value" class="sm" placeholder="Value" value="${esc(t.value)}">
    <input name="t_unit" class="sm" placeholder="Unit" value="${esc(t.unit)}">
    <input name="t_range" class="md" placeholder="Normal range" value="${esc(t.range)}">
    <button type="button" class="icon-btn" data-remove-row title="Remove">✕</button>
  </div>`;
}
function medRow(m = {}) {
  m = normalizeMed(m);
  const foodOpts = [...FOOD_OPTIONS];
  if (m.food && !foodOpts.includes(m.food)) foodOpts.push(m.food);
  return `<div class="med-row">
    <div class="sn" title="Serial no."></div>
    <input class="m-name" name="m_name" placeholder="Medicine e.g. Tab Metformin" value="${esc(m.name)}">
    <input class="m-dose" name="m_dose" placeholder="Dose e.g. 500 mg" value="${esc(m.dose)}">
    <div class="m-times dosage-edit">
      <input class="m-freq" name="m_freq" placeholder="Dosage e.g. 1-0-1" title="Morning-Afternoon-Night, e.g. 1-0-1" value="${esc(m.frequency)}">
      <div class="dots">${dosageDots(m.frequency, true)}</div>
    </div>
    <select class="m-food" name="m_food" title="Before or after food">
      <option value="">— Food —</option>
      ${foodOpts.map(f => `<option ${f === m.food ? 'selected' : ''}>${esc(f)}</option>`).join('')}
    </select>
    <input class="m-dur" name="m_duration" placeholder="How long e.g. 30 days" value="${esc(m.duration)}">
    <div class="m-ctl">
      <button type="button" class="icon-btn m-up" data-move="up" title="Move up" aria-label="Move up">▲</button>
      <button type="button" class="icon-btn" data-remove-row title="Remove" aria-label="Remove">✕</button>
      <button type="button" class="icon-btn m-down" data-move="down" title="Move down" aria-label="Move down">▼</button>
    </div>
  </div>`;
}

function scanNotice(scan) {
  if (!scan) return '';
  return `<div class="notice confirm">
    <strong>Please check this before saving.</strong> This is what was read from <em>${esc(scan.fileName)}</em>.
    Scanning isn't always perfect, so compare it with your document and fix anything that's wrong.
    Then click <strong>Yes, it's correct – Save</strong>.
    ${scan.doctorSeen && !scan.doctorMatched ? `<br><br>📝 The document mentions <strong>${esc(scan.doctorSeen)}</strong>. Pick the matching doctor below (or add them on the Doctors page).` : ''}
  </div>`;
}
function rawTextBlock(scan) {
  return scan ? `<details class="raw"><summary class="small muted">Show the text that was read from the file</summary><pre>${esc(scan.text)}</pre></details>` : '';
}
function fileLink(fileId) {
  return fileId ? `<p class="small"><a href="#" data-action="view-file" data-id="${fileId}">📎 Open the uploaded file</a></p>` : '';
}

// ---------- Lab report form ----------
function openLabForm(lab, scan) {
  const isNew = !lab || !state.labs.some(l => l.id === lab.id);
  lab = { id: uid(), date: todayISO(), title: '', labName: '', doctorId: '', tests: [], notes: '', fileId: '', ...lab };
  const tests = lab.tests.length ? lab.tests : [{}, {}, {}];
  openModal({
    title: scan ? 'Check the scanned lab report' : (isNew ? 'Add lab report' : 'Edit lab report'),
    body: `${scanNotice(scan)}
      <div class="form-grid">
        <div><label>Report date</label><input type="date" name="date" value="${esc(lab.date)}"></div>
        <div><label>Report name</label><input name="title" placeholder="e.g. CBC, Lipid profile" value="${esc(lab.title)}"></div>
        <div><label>Lab / hospital</label><input name="labName" value="${esc(lab.labName)}"></div>
        <div><label>Doctor</label><select name="doctorId">${doctorOptions(lab.doctorId)}</select></div>
      </div>
      <label>Test results</label>
      <div class="row-head"><span style="flex:2">Test</span><span style="flex:1">Value</span><span style="flex:1">Unit</span><span style="flex:1.4">Normal range</span></div>
      <div class="rows" id="rows-test">${tests.map(testRow).join('')}</div>
      <button type="button" class="btn ghost sm" data-add-row="test">+ Add another test</button>
      <div class="field" style="margin-top:1rem"><label>Notes</label><textarea name="notes" placeholder="Anything the doctor said about this report">${esc(lab.notes)}</textarea></div>
      ${fileLink(lab.fileId)}${rawTextBlock(scan)}`,
    buttons: [
      { label: 'Cancel', cls: 'ghost', onClick: () => discardScan(scan, lab) },
      {
        label: scan ? 'Yes, it’s correct – Save' : 'Save', onClick: async body => {
          const updated = {
            ...lab,
            date: val(body, 'date'), title: val(body, 'title') || 'Lab report', labName: val(body, 'labName'),
            doctorId: val(body, 'doctorId'), notes: val(body, 'notes'),
            tests: $$('.test-row', body).map(r => ({
              name: val(r, 't_name'), value: val(r, 't_value'), unit: val(r, 't_unit'), range: val(r, 't_range'),
            })).filter(t => t.name).map(t => {
              const old = lab.tests.find(x => testKey(x.name) === testKey(t.name));
              return old && 'remark' in old ? { ...t, remark: old.remark } : t;
            }),
          };
          if (!updated.date) { alert('Please enter the report date.'); return false; }
          upsert(state.labs, updated);
          await save();
          // After an upload, jump to the dashboard comparison if this is now the latest report
          const isLatest = [...state.labs].sort(byDateDesc)[0]?.id === updated.id;
          if (scan && isLatest) {
            go('dashboard');
            $('#lab-compare')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            toast('Lab report saved ✔ – here’s how it compares with your previous results');
          } else { render(); toast('Lab report saved ✔'); }
        },
      },
    ],
  });
}

// ---------- Prescription form ----------
function openRxForm(rx, scan) {
  const isNew = !rx || !state.prescriptions.some(p => p.id === rx.id);
  rx = { id: uid(), date: todayISO(), doctorId: '', diagnosis: '', medicines: [], notes: '', active: true, fileId: '', nextVisit: '', ...rx };
  const meds = rx.medicines.length ? rx.medicines : [{}, {}];
  openModal({
    title: scan ? 'Check the scanned prescription' : (isNew ? 'Add prescription' : 'Edit prescription'),
    body: `${scanNotice(scan)}
      <div class="form-grid">
        <div><label>Date</label><input type="date" name="date" value="${esc(rx.date)}"></div>
        <div><label>Doctor</label><select name="doctorId">${doctorOptions(rx.doctorId)}</select></div>
        <div><label>Diagnosis / reason</label><input name="diagnosis" value="${esc(rx.diagnosis)}"></div>
      </div>
      <label>Medicines</label>
      <p class="small muted" style="margin:0 0 .5rem">Write the <strong>dosage</strong> as Morning-Afternoon-Night, e.g. <strong>1-0-1</strong> (or 2-0-1, ½-0-1), or tap the circles below it. Then pick before or after food.</p>
      <div class="rows" id="rows-med">${meds.map(medRow).join('')}</div>
      <button type="button" class="btn ghost sm" data-add-row="med">+ Add another medicine</button>
      <div class="field" style="margin-top:1rem"><label>Notes</label><textarea name="notes">${esc(rx.notes)}</textarea></div>
      <label class="check"><input type="checkbox" name="active" ${rx.active ? 'checked' : ''}> I am currently taking these medicines</label>
      ${isNew ? `<div class="notice info" style="margin-top:1rem">
        <div class="form-grid" style="margin:0">
          <div><label>Next visit / review date (optional)</label><input type="date" name="nextVisit" value="${esc(rx.nextVisit)}"></div>
          <div style="align-self:end"><label class="check"><input type="checkbox" name="addAppt" ${rx.nextVisit ? 'checked' : ''}> Add it to my appointments</label></div>
        </div>
        ${scan && rx.nextVisit ? '<p class="small muted" style="margin:.5rem 0 0">A follow-up date was found in the prescription.</p>' : ''}
      </div>` : ''}
      ${fileLink(rx.fileId)}${rawTextBlock(scan)}`,
    buttons: [
      { label: 'Cancel', cls: 'ghost', onClick: () => discardScan(scan, rx) },
      {
        label: scan ? 'Yes, it’s correct – Save' : 'Save', onClick: async body => {
          const updated = {
            ...rx,
            date: val(body, 'date'), doctorId: val(body, 'doctorId'), diagnosis: val(body, 'diagnosis'),
            notes: val(body, 'notes'), active: checked(body, 'active'),
            medicines: $$('.med-row', body).map(r => {
              const parts = parsePattern(val(r, 'm_freq'));
              return {
                name: val(r, 'm_name'), dose: val(r, 'm_dose'), times: timesFromPattern(parts), frequency: parts ? parts.join('-') : '',
                food: val(r, 'm_food'), duration: val(r, 'm_duration'), badFreq: !!val(r, 'm_freq') && !parts,
              };
            }).filter(m => m.name),
          };
          const bad = updated.medicines.filter(m => m.badFreq);
          if (bad.length) {
            alert(`Please write the dosage as Morning-Afternoon-Night, e.g. 1-0-1, for: ${bad.map(m => m.name).join(', ')}.\n\nPut other instructions such as SOS or once a week in “How long”.`);
            return false;
          }
          updated.medicines.forEach(m => delete m.badFreq);
          delete updated.nextVisit;
          if (!updated.date) { alert('Please enter the date.'); return false; }
          upsert(state.prescriptions, updated);
          const nv = val(body, 'nextVisit');
          if (isNew && nv && checked(body, 'addAppt')) {
            state.appointments.push({ id: uid(), date: nv, time: '', doctorId: updated.doctorId, purpose: 'Follow-up / review', location: '', monthly: false, status: 'upcoming', notes: '' });
          }
          await save(); render(); toast('Prescription saved ✔');
        },
      },
    ],
  });
}

// ---------- Appointment form ----------
function openApptForm(appt) {
  const isNew = !appt || !state.appointments.some(a => a.id === appt.id);
  appt = { id: uid(), date: addMonths(todayISO(), 1), time: '', doctorId: state.doctors[0]?.id || '', purpose: 'Monthly check-up', location: '', monthly: true, status: 'upcoming', notes: '', ...appt };
  if (isNew && !appt.location && appt.doctorId) appt.location = doctorById(appt.doctorId)?.hospital || '';
  openModal({
    title: isNew ? 'Add appointment' : 'Edit appointment',
    body: `<div class="form-grid">
        <div><label>Date</label><input type="date" name="date" value="${esc(appt.date)}"></div>
        <div><label>Time</label><input type="time" name="time" value="${esc(appt.time)}"></div>
        <div><label>Doctor</label><select name="doctorId">${doctorOptions(appt.doctorId)}</select></div>
        <div><label>Purpose</label><input name="purpose" value="${esc(appt.purpose)}"></div>
        <div><label>Place</label><input name="location" placeholder="Clinic / hospital" value="${esc(appt.location)}"></div>
        <div><label>Status</label><select name="status">
          ${['upcoming', 'done', 'cancelled'].map(s => `<option value="${s}" ${appt.status === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}
        </select></div>
      </div>
      <label class="check field"><input type="checkbox" name="monthly" ${appt.monthly ? 'checked' : ''}> Repeats every month (when I mark it done, the next one is added automatically)</label>
      <div class="field"><label>Notes / questions to ask the doctor</label><textarea name="notes">${esc(appt.notes)}</textarea></div>`,
    buttons: [
      { label: 'Cancel', cls: 'ghost' },
      {
        label: 'Save', onClick: async body => {
          const updated = {
            ...appt, date: val(body, 'date'), time: val(body, 'time'), doctorId: val(body, 'doctorId'),
            purpose: val(body, 'purpose'), location: val(body, 'location'), status: val(body, 'status'),
            monthly: checked(body, 'monthly'), notes: val(body, 'notes'),
          };
          if (!updated.date) { alert('Please choose a date.'); return false; }
          upsert(state.appointments, updated);
          await save(); render(); toast('Appointment saved ✔');
        },
      },
    ],
  });
}

// ---------- Doctor form ----------
function openDoctorForm(doc) {
  const isNew = !doc;
  doc = { id: uid(), name: '', specialty: '', hospital: '', phone: '', schedule: '', notes: '', ...doc };
  openModal({
    title: isNew ? 'Add doctor' : 'Edit doctor',
    body: `<div class="form-grid">
        <div><label>Name</label><input name="name" placeholder="e.g. Dr. Anita Rao" value="${esc(doc.name)}"></div>
        <div><label>Speciality</label><input name="specialty" placeholder="e.g. Endocrinologist" value="${esc(doc.specialty)}"></div>
        <div><label>Hospital / clinic</label><input name="hospital" value="${esc(doc.hospital)}"></div>
        <div><label>Phone</label><input name="phone" type="tel" value="${esc(doc.phone)}"></div>
        <div><label>Visiting schedule</label><input name="schedule" placeholder="e.g. Mon–Sat, 10am–1pm" value="${esc(doc.schedule)}"></div>
      </div>
      <div class="field"><label>Notes</label><textarea name="notes">${esc(doc.notes)}</textarea></div>`,
    buttons: [
      { label: 'Cancel', cls: 'ghost' },
      {
        label: 'Save', onClick: async body => {
          const name = val(body, 'name');
          if (!name) { alert('Please enter the doctor’s name.'); return false; }
          upsert(state.doctors, { ...doc, name, specialty: val(body, 'specialty'), hospital: val(body, 'hospital'), phone: val(body, 'phone'), schedule: val(body, 'schedule'), notes: val(body, 'notes') });
          await save(); render(); toast('Doctor saved ✔');
        },
      },
    ],
  });
}

// ---------- Profile form ----------
function openProfileForm() {
  const p = state.profile;
  openModal({
    title: 'My details',
    body: `<div class="form-grid">
        <div><label>Full name</label><input name="name" value="${esc(p.name)}"></div>
        <div><label>Date of birth</label><input type="date" name="dob" value="${esc(p.dob)}"></div>
        <div><label>Gender</label><input name="gender" value="${esc(p.gender)}"></div>
        <div><label>Blood group</label><input name="bloodGroup" placeholder="e.g. B+" value="${esc(p.bloodGroup)}"></div>
        <div><label>Emergency contact</label><input name="emergencyContact" placeholder="Name & phone" value="${esc(p.emergencyContact)}"></div>
      </div>
      <div class="field"><label>Allergies</label><input name="allergies" placeholder="e.g. Penicillin" value="${esc(p.allergies)}"></div>
      <div class="field"><label>Ongoing conditions</label><input name="conditions" placeholder="e.g. Type 2 diabetes, Hypothyroidism" value="${esc(p.conditions)}"></div>`,
    buttons: [
      { label: 'Cancel', cls: 'ghost' },
      {
        label: 'Save', onClick: async body => {
          Object.keys(p).forEach(k => { p[k] = val(body, k); });
          await save(); render(); toast('Details saved ✔');
        },
      },
    ],
  });
}

function upsert(list, item) {
  const i = list.findIndex(x => x.id === item.id);
  if (i >= 0) list[i] = item; else list.push(item);
}

// If a scan is cancelled, don't keep the uploaded file
async function discardScan(scan, record) {
  if (scan && record.fileId) await Store.del(record.fileId);
}

/* =====================================================================
   8. UPLOAD + SCAN FLOW
   ===================================================================== */
function pickFile() {
  return new Promise(resolve => {
    const input = $('#file-input');
    input.value = '';
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}

async function startUpload(kind) {
  const file = await pickFile();
  if (!file) return;
  const label = kind === 'lab' ? 'lab report' : 'prescription';
  openModal({
    title: `Reading your ${label}…`,
    body: `<p id="scan-status">Starting…</p><div class="progress-bar"><span id="scan-bar"></span></div>
      <p class="small muted">This happens on your computer – the file is not sent anywhere.</p>`,
  });
  const progress = (msg, p) => {
    const s = $('#scan-status'), b = $('#scan-bar');
    if (s) s.textContent = msg;
    if (b) b.style.width = Math.round((p || 0) * 100) + '%';
  };
  try {
    const text = await extractText(file, progress);
    const fileId = await saveFile(file);
    const doc = guessDoctor(text);
    const scan = { fileName: file.name, text, doctorSeen: doc.seen, doctorMatched: !!doc.id };
    if (kind === 'lab') openLabForm({ ...parseLab(text), doctorId: doc.id, fileId }, scan);
    else openRxForm({ ...parseRx(text), doctorId: doc.id, fileId }, scan);
  } catch (err) {
    console.error(err);
    openModal({
      title: 'Could not read the file',
      body: `<div class="notice error">${esc(err.message || err)}</div><p>You can still enter the details yourself.</p>`,
      buttons: [
        { label: 'Close', cls: 'ghost' },
        { label: 'Enter manually', onClick: () => { setTimeout(() => (kind === 'lab' ? openLabForm() : openRxForm()), 0); } },
      ],
    });
  }
}

/* =====================================================================
   9. PAGES
   ===================================================================== */
function apptItem(a, withActions = true) {
  const d = toDate(a.date);
  const doc = doctorById(a.doctorId);
  const overdue = a.status === 'upcoming' && daysUntil(a.date) < 0;
  return `<div class="appt">
    <div class="date-box"><div class="d">${d.getDate()}</div><div class="m">${d.toLocaleDateString('en-IN', { month: 'short' })}</div></div>
    <div class="info">
      <div class="title">${esc(doctorName(a.doctorId))} ${doc?.specialty ? `<span class="muted small">· ${esc(doc.specialty)}</span>` : ''}</div>
      <div class="small muted">${esc(a.purpose || 'Appointment')}${a.time ? ' · ' + fmtTime(a.time) : ''}${a.location ? ' · ' + esc(a.location) : ''}${a.monthly ? ' · 🔁 monthly' : ''}</div>
      ${a.notes ? `<div class="small">📝 ${esc(a.notes)}</div>` : ''}
    </div>
    <div style="text-align:right">
      ${a.status === 'upcoming' ? whenLabel(a.date) : `<span class="badge ${a.status === 'done' ? 'normal' : 'grey'}">${a.status}</span>`}
      ${overdue ? '<div class="small muted">Did it happen?</div>' : ''}
      ${withActions ? `<div class="actions" style="justify-content:flex-end;margin-top:.35rem">
        ${a.status === 'upcoming' ? `<button class="btn sm" data-action="done-appt" data-id="${a.id}">Mark done</button>` : ''}
        <button class="icon-btn" data-action="edit-appt" data-id="${a.id}" title="Edit">✎</button>
        <button class="icon-btn" data-action="del-appt" data-id="${a.id}" title="Delete">🗑</button>
      </div>` : ''}
    </div>
  </div>`;
}

function activeMedicines() {
  return state.prescriptions.filter(p => p.active).sort(byDateDesc)
    .flatMap(p => p.medicines.map(m => ({ ...normalizeMed(m), doctorId: p.doctorId, date: p.date })));
}
function medsTable(meds) {
  if (!meds.length) return '<p class="empty">No current medicines. Add a prescription and tick “currently taking”.</p>';
  return `<div class="table-wrap"><table><thead><tr><th>S.No</th><th>Medicine</th><th>Dosage</th><th>Food</th><th>How long</th><th>Prescribed by</th></tr></thead>
    <tbody>${meds.map((m, i) => `<tr><td class="muted">${i + 1}</td><td>${medNameCell(m)}</td>
      <td>${dosageCell(m)}</td><td>${esc(m.food) || '—'}</td><td>${esc(m.duration) || '—'}</td>
      <td class="small">${esc(doctorName(m.doctorId))}<div class="muted">${fmtDate(m.date)}</div></td></tr>`).join('')}</tbody></table></div>`;
}

function viewDashboard() {
  const upcoming = state.appointments.filter(a => a.status === 'upcoming').sort(byDateAsc);
  const next = upcoming.find(a => daysUntil(a.date) >= 0) || upcoming[0];
  const labs = [...state.labs].sort(byDateDesc);
  const latest = labs[0];
  const abnormal = latest ? latest.tests.filter(t => ['high', 'low'].includes(computeFlag(t))) : [];
  const meds = activeMedicines();
  const p = state.profile;

  return `
  <div class="page-head">
    <div><h1>Hello${p.name ? ', ' + esc(p.name.split(' ')[0]) : ''} 👋</h1>
    <div class="muted small">${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div></div>
    <div class="actions">
      <button class="btn" data-action="upload-lab">⬆ Upload lab report</button>
      <button class="btn ghost" data-action="upload-rx">⬆ Upload prescription</button>
      <button class="btn ghost" data-action="add-appt">+ Appointment</button>
    </div>
  </div>

  <div class="stats">
    <div class="card stat"><div class="label">Next appointment</div>
      <div class="value">${next ? fmtDate(next.date) : '—'}</div>
      <div class="sub">${next ? esc(doctorName(next.doctorId)) + ' ' + whenLabel(next.date) : 'Nothing booked'}</div></div>
    <div class="card stat"><div class="label">Latest lab report</div>
      <div class="value">${latest ? fmtDate(latest.date) : '—'}</div>
      <div class="sub">${latest ? esc(latest.title) : 'No reports yet'}</div></div>
    <div class="card stat"><div class="label">Results to watch</div>
      <div class="value" style="color:${abnormal.length ? 'var(--high)' : 'var(--ok)'}">${latest ? abnormal.length : '—'}</div>
      <div class="sub">${latest ? (abnormal.length ? 'outside normal range' : 'all within range') : ''}</div></div>
    <div class="card stat"><div class="label">Current medicines</div>
      <div class="value">${meds.length}</div><div class="sub">from active prescriptions</div></div>
  </div>

  ${p.allergies ? `<div class="notice error"><strong>Allergies:</strong> ${esc(p.allergies)}</div>` : ''}

  <div class="card">
    <div class="card-head"><h2>Notes</h2><span class="small muted" id="notes-status"></span></div>
    <textarea id="dash-notes" class="dash-notes" placeholder="Anything extra to remember, e.g. questions for the doctor, tests to ask about, things to buy…">${esc(state.notes)}</textarea>
  </div>

  <div class="grid grid-2">
    <div class="card">
      <div class="card-head"><h2>Upcoming appointments</h2><button class="btn ghost sm" data-goto="appts">See all</button></div>
      ${upcoming.length ? upcoming.slice(0, 5).map(a => apptItem(a)).join('') : '<p class="empty">No upcoming appointments.</p>'}
    </div>
    <div class="card">
      <div class="card-head"><h2>My doctors</h2><button class="btn ghost sm" data-goto="doctors">Manage</button></div>
      ${state.doctors.map(d => {
        const na = upcoming.find(a => a.doctorId === d.id);
        return `<div class="appt"><div class="info"><div class="title">${esc(d.name)}</div>
          <div class="small muted">${[d.specialty, d.hospital].filter(Boolean).map(esc).join(' · ') || 'No details yet'}</div></div>
          <div class="small" style="text-align:right">${na ? 'Next: ' + fmtDate(na.date) : '<span class="muted">No visit booked</span>'}
          ${d.phone ? `<div><a href="tel:${esc(d.phone)}">${esc(d.phone)}</a></div>` : ''}</div></div>`;
      }).join('') || '<p class="empty">No doctors added.</p>'}
    </div>
  </div>

  ${latest ? `<div class="card" id="lab-compare">
    <div class="card-head"><h2>Latest vs previous lab results</h2><button class="btn ghost sm" data-goto="labs">All reports</button></div>
    ${compareInsights(latest)}
  </div>` : ''}

  <div class="card">
    <div class="card-head"><h2>Current medicines</h2><button class="btn ghost sm" data-goto="rx">Prescriptions</button></div>
    ${medsTable(meds)}
  </div>`;
}

function viewLabs() {
  const labs = [...state.labs].sort(byDateDesc);
  const names = [...new Set(state.labs.flatMap(l => l.tests.map(t => t.name.trim())))].sort((a, b) => a.localeCompare(b));
  return `
  <div class="page-head"><h1>Lab reports</h1>
    <div class="actions"><button class="btn" data-action="upload-lab">⬆ Upload photo / PDF</button><button class="btn ghost" data-action="add-lab">+ Add manually</button></div></div>

  ${names.length ? `<div class="card no-print"><h2>Track one test over time</h2>
    <select id="trend-select"><option value="">Choose a test…</option>${names.map(n => `<option>${esc(n)}</option>`).join('')}</select>
    <div id="trend-out" style="margin-top:.75rem"></div></div>` : ''}

  ${labs.length ? labs.map(l => `<div class="card">
    <div class="card-head">
      <div><h2>${esc(l.title)}</h2><div class="small muted">${fmtDate(l.date)}${l.labName ? ' · ' + esc(l.labName) : ''}${l.doctorId ? ' · for ' + esc(doctorName(l.doctorId)) : ''}</div></div>
      <div class="actions">
        ${l.fileId ? `<button class="btn ghost sm" data-action="view-file" data-id="${l.fileId}">📎 File</button>` : ''}
        <button class="btn ghost sm" data-action="edit-lab" data-id="${l.id}">Edit</button>
        <button class="btn danger sm" data-action="del-lab" data-id="${l.id}">Delete</button>
      </div>
    </div>
    ${testsTable(l)}${l.notes ? `<p class="small">📝 ${esc(l.notes)}</p>` : ''}
  </div>`).join('') : '<div class="card empty">No lab reports yet.</div>'}`;
}

function trendTable(name) {
  const rows = state.labs.flatMap(l => l.tests.filter(t => t.name.trim().toLowerCase() === name.toLowerCase()).map(t => ({ ...t, date: l.date, title: l.title })))
    .sort(byDateDesc);
  if (!rows.length) return '';
  return `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Result</th><th>Normal range</th><th>Report</th></tr></thead>
    <tbody>${rows.map(r => { const f = computeFlag(r); return `<tr class="${f}"><td>${fmtDate(r.date)}</td><td>${valueCell(r, f)}</td>
      <td class="muted">${esc(r.range) || '—'}</td><td class="small muted">${esc(r.title)}</td></tr>`; }).join('')}</tbody></table></div>`;
}

function viewRx() {
  const list = [...state.prescriptions].sort(byDateDesc);
  return `
  <div class="page-head"><h1>Prescriptions</h1>
    <div class="actions"><button class="btn" data-action="upload-rx">⬆ Upload photo / PDF</button><button class="btn ghost" data-action="add-rx">+ Add manually</button></div></div>
  <div class="card"><h2>Medicines I'm taking now</h2>${medsTable(activeMedicines())}</div>
  ${list.length ? list.map(p => `<div class="card">
    <div class="card-head">
      <div><h2>${esc(doctorName(p.doctorId))} <span class="badge ${p.active ? 'normal' : 'grey'}">${p.active ? 'Current' : 'Stopped'}</span></h2>
      <div class="small muted">${fmtDate(p.date)}${p.diagnosis ? ' · ' + esc(p.diagnosis) : ''}</div></div>
      <div class="actions">
        <button class="btn ghost sm" data-action="toggle-rx" data-id="${p.id}">${p.active ? 'Mark stopped' : 'Mark current'}</button>
        ${p.fileId ? `<button class="btn ghost sm" data-action="view-file" data-id="${p.fileId}">📎 File</button>` : ''}
        <button class="btn ghost sm" data-action="edit-rx" data-id="${p.id}">Edit</button>
        <button class="btn danger sm" data-action="del-rx" data-id="${p.id}">Delete</button>
      </div>
    </div>
    ${p.medicines.length ? `<div class="table-wrap"><table><thead><tr><th>S.No</th><th>Medicine</th><th>Dosage</th><th>Food</th><th>How long</th></tr></thead>
      <tbody>${p.medicines.map(normalizeMed).map((m, i) => `<tr><td class="muted">${i + 1}</td><td>${medNameCell(m)}</td><td>${dosageCell(m)}</td><td>${esc(m.food) || '—'}</td><td>${esc(m.duration) || '—'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No medicines listed.</p>'}
    ${p.notes ? `<p class="small">📝 ${esc(p.notes)}</p>` : ''}
  </div>`).join('') : '<div class="card empty">No prescriptions yet.</div>'}`;
}

function viewAppts() {
  const upcoming = state.appointments.filter(a => a.status === 'upcoming').sort(byDateAsc);
  const past = state.appointments.filter(a => a.status !== 'upcoming').sort(byDateDesc);
  return `
  <div class="page-head"><h1>Appointments</h1><button class="btn" data-action="add-appt">+ Add appointment</button></div>
  <div class="card"><h2>Upcoming</h2>${upcoming.length ? upcoming.map(a => apptItem(a)).join('') : '<p class="empty">Nothing booked.</p>'}</div>
  <div class="card"><h2>Past</h2>${past.length ? past.map(a => apptItem(a)).join('') : '<p class="empty">No past appointments yet.</p>'}</div>`;
}

function viewDoctors() {
  return `
  <div class="page-head"><h1>My doctors</h1><button class="btn" data-action="add-doc">+ Add doctor</button></div>
  <div class="grid grid-2">${state.doctors.map(d => {
    const visits = state.appointments.filter(a => a.doctorId === d.id);
    const next = visits.filter(a => a.status === 'upcoming').sort(byDateAsc)[0];
    const rxCount = state.prescriptions.filter(p => p.doctorId === d.id).length;
    const labCount = state.labs.filter(l => l.doctorId === d.id).length;
    return `<div class="card">
      <div class="card-head"><div><h2>${esc(d.name)}</h2><div class="muted small">${esc(d.specialty) || 'Speciality not set'}</div></div>
        <div class="actions"><button class="btn ghost sm" data-action="edit-doc" data-id="${d.id}">Edit</button><button class="btn danger sm" data-action="del-doc" data-id="${d.id}">Remove</button></div></div>
      ${d.hospital ? `<div>🏥 ${esc(d.hospital)}</div>` : ''}
      ${d.phone ? `<div>📞 <a href="tel:${esc(d.phone)}">${esc(d.phone)}</a></div>` : ''}
      ${d.schedule ? `<div>🕑 ${esc(d.schedule)}</div>` : ''}
      ${d.notes ? `<p class="small muted">${esc(d.notes)}</p>` : ''}
      <p class="small">Next visit: <strong>${next ? fmtDate(next.date) : 'not booked'}</strong> · ${visits.length} visit(s) · ${rxCount} prescription(s) · ${labCount} lab report(s)</p>
      <button class="btn ghost sm" data-action="add-appt" data-doc="${d.id}">+ Book appointment</button>
    </div>`;
  }).join('') || '<div class="card empty">No doctors yet.</div>'}</div>`;
}

function viewSettings() {
  const p = state.profile;
  const row = (label, v) => `<tr><th style="width:40%">${label}</th><td>${esc(v) || '<span class="muted">—</span>'}</td></tr>`;
  return `
  <div class="page-head"><h1>Profile &amp; sharing</h1></div>
  <div class="card">
    <div class="card-head"><h2>My details</h2><button class="btn ghost sm" data-action="edit-profile">Edit</button></div>
    <table>${row('Name', p.name)}${row('Date of birth', p.dob ? fmtDate(p.dob) : '')}${row('Gender', p.gender)}${row('Blood group', p.bloodGroup)}
    ${row('Allergies', p.allergies)}${row('Ongoing conditions', p.conditions)}${row('Emergency contact', p.emergencyContact)}</table>
  </div>

  <div class="card">
    <h2>Share with family or a doctor</h2>
    <p class="muted">Your data stays on this device. To show it to someone, send them a summary – they can open it on any phone or computer, no app needed.</p>
    <div class="actions">
      <button class="btn" data-action="share-html">⬇ Download shareable summary</button>
      <button class="btn ghost" data-action="print">🖨 Print / save dashboard as PDF</button>
    </div>
    <p class="small muted">The summary is a single file you can send on WhatsApp or email. It is read-only and shows your details, medicines, appointments and lab results.</p>
  </div>

  <div class="card">
    <h2>Backup &amp; move to another device</h2>
    <p class="muted">Clearing your browser data would delete everything, so download a backup now and then. A backup includes your uploaded files.</p>
    <div class="actions">
      <button class="btn ghost" data-action="export">⬇ Download backup</button>
      <button class="btn ghost" data-action="import">⬆ Restore from backup</button>
    </div>
  </div>

  <div class="card">
    <h2>Start over</h2>
    <p class="muted">Deletes everything stored by this app in this browser.</p>
    <button class="btn danger" data-action="clear-all">Delete all my data</button>
  </div>`;
}

function render() {
  const views = { dashboard: viewDashboard, labs: viewLabs, rx: viewRx, appts: viewAppts, doctors: viewDoctors, settings: viewSettings };
  $('#app').innerHTML = (views[currentView] || viewDashboard)();
  $$('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === currentView));
  const trend = $('#trend-select');
  if (trend) trend.onchange = () => { $('#trend-out').innerHTML = trend.value ? trendTable(trend.value) : ''; };
  $$('input.remark').forEach(inp => {
    inp.onchange = async () => {
      const t = findIn(state.labs, inp.dataset.lab)?.tests[+inp.dataset.idx];
      if (!t) return;
      t.remark = inp.value.trim();
      await save(); toast('Remark saved ✔');
    };
    inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); };
  });
  const notes = $('#dash-notes');
  if (notes) {
    // saves by itself shortly after you stop typing
    let timer;
    const saveNotes = async () => {
      clearTimeout(timer);
      if (state.notes === notes.value) return;
      state.notes = notes.value;
      await save();
      const st = $('#notes-status'); if (st) st.textContent = 'Saved ✔';
    };
    notes.oninput = () => { $('#notes-status').textContent = 'Saving…'; clearTimeout(timer); timer = setTimeout(saveNotes, 800); };
    notes.onchange = saveNotes;
  }
}

function go(view) { currentView = view; render(); window.scrollTo(0, 0); }

/* =====================================================================
   10. SHARING, BACKUP, RESTORE
   ===================================================================== */
function buildShareHTML() {
  const p = state.profile;
  const upcoming = state.appointments.filter(a => a.status === 'upcoming' && daysUntil(a.date) >= 0).sort(byDateAsc);
  const meds = activeMedicines();
  const labs = [...state.labs].sort(byDateDesc);
  const labTable = l => `<table><tr><th>Test</th><th>Result</th><th>Normal range</th><th>Status</th></tr>${l.tests.map(t => {
    const f = computeFlag(t);
    return `<tr><td>${esc(t.name)}</td><td><b>${esc(t.value)}</b> ${esc(t.unit)}</td><td>${esc(t.range) || '—'}</td><td class="${f}">${f === 'high' ? '↑ High' : f === 'low' ? '↓ Low' : f === 'normal' ? 'Normal' : ''}</td></tr>`;
  }).join('')}</table>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Health summary – ${esc(p.name || 'Me')}</title>
<style>body{font-family:system-ui,sans-serif;max-width:860px;margin:0 auto;padding:1rem;color:#1f2933;line-height:1.45}
h1{margin-bottom:0}h2{border-bottom:2px solid #0f766e;padding-bottom:.25rem;margin-top:1.8rem;color:#0f766e}
table{width:100%;border-collapse:collapse;margin:.5rem 0 1rem;font-size:.92rem}th,td{text-align:left;padding:.4rem;border-bottom:1px solid #e3e7eb}
th{color:#6b7785;font-size:.8rem}.high{color:#c2410c;font-weight:700}.low{color:#a16207;font-weight:700}.normal{color:#15803d}
.muted{color:#6b7785}.dots{color:#0f766e;letter-spacing:.1em}.box{background:#fdecec;padding:.6rem .8rem;border-radius:8px}</style></head><body>
<h1>Health summary${p.name ? ': ' + esc(p.name) : ''}</h1>
<p class="muted">Shared on ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })} · read-only copy</p>
<table>${[['Date of birth', p.dob ? fmtDate(p.dob) : ''], ['Gender', p.gender], ['Blood group', p.bloodGroup], ['Ongoing conditions', p.conditions], ['Emergency contact', p.emergencyContact]]
    .filter(r => r[1]).map(r => `<tr><th>${r[0]}</th><td>${esc(r[1])}</td></tr>`).join('')}</table>
${p.allergies ? `<p class="box"><b>Allergies:</b> ${esc(p.allergies)}</p>` : ''}
<h2>Doctors</h2><table><tr><th>Name</th><th>Speciality</th><th>Hospital</th><th>Phone</th></tr>
${state.doctors.map(d => `<tr><td>${esc(d.name)}</td><td>${esc(d.specialty)}</td><td>${esc(d.hospital)}</td><td>${esc(d.phone)}</td></tr>`).join('')}</table>
<h2>Upcoming appointments</h2>${upcoming.length ? `<table><tr><th>Date</th><th>Doctor</th><th>Purpose</th><th>Place</th></tr>
${upcoming.map(a => `<tr><td>${fmtDate(a.date)} ${fmtTime(a.time)}</td><td>${esc(doctorName(a.doctorId))}</td><td>${esc(a.purpose)}</td><td>${esc(a.location)}</td></tr>`).join('')}</table>` : '<p class="muted">None booked.</p>'}
<h2>Current medicines</h2>${meds.length ? `<table><tr><th>S.No</th><th>Medicine</th><th>Dosage</th><th>Food</th><th>How long</th></tr>
${meds.map((m, i) => { const parts = parsePattern(m.frequency); return `<tr><td>${i + 1}</td><td>${esc(m.name)}${m.dose ? `<br><span class="muted">${esc(m.dose)}</span>` : ''}</td>
<td>${parts ? `${esc(parts.join('-'))}<br><span class="dots">${parts.map(x => (slotTaken(x) ? '●' : '○')).join(' ')}</span>` : '—'}</td><td>${esc(m.food)}</td><td>${esc(m.duration)}</td></tr>`; }).join('')}</table>` : '<p class="muted">None.</p>'}
<h2>Lab reports</h2>${labs.length ? labs.map(l => `<h3>${esc(l.title)} <span class="muted">– ${fmtDate(l.date)}${l.labName ? ', ' + esc(l.labName) : ''}</span></h3>${labTable(l)}${l.notes ? `<p>📝 ${esc(l.notes)}</p>` : ''}`).join('') : '<p class="muted">None.</p>'}
</body></html>`;
}

const blobToDataURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

async function exportBackup() {
  const files = {};
  for (const k of await Store.keys()) {
    if (String(k).startsWith('file_')) {
      const f = await Store.get(k);
      if (f) files[k] = { name: f.name, type: f.type, data: await blobToDataURL(f.blob) };
    }
  }
  download(`health-tracker-backup-${todayISO()}.json`, JSON.stringify({ app: 'my-health-tracker', version: 1, exported: new Date().toISOString(), state, files }), 'application/json');
  toast('Backup downloaded ✔');
}

async function importBackup() {
  const input = $('#backup-input');
  input.value = '';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data.state || !Array.isArray(data.state.doctors)) throw new Error('This is not a Health Tracker backup file.');
      if (!confirm('Restoring will replace the data currently in this app. Continue?')) return;
      for (const [k, f] of Object.entries(data.files || {})) {
        const blob = await (await fetch(f.data)).blob();
        await Store.set(k, { name: f.name, type: f.type, blob });
      }
      state = normalizeState({ ...defaultState(), ...data.state });
      await save(); render(); toast('Backup restored ✔');
    } catch (e) { alert('Could not restore: ' + e.message); }
  };
  input.click();
}

/* =====================================================================
   11. BUTTON CLICKS
   ===================================================================== */
const findIn = (list, id) => list.find(x => x.id === id);

const actions = {
  'upload-lab': () => startUpload('lab'),
  'upload-rx': () => startUpload('rx'),
  'add-lab': () => openLabForm(),
  'add-rx': () => openRxForm(),
  'add-appt': el => openApptForm(el.dataset.doc ? { doctorId: el.dataset.doc } : undefined),
  'add-doc': () => openDoctorForm(),
  'edit-lab': el => openLabForm(structuredClone(findIn(state.labs, el.dataset.id))),
  'edit-rx': el => openRxForm(structuredClone(findIn(state.prescriptions, el.dataset.id))),
  'edit-appt': el => openApptForm(structuredClone(findIn(state.appointments, el.dataset.id))),
  'edit-doc': el => openDoctorForm(structuredClone(findIn(state.doctors, el.dataset.id))),
  'edit-profile': () => openProfileForm(),

  'del-lab': async el => {
    const l = findIn(state.labs, el.dataset.id);
    if (!confirm(`Delete the lab report "${l.title}" from ${fmtDate(l.date)}?`)) return;
    if (l.fileId) await Store.del(l.fileId);
    state.labs = state.labs.filter(x => x !== l);
    await save(); render(); toast('Deleted');
  },
  'del-rx': async el => {
    const p = findIn(state.prescriptions, el.dataset.id);
    if (!confirm(`Delete this prescription from ${fmtDate(p.date)}?`)) return;
    if (p.fileId) await Store.del(p.fileId);
    state.prescriptions = state.prescriptions.filter(x => x !== p);
    await save(); render(); toast('Deleted');
  },
  'del-appt': async el => {
    if (!confirm('Delete this appointment?')) return;
    state.appointments = state.appointments.filter(x => x.id !== el.dataset.id);
    await save(); render(); toast('Deleted');
  },
  'del-doc': async el => {
    const d = findIn(state.doctors, el.dataset.id);
    const used = [...state.labs, ...state.prescriptions, ...state.appointments].some(x => x.doctorId === d.id);
    if (!confirm(`Remove ${d.name}?${used ? '\n\nTheir old reports, prescriptions and appointments will be kept.' : ''}`)) return;
    state.doctors = state.doctors.filter(x => x !== d);
    await save(); render(); toast('Doctor removed');
  },
  'toggle-rx': async el => {
    const p = findIn(state.prescriptions, el.dataset.id);
    p.active = !p.active;
    await save(); render();
  },
  'done-appt': async el => {
    const a = findIn(state.appointments, el.dataset.id);
    a.status = 'done';
    if (a.monthly) {
      const nextDate = addMonths(a.date, 1);
      const exists = state.appointments.some(x => x.doctorId === a.doctorId && x.status === 'upcoming' && x.date === nextDate);
      if (!exists) state.appointments.push({ ...a, id: uid(), date: nextDate, status: 'upcoming', notes: '' });
      await save(); render();
      toast(`Next monthly visit added for ${fmtDate(nextDate)}`);
    } else {
      await save(); render();
      if (confirm('Marked as done. Do you want to book a follow-up appointment?')) {
        openApptForm({ doctorId: a.doctorId, date: addMonths(a.date, 1), purpose: 'Follow-up', location: a.location, monthly: false });
      }
    }
  },
  'view-file': async el => {
    const f = await Store.get(el.dataset.id);
    if (!f) return alert('The file could not be found.');
    const url = URL.createObjectURL(f.blob);
    if (!window.open(url, '_blank')) download(f.name, f.blob);
  },
  'share-html': () => { download(`health-summary-${todayISO()}.html`, buildShareHTML(), 'text/html'); toast('Summary downloaded – send it to anyone ✔'); },
  'print': () => { go('dashboard'); setTimeout(() => window.print(), 300); },
  'export': () => exportBackup(),
  'import': () => importBackup(),
  'clear-all': async () => {
    if (!confirm('This permanently deletes ALL your data in this app. Have you downloaded a backup?')) return;
    if (prompt('Type DELETE to confirm') !== 'DELETE') return;
    for (const k of await Store.keys()) await Store.del(k);
    state = defaultState();
    await save(); go('dashboard'); toast('All data deleted');
  },
};

function bindEvents() {
  document.addEventListener('click', e => {
    const nav = e.target.closest('#nav button, [data-goto]');
    if (nav) { go(nav.dataset.view || nav.dataset.goto); return; }

    const add = e.target.closest('[data-add-row]');
    if (add) {
      const type = add.dataset.addRow;
      $('#rows-' + type).insertAdjacentHTML('beforeend', type === 'test' ? testRow() : medRow());
      $('#rows-' + type).lastElementChild.querySelector('input').focus();
      return;
    }
    const dot = e.target.closest('[data-dot]');
    if (dot) {
      const wrap = dot.closest('.dosage-edit'), inp = $('.m-freq', wrap);
      const parts = parsePattern(inp.value) || ['0', '0', '0'];
      parts[+dot.dataset.dot] = slotTaken(parts[+dot.dataset.dot]) ? '0' : '1';
      inp.value = parts.join('-');
      refreshDots(wrap);
      return;
    }
    const move = e.target.closest('[data-move]');
    if (move) {
      // change the order of medicines; serial numbers follow automatically
      const row = move.closest('.med-row');
      if (move.dataset.move === 'up' && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
      if (move.dataset.move === 'down' && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row);
      move.focus();
      return;
    }
    const rm = e.target.closest('[data-remove-row]');
    if (rm) { rm.closest('.row, .med-row').remove(); return; }

    const btn = e.target.closest('[data-action]');
    if (btn && actions[btn.dataset.action]) {
      e.preventDefault();
      Promise.resolve(actions[btn.dataset.action](btn)).catch(err => { console.error(err); alert('Something went wrong: ' + err.message); });
    }
  });
  document.addEventListener('input', e => { if (e.target.matches('.m-freq')) refreshDots(e.target.closest('.dosage-edit')); });
  $('#modal-close').onclick = closeModal;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal(); });
}

/* =====================================================================
   12. START THE APP
   ===================================================================== */
// Upgrades data saved by older versions of the app
function normalizeState(s) {
  s.prescriptions.forEach(p => { p.medicines = (p.medicines || []).map(normalizeMed); });
  if (typeof s.notes !== 'string') s.notes = '';
  return s;
}

async function init() {
  await Store.open();
  state = await Store.get('state');
  if (!state) { state = defaultState(); await save(); }
  state = normalizeState({ ...defaultState(), ...state, profile: { ...defaultState().profile, ...state.profile } });
  bindEvents();
  render();
}

init().catch(err => {
  console.error(err);
  $('#app').innerHTML = `<div class="notice error">The app could not start: ${esc(err.message)}. Try opening it in Chrome or Edge.</div>`;
});