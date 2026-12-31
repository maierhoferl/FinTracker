// Reine Rechenfunktionen, ohne DOM. Geprüft durch test.mjs.
import { tr } from './i18n.js';
export const OZ = 31.1034768;
export const AT_CREDIT = 0.0178; // Kontoprozentsatz Pensionskonto

export const today = () => new Date().toLocaleDateString('sv-SE');
export const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const yearsBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / (365.25 * 864e5);
const n = v => Number(v) || 0;

/* ---------- Währung ---------- */
export function fxAt(db, d) {
  for (let i = 0, k = d; i < 10; i++, k = addDays(k, -1)) if (db.fx[k]) return db.fx[k]; // Regelfall ohne Sortieren
  const keys = Object.keys(db.fx).sort();
  return db.fx[keys.findLast(k => k <= d) ?? keys[0]];
}
// NaN, wenn der Wechselkurs fehlt: niemals still mit 0 oder 1 rechnen.
export function conv(db, amount, from, to = db.settings.base, d = today()) {
  if (from === to || amount === 0) return amount;
  const r = fxAt(db, d);
  return r?.[from] && r?.[to] ? amount / r[from] * r[to] : NaN;
}

/* ---------- Vorsorge ---------- */
export function futureValue(capital, yearly, ratePct, years) {
  const r = ratePct / 100, g = (1 + r) ** years;
  return capital * g + yearly * (r ? (g - 1) / r : years);
}
export function presentValue(annual, yearsToStart, yearsPaid, ratePct) {
  const r = ratePct / 100, m = Math.max(0, yearsPaid);
  return annual * (r ? (1 - (1 + r) ** -m) / r : m) * (1 + r) ** -Math.max(0, yearsToStart);
}
export const personOf = (db, id) => db.persons.find(p => p.id === id);
export function pensionStart(db, it) {
  if (it.start) return it.start;
  const b = personOf(db, it.owner)?.birth;
  return b ? `${+b.slice(0, 4) + 65}${b.slice(4) === '-02-29' ? '-03-01' : b.slice(4)}` : null;
}
const CAPITAL_MODELS = ['bvg', 'firma', '3a', 'bvk'];
export const pensionKind = it => CAPITAL_MODELS.includes(it.model) && n(it.capital) > 0 ? 'capital' : 'annuity';

// projected: Kapital bei Pensionsbeginn; annual: erwartete Jahresrente; accrued: bereits erworbene Jahresrente
export function pension(db, it, d = today()) {
  const start = pensionStart(db, it);
  const years = start ? Math.max(0, yearsBetween(d, start)) : 0;
  const out = { start, years, projected: 0, annual: 0, accrued: 0, payments: 12 };
  if (CAPITAL_MODELS.includes(it.model)) {
    out.projected = futureValue(n(it.capital), n(it.contrib), n(it.rate), years);
    if (it.model === 'bvg' || it.model === 'firma') out.annual = n(it.fixedAnnual) || out.projected * n(it.convRate) / 100;
    out.accrued = n(it.fixedAnnual);
  } else if (it.model === 'at') {
    const adj = 1 + n(it.adjust) / 100;
    out.payments = 14;
    out.annual = futureValue(n(it.credit), n(it.contribBase) * AT_CREDIT, n(it.rate), years) * adj;
    out.accrued = n(it.credit) * adj;
  } else {
    out.payments = n(it.payments) || (it.model === 'ahv' ? 13 : 12);
    out.annual = out.accrued = n(it.monthly) * out.payments;
  }
  out.monthly = out.annual / out.payments;
  return out;
}
function annuityValue(db, it, d) {
  const p = pension(db, it, d), birth = personOf(db, it.owner)?.birth;
  if (!birth || !p.start) return NaN;
  const end = db.settings.lifeAge - yearsBetween(birth, d);
  return presentValue(p.accrued, p.years, end - p.years, db.settings.discount);
}

/* ---------- Immobilien ---------- */
export const quarter = d => `${d.slice(0, 4)}-Q${Math.ceil(+d.slice(5, 7) / 3)}`;
export function hpiFactor(series, valuationDate) {
  const keys = Object.keys(series || {}).sort();
  if (!keys.length || !valuationDate) return 1;
  const from = keys.findLast(k => k <= quarter(valuationDate)) ?? keys[0];
  return series[keys.at(-1)] / series[from];
}
export const hpiKey = it => it.region && it.region !== 'none' ? `${it.region}-${it.kind === 'haus' ? 'EH' : 'EW'}` : null;

/* ---------- Schulden ---------- */
// ponytail: lineare Tilgung pro Tag statt echter Raten; Annuitätenplan ergänzen, falls es genauer sein muss
export const debtBalance = (it, d = today()) => Math.max(0, n(it.balance) - n(it.amort) * Math.max(0, it.asof ? yearsBetween(it.asof, d) : 0));

/* ---------- Mitarbeiteroptionen ---------- */
// Vor „Ausübbar ab“ gesperrt. Der Gewinn bei Ausübung ist in der Schweiz voll als Einkommen steuerbar.
// ponytail: ein Steuersatz für alle Optionen; pro Person führen, falls die Sätze abweichen
export function option(db, it, d = today()) {
  const gross = n(it.qty) * Math.max(0, (it.price == null ? NaN : +it.price) - n(it.strike)), tax = gross * n(db.settings.optionTax) / 100;
  return { locked: !!it.vest && it.vest > d, gross, tax, net: gross - tax };
}

/* ---------- Wert einer Anlage ---------- */
// → { v: Betrag, c: Währung, q?: Stückzahl } oder null, wenn der Typ keinen Vermögenswert hat
export function value(db, it, d = today()) {
  const c = it.ccy;
  switch (it.type) {
    case 'konto': return { v: n(it.balance), c };
    case 'depot': return { v: n(it.balance), c, ...(it.kind === 'robo' && it.paid != null ? { p: n(it.paid) } : {}) }; // p: netto eingezahlt
    case 'wertpapier': {
      const q = n(it.qty), p = it.price == null ? NaN : +it.price;
      if (!q) return { v: 0, c, q };
      if (it.kind === 'anleihe') return { v: q * p / 100, c, q };
      if (it.kind === 'option') { const o = option(db, it, d); return o.locked ? { v: 0, c, q: 0 } : { v: o.net, c, q }; }
      return { v: q * p, c, q };
    }
    case 'wertgegenstand': {
      const q = it.qty == null ? 1 : n(it.qty);
      if (it.valuation === 'metall') return { v: q * n(it.fine) / OZ * (db.metals[it.metal]?.usd ?? NaN) * (1 + n(it.premium) / 100), c: 'USD', q };
      return { v: q * n(it.value), c, q };
    }
    case 'immobilie': return { v: n(it.value) * hpiFactor(db.hpi[hpiKey(it)], it.asof) * (it.share == null ? 1 : it.share / 100), c };
    case 'schuld': return { v: -debtBalance(it, d), c };
    case 'versicherung': return { v: n(it.surrender), c };
    case 'pension': return pensionKind(it) === 'capital' ? { v: n(it.capital), c } : { v: annuityValue(db, it, d), c };
  }
  return null;
}
export const CLASS_OF = { konto: 'konto', depot: 'wertpapier', wertpapier: 'wertpapier', immobilie: 'immobilie', pension: 'vorsorge', versicherung: 'vorsorge', wertgegenstand: 'wertgegenstand', schuld: 'schuld' };
export function counts(db, it) {
  if (!CLASS_OF[it.type]) return false;
  if (it.type !== 'pension') return true;
  return pensionKind(it) === 'capital' ? db.settings.countCapital : db.settings.countAnnuity;
}
export const isOpen = (it, d = today()) => !it.closed || it.closed > d;

/* ---------- Verlauf ---------- */
export function setHistory(it, entry) {
  it.history = (it.history || []).filter(h => h.d !== entry.d).concat(entry).sort((a, b) => a.d < b.d ? -1 : 1);
}
// Schreibt den heutigen Wert fort, nur wenn er sich geändert hat.
export function record(db, it, d = today()) {
  if (!isOpen(it, d)) return;
  const x = value(db, it, d);
  if (!x || !Number.isFinite(x.v)) return;
  const last = it.history?.at(-1);
  if (last && same(last, x)) return;
  setHistory(it, { d, ...x });
}
const same = (a, b) => Math.abs(a.v - b.v) < 0.005 && a.c === b.c && a.q === b.q && a.p === b.p;
export const balanceKey = it => it.type === 'pension' ? (pensionKind(it) === 'capital' ? 'capital' : null) : ['konto', 'depot', 'schuld'].includes(it.type) ? 'balance' : null;
// Trägt einen Stand per Datum d ein. Gibt es schon einen neueren, ergänzt er nur den Verlauf (→ false).
export function setBalance(db, it, v, d = today(), paid = null) {
  const repaid = it.type === 'schuld' && n(it.amort) > 0; // Einträge nach „Restschuld per“ sind nur berechnet
  if (repaid ? d < (it.asof || '') : it.history?.some(h => h.d > d)) {
    setHistory(it, { d, v: it.type === 'schuld' ? -Math.abs(v) : v, c: it.ccy, ...(paid == null ? {} : { p: paid }) });
    return false;
  }
  it[balanceKey(it)] = v; it.touched = d;
  if (paid != null) it.paid = paid;
  if (it.type === 'schuld') it.asof = d;
  if (repaid) it.history = (it.history || []).filter(h => h.d <= d);
  record(db, it, d); if (repaid) record(db, it);
  return true;
}
// Tageswerte [[Datum, …]] aufsteigend: das letzte Jahr täglich, davor nur der letzte Tag je Woche.
export function thin(days, d = today()) {
  const from = addDays(d, -366), week = x => Math.floor((Date.parse(x) / 864e5 + 3) / 7);
  return days.filter(([x], i) => x >= from || !days[i + 1] || week(days[i + 1][0]) !== week(x));
}
// Füllt Lücken im Verlauf eines Wertpapiers mit Schlusskursen und der Stückzahl von damals. Vorhandene Einträge bleiben.
export function fillHistory(db, it, closes, currency, d = today()) {
  for (const [x, price] of thin(closes, d)) {
    const h = x < d && entryAt(it, x);
    if (!h || h.d === x || h.c !== currency) continue;
    // Gesperrte Optionen stehen mit Stückzahl 0 im Verlauf
    const e = value(db, { ...it, ccy: h.c, price, qty: it.kind === 'option' ? h.q || it.qty : h.q }, x);
    if (Number.isFinite(e.v) && !same(h, e)) setHistory(it, { d: x, ...e });
  }
}
export const entryAt = (it, d) => isOpen(it, d) ? it.history?.findLast(h => h.d <= d) : undefined;
export function baseAt(db, it, d) {
  const h = entryAt(it, d);
  return h ? conv(db, h.v, h.c, db.settings.base, d) : 0;
}
// Summe, plus Namen der Anlagen, die mangels Kurs fehlen
export function total(db, items, d = today()) {
  let sum = 0; const missing = [];
  for (const it of items) { const v = baseAt(db, it, d); Number.isFinite(v) ? sum += v : missing.push(it.name); }
  return { sum, missing };
}
// extra: weitere Tage, an denen sich der Wert ändert (Wechselkurse)
export function datesIn(items, from, to, extra = []) {
  const s = new Set([to, ...extra.filter(d => d >= from && d <= to)]);
  let first = to;
  for (const it of items) for (const h of it.history || []) { if (h.d < first) first = h.d; if (h.d >= from && h.d <= to) s.add(h.d); }
  for (const it of items) if (it.closed >= from && it.closed <= to) s.add(it.closed);
  s.add(first > from ? first : from);
  const all = [...s].sort(), step = Math.ceil(all.length / 400);
  return all.filter((_, i) => i % step === 0 || i === all.length - 1);
}

// Zerlegt die Veränderung zwischen zwei Tagen: Zu-/Abgang, Wertentwicklung, Währung (alles in Basiswährung)
export function change(db, it, d1, d2) {
  const a = entryAt(it, d1), b = entryAt(it, d2), base = db.settings.base;
  const v1 = baseAt(db, it, d1), v2 = baseAt(db, it, d2), out = { v1, v2, flow: 0, perf: 0, fx: 0, total: v2 - v1 };
  const first = it.history?.[0]?.d;
  if (!a && b && first > d1) { const c = change(db, it, first, d2); return { ...c, v1, flow: c.v1 + c.flow, total: v2 }; } // erst im Zeitraum erfasst
  if (!a || !b) { out.flow = v2 - v1; return out; }
  if (a.c !== b.c) { out.perf = v2 - v1; return out; }
  out.fx = conv(db, a.v, a.c, base, d2) - v1;
  const diff = x => conv(db, x, b.c, base, d2);
  if (a.p != null && b.p != null) { out.flow = diff(b.p - a.p); out.perf = diff(b.v - a.v) - out.flow; }
  else if (['konto', 'depot', 'schuld'].includes(it.type)) out.flow = diff(b.v - a.v);
  else if (it.kind === 'option' && !a.q !== !b.q) out.flow = diff(b.v - a.v); // Frei geworden oder gesperrt ist kein Kursgewinn
  else if (a.q && b.q) { out.flow = diff((b.q - a.q) * (b.v / b.q)); out.perf = diff(a.q * (b.v / b.q - a.v / a.q)); }
  else out.perf = diff(b.v - a.v);
  return out;
}

/* ---------- Laufende Einnahmen und Ausgaben pro Jahr ---------- */
// dead: Personen-ID → Sicht der Familie nach dem Todesfall
export function cashflow(db, { dead = null, d = today() } = {}) {
  const rows = [];
  const add = (it, label, amount, c = it.ccy) => { if (amount) rows.push({ id: it.id, name: it.name, label, amount, base: conv(db, amount, c, db.settings.base, d) }); };
  for (const it of db.items) {
    if (!isOpen(it, d)) continue;
    const gone = dead && it.owner === dead;
    const active = (!it.start || it.start <= d) && (!it.end || it.end >= d);
    switch (it.type) {
      case 'einkommen': if (active && !(gone && it.survives !== 'ja')) add(it, 'Einkommen', n(it.amount) * n(it.perYear)); break;
      case 'ausgabe': if (active) add(it, 'Fixkosten', -n(it.amount) * n(it.perYear)); break;
      case 'konto': add(it, 'Zinsen', n(it.balance) * n(it.rate) / 100); break;
      case 'wertpapier': add(it, 'Ausschüttung', n(it.qty) * n(it.dividend)); break;
      case 'immobilie':
        if (it.usage === 'vermietet') add(it, 'Miete', n(it.rent) * 12);
        add(it, 'Nebenkosten', -n(it.costs)); break;
      case 'schuld': {
        const b = debtBalance(it, d);
        add(it, 'Zinsen', -b * n(it.rate) / 100); add(it, 'Tilgung', -Math.min(b, n(it.amort))); break;
      }
      case 'versicherung': if (!gone && active) add(it, 'Prämie', -n(it.premium)); break;
      case 'pension': {
        const p = pension(db, it, d);
        if (gone) { add(it, 'Partnerrente', n(it.survivor)); add(it, 'Kinderrenten', n(it.orphan)); }
        else if (p.start && p.start <= d) add(it, 'Rente', p.annual);
      }
    }
  }
  const sum = f => rows.filter(f).reduce((s, r) => s + r.base, 0);
  return { rows, income: sum(r => r.amount > 0), costs: sum(r => r.amount < 0) };
}
// Einmalzahlungen im Todesfall und sofort verfügbares Geld
export function deathCase(db, dead, d = today()) {
  const open = db.items.filter(it => isOpen(it, d));
  const lump = open.filter(it => it.owner === dead && n(it.deathSum))
    .map(it => ({ id: it.id, name: it.name, base: conv(db, n(it.deathSum), it.ccy, db.settings.base, d) }));
  const accounts = open.filter(it => it.type === 'konto' && ['gemeinsam', 'vollmacht'].includes(it.access));
  const cash = accounts.reduce((s, it) => s + conv(db, n(it.balance), it.ccy, db.settings.base, d), 0);
  const cf = cashflow(db, { dead, d }), monthly = (cf.income + cf.costs) / 12;
  return { lump, accounts, cash, cf, monthly, months: monthly < 0 ? cash / -monthly : Infinity };
}

/* ---------- Zugänge ---------- */
// Zugangsdaten stehen nur in db.logins, eine Anlage merkt sich die id. Im Formular der Anlage heißen die Felder l_*.
export const LOGIN_PART = ['url', 'via', 'user', 'secret', 'codes'];
export const loginDraft = l => ({ login: l?.id || '', ...Object.fromEntries(LOGIN_PART.map(k => ['l_' + k, l?.[k] || (k === 'via' ? 'pm' : '')])) });
// Früher gab es genau einen Passwort-Manager (pmName, pmUrl), jetzt eine Liste.
export function listManagers(s, id) {
  s.managers ??= s.pmName || s.pmUrl ? [{ id, name: s.pmName || s.pmUrl, url: s.pmUrl || '' }] : [];
  delete s.pmName; delete s.pmUrl;
}
// Nimmt die l_*-Felder aus dem Entwurf und schreibt sie in den gewählten oder einen neuen Zugang.
export function takeLogin(db, d, fresh) {
  const v = {};
  for (const k of LOGIN_PART) { v[k] = d['l_' + k] ?? ''; delete d['l_' + k]; }
  let l = db.logins.find(x => x.id === d.login);
  if (!l && (v.url || v.user || v.secret || v.codes)) db.logins.push(l = { address: '', note: '', ...fresh });
  if (l) Object.assign(l, v);
  d.login = l?.id || '';
}

/* ---------- IBAN ---------- */
// ponytail: Längen nur für Europa. Andere Länder prüft allein die Prüfziffer; bei Bedarf hier ergänzen.
const IBAN_LEN = { AD: 24, AL: 28, AT: 20, BA: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GI: 23, GL: 18, GR: 27, HR: 21, HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, RS: 22, SE: 24, SI: 19, SK: 24, SM: 27, TR: 26, UA: 29, VA: 22, XK: 20 };
// Liefert { text, error }. Was nicht wie eine IBAN aussieht, gilt als Kontonummer und bleibt unverändert.
export function iban(input) {
  const text = String(input ?? '').trim(), s = text.toUpperCase().replace(/^IBAN\b:?/, '').replace(/[\s.-]/g, ''), len = IBAN_LEN[s.slice(0, 2)];
  if (!/^[A-Z]{2}[\dO]{2}/.test(s) || (!len && (s.length < 15 || s.length > 34))) return { text, error: '' };
  if (!/^[A-Z]{2}\d{2}[A-Z\d]*$/.test(s)) return { text, error: tr('Die IBAN enthält ungültige Zeichen. Nach dem Ländercode folgen zwei Ziffern, danach nur Buchstaben und Ziffern.') };
  if (len && s.length !== len) return { text, error: tr('Eine IBAN mit {0} hat {1} Zeichen, eingegeben sind {2}.', s.slice(0, 2), len, s.length) };
  // ISO 7064 Mod 97-10: erste vier Zeichen ans Ende, Buchstaben als 10 bis 35
  const digits = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55);
  if (BigInt(digits) % 97n !== 1n) return { text, error: tr('Die Prüfziffer der IBAN stimmt nicht. Bitte auf Tippfehler prüfen.') };
  return { text: s.replace(/(.{4})(?=.)/g, '$1 '), error: '' };
}
