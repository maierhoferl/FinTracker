import * as C from './calc.js';
import { newKey, seal, open as unseal, sealFile, openFile, pack, unpack } from './crypto.js';
import { TYPES, DEFAULTS, CLASSES, PRESETS, PHASES, TASKS, INFO, CCY, ACCESS, LOGIN, LOGIN_KINDS } from './schema.js';
import { chart } from './charts.js';

const $ = s => document.querySelector(s);
const app = $('#app'), dlg = $('#dlg');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => crypto.randomUUID();
const today = C.today;

let db, key, rev = 'none', blocked = false, dirty = 0, busy = false, lastActive = Date.now();
const view = { range: '1J', scope: 'all', dim: 'klasse' };

/* ---------- Formatierung ---------- */
const nf = (v, d = 0) => v.toLocaleString('de-CH', { minimumFractionDigits: d, maximumFractionDigits: d });
const money = (v, c = db.settings.base, d = 0) => Number.isFinite(v) ? `${nf(Math.abs(v) < 0.5 && !d ? 0 : v, d)} ${esc(c)}` : 'Kurs fehlt';
const signed = v => Number.isFinite(v) ? `<span class="${v > 0.5 ? 'good' : v < -0.5 ? 'bad' : 'muted'}">${v > 0.5 ? '+' : ''}${nf(Math.abs(v) < 0.5 ? 0 : v)}</span>` : 'Kurs fehlt';
const day = d => d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('de-CH', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const personName = id => id === 'all' ? 'Gemeinsam' : C.personOf(db, id)?.name || 'Nicht zugeordnet';
const item = id => db.items.find(i => i.id === id);
const live = () => db.items.filter(i => C.isOpen(i));
// Laufende Zahlungen haben keinen Vermögenswert und gehören auf die Seite „Ein- und Ausgaben“.
const isFlow = type => type === 'einkommen' || type === 'ausgabe';
const homeOf = it => isFlow(it.type) ? 'einkommen' : 'vermoegen';
const closedList = (l, title) => l.length ? `<details class="panel"><summary>${title} (${l.length})</summary>${l.map(i => `<p><a href="#item/${i.id}">${esc(i.name)}</a>, seit ${day(i.closed)}</p>`).join('')}</details>` : '';
const counted = () => db.items.filter(i => C.counts(db, i));

/* ---------- Server ---------- */
async function api(path, options = {}) {
  let r;
  try { r = await fetch('/api/' + path, { ...options, headers: { 'X-FinTracker': '1', ...options.headers } }); }
  catch { throw new Error('Der lokale Server antwortet nicht. Bitte start.command erneut öffnen.'); }
  const body = r.ok && options.raw ? await r.arrayBuffer() : await r.json();
  if (!r.ok) throw Object.assign(new Error(body.error), { status: r.status });
  return { body, rev: r.headers.get('X-Rev') };
}
async function put(text) {
  const { body } = await api('vault', { method: 'PUT', body: text, headers: { 'If-Match': rev } });
  rev = body.rev;
}
// Speichert nacheinander; bei Fehlern bleibt eine deutliche Warnung stehen.
let queue = Promise.resolve();
function save() {
  dirty++;
  return queue = queue.then(async () => {
    if (blocked) return;
    const n = dirty;
    try { await put(await seal(key, db)); dirty -= n; $('#savefail')?.remove(); }
    catch (e) {
      if (e.status === 409) blocked = true;
      $('#savefail')?.remove();
      $('main')?.insertAdjacentHTML('afterbegin', saveFail(e));
    }
  });
}
const saveFail = e => `<div class="warn" id="savefail" role="alert"><strong>Nicht gespeichert.</strong> ${esc(e.message)} ${blocked ? '<button data-act="reload">Neu laden, letzte Änderung verwerfen</button>' : '<button data-act="retry">Nochmals speichern</button>'}</div>`;
let toastTimer;
function toast(t) { $('#toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').textContent = '', 6000); }

/* ---------- Kurse aktualisieren ---------- */
function storeFx(date, rates) { db.fx[date] = Object.fromEntries(CCY.filter(c => rates[c]).map(c => [c, rates[c]])); }
async function applyQuote(it) {
  const { body: q } = await api('quote?s=' + encodeURIComponent(it.symbol));
  if (it.ccy !== q.currency) throw new Error(`Kurs kommt in ${q.currency}, erfasst ist ${it.ccy}. Bitte Währung in der Anlage anpassen.`);
  it.price = q.price; it.priceTime = q.time;
}
async function refresh(quiet) {
  if (busy) return;
  busy = true; render();
  const errors = [], jobs = [], items = live();
  const job = (label, fn) => jobs.push(async () => { try { await fn(); } catch (e) { errors.push(`${label}: ${e.message}`); } });
  job('Wechselkurse', async () => storeFx(today(), (await api('fx')).body.rates));
  for (const m of new Set(items.filter(i => i.type === 'wertgegenstand' && i.valuation === 'metall').map(i => i.metal)))
    job('Metallkurs ' + m, async () => { db.metals[m] = (await api('metal?m=' + m)).body; });
  for (const k of new Set(items.filter(i => i.type === 'immobilie').map(C.hpiKey).filter(Boolean)))
    job('Immobilienindex ' + k, async () => { db.hpi[k] = (await api('hpi?r=' + k)).body; });
  for (const it of items.filter(i => i.type === 'wertpapier' && i.symbol)) job(it.name, () => applyQuote(it));
  await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length) await jobs.shift()(); }));
  if (!db) return; // inzwischen gesperrt
  live().forEach(i => C.record(db, i));
  db.settings.lastRefresh = new Date().toISOString(); db.errors = errors;
  busy = false; save(); render();
  if (!quiet || errors.length) toast(errors.length ? `${errors.length} Kurse nicht aktualisiert. Letzte Werte bleiben erhalten.` : 'Alle Kurse aktualisiert.');
}

/* ---------- Formulare ---------- */
function fieldHTML(f, o) {
  if (f.sec) return `<h3 class="wide">${esc(f.sec)}</h3>`;
  const v = o[f.k] ?? '', a = `name="${f.k}" ${f.req ? 'required' : ''}`;
  const options = list => list.map(([k, l]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('');
  let i;
  switch (f.t) {
    case 'num': i = `<input type="number" step="any" inputmode="decimal" ${a} value="${esc(v)}">`; break;
    case 'date': i = `<input type="date" max="2200-12-31" ${a} value="${esc(v)}">`; break;
    case 'pw': i = `<input type="password" ${a} autocomplete="${f.auto || 'new-password'}">`; break;
    case 'secret': { // Maskierung per CSS statt type=password, damit der Browser nichts in seinem eigenen Passwortspeicher ablegt
      const s = `${a} class="masked" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"`;
      i = f.area ? `<textarea ${s}>${esc(v)}</textarea>` : `<input type="text" ${s} value="${esc(v)}">`; break;
    }
    case 'area': i = `<textarea ${a}>${esc(v)}</textarea>`; break;
    case 'sel': i = `<select ${a}>${options(f.o)}</select>`; break;
    case 'person': i = `<select ${a}>${options([...db.persons.map(p => [p.id, p.name]), ['all', 'Gemeinsam']])}</select>`; break;
    case 'ref': i = `<select ${a}>${options([['', 'Keine Zuordnung'], ...db.items.filter(x => x.type === (f.k === 'depot' ? 'depot' : 'immobilie')).map(x => [x.id, x.name])])}</select>`; break;
    case 'iban': i = `<input type="text" ${a} data-iban autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(C.iban(v).text)}"><small class="bad" role="alert"></small>`; break;
    default: i = `<input type="text" ${a} value="${esc(v)}">`;
  }
  return `<div class="${f.t === 'area' || f.area || f.search ? 'wide' : ''}"><label class="f"><span>${esc(f.l)}</span>${i}${f.h ? `<small>${esc(f.h)}</small>` : ''}</label>${f.t === 'secret' ? `<button type="button" class="link" data-act="unmask" data-k="${f.k}">Anzeigen</button>` : ''}${f.search ? '<button type="button" data-act="search" style="margin-top:.5rem">Wertpapier suchen</button><div class="hits" id="hits"></div>' : ''}</div>`;
}
let form; // { title, fields, draft, onSave, touched }
function openForm(title, fields, obj, onSave, { saveLabel = 'Speichern', intro = '' } = {}) {
  form = { title, fields, draft: { ...obj }, onSave, saveLabel, intro, touched: false };
  // Auswahlfelder ohne Wert zeigen die erste Option, also auch so speichern.
  for (const f of fields) {
    if (f.t === 'sel' && form.draft[f.k] == null) form.draft[f.k] = f.o[0][0];
    if (f.t === 'person' && form.draft[f.k] == null) form.draft[f.k] = db.settings.mainPerson;
  }
  drawForm(); if (!dlg.open) dlg.showModal();
  dlg.querySelector('input,select,textarea')?.focus();
}
function drawForm() {
  dlg.innerHTML = `<form novalidate><h2>${esc(form.title)}</h2>${form.intro}<div class="fields">${form.fields.filter(f => !f.w || f.w(form.draft)).map(f => fieldHTML(f, form.draft)).join('')}</div>
    <p class="err" role="alert"></p><div class="actions"><button type="button" data-act="cancel">Abbrechen</button><button class="primary">${esc(form.saveLabel)}</button></div></form>`;
}
function readForm() {
  for (const f of form.fields) {
    const el = f.k && dlg.querySelector(`[name="${f.k}"]`); if (!el) continue;
    form.draft[f.k] = f.t === 'num' ? (el.value === '' ? null : Number(el.value)) : f.t === 'pw' || f.t === 'secret' ? el.value : el.value.trim();
  }
  return form.draft;
}
const closeForm = () => { dlg.close(); dlg.replaceChildren(); form = null; };
const cancelForm = () => { if (!form?.touched || confirm('Eingaben verwerfen?')) closeForm(); };
dlg.addEventListener('cancel', e => { e.preventDefault(); cancelForm(); });
dlg.addEventListener('input', () => { if (form) form.touched = true; });
function checkIban(el) {
  const { text, error } = C.iban(el.value);
  el.value = text; el.setCustomValidity(error); el.setAttribute('aria-invalid', !!error);
  el.nextElementSibling.textContent = error;
}
dlg.addEventListener('change', e => {
  if (e.target.matches('[data-iban]')) return checkIban(e.target);
  if (e.target.tagName !== 'SELECT' || !form) return;
  const n = e.target.name, d = readForm();
  if (n === 'preset' && PRESETS[d.preset]) { const [name, metal, fine] = PRESETS[d.preset]; Object.assign(d, { name, metal, fine, valuation: 'metall', kind: d.preset.startsWith('bar') ? 'barren' : 'muenze' }); }
  if (n === 'model') { d.ccy = ['at', 'bvk'].includes(d.model) ? 'EUR' : 'CHF'; if (d.model === 'ahv') d.payments = 13; }
  if (n === 'region') d.ccy = d.region === 'AT' ? 'EUR' : d.region === 'none' ? d.ccy : 'CHF';
  if (n === 'login') Object.assign(d, C.loginDraft(db.logins.find(l => l.id === d.login)));
  drawForm(); dlg.querySelector(`[name="${n}"]`)?.focus();
});
dlg.addEventListener('submit', async e => {
  e.preventDefault();
  const err = t => { dlg.querySelector('.err').textContent = t; };
  dlg.querySelectorAll('[data-iban]').forEach(checkIban);
  const bad = [...dlg.querySelectorAll('input')].find(i => !i.checkValidity());
  if (bad) { bad.focus(); return err(bad.validity.customError ? '' : bad.validity.valueMissing ? 'Bitte dieses Feld ausfüllen.' : 'Bitte einen gültigen Wert eingeben.'); }
  const btn = dlg.querySelector('.primary'), mine = form; btn.disabled = true;
  try { const msg = await mine.onSave(readForm()); if (msg) err(msg); else if (form === mine) closeForm(); }
  catch (x) { err(x.message); }
  btn.disabled = false;
});

/* ---------- Dokumente ---------- */
const MAX_FILE = 49e6; // knapp unter der Grenze des Servers
// Nur diese Typen öffnet die App selbst. HTML oder SVG könnten Skripte enthalten und werden nur heruntergeladen.
const VIEWABLE = ['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const docsOf = id => db.docs.filter(d => d.item === id);
const fileSize = n => n < 1e6 ? `${nf(Math.max(1, n / 1e3))} KB` : `${nf(n / 1e6, 1)} MB`;
const loadDoc = async d => {
  const { body } = await api('file?id=' + d.id, { raw: true });
  try { return await openFile(d.key, body); } catch { throw new Error(`„${d.name}“ ist beschädigt und lässt sich nicht öffnen.`); }
};
function docTable(docs, withItem) {
  return `<div class="scroll"><table><tbody>${docs.map(d => { const i = withItem && item(d.item); return `<tr><td>${VIEWABLE.includes(d.type) ? `<button class="link flush" data-act="viewdoc" data-id="${d.id}">${esc(d.name)}</button>` : esc(d.name)}<small>${esc([d.ext.slice(1).toUpperCase(), fileSize(d.size), day(d.d)].filter(Boolean).join(', '))}</small></td>
    ${withItem ? `<td>${i ? `<a href="#item/${i.id}">${esc(i.name)}</a>` : ''}</td>` : ''}<td class="n"><button class="link" data-act="savedoc" data-id="${d.id}">Herunterladen</button><button class="link" data-act="editdoc" data-id="${d.id}">Ändern</button><button class="link" data-act="deldoc" data-id="${d.id}">Löschen</button></td></tr>`; }).join('')}</tbody></table></div>`;
}
// Erst den Tresor speichern, dann Dateien entfernen: sonst zeigt ein nicht gespeicherter Tresor auf fehlende Dateien.
// ponytail: scheitert das Speichern, bleibt die verschlüsselte Datei ungenutzt liegen. Aufräumen nachrüsten, falls das Platz kostet.
async function dropDocs(docs) {
  db.docs = db.docs.filter(d => !docs.includes(d));
  await save(); if (dirty) return;
  for (const d of docs) await api('file?id=' + d.id, { method: 'DELETE' });
}

/* ---------- Anlagen bearbeiten ---------- */
function log(it, text) { db.log.push({ d: new Date().toISOString(), id: it.id, name: it.name, text }); db.log = db.log.slice(-3000); }
function display(f, v) {
  if (v == null || v === '') return '';
  if (f.t === 'num') return v.toLocaleString('de-CH', { maximumFractionDigits: 6 });
  if (f.t === 'date') return day(v);
  if (f.t === 'sel') return f.o.find(o => o[0] === v)?.[1] ?? v;
  if (f.t === 'person') return personName(v);
  if (f.t === 'ref') return item(v)?.name ?? '';
  if (f.t === 'iban') return C.iban(v).text;
  return String(v);
}
const AUTO_DATE = { immobilie: 'value', schuld: 'balance', wertgegenstand: 'value' };
const LOGIN_KIND_OF = { konto: 'bank', depot: 'bank', wertpapier: 'bank', schuld: 'bank', pension: 'vorsorge', versicherung: 'vorsorge', immobilie: 'haushalt', ausgabe: 'haushalt' };
const loginFields = () => {
  const own = d => !item(d.depot), part = k => { const f = LOGIN.find(f => f.k === k); return { ...f, k: 'l_' + k, w: d => own(d) && (!f.w || f.w({ via: d.l_via, secret: d.l_secret, codes: d.l_codes })) }; };
  return [{ sec: 'Login', w: own }, { k: 'login', l: 'Zugang', t: 'sel', w: own, o: [['', 'Neuer Zugang'], ...db.logins.map(l => [l.id, [l.name, l.user].filter(Boolean).join(', ')])], h: 'Erscheint auch unter „Passwörter“. Ein Zugang kann zu mehreren Einträgen gehören, Änderungen gelten dann überall.' }, ...C.LOGIN_PART.map(part)];
};
function editItem(type, it) {
  const T = TYPES[type], fields = T.f, at = fields.findIndex(f => f.sec === 'Für die Familie');
  openForm(it ? `${it.name} bearbeiten` : `${T.one} hinzufügen`, [...fields.slice(0, at), ...loginFields(), ...fields.slice(at)], { ...(it || { ...DEFAULTS[type], asof: today() }), ...C.loginDraft(db.logins.find(l => l.id === it?.login)) }, async d => {
    if (d.share != null && (d.share < 0 || d.share > 100)) return 'Eigentumsanteil muss zwischen 0 und 100 liegen.';
    if (item(d.depot)) Object.assign(d, C.loginDraft()); // gilt der Zugang des Depots
    C.takeLogin(db, d, { id: uid(), name: d.inst || d.name, kind: LOGIN_KIND_OF[type] || 'andere', owner: d.owner });
    const vk = AUTO_DATE[type]; // Neuer Wert ohne neues Datum gilt ab heute
    if (it && vk && d[vk] !== it[vk] && d.asof === it.asof) d.asof = today();
    if (it) {
      const diff = fields.filter(f => f.k && (d[f.k] ?? '') !== (it[f.k] ?? '') && !(f.t === 'iban' && display(f, d[f.k]) === display(f, it[f.k]))).map(f => `${f.l}: ${display(f, it[f.k]) || 'leer'} → ${display(f, d[f.k]) || 'leer'}`);
      if (d.price !== it.price || d.symbol !== it.symbol) d.priceTime = d.price !== it.price ? new Date().toISOString() : null;
      for (const f of fields) if (f.k) it[f.k] = d[f.k];
      it.login = d.login;
      it.priceTime = d.priceTime; it.touched = today();
      if (diff.length) log(it, diff.join('\n'));
    } else {
      it = { ...d, id: uid(), type, comments: [], history: [], created: today(), touched: today() };
      db.items.push(it); log(it, 'Neu erfasst');
    }
    await fetchFor(it);
    C.record(db, it); save();
    if (location.hash === '#item/' + it.id) render(); else location.hash = '#item/' + it.id;
  });
}
// Holt nur, was für diese eine Anlage fehlt.
async function fetchFor(it) {
  try {
    if (!db.fx[today()]) storeFx(today(), (await api('fx')).body.rates);
    if (it.type === 'wertpapier' && it.symbol && (it.price == null || !it.priceTime)) await applyQuote(it);
    if (it.type === 'wertgegenstand' && it.valuation === 'metall' && !db.metals[it.metal]) db.metals[it.metal] = (await api('metal?m=' + it.metal)).body;
    const k = it.type === 'immobilie' && C.hpiKey(it);
    if (k && !db.hpi[k]) db.hpi[k] = (await api('hpi?r=' + k)).body;
  } catch (e) { toast(`Gespeichert, aber ohne aktuellen Kurs. ${e.message}`); }
}
function quickUpdate() {
  const key = i => i.type === 'pension' ? (C.pensionKind(i) === 'capital' ? 'capital' : null) : ['konto', 'depot', 'schuld'].includes(i.type) ? 'balance' : null;
  const list = live().filter(key);
  if (!list.length) return toast('Noch keine Konten, Kredite oder Vorsorgekapital erfasst.');
  const cur = i => i.type === 'schuld' ? Math.round(C.debtBalance(i) * 100) / 100 : i[key(i)];
  openForm('Kontostände eintragen', list.map(i => ({ k: i.id, l: `${i.name} (${i.ccy})`, t: 'num', h: `Zuletzt ${day(i.touched)}` })), Object.fromEntries(list.map(i => [i.id, cur(i)])), d => {
    for (const i of list) {
      if (d[i.id] == null) continue;
      if (d[i.id] !== cur(i)) { log(i, `Stand: ${nf(cur(i) || 0, 2)} → ${nf(d[i.id], 2)}`); i[key(i)] = d[i.id]; if (i.type === 'schuld') i.asof = today(); }
      i.touched = today(); C.record(db, i);
    }
    save(); render(); toast('Stände gespeichert.');
  }, { intro: '<p class="muted">Unveränderte Werte gelten als bestätigt.</p>' });
}

/* ---------- Seiten ---------- */
const optionTaxNote = () => db.settings.optionTax == null ? 'vor Steuern, Steuersatz in den Einstellungen fehlt' : `nach ${nf(db.settings.optionTax, 1)} % Steuern`;
const sourceNote = it => {
  if (it.type === 'wertpapier' && it.kind === 'option') return C.option(db, it).locked ? `Gesperrt bis ${day(it.vest)}, zählt nicht zum Vermögen` : `${priceNote(it)}, ${optionTaxNote()}`;
  return priceNote(it);
};
const priceNote = it => {
  if (it.type === 'wertpapier' && it.symbol) return it.priceTime ? `Kurs vom ${day(it.priceTime)}` : 'Kurs noch nicht abgerufen';
  if (it.type === 'wertgegenstand' && it.valuation === 'metall') return db.metals[it.metal] ? `Metallkurs vom ${day(db.metals[it.metal].time)}` : 'Metallkurs fehlt';
  if (C.hpiKey(it) && it.type === 'immobilie') { const s = db.hpi[C.hpiKey(it)]; return s ? `Schätzung, Index bis ${Object.keys(s).sort().at(-1)}` : 'Index fehlt'; }
  if (it.type === 'pension' && C.pensionKind(it) === 'annuity') return 'Barwert, berechnet';
  return `Stand ${day(it.touched)}`;
};
const isManual = it => ['konto', 'depot'].includes(it.type) || (it.type === 'pension' && C.pensionKind(it) === 'capital') || (it.type === 'wertpapier' && !it.symbol);
const stale = () => live().filter(i => isManual(i) && i.touched < C.addDays(today(), i.type === 'pension' ? -400 : -90));
function dueDates(days = 365) {
  const out = [], to = C.addDays(today(), days), from = C.addDays(today(), -60);
  for (const it of live()) for (const f of TYPES[it.type].f) if (f.due && (!f.w || f.w(it)) && it[f.k] >= from && it[f.k] <= to) out.push({ d: it[f.k], it, what: f.due });
  return out.sort((a, b) => a.d < b.d ? -1 : 1);
}
const dueList = l => l.length ? `<table><tbody>${l.map(x => `<tr><td>${day(x.d)}${x.d < today() ? '<small class="bad">überfällig</small>' : ''}</td><td><a href="#item/${x.it.id}">${esc(x.it.name)}</a><small>${esc(x.what)}</small></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Keine Fristen in den nächsten 12 Monaten.</p>';
const missingNote = names => names.length ? `<div class="warn">Ohne aktuellen Wert, Summe unvollständig: ${names.map(esc).join(', ')}. Kurse aktualisieren, Kurs von Hand eintragen oder bei Renten das Geburtsdatum des Inhabers ergänzen.</div>` : '';
const refreshBtn = () => `<button data-act="refresh" ${busy ? 'disabled' : ''}>${busy ? 'Aktualisiere …' : 'Kurse aktualisieren'}</button>`;
const pensionNote = () => `${db.settings.countCapital ? 'Mit' : 'Ohne'} Vorsorgekapital, ${db.settings.countAnnuity ? 'mit' : 'ohne'} Barwert künftiger Renten.`;

const PAGES = {
  uebersicht() {
    if (!db.items.length) return `<div class="head"><h1>Übersicht</h1></div><section class="panel"><h2>Erste Anlage erfassen</h2><p>Mit dem wichtigsten Konto beginnen. Danach Wertpapiere, Immobilien und Pensionen ergänzen.</p>${picker()}</section>`;
    const items = counted(), { sum, missing } = C.total(db, items), prev = C.addDays(today(), -30);
    const first = items.flatMap(i => i.history.map(h => h.d)).sort()[0];
    // Nur Kurs- und Währungseffekte: neu erfasste Anlagen sind kein Gewinn.
    const diff = first <= prev ? items.reduce((s, i) => { const c = C.change(db, i, prev, today()); return s + c.perf + c.fx; }, 0) : null;
    const absent = [...new Set([...missing, ...items.filter(i => C.isOpen(i) && !Number.isFinite(C.value(db, i).v)).map(i => i.name)])];
    const cls = Object.entries(CLASSES).map(([k, l]) => ({ k, l, v: C.total(db, items.filter(i => C.CLASS_OF[i.type] === k)).sum })).filter(c => c.v);
    const gross = cls.filter(c => c.v > 0).reduce((s, c) => s + c.v, 0), cf = C.cashflow(db), old = stale();
    return `<div class="head row spread"><h1>Übersicht</h1><div class="row"><button data-act="quick">Kontostände eintragen</button>${refreshBtn()}</div></div>
    ${missingNote(absent)}${db.errors?.length ? `<details class="warn"><summary>${db.errors.length} Kurse konnten nicht aktualisiert werden</summary>${db.errors.map(e => `<p>${esc(e)}</p>`).join('')}</details>` : ''}
    <section class="panel"><h2>Nettovermögen</h2><div class="net">${nf(sum)} <small>${db.settings.base}</small></div>
      <p class="muted">${diff == null ? '' : `${signed(diff)} ${db.settings.base} durch Kurse und Währungen in 30 Tagen. `}${pensionNote()}</p>
      <div class="bar" aria-hidden="true">${cls.filter(c => c.v > 0).map(c => `<i style="flex:${c.v / gross};background:var(--c-${c.k})"></i>`).join('')}</div>
      <table><tbody>${cls.map(c => `<tr><td><span class="sw" style="background:var(--c-${c.k})"></span>${c.l}</td><td class="n">${c.v > 0 ? nf(c.v / gross * 100, 1) + ' %' : ''}</td><td class="n">${money(c.v)}</td></tr>`).join('')}</tbody></table></section>
    <div class="cols"><section class="panel"><h2>Laufend pro Jahr</h2><table><tbody><tr><td>Einnahmen</td><td class="n">${money(cf.income)}</td></tr><tr><td>Ausgaben und Tilgung</td><td class="n">${money(cf.costs)}</td></tr></tbody><tfoot><tr><td>Bleibt</td><td class="n">${money(cf.income + cf.costs)}</td></tr></tfoot></table></section>
    <section class="panel"><h2>Fristen</h2>${dueList(dueDates())}</section>
    ${old.length ? `<section class="panel"><h2>Stand prüfen</h2><p class="muted">Lange nicht bestätigt:</p>${old.map(i => `<p><a href="#item/${i.id}">${esc(i.name)}</a>, ${day(i.touched)}</p>`).join('')}</section>` : ''}</div>`;
  },

  vermoegen() {
    const row = (it, child) => {
      const x = C.value(db, it), b = C.conv(db, x.v, x.c), nc = it.comments.length;
      return `<tr class="${child ? 'child' : ''}"><td><a href="#item/${it.id}">${esc(it.name)}</a>${loginLink(it)}<small>${[it.inst, personName(it.owner), nc && `${nc} ${nc > 1 ? 'Kommentare' : 'Kommentar'}`].filter(Boolean).map(esc).join(', ')}</small></td><td><small>${esc(sourceNote(it))}${!C.counts(db, it) ? '<br>nicht im Nettovermögen' : ''}</small></td>
      <td class="n">${x.c !== db.settings.base ? money(x.v, x.c) : ''}</td><td class="n">${it.type === 'versicherung' && !x.v ? (it.deathSum ? `${money(it.deathSum, it.ccy)}<small>im Todesfall</small>` : '') : money(b)}</td></tr>`;
    };
    const table = rows => `<div class="scroll"><table><thead><tr><th>Bezeichnung</th><th>Stand</th><th class="n">Eigene Währung</th><th class="n">In ${db.settings.base}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    const by = t => live().filter(i => i.type === t);
    const closed = db.items.filter(i => !C.isOpen(i) && !isFlow(i.type));
    return `<div class="head row spread"><h1>Vermögen und Verträge</h1><div class="row"><button data-act="quick">Kontostände eintragen</button>${refreshBtn()}<button class="primary" data-act="add">Hinzufügen</button></div></div>
    ${Object.entries(TYPES).filter(([t]) => t !== 'wertpapier' && !isFlow(t)).map(([t, T]) => {
      let list = by(t), rows;
      if (t === 'depot') {
        const w = by('wertpapier'), orphan = w.filter(x => !list.some(d => d.id === x.depot));
        rows = list.map(d => { const kids = w.filter(x => x.depot === d.id), s = C.total(db, [d, ...kids]);
          return row(d) + kids.map(k => row(k, true)).join('') + (kids.length ? `<tr class="child"><td colspan="3"><strong>Summe ${esc(d.name)}</strong></td><td class="n"><strong>${money(s.missing.length ? NaN : s.sum)}</strong></td></tr>` : ''); }).join('') + orphan.map(k => row(k)).join('');
        list = [...list, ...w];
      } else rows = list.map(i => row(i)).join('');
      return list.length ? `<section class="panel"><div class="row spread"><h2>${T.many}</h2><button class="link" data-act="new" data-type="${t === 'depot' ? 'wertpapier' : t}">${t === 'depot' ? 'Wertpapier' : T.one} hinzufügen</button></div>${table(rows)}</section>` : '';
    }).join('') || `<section class="panel"><h2>Noch nichts erfasst</h2>${picker(t => !isFlow(t))}</section>`}
    ${closedList(closed, 'Verkauft oder geschlossen')}`;
  },

  item(id) {
    const it = item(id); if (!it) return '<h1>Nicht gefunden</h1><p><a href="#vermoegen">Zur Vermögensliste</a></p>';
    const T = TYPES[it.type], x = C.value(db, it), facts = [], flow = isFlow(it.type), login = loginOf(it), holder = item(it.depot) || it;
    const fact = (l, v) => facts.push(`<dt>${esc(l)}</dt><dd>${v}</dd>`);
    if (it.type === 'wertpapier' && it.cost && it.kind !== 'anleihe' && it.kind !== 'option' && it.price != null) { const g = (it.price - it.cost) * (it.qty || 0); fact('Kursgewinn seit Kauf', `${signed(g)} ${esc(it.ccy)} (${nf((it.price / it.cost - 1) * 100, 1)} %)`); }
    if (it.type === 'wertpapier' && it.kind === 'option') {
      const o = C.option(db, it);
      fact(o.locked ? 'Gewinn bei heutigem Kurs, gesperrt' : 'Gewinn bei Ausübung heute', money(o.gross, it.ccy));
      if (db.settings.optionTax == null) fact('Steuern', 'Steuersatz fehlt (Einstellungen, Berechnung)');
      else { fact(`Steuern (${nf(db.settings.optionTax, 1)} %)`, money(-o.tax, it.ccy)); fact('Gewinn nach Steuern', money(o.net, it.ccy)); }
    }
    if (it.type === 'immobilie') {
      const f = C.hpiFactor(db.hpi[C.hpiKey(it)], it.asof), debt = C.total(db, db.items.filter(d => d.type === 'schuld' && d.property === it.id)).sum;
      if (f !== 1) fact('Marktentwicklung seit Bewertung', `${nf((f - 1) * 100, 1)} %`);
      if (debt) { const b = C.conv(db, x.v, x.c); fact('Hypotheken', money(debt)); fact('Eigenkapital', money(b + debt)); fact('Belehnung', `${nf(-debt / b * 100, 1)} %`); }
    }
    if (it.type === 'schuld' && it.amort) fact('Restschuld heute', money(C.debtBalance(it), it.ccy));
    if (it.type === 'pension') {
      const p = C.pension(db, it);
      fact('Pensionsbeginn', p.start ? `${day(p.start)}${p.years ? `, in ${nf(p.years, 1)} Jahren` : ''}` : 'Geburtsdatum des Inhabers fehlt (Einstellungen)');
      if (p.projected) fact('Kapital bei Pensionsbeginn', money(p.projected, it.ccy));
      if (p.annual) { fact('Erwartete Jahresrente brutto', money(p.annual, it.ccy)); fact('Pro Auszahlung', `${p.payments} × ${money(p.monthly, it.ccy)}`); }
    }
    const f = T.f.filter(f => f.k && f.k !== 'name' && f.k !== 'preset' && (!f.w || f.w(it)) && display(f, it[f.k]) !== '');
    return `<div class="head"><p><a href="#${homeOf(it)}">${flow ? 'Zu Ein- und Ausgaben' : 'Zur Vermögensliste'}</a></p><div class="row spread"><h1>${esc(it.name)}</h1><div class="row"><button class="primary" data-act="edit" data-id="${id}">Bearbeiten</button>
      ${it.closed ? `<button data-act="reopen" data-id="${id}">Wieder öffnen</button>` : `<button data-act="close" data-id="${id}">${flow ? 'Beenden' : 'Verkauft / geschlossen'}</button>`}<button class="danger" data-act="delete" data-id="${id}">Löschen</button></div></div></div>
    ${it.closed ? `<div class="warn">Seit ${day(it.closed)} ${flow ? 'beendet. Zählt nicht mehr zu den Ein- und Ausgaben.' : 'nicht mehr im Vermögen. Der Verlauf davor bleibt in der Analyse.'}</div>` : ''}
    ${x ? `<section class="panel"><div class="net">${money(x.v, x.c)}</div><p class="muted">${x.c !== db.settings.base ? money(C.conv(db, x.v, x.c)) + '. ' : ''}${esc(sourceNote(it))}</p></section>` : ''}
    <div class="cols"><section class="panel"><h2>Details</h2><dl>${facts.join('')}${f.map(f => `<dt>${esc(f.l)}</dt><dd>${esc(display(f, it[f.k]))}</dd>`).join('')}</dl></section>
    <div><section class="panel"><div class="row spread"><h2>Login</h2>${login ? `<div class="row">${loginLink(it)}<button data-act="login" data-id="${login.id}">Login ändern</button></div>` : `<button data-act="edit" data-id="${holder.id}">Login hinzufügen</button>`}</div>
      ${holder === it ? '' : `<p class="muted">Vom Depot <a href="#item/${holder.id}">${esc(holder.name)}</a></p>`}${login ? loginFacts(login) : '<p class="muted">Noch kein Login.</p>'}</section>
    <section class="panel"><div class="row spread"><h2>Kommentare</h2><button data-act="comment" data-id="${id}">Kommentar schreiben</button></div>
      ${it.comments.map((c, i) => `<div class="note"><small>${day(c.d)}</small><p>${esc(c.t)}</p><button class="link" data-act="delcomment" data-id="${id}" data-i="${i}">Löschen</button></div>`).reverse().join('') || '<p class="muted">Noch keine Kommentare.</p>'}</section>
    <section class="panel"><div class="row spread"><h2>Dokumente</h2><button data-act="adddoc" data-id="${id}">Dokument hinzufügen</button></div>${docsOf(id).length ? docTable(docsOf(id)) : '<p class="muted">Noch keine Dokumente.</p>'}</section>
    ${x ? `<section class="panel"><div class="row spread"><h2>Wertverlauf</h2><button data-act="history" data-id="${id}">Früheren Wert eintragen</button></div><table><tbody>
      ${it.history.slice(-12).reverse().map(h => `<tr><td>${day(h.d)}</td><td class="n">${money(h.v, h.c)}</td><td class="n"><button class="link" data-act="delhistory" data-id="${id}" data-d="${h.d}" aria-label="Wert vom ${day(h.d)} löschen">Löschen</button></td></tr>`).join('')}</tbody></table></section>` : ''}</div></div>`;
  },

  einkommen() {
    const cf = C.cashflow(db), pens = live().filter(i => i.type === 'pension').map(i => ({ i, p: C.pension(db, i) }));
    const tbl = (rows, sum) => `<div class="scroll"><table><tbody>${rows.map(r => `<tr><td><a href="#item/${r.id}">${esc(r.name)}</a>${loginLink(item(r.id))}<small>${esc(r.label)}</small></td><td class="n">${money(r.base)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Summe</td><td class="n">${money(sum)}</td></tr></tfoot></table></div>`;
    // Künftige, abgelaufene oder leere Posten fehlen in der Jahresrechnung, müssen aber auffindbar bleiben.
    const idle = live().filter(i => isFlow(i.type) && !cf.rows.some(r => r.id === i.id));
    const why = i => i.start > today() ? `ab ${day(i.start)}` : i.end && i.end < today() ? `bis ${day(i.end)}` : 'Betrag oder Zahlungen pro Jahr fehlen';
    const annual = pens.reduce((s, { i, p }) => s + (p.annual ? C.conv(db, p.annual, i.ccy) : 0), 0), lump = pens.filter(({ p }) => p.projected && !p.annual).reduce((s, { i, p }) => s + C.conv(db, p.projected, i.ccy), 0);
    return `<div class="head row spread"><h1>Ein- und Ausgaben</h1><div class="row"><button data-act="new" data-type="einkommen">Einkommen hinzufügen</button><button data-act="new" data-type="ausgabe">Fixkosten hinzufügen</button><button data-act="new" data-type="pension">Pension hinzufügen</button></div></div>
    <div class="cols"><section class="panel"><h2>Einnahmen pro Jahr</h2>${tbl(cf.rows.filter(r => r.amount > 0), cf.income)}</section><section class="panel"><h2>Ausgaben und Tilgung pro Jahr</h2>${tbl(cf.rows.filter(r => r.amount < 0), cf.costs)}</section></div>
    ${idle.length ? `<section class="panel"><h2>Derzeit nicht mitgezählt</h2>${idle.map(i => `<p><a href="#item/${i.id}">${esc(i.name)}</a>, ${TYPES[i.type].one}, ${why(i)}${loginLink(i)}</p>`).join('')}</section>` : ''}
    <section class="panel"><h2>Im Ruhestand</h2>${pens.length ? `<div class="scroll"><table><thead><tr><th>Zusage</th><th>Beginn</th><th class="n">Kapital dann</th><th class="n">Rente pro Jahr</th><th class="n">In ${db.settings.base} pro Jahr</th></tr></thead><tbody>
      ${pens.map(({ i, p }) => `<tr><td><a href="#item/${i.id}">${esc(i.name)}</a>${loginLink(i)}<small>${esc(personName(i.owner))}</small></td><td>${day(p.start) || 'Geburtsdatum fehlt'}</td><td class="n">${p.projected ? money(p.projected, i.ccy) : ''}</td><td class="n">${p.annual ? money(p.annual, i.ccy) : ''}</td><td class="n">${p.annual ? money(C.conv(db, p.annual, i.ccy)) : ''}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="4">Renten, wenn alle laufen${lump ? `; zusätzlich ${money(lump)} Kapital` : ''}</td><td class="n">${money(annual)}</td></tr></tfoot></table></div>
      <p class="muted">Brutto, zu heutigen Wechselkursen. Hochrechnung mit den Annahmen je Zusage, keine Auskunft der Kassen. Kapitalbezug und Rente schließen sich bei der Pensionskasse meist gegenseitig aus.</p>` : '<p class="muted">Noch keine Pensionszusage erfasst.</p>'}</section>
    ${closedList(db.items.filter(i => !C.isOpen(i) && isFlow(i.type)), 'Beendet')}`;
  },

  analyse() {
    const items = counted(), first = items.flatMap(i => i.history.map(h => h.d)).sort()[0];
    if (!first) return '<div class="head"><h1>Analyse</h1></div><section class="panel"><p>Sobald Vermögenswerte erfasst sind, zeichnet die App hier die Entwicklung auf.</p></section>';
    const [from, to] = range(first), scoped = inScope(items), ch = scoped.map(i => ({ i, ...C.change(db, i, from, to) })).filter(c => c.v1 || c.v2).sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
    const sum = k => ch.reduce((s, c) => s + c[k], 0);
    const dims = { klasse: ['Klasse', i => CLASSES[C.CLASS_OF[i.type]]], waehrung: ['Währung', i => C.value(db, i).c], inhaber: ['Inhaber', i => personName(i.owner)], institut: ['Institut', i => i.inst || item(i.depot)?.inst || 'Ohne Institut'] };
    const alloc = {}; for (const i of items) { const v = C.baseAt(db, i, today()); if (v > 0) { const k = dims[view.dim][1](i); alloc[k] = (alloc[k] || 0) + v; } }
    const al = Object.entries(alloc).sort((a, b) => b[1] - a[1]), mx = al[0]?.[1] || 1, tot = al.reduce((s, a) => s + a[1], 0);
    const logs = db.log.filter(l => l.d.slice(0, 10) >= from).slice(-60).reverse();
    return `<div class="head row spread"><h1>Analyse</h1><div class="row"><div class="seg" role="group" aria-label="Zeitraum">${['1M', '3M', '1J', '3J', 'Alles'].map(r => `<button data-act="range" data-r="${r}" aria-pressed="${view.range === r}">${r}</button>`).join('')}</div>
      <label>Auswahl <select class="inline" data-change="scope"><option value="all">Gesamtes Nettovermögen</option><optgroup label="Klasse">${Object.entries(CLASSES).map(([k, l]) => `<option value="${k}" ${view.scope === k ? 'selected' : ''}>${l}</option>`).join('')}</optgroup><optgroup label="Einzelne Anlage">${items.map(i => `<option value="${i.id}" ${view.scope === i.id ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</optgroup></select></label></div></div>
    <section class="panel"><h2>Entwicklung in ${db.settings.base}</h2><div id="line"></div>${first === today() ? '<p class="muted">Aufzeichnung beginnt heute. Frühere Werte lassen sich bei jeder Anlage unter „Wertverlauf“ nachtragen.</p>' : ''}</section>
    <section class="panel" ${view.scope === 'all' ? '' : 'hidden'}><h2>Zusammensetzung in ${db.settings.base}</h2><div id="stack"></div><div class="legend">${Object.entries(CLASSES).filter(([k]) => items.some(i => C.CLASS_OF[i.type] === k)).map(([k, l]) => `<span><span class="sw" style="background:var(--c-${k})"></span>${l}</span>`).join('')}</div></section>
    <section class="panel"><h2>Was hat sich verändert?</h2><p class="muted">${day(from)} bis ${day(to)}, in ${db.settings.base}. Neu erfasste Anlagen zählen als Zugang.</p><div class="scroll"><table><thead><tr><th>Anlage</th><th class="n">Vorher</th><th class="n">Zu-/Abgang</th><th class="n">Wertentwicklung</th><th class="n">Währung</th><th class="n">Nachher</th><th class="n">Differenz</th></tr></thead><tbody>
      ${ch.map(c => `<tr><td><a href="#item/${c.i.id}">${esc(c.i.name)}</a></td><td class="n">${nf(c.v1)}</td><td class="n">${signed(c.flow)}</td><td class="n">${signed(c.perf)}</td><td class="n">${signed(c.fx)}</td><td class="n">${nf(c.v2)}</td><td class="n">${signed(c.total)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Summe</td><td class="n">${nf(sum('v1'))}</td><td class="n">${signed(sum('flow'))}</td><td class="n">${signed(sum('perf'))}</td><td class="n">${signed(sum('fx'))}</td><td class="n">${nf(sum('v2'))}</td><td class="n">${signed(sum('total'))}</td></tr></tfoot></table></div></section>
    <div class="cols"><section class="panel"><div class="row spread"><h2>Verteilung heute</h2><select class="inline" data-change="dim" aria-label="Verteilung nach">${Object.entries(dims).map(([k, [l]]) => `<option value="${k}" ${view.dim === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div><p class="muted">Vermögenswerte vor Abzug der Schulden</p>
      ${al.map(([k, v]) => `<div class="hbar"><span>${esc(k)}</span><i style="width:${v / mx * 100}%"></i><span title="${money(v)}">${nf(v / tot * 100, 1)} %</span></div>`).join('')}</section>
    <section class="panel"><h2>Änderungsprotokoll</h2><div class="log" tabindex="0">${logs.map(l => `<div class="note"><small>${day(l.d)}</small><p><strong>${esc(l.name)}</strong></p><p>${esc(l.text)}</p></div>`).join('') || '<p class="muted">Keine Änderungen im Zeitraum.</p>'}</div></section></div>`;
  },

  dokumente() {
    const docs = [...db.docs].sort((a, b) => a.name.localeCompare(b.name, 'de'));
    return `<div class="head row spread"><h1>Dokumente</h1><button class="primary" data-act="adddoc">Dokument hinzufügen</button></div>
    ${docs.length ? `<section class="panel">${docTable(docs, true)}</section>` : '<section class="panel"><h2>Noch keine Dokumente</h2><p>Zum Beispiel Testament, Ausweise oder Geburtsurkunden als PDF oder Foto ablegen. Verträge und Auszüge am besten direkt beim passenden Konto oder Vertrag hinzufügen, sie erscheinen auch hier.</p></section>'}
    <p class="muted">Verschlüsselt im Ordner <code>data</code>, höchstens ${MAX_FILE / 1e6} MB pro Datei. Heruntergeladene Kopien sind nicht mehr verschlüsselt. Wichtige Originale trotzdem aufbewahren.</p>`;
  },

  passwoerter() {
    return `<div class="head row spread"><h1>Passwörter und Zugänge</h1><button class="primary" data-act="login">Zugang hinzufügen</button></div>
    <section class="panel"><div class="row spread"><h2>Passwort-Manager</h2><button data-act="manager">${db.settings.pmName ? 'Ändern' : 'Eintragen'}</button></div>
      ${db.settings.pmName ? `<p>${managerLink()}</p>` : '<p class="muted">Noch nicht eingetragen. Neue Logins verweisen standardmäßig hierher.</p>'}${db.emergency.info.passwords ? `<p class="muted">Notfallzugang: ${esc(db.emergency.info.passwords)}</p>` : ''}</section>
    ${db.logins.length ? '' : '<section class="panel"><h2>Noch keine Zugänge</h2><p>Mit dem E-Mail-Konto beginnen: Darüber lassen sich die meisten anderen Passwörter zurücksetzen. Danach Banken und Telefon-PIN ergänzen.</p></section>'}
    ${Object.entries(LOGIN_KINDS).map(([k, t]) => { const ls = db.logins.filter(l => l.kind === k); return ls.length ? `<section class="panel"><h2>${t}</h2>${ls.map(l => `<div class="note row spread"><div><strong>${esc(l.name)}</strong> <small>${esc(personName(l.owner))}</small>
      ${loginFacts(l)}</div>
      <span class="noprint"><button class="link" data-act="login" data-id="${l.id}">Ändern</button><button class="link" data-act="dellogin" data-id="${l.id}">Löschen</button></span></div>`).join('')}</section>` : ''; }).join('')}
    <p class="muted">Verschlüsselt im selben Tresor wie die Finanzdaten. Die gedruckte Notfallmappe nennt nur Anbieter und Benutzernamen, nie Passwörter.</p>`;
  },

  notfall() {
    const main = db.settings.mainPerson, dc = C.deathCase(db, main), open = live().filter(i => i.type !== 'einkommen' && i.type !== 'ausgabe'), e = db.emergency;
    const lump = dc.lump.reduce((s, l) => s + l.base, 0), gaps = [];
    if (!e.contacts.length) gaps.push('Kontakte fehlen, zum Beispiel Notar, Bank, Personalabteilung.');
    if (!e.info.will) gaps.push('Ort des Testaments fehlt.');
    if (!e.info.passwords && !db.logins.length) gaps.push('Zugänge fehlen: wichtige Konten unter „Passwörter“ erfassen.');
    if (!e.info.passwords && db.logins.some(l => l.via === 'pm')) gaps.push('Notfallzugang zum Passwort-Manager fehlt. Unter „Passwörter“ eintragen.');
    if (db.logins.length && !e.info.app) gaps.push('Ort des FinTracker-Passworts fehlt. Ohne es kommt die Familie nicht an die Zugänge.');
    const na = open.filter(i => i.type === 'konto' && !i.access); if (na.length) gaps.push(`Zugriff im Ernstfall offen bei: ${na.map(i => i.name).join(', ')}.`);
    if (!dc.accounts.length) gaps.push('Kein Konto, auf das die Familie sofort zugreifen kann.');
    const access = Object.fromEntries(ACCESS);
    const rent = i => { if (i.type !== 'pension' || C.pensionKind(i) !== 'annuity') return null; const p = C.pension(db, i); return `${money(p.annual, i.ccy)}<small>Rente pro Jahr${p.start ? ' ab ' + day(p.start) : ''}</small>`; };
    return `<div class="head row spread"><div><h1>Notfallmappe</h1><p class="muted">Falls ${esc(personName(main))} sich nicht mehr um die Finanzen kümmern kann. Stand ${day(today())}.</p></div><div class="row noprint"><button data-act="guide">Anleitung zum Einloggen</button><button class="primary" data-act="print">Mappe drucken</button></div></div>
    ${gaps.length ? `<section class="panel noprint"><h2>Noch zu ergänzen</h2>${gaps.map(g => `<p>${esc(g)}</p>`).join('')}</section>` : ''}
    ${e.info.letter ? `<section class="panel"><h2>Persönliche Nachricht</h2><p style="white-space:pre-wrap">${esc(e.info.letter)}</p></section>` : ''}
    <section class="panel"><div class="row spread"><h2>Was ist zu tun?</h2><button class="noprint" data-act="task">Schritt hinzufügen</button></div><p class="muted">Allgemeine Hinweise für Genf und Österreich, Stand Dezember 2026. Ersetzt keine Rechtsberatung, Fristen mit dem Notar prüfen.</p>
      ${Object.entries(PHASES).map(([p, l]) => { const ts = e.tasks.filter(t => t.phase == p); return ts.length ? `<h3>${l}</h3>${ts.map(t => `<div class="task ${t.done ? 'done' : ''}"><input type="checkbox" data-change="done" data-id="${t.id}" ${t.done ? 'checked' : ''} aria-label="${esc(t.title)} erledigt"><div><strong>${esc(t.title)}</strong><div class="muted">${esc(t.text)}</div></div><span class="noprint"><button class="link" data-act="task" data-id="${t.id}">Ändern</button><button class="link" data-act="deltask" data-id="${t.id}">Löschen</button></span></div>`).join('')}` : ''; }).join('')}</section>
    <div class="cols"><section class="panel"><h2>Geld im Todesfall</h2><table><tbody>
      <tr><td>Sofort verfügbar<small>${dc.accounts.map(a => esc(a.name)).join(', ') || 'Kein Konto mit Zugriff'}</small></td><td class="n">${money(dc.cash)}</td></tr>
      <tr><td>Auszahlung aus Versicherungen und Kassen<small>${dc.lump.map(a => esc(a.name)).join(', ')}</small></td><td class="n">${money(lump)}</td></tr>
      <tr><td>Einnahmen danach pro Monat</td><td class="n">${money(dc.cf.income / 12)}</td></tr><tr><td>Ausgaben danach pro Monat</td><td class="n">${money(dc.cf.costs / 12)}</td></tr></tbody>
      <tfoot><tr><td>${dc.monthly < 0 ? 'Fehlt pro Monat' : 'Bleibt pro Monat'}</td><td class="n">${money(Math.abs(dc.monthly))}</td></tr></tfoot></table>
      ${Number.isFinite(dc.months) ? `<p>Das sofort verfügbare Geld reicht etwa <strong>${nf(Math.floor(dc.months))} Monate</strong>.</p>` : ''}<p class="muted">Enthält nur erfasste Einkommen, Fixkosten und Hinterbliebenenrenten.</p></section>
    <section class="panel"><h2>Fristen aus Verträgen</h2>${dueList(dueDates())}</section></div>
    <section class="panel"><div class="row spread"><h2>Kontakte</h2><button class="noprint" data-act="contact">Kontakt hinzufügen</button></div>${e.contacts.length ? `<div class="scroll"><table><tbody>${e.contacts.map(c => `<tr><td><strong>${esc(c.name)}</strong><small>${esc(c.role)}</small></td><td>${esc(c.phone)}<small>${esc(c.email)}</small></td><td>${esc(c.note)}</td><td class="n noprint"><button class="link" data-act="contact" data-id="${c.id}">Ändern</button><button class="link" data-act="delcontact" data-id="${c.id}">Löschen</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Noch keine Kontakte.</p>'}</section>
    <section class="panel"><div class="row spread"><h2>Wichtige Orte und Wünsche</h2><button class="noprint" data-act="info">Bearbeiten</button></div><dl>${INFO.filter(f => f.k !== 'letter').map(f => `<dt>${esc(f.l)}</dt><dd>${esc(e.info[f.k]) || '<span class="muted">Noch offen</span>'}</dd>`).join('')}</dl></section>
    ${db.logins.length ? `<section class="panel"><h2>Wichtige Zugänge</h2><p class="muted">Bei jedem Zugang steht, wo das Passwort liegt.${db.settings.pmName || db.settings.pmUrl ? ` Passwort-Manager: ${esc([db.settings.pmName, db.settings.pmUrl].filter(Boolean).join(', '))}.` : ''}</p><div class="scroll"><table><tbody>${db.logins.map(l => `<tr><td style="width:36%"><strong>${esc(l.name)}</strong><small>${esc(personName(l.owner))}</small></td><td>${esc(l.user)}<small>${webLink(l.url)}</small><small>Passwort: ${l.via === 'pm' ? 'im Passwort-Manager' : 'in FinTracker unter „Passwörter“'}</small></td><td style="white-space:pre-wrap">${[l.address, l.note].filter(Boolean).map(esc).join('\n')}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
    ${db.docs.length ? `<section class="panel"><h2>Abgelegte Dokumente</h2><p class="muted">Lassen sich in FinTracker unter „Dokumente“ öffnen.</p><table><tbody>${db.docs.map(d => `<tr><td>${esc(d.name)}</td><td>${esc(item(d.item)?.name)}</td></tr>`).join('')}</tbody></table></section>` : ''}
    <section class="panel"><h2>Alle Vermögenswerte und Verträge</h2>${Object.entries(TYPES).map(([t, T]) => { const l = open.filter(i => i.type === t); return l.length ? `<h3>${T.many}</h3><div class="scroll"><table><tbody>${l.map(i => { const x = C.value(db, i); return `<tr><td style="width:36%"><a href="#item/${i.id}">${esc(i.name)}</a><small>${[i.inst || item(i.depot)?.name, display(T.f.find(f => f.k === 'ref') || {}, i.ref), personName(i.owner)].filter(Boolean).map(esc).join('<br>')}</small></td>
      <td>${[i.access && access[i.access], i.place && `Ort: ${i.place}`, i.contact && `Kontakt: ${i.contact}`, i.docs && `Unterlagen: ${i.docs}`, i.beneficiary && `Begünstigt: ${i.beneficiary}`, i.deathSum && `Im Todesfall: ${money(i.deathSum, i.ccy)}`, i.survivor && `Partnerrente pro Jahr: ${money(i.survivor, i.ccy)}`, !item(i.depot) && loginOf(i)?.url && `Login: ${loginOf(i).url}`, i.note].filter(Boolean).map(s => `<div style="white-space:pre-wrap">${esc(s)}</div>`).join('')}</td><td class="n">${rent(i) ?? (x && x.v ? money(x.v, x.c) : '')}</td></tr>`; }).join('')}</tbody></table></div>` : ''; }).join('') || '<p class="muted">Noch nichts erfasst.</p>'}</section>`;
  },

  einstellungen() {
    const s = db.settings;
    return `<div class="head"><h1>Einstellungen</h1></div>
    <section class="panel"><div class="row spread"><h2>Familie</h2><button data-act="person">Person hinzufügen</button></div><table><tbody>${db.persons.map(p => `<tr><td>${esc(p.name)}${p.id === s.mainPerson ? '<small>Kümmert sich um die Finanzen</small>' : ''}</td><td>${day(p.birth) || 'Geburtsdatum fehlt'}</td><td class="n"><button class="link" data-act="person" data-id="${p.id}">Ändern</button>${p.id === s.mainPerson ? '' : `<button class="link" data-act="delperson" data-id="${p.id}">Löschen</button>`}</td></tr>`).join('')}</tbody></table></section>
    <section class="panel"><div class="row spread"><h2>Berechnung</h2><button data-act="settings">Ändern</button></div><dl><dt>Basiswährung</dt><dd>${s.base}</dd><dt>Nettovermögen</dt><dd>${pensionNote()}</dd><dt>Barwert der Renten</dt><dd>${s.discount} % Abzinsung, bis Alter ${s.lifeAge}</dd><dt>Steuersatz auf Optionen</dt><dd>${s.optionTax == null ? 'Noch offen, Optionen zählen vor Steuern' : `${nf(s.optionTax, 1)} %`}</dd><dt>Kurse beim Öffnen holen</dt><dd>${s.autoRefresh === 'ja' ? 'Ja' : 'Nein'}</dd><dt>Automatisch sperren</dt><dd>nach ${s.lockMin} Minuten</dd></dl></section>
    <section class="panel"><h2>Sicherung</h2><p>Die Daten liegen verschlüsselt im Ordner <code>data</code> von FinTracker. Die Sicherung enthält auch alle Dokumente. Eine Kopie auf einem USB-Stick schützt vor Geräteverlust.</p><div class="row"><button class="primary" data-act="backup">Verschlüsselte Sicherung herunterladen</button><button data-act="restore">Sicherung einspielen</button><button data-act="password">Passwort ändern</button><button data-act="plain">Unverschlüsselt exportieren</button></div></section>
    <section class="panel"><h2>Was geht ins Internet?</h2><p>Nur Kursabfragen: Börsensymbole und Suchtext an Yahoo Finance, Metall an gold-api.com, Datum an frankfurter.dev, Preisindizes von SNB und Eurostat. Beträge, Stückzahlen, Namen, Kommentare, Dokumente und Passwörter verlassen dieses Gerät nie.</p></section>`;
  },
};
// Nur http(s) wird anklickbar, alles andere bleibt Text.
function webLink(u, label = u, attr = '') {
  if (!u) return '';
  try { const x = new URL(/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^[^/]*:\d/.test(u) ? u : 'https://' + u); if (/^https?:$/.test(x.protocol)) return `<a href="${esc(x.href)}" target="_blank" rel="noopener noreferrer"${attr}>${esc(label)}</a>`; } catch { /* als Text zeigen */ }
  return esc(label);
}
// Wertpapiere nutzen den Zugang ihres Depots.
const loginOf = it => db.logins.find(l => l.id === (item(it.depot) || it).login);
const loginLink = it => { const a = webLink(loginOf(it)?.url, 'Anmelden ↗', ` class="login noprint" aria-label="Anmelden: ${esc(it.name)}"`); return a.startsWith('<a') ? a : ''; };
const usedBy = l => db.items.filter(i => i.login === l.id);
const managerLink = () => webLink(db.settings.pmUrl, db.settings.pmName || 'Passwort-Manager') || esc(db.settings.pmName || 'Passwort-Manager');
const secret = (l, k) => l[k] ? `<div class="secret noprint"><span data-secret="${l.id}-${k}">••••••••</span><button class="link" data-act="reveal" data-id="${l.id}" data-k="${k}">Anzeigen</button><button class="link" data-act="copy" data-id="${l.id}" data-k="${k}">Kopieren</button></div>` : '';
const loginFacts = l => `<dl>${[['Internetadresse', webLink(l.url)], ['Benutzername', esc(l.user) + (l.user ? ` <button class="link noprint" data-act="copy" data-id="${l.id}" data-k="user">Kopieren</button>` : '')],
  ['Passwort / PIN', (l.via === 'pm' ? `Im Passwort-Manager${db.settings.pmName || db.settings.pmUrl ? ': ' + managerLink() : ''}` : '') + secret(l, 'secret')], ['Zweiter Faktor', secret(l, 'codes')], ['Adresse', esc(l.address)], ['Hinweis', esc(l.note)],
  ['Gehört zu', usedBy(l).map(i => `<a href="#item/${i.id}">${esc(i.name)}</a>`).join(', ')]].filter(x => x[1]).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`;
const picker = (keep = () => true) => `<div class="pick">${Object.entries(TYPES).filter(([t]) => keep(t)).map(([t, T]) => `<button type="button" data-act="new" data-type="${t}">${T.one}</button>`).join('')}</div>`;
const range = first => { const m = { '1M': 30, '3M': 91, '1J': 365, '3J': 1096 }[view.range], from = m && C.addDays(today(), -m); return [from && from > first ? from : first, today()]; };
const inScope = items => view.scope === 'all' ? items : items.filter(i => i.id === view.scope || C.CLASS_OF[i.type] === view.scope);

function drawCharts() {
  const el = $('#line'); if (!el) return;
  const items = counted(), first = items.flatMap(i => i.history.map(h => h.d)).sort()[0], [from, to] = range(first), scoped = inScope(items);
  const dates = C.datesIn(scoped, from, to), color = k => `var(--c-${k})`, fmt = v => money(v);
  const sums = l => dates.map(d => C.total(db, l, d).sum);
  const name = view.scope === 'all' ? 'Nettovermögen' : CLASSES[view.scope] || item(view.scope)?.name || '';
  chart(el, { dates, series: [{ name, color: color(CLASSES[view.scope] ? view.scope : C.CLASS_OF[item(view.scope)?.type] || 'konto'), v: sums(scoped) }], format: fmt, label: `Entwicklung ${name}` });
  if (view.scope === 'all') chart($('#stack'), { dates, stacked: true, format: fmt, label: 'Zusammensetzung nach Klasse', series: Object.entries(CLASSES).map(([k, l]) => ({ k, l, i: items.filter(i => C.CLASS_OF[i.type] === k) })).filter(s => s.i.length).map(s => ({ name: s.l, color: color(s.k), v: sums(s.i) })) });
}
const NAV = [['uebersicht', 'Übersicht'], ['vermoegen', 'Vermögen'], ['einkommen', 'Ein- und Ausgaben'], ['analyse', 'Analyse'], ['dokumente', 'Dokumente'], ['passwoerter', 'Passwörter'], ['notfall', 'Notfall'], ['einstellungen', 'Einstellungen']];
let shown;
function render() {
  if (!db) return;
  const [p, id] = location.hash.slice(1).split('/'), page = Object.hasOwn(PAGES, p) ? p : 'uebersicht';
  const cur = page === 'item' ? (item(id) ? homeOf(item(id)) : 'vermoegen') : page;
  const fail = $('#savefail')?.outerHTML || '';
  app.innerHTML = `<div class="shell"><nav aria-label="Hauptmenü"><div class="brand">FinTracker</div>${NAV.map(([k, l]) => `<a href="#${k}" ${k === cur ? 'aria-current="page"' : ''}>${l}</a>`).join('')}<button class="push" data-act="lock">Sperren</button></nav><main>${fail}${PAGES[page](id)}</main></div>`;
  if (page === 'analyse') drawCharts();
  if (shown !== location.hash) { shown = location.hash; scrollTo(0, 0); }
}

/* ---------- Aktionen ---------- */
const CONTACT = [{ k: 'name', l: 'Name', req: true }, { k: 'role', l: 'Rolle', h: 'Zum Beispiel Notar, Bankberater, Personalabteilung' }, { k: 'phone', l: 'Telefon' }, { k: 'email', l: 'E-Mail' }, { k: 'note', l: 'Wofür zuständig?', t: 'area' }];
const PERSON = [{ k: 'name', l: 'Name', req: true }, { k: 'birth', l: 'Geburtsdatum', t: 'date', h: 'Für Pensionsbeginn und Rentenwerte' }];
const TASK = [{ k: 'title', l: 'Schritt', req: true }, { k: 'phase', l: 'Wann?', t: 'sel', o: Object.entries(PHASES) }, { k: 'text', l: 'Erklärung', t: 'area' }];
const PW2 = [{ k: 'pw', l: 'Neues Passwort', t: 'pw', req: true, h: 'Mindestens 12 Zeichen, am besten mehrere Wörter.' }, { k: 'pw2', l: 'Passwort wiederholen', t: 'pw', req: true }];
const checkPw = d => d.pw.length < 12 ? 'Das Passwort braucht mindestens 12 Zeichen.' : d.pw !== d.pw2 ? 'Die Passwörter stimmen nicht überein.' : null;
const commit = () => { save(); render(); };
function upsert(title, fields, list, id, extra = {}) {
  const old = list.find(x => x.id === id);
  openForm(title, fields, old || extra, d => { old ? Object.assign(old, d) : list.push({ ...d, id: uid() }); if (list === db.persons) live().forEach(i => C.record(db, i)); commit(); });
}
function download(parts, name, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts, { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const pickFiles = (accept, multiple) => new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.onchange = () => res([...i.files]); i.click(); });
async function restoreFile() {
  const [file] = await pickFiles('.json', false); if (!file) return;
  const { vault, files } = await unpack(file);
  openForm('Sicherung einspielen', [{ k: 'pw', l: 'Passwort der Sicherung', t: 'pw', auto: 'current-password', req: true }], {}, async d => {
    let r; try { r = await unseal(d.pw, vault); } catch { return 'Passwort falsch oder Datei beschädigt.'; }
    if (db && !confirm('Die aktuellen Daten werden durch die Sicherung ersetzt. Fortfahren?')) return 'Nicht eingespielt.';
    await queue; for (const f of files) await api('file?id=' + encodeURIComponent(f.id), { method: 'PUT', body: f.blob });
    await put(JSON.stringify(vault)); start(r); toast('Sicherung eingespielt.');
  }, { saveLabel: 'Einspielen' });
}

/* ---------- Anleitung zum Einloggen: eine gedruckte Seite ---------- */
const GUIDE = [
  { k: 'device', l: 'Welcher Computer?', req: true, h: 'So beschreiben, dass ihn jeder findet, zum Beispiel: silbernes MacBook im Arbeitszimmer.' },
  { k: 'os', l: 'System', t: 'sel', o: [['mac', 'Mac'], ['win', 'Windows']] },
  { k: 'folder', l: 'Wo liegt der Ordner FinTracker?', req: true, h: 'Zum Beispiel: auf dem Schreibtisch.' },
  { k: 'pin', l: 'Anmeldung am Computer (Passwort / PIN)', t: 'secret', h: 'Leer lassen: Auf dem Blatt bleibt ein Kasten zum Ausfüllen von Hand.' },
  { k: 'pw', l: 'FinTracker-Passwort', t: 'secret', h: 'Wird vor dem Drucken geprüft. Leer lassen: Kasten zum Ausfüllen von Hand.' },
];
function guideHTML({ device, os, folder, pin, pw }) {
  const secret = v => v ? `<div class="code">${esc(v)}</div>` : '<div class="code blank"></div>', file = os === 'win' ? 'start.bat' : 'start.command';
  return `<h1>So öffnest du FinTracker</h1><p>Hier stehen alle Finanzen, Zugänge und die Schritte für den Notfall. Stand ${day(today())}.</p>
  <ol><li><h2>Computer einschalten</h2><p><strong>${esc(device)}</strong></p><p>Passwort / PIN des Computers:</p>${secret(pin)}</li>
  <li><h2>FinTracker starten</h2><p>Ordner <strong>FinTracker</strong> öffnen. Er liegt hier: <strong>${esc(folder)}</strong></p><p>Darin <strong>${file}</strong> doppelklicken. Es öffnen sich ein Textfenster und danach FinTracker. Das Textfenster offen lassen.</p><p>Erscheint FinTracker nicht: im Browser <strong>localhost:4747</strong> eingeben.</p></li>
  <li><h2>Passwort eingeben</h2><p>FinTracker-Passwort, Groß- und Kleinschreibung beachten:</p>${secret(pw)}<p>Dann auf <strong>Entsperren</strong> klicken.</p></li>
  <li><h2>Links „Notfall“ wählen</h2><p>Dort steht, was zu tun ist. Zugangsdaten stehen unter <strong>Passwörter</strong>, Unterlagen unter <strong>Dokumente</strong>.</p></li></ol>
  <p class="foot">Dieses Blatt sicher verwahren, zum Beispiel im Safe. Ohne das FinTracker-Passwort lassen sich die Daten nicht wiederherstellen.</p>`;
}
function printSheet(html) {
  $('#sheet')?.remove();
  const el = document.createElement('div'); el.id = 'sheet'; el.innerHTML = html; document.body.append(el);
  addEventListener('afterprint', () => el.remove(), { once: true }); // Passwörter nicht im Dokument lassen
  setTimeout(() => print()); // erst nach dem Schließen des Formulars
}

const ACT = {
  guide: () => openForm('Anleitung zum Einloggen', GUIDE, { os: /Win/.test(navigator.userAgent) ? 'win' : 'mac', ...db.emergency.guide }, async ({ pin, pw, ...rest }) => {
    if (pw) try { await unseal(pw, (await api('vault')).body); } catch { return 'Das FinTracker-Passwort ist falsch.'; }
    db.emergency.guide = rest; save(); printSheet(guideHTML({ ...rest, pin, pw }));
  }, { saveLabel: 'Drucken', intro: '<p class="muted">Druckt eine Seite. Passwörter kommen nur auf das Papier und werden hier nicht gespeichert. Wer das Blatt hat, kommt an alle Daten: nicht als PDF ablegen und sicher verwahren.</p>' }),
  refresh: () => refresh(), quick: quickUpdate, print: () => print(), reload: () => { dirty = 0; location.reload(); }, retry: () => save(), cancel: cancelForm,
  lock: async () => { await queue; if (!dirty || confirm('Es gibt nicht gespeicherte Änderungen. Trotzdem sperren?')) { dirty = 0; location.reload(); } },
  add() { form = null; dlg.innerHTML = `<form><h2>Was möchtest du hinzufügen?</h2>${picker(t => !isFlow(t))}<div class="actions"><button type="button" data-act="cancel">Abbrechen</button></div></form>`; if (!dlg.open) dlg.showModal(); },
  new: b => editItem(b.type), edit: b => editItem(item(b.id).type, item(b.id)),
  close: b => openForm(isFlow(item(b.id).type) ? 'Beenden' : 'Verkauft oder geschlossen', [{ k: 'closed', l: 'Seit wann?', t: 'date', req: true }], { closed: today() }, d => {
    if (d.closed > today()) return 'Das Datum darf nicht in der Zukunft liegen.';
    item(b.id).closed = d.closed; log(item(b.id), `Geschlossen per ${day(d.closed)}`); commit();
  }, { intro: isFlow(item(b.id).type) ? '' : '<p class="muted">Der bisherige Verlauf bleibt in der Analyse sichtbar.</p>' }),
  reopen: b => { const i = item(b.id); delete i.closed; log(i, 'Wieder geöffnet'); C.record(db, i); commit(); },
  delete: b => { const i = item(b.id); if (!confirm(`„${i.name}“ samt Verlauf, Kommentaren und Dokumenten endgültig löschen? ${isFlow(i.type) ? 'Falls nur ausgelaufen, besser „Beenden“ wählen.' : 'Bei Verkauf besser „Verkauft / geschlossen“ wählen.'}`)) return; log(i, 'Gelöscht'); db.items = db.items.filter(x => x !== i); if (view.scope === i.id) view.scope = 'all'; const done = dropDocs(docsOf(i.id)); location.hash = '#' + homeOf(i); return done; },
  comment: b => openForm('Kommentar', [{ k: 't', l: 'Kommentar', t: 'area' }], {}, d => { if (!d.t) return 'Bitte Text eingeben.'; item(b.id).comments.push({ d: new Date().toISOString(), t: d.t }); commit(); }),
  delcomment: b => { if (confirm('Kommentar löschen?')) { item(b.id).comments.splice(+b.i, 1); commit(); } },
  history: b => {
    const i = item(b.id), x = C.value(db, i);
    openForm(`Früherer Wert: ${i.name}`, [{ k: 'd', l: 'Datum', t: 'date', req: true }, { k: 'v', l: `Gesamtwert in ${x.c}`, t: 'num', req: true, h: i.type === 'schuld' ? 'Restschuld als positive Zahl' : '' }, ...('q' in x ? [{ k: 'q', l: 'Stückzahl damals', t: 'num', req: true }] : [])], 'q' in x ? { q: x.q || i.qty } : {}, async d => {
      if (d.d >= today()) return 'Bitte ein Datum in der Vergangenheit wählen. Den heutigen Wert über „Bearbeiten“ ändern.';
      if (!db.fx[d.d]) storeFx(d.d, (await api('fx?date=' + d.d)).body.rates);
      C.setHistory(i, { d: d.d, v: i.type === 'schuld' ? -Math.abs(d.v) : d.v, c: x.c, ...('q' in x ? { q: d.q } : {}) }); commit();
    });
  },
  delhistory: b => { if (confirm(`Wert vom ${day(b.d)} löschen?`)) { const i = item(b.id); i.history = i.history.filter(h => h.d !== b.d); commit(); } },
  adddoc: async b => {
    const files = await pickFiles('', true), added = [];
    try {
      for (const f of files) {
        if (!f.size) throw new Error(`„${f.name}“ ist leer.`);
        if (f.size > MAX_FILE) throw new Error(`„${f.name}“ ist zu groß. Höchstens ${MAX_FILE / 1e6} MB pro Datei.`);
        toast(`Verschlüssle „${f.name}“ …`);
        const { key: k, data } = await sealFile(await f.arrayBuffer()), id = uid(), [, stem, ext = ''] = /^(.+?)(\.[^.]*)?$/s.exec(f.name);
        await api('file?id=' + id, { method: 'PUT', body: data });
        added.push({ id, item: b.id || '', name: stem, ext, type: f.type, size: f.size, d: new Date().toISOString(), key: k });
      }
    } finally { if (added.length) { db.docs.push(...added); commit(); await queue; } }
    if (added.length && !dirty) toast(added.length > 1 ? `${added.length} Dokumente hinzugefügt.` : 'Dokument hinzugefügt.');
  },
  editdoc: b => upsert('Dokument', [{ k: 'name', l: 'Bezeichnung', req: true }, { k: 'item', l: 'Gehört zu', t: 'sel', o: [['', 'Keine Zuordnung'], ...db.items.map(i => [i.id, i.name])] }], db.docs, b.id),
  deldoc: async b => { const d = db.docs.find(x => x.id === b.id); if (!confirm(`Dokument „${d.name}“ endgültig löschen? Auch ältere Tagessicherungen in data/backups können es dann nicht mehr öffnen.`)) return; const done = dropDocs([d]); render(); await done; },
  savedoc: async b => { const d = db.docs.find(x => x.id === b.id); download([await loadDoc(d)], d.name + d.ext, 'application/octet-stream'); toast('Heruntergeladen. Diese Kopie ist nicht verschlüsselt.'); },
  viewdoc: async b => {
    const d = db.docs.find(x => x.id === b.id), url = URL.createObjectURL(new Blob([await loadDoc(d)], { type: d.type }));
    form = null;
    dlg.innerHTML = `<form class="viewer"><h2>${esc(d.name)}</h2>${d.type === 'application/pdf' ? `<iframe src="${url}" title="${esc(d.name)}"></iframe>` : `<img src="${url}" alt="${esc(d.name)}">`}<div class="actions"><button type="button" data-act="savedoc" data-id="${d.id}">Herunterladen</button><button type="button" class="primary" data-act="cancel">Schließen</button></div></form>`;
    dlg.addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
    if (!dlg.open) dlg.showModal();
  },
  login: b => upsert('Zugang', LOGIN, db.logins, b.id),
  manager: () => openForm('Passwort-Manager', [{ k: 'pmName', l: 'Name', req: true, h: 'Zum Beispiel 1Password, Bitwarden oder Apple Passwörter' }, { k: 'pmUrl', l: 'Internetadresse', h: 'Leer lassen, wenn es nur eine App gibt.' }, INFO.find(f => f.k === 'passwords')],
    { ...db.settings, passwords: db.emergency.info.passwords }, ({ pmName, pmUrl, passwords }) => { Object.assign(db.settings, { pmName, pmUrl }); db.emergency.info.passwords = passwords; commit(); },
    { intro: '<p class="muted">Den Notfallzugang nur als Ort beschreiben, kein Passwort eintragen: Er wird in der Notfallmappe gedruckt.</p>' }),
  dellogin: b => { const l = db.logins.find(x => x.id === b.id), used = usedBy(l); if (confirm(`Zugang „${l.name}“ samt Passwort löschen?${used.length ? ` Er fehlt dann auch bei: ${used.map(i => i.name).join(', ')}.` : ''}`)) { used.forEach(i => { i.login = ''; }); db.logins = db.logins.filter(x => x !== l); commit(); } },
  reveal: (b, btn) => { const el = $(`[data-secret="${b.id}-${b.k}"]`), show = btn.textContent === 'Anzeigen'; el.textContent = show ? db.logins.find(l => l.id === b.id)[b.k] : '••••••••'; btn.textContent = show ? 'Verbergen' : 'Anzeigen'; },
  unmask: (b, btn) => { btn.textContent = dlg.querySelector(`[name="${b.k}"]`).classList.toggle('masked') ? 'Anzeigen' : 'Verbergen'; },
  copy: async b => { await navigator.clipboard.writeText(db.logins.find(l => l.id === b.id)[b.k]); toast(b.k === 'user' ? 'Benutzername kopiert.' : 'Kopiert. Bleibt in der Zwischenablage, bis du etwas anderes kopierst.'); },
  range: b => { view.range = b.r; render(); },
  contact: b => upsert('Kontakt', CONTACT, db.emergency.contacts, b.id), task: b => upsert('Schritt', TASK, db.emergency.tasks, b.id, { phase: '1' }), person: b => upsert('Person', PERSON, db.persons, b.id),
  delcontact: b => { if (confirm('Kontakt löschen?')) { db.emergency.contacts = db.emergency.contacts.filter(c => c.id !== b.id); commit(); } },
  deltask: b => { if (confirm('Schritt löschen?')) { db.emergency.tasks = db.emergency.tasks.filter(c => c.id !== b.id); commit(); } },
  delperson: b => { if ([...db.items, ...db.logins].some(i => i.owner === b.id)) return toast('Dieser Person sind noch Anlagen oder Zugänge zugeordnet. Zuerst den Inhaber dort ändern.'); if (confirm('Person löschen?')) { db.persons = db.persons.filter(c => c.id !== b.id); commit(); } },
  info: () => openForm('Wichtige Orte und Wünsche', INFO, db.emergency.info, d => { db.emergency.info = d; commit(); }, { intro: '<p class="muted">Nur Orte notieren, keine Passwörter: Die Mappe wird unverschlüsselt gedruckt.</p>' }),
  settings: () => {
    const yn = [['ja', 'Ja'], ['nein', 'Nein']], s = db.settings;
    openForm('Berechnung', [{ k: 'base', l: 'Basiswährung', t: 'sel', o: ['CHF', 'EUR', 'USD'].map(c => [c, c]) }, { k: 'mainPerson', l: 'Wer kümmert sich um die Finanzen?', t: 'sel', o: db.persons.map(p => [p.id, p.name]) },
      { k: 'cap', l: 'Vorsorgekapital mitzählen', t: 'sel', o: yn }, { k: 'ann', l: 'Barwert künftiger Renten mitzählen', t: 'sel', o: yn, h: 'Grobe Schätzung. Die Rente gehört dir nicht als Vermögen.' },
      { k: 'discount', l: 'Abzinsung der Renten in %', t: 'num', req: true }, { k: 'lifeAge', l: 'Renten rechnen bis Alter', t: 'num', req: true }, { k: 'optionTax', l: 'Steuersatz auf Optionen in %', t: 'num', h: 'In der Schweiz ist der Gewinn bei Ausübung voll als Einkommen steuerbar. Grenzsteuersatz eintragen, auf Wunsch samt Sozialabgaben.' }, { k: 'autoRefresh', l: 'Kurse beim Öffnen holen', t: 'sel', o: yn }, { k: 'lockMin', l: 'Sperren nach Minuten', t: 'num', req: true }],
      { ...s, cap: s.countCapital ? 'ja' : 'nein', ann: s.countAnnuity ? 'ja' : 'nein' }, ({ cap, ann, ...d }) => {
        if (d.optionTax != null && !(d.optionTax >= 0 && d.optionTax <= 100)) return 'Steuersatz muss zwischen 0 und 100 liegen.';
        if (!(d.lockMin >= 1)) return 'Sperren nach mindestens 1 Minute.'; if (!(d.discount > -50)) return 'Abzinsung ist zu niedrig.';
        Object.assign(s, d, { countCapital: cap === 'ja', countAnnuity: ann === 'ja' }); live().forEach(i => C.record(db, i)); commit();
      });
  },
  backup: async () => {
    await queue; const v = await api('vault');
    if (v.rev !== rev) throw new Error('Daten wurden in einem anderen Fenster geändert. Bitte neu laden und dann sichern.');
    const files = [], missing = [];
    for (const d of db.docs) try { files.push({ id: d.id, data: (await api('file?id=' + d.id, { raw: true })).body }); } catch (e) { if (e.status !== 404) throw e; missing.push(d.name); }
    download(pack(v.body, files), `sicherung-${today()}.fintracker.json`);
    if (missing.length) alert(`Diese Dokumente fehlen im Ordner data/files und sind nicht in der Sicherung: ${missing.join(', ')}`);
  },
  restore: restoreFile,
  plain: () => { if (confirm('Diese Datei enthält alle Finanzdaten und Passwörter lesbar, ohne Passwortschutz. Dokumente sind nicht enthalten. Trotzdem exportieren?')) download([JSON.stringify(db, null, 2)], `klartext-${today()}.fintracker.json`); },
  password: () => openForm('Passwort ändern', [{ k: 'old', l: 'Aktuelles Passwort', t: 'pw', auto: 'current-password', req: true }, ...PW2], {}, async d => {
    const e = checkPw(d); if (e) return e;
    await queue; try { await unseal(d.old, (await api('vault')).body); } catch { return 'Aktuelles Passwort ist falsch.'; }
    key = await newKey(d.pw); await save(); if (dirty) return 'Nicht gespeichert. Das alte Passwort gilt weiter, solange nicht gespeichert wurde.'; toast('Passwort geändert. Ältere Sicherungen brauchen weiter das alte Passwort.');
  }),
  async search(b, btn) {
    const q = readForm().symbol, hits = $('#hits'); if (!q || q.length < 2) return hits.textContent = 'Bitte ISIN, Name oder Symbol eingeben.';
    btn.disabled = true; hits.textContent = 'Suche …';
    try {
      const { body } = await api('search?q=' + encodeURIComponent(q));
      hits.innerHTML = body.map(h => `<button type="button" data-act="hit" data-s="${esc(h.symbol)}" data-kind="${esc(h.kind)}" data-name="${esc(h.name)}">${esc(h.name)}<br><small>${esc(h.symbol)}, ${esc(h.exchange)}</small></button>`).join('') || 'Nichts gefunden. Symbol leer lassen und Kurs von Hand eintragen geht auch.';
    } catch (e) { hits.textContent = e.message; }
    btn.disabled = false;
  },
  async hit(b) {
    const mine = form, d = readForm(), typed = d.symbol; $('#hits').textContent = 'Hole Kurs …';
    try {
      const { body: q } = await api('quote?s=' + encodeURIComponent(b.s)); if (form !== mine) return;
      if (/^[A-Z]{2}[A-Z0-9]{9}\d$/i.test(typed)) d.ref = typed.toUpperCase();
      Object.assign(d, { symbol: b.s, name: d.name || b.name, ccy: q.currency, price: q.price, kind: { ETF: 'etf', MUTUALFUND: 'fonds', CRYPTOCURRENCY: 'krypto', EQUITY: ['rsu', 'option'].includes(d.kind) ? d.kind : 'aktie' }[b.kind] || 'andere' });
      form.touched = true; drawForm(); dlg.querySelector('[name=qty]')?.focus();
    } catch (e) { $('#hits').textContent = e.message; }
  },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) Promise.resolve(ACT[b.dataset.act]?.(b.dataset, b)).catch(x => toast(x.message)); });
document.addEventListener('change', e => {
  const c = e.target.dataset.change; if (!c) return;
  if (c === 'done') { db.emergency.tasks.find(t => t.id === e.target.dataset.id).done = e.target.checked; save(); } else view[c] = e.target.value;
  render();
});
addEventListener('hashchange', () => { if (form && dlg.open) closeForm(); render(); });
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => db && drawCharts(), 150); });
addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });

/* ---------- Sperre und Start ---------- */
for (const t of ['pointerdown', 'keydown', 'pointermove', 'wheel']) addEventListener(t, () => lastActive = Date.now(), { passive: true });
setInterval(() => { if (db && !dirty && Date.now() - lastActive > db.settings.lockMin * 60e3) location.reload(); }, 5000);

function start(r) {
  ({ db, k: key } = r); db.logins ??= []; db.docs ??= []; // ältere Tresore
  for (const i of db.items) if (i.model === 'pg') i.model = 'firma'; // früherer Schlüssel
  for (const l of db.logins) l.via ??= l.secret || l.codes ? 'hier' : 'pm';
  live().forEach(i => C.record(db, i)); render();
  if (db.settings.autoRefresh === 'ja' && (!db.settings.lastRefresh || Date.now() - Date.parse(db.settings.lastRefresh) > 6 * 3600e3)) refresh(true);
}
function emptyDb(name, birth) {
  const id = uid();
  return { v: 1, persons: [{ id, name, birth }], items: [], logins: [], docs: [], fx: {}, hpi: {}, metals: {}, log: [], errors: [],
    settings: { base: 'CHF', mainPerson: id, countCapital: true, countAnnuity: false, discount: 1.5, lifeAge: 87, autoRefresh: 'ja', lockMin: 15 },
    emergency: { contacts: [], info: {}, tasks: TASKS.map(([phase, title, text]) => ({ id: uid(), phase: String(phase), title, text, done: false })) } };
}
const field = (n, l, t, extra = '', h = '') => `<label class="f"><span>${l}</span><input name="${n}" type="${t}" ${extra}>${h ? `<small>${h}</small>` : ''}</label>`;
async function boot() {
  let vault;
  try { const r = await api('vault'); vault = r.body; rev = r.rev; }
  catch (e) { app.innerHTML = `<div class="lock"><div class="panel"><h1>FinTracker</h1><p>${esc(e.message)}</p></div></div>`; return; }
  app.innerHTML = `<div class="lock"><form class="panel" id="gate"><h1>FinTracker</h1>${vault
    ? field('pw', 'Passwort', 'password', 'autocomplete="current-password" required autofocus')
    : `<p>Alle Angaben werden mit deinem Passwort verschlüsselt und bleiben auf diesem Gerät.</p>${field('name', 'Dein Name', 'text', 'required autofocus')}${field('birth', 'Geburtsdatum', 'date', 'required', 'Für die Pensionsberechnung')}${field('pw', 'Passwort', 'password', 'autocomplete="new-password" required', 'Mindestens 12 Zeichen. Ohne Passwort sind die Daten nicht wiederherstellbar. Aufschreiben und sicher verwahren, zum Beispiel im Safe.')}${field('pw2', 'Passwort wiederholen', 'password', 'autocomplete="new-password" required')}`}
    <p class="err" role="alert"></p><div class="row"><button class="primary">${vault ? 'Entsperren' : 'Tresor anlegen'}</button>${vault ? '' : '<button type="button" data-act="restore">Sicherung einspielen</button>'}</div></form></div>`;
  const gate = $('#gate'); gate.querySelector('input').focus();
  gate.addEventListener('submit', async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(gate)), err = gate.querySelector('.err'), btn = gate.querySelector('.primary');
    err.textContent = ''; btn.disabled = true;
    try {
      if (vault) { let r; try { r = await unseal(d.pw, vault); } catch { throw new Error('Passwort falsch.'); } start(r); }
      else { const x = checkPw(d); if (x) throw new Error(x); const k = await newKey(d.pw), fresh = emptyDb(d.name.trim(), d.birth); await put(await seal(k, fresh)); start({ db: fresh, k }); }
    } catch (x) { err.textContent = x.message; btn.disabled = false; }
  });
}
boot();
