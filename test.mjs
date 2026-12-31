// Prüft Rechenkern, Verschlüsselung und Server. Start: node test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import * as C from './public/calc.js';
import * as S from './public/schema.js';
import { DICT, LANGS, setLang, tr } from './public/i18n.js';
import { newKey, seal, open, sealFile, openFile, pack, unpack } from './public/crypto.js';

const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const T = C.today();
const db = {
  settings: { base: 'CHF', countCapital: true, countAnnuity: false, discount: 0, lifeAge: 85 }, persons: [{ id: 'a', birth: '1980-02-29' }], items: [],
  fx: { '2026-01-01': { CHF: 1, EUR: 1, USD: 1.25 }, '2026-06-01': { CHF: 1, EUR: 1.1, USD: 1.25 } }, metals: { XAU: { usd: 3110.34768 } }, hpi: { 'GE-EW': { '2024-Q1': 100, '2026-Q3': 110 } },
};
// Währung
near(C.conv(db, 110, 'EUR', 'CHF', '2026-07-01'), 100); near(C.conv(db, 100, 'EUR', 'CHF', '2025-01-01'), 100);
assert.ok(Number.isNaN(C.conv(db, 1, 'XXX')));
// Anlagen
near(C.value(db, { type: 'wertpapier', qty: 10, price: 5, ccy: 'USD' }).v, 50);
near(C.value(db, { type: 'wertpapier', kind: 'anleihe', qty: 10000, price: 98, ccy: 'CHF' }).v, 9800);
near(C.value(db, { type: 'wertpapier', kind: 'option', qty: 10, price: 90, strike: 100, ccy: 'USD' }).v, 0);
// Optionen: gesperrt zählt nicht, danach abzüglich Steuer
const op = { type: 'wertpapier', kind: 'option', qty: 10, price: 150, strike: 100, vest: '2026-06-01', ccy: 'USD' }, taxed = { ...db, settings: { ...db.settings, optionTax: 40 } };
assert.deepEqual(C.value(taxed, op, '2026-05-31'), { v: 0, c: 'USD', q: 0 });
near(C.value(taxed, op, '2026-06-01').v, 300); near(C.value(taxed, { ...op, vest: '' }).v, 300); near(C.value(db, op, '2026-06-01').v, 500);
assert.deepEqual(C.option(taxed, op, '2026-05-31'), { locked: true, gross: 500, tax: 200, net: 300 });
near(C.value(taxed, { ...op, kind: 'rsu' }, '2026-05-31').v, 1500);
const freed = C.change(db, { type: 'wertpapier', kind: 'option', history: [{ d: '2026-01-01', v: 0, c: 'CHF', q: 0 }, { d: '2026-06-01', v: 300, c: 'CHF', q: 10 }] }, '2026-01-01', '2026-06-01');
near(freed.flow, 300); near(freed.perf, 0);
assert.ok(Number.isNaN(C.value(db, { type: 'wertpapier', qty: 1, price: null }).v));
near(C.value(db, { type: 'wertgegenstand', valuation: 'metall', metal: 'XAU', fine: 10, qty: 2, premium: 5 }).v, 2100);
near(C.value(db, { type: 'immobilie', value: 1e6, asof: '2024-02-10', region: 'GE', kind: 'wohnung', share: 50, ccy: 'CHF' }).v, 550000);
near(C.debtBalance({ balance: 100000, amort: 10000, asof: '2024-01-01' }, '2026-01-01'), 80000, 20);
// Vorsorge
near(C.futureValue(1000, 100, 0, 5), 1500); near(C.futureValue(1000, 100, 10, 2), 1420); near(C.presentValue(100, 0, 2, 10), 173.55);
assert.equal(C.pensionStart(db, { owner: 'a' }), '2045-03-01');
near(C.pension(db, { model: 'at', credit: 14000, owner: 'a', start: '2020-01-01' }).monthly, 1000);
near(C.pension(db, { model: 'at', credit: 0, contribBase: 50000, start: '2030-01-01' }, '2029-01-01').annual, 890, 1);
near(C.pension(db, { model: 'bvg', capital: 100000, convRate: 5, start: '2020-01-01' }).annual, 5000);
// Verlauf und Zerlegung
const it = { type: 'wertpapier', history: [{ d: '2026-01-01', v: 100, c: 'EUR', q: 10 }, { d: '2026-06-01', v: 240, c: 'EUR', q: 20 }] };
const ch = C.change(db, it, '2026-01-01', '2026-06-01');
near(ch.flow, 120 / 1.1); near(ch.perf, 20 / 1.1); near(ch.fx, 100 / 1.1 - 100); near(ch.flow + ch.perf + ch.fx, ch.total);
assert.equal(C.baseAt(db, { ...it, closed: '2026-06-01' }, '2026-06-01'), 0);
assert.equal(C.baseAt(db, it, '2025-12-31'), 0);
// Robo-Advisor: Einzahlungen sind kein Gewinn, Kursgewinne keine Einzahlung
const robo = { type: 'depot', kind: 'robo', ccy: 'CHF', balance: 10500, paid: 10000 };
C.record(db, robo, '2026-01-10'); C.setBalance(db, robo, 12800, '2026-02-10', 12000);
assert.deepEqual(robo.history, [{ d: '2026-01-10', v: 10500, c: 'CHF', p: 10000 }, { d: '2026-02-10', v: 12800, c: 'CHF', p: 12000 }]);
const rc = C.change(db, robo, '2026-01-10', '2026-02-10'); near(rc.flow, 2000); near(rc.perf, 300); near(rc.total, 2300);
C.setBalance(db, robo, 12800, '2026-03-10', 12100); near(C.change(db, robo, '2026-02-10', '2026-03-10').perf, -100); // gleicher Wert, neue Einzahlung
// Erst im Zeitraum erfasst: der erste Wert ist Zugang, danach zählt die Entwicklung
const nw = C.change(db, robo, '2025-12-01', '2026-02-10'); near(nw.flow, 12500); near(nw.perf, 300); near(nw.v1, 0); near(nw.flow + nw.perf + nw.fx, nw.total);
// Älterer Kontostand ergänzt nur den Verlauf, der neueste gilt auch heute
const kt = { type: 'konto', ccy: 'CHF', balance: 100, history: [{ d: '2026-03-01', v: 100, c: 'CHF' }] };
assert.equal(C.setBalance(db, kt, 70, '2026-02-01'), false); assert.equal(kt.balance, 100); assert.deepEqual(kt.history.map(h => h.v), [70, 100]);
assert.equal(C.setBalance(db, kt, 130, '2026-04-01'), true); assert.equal(kt.balance, 130); assert.equal(kt.history.at(-1).d, '2026-04-01');
// Kredit mit Tilgung: berechnete Werte nach dem Auszug werden ersetzt
const kr = { type: 'schuld', ccy: 'CHF', balance: 1000, amort: 100, asof: '2024-01-01', history: [{ d: '2024-01-01', v: -1000, c: 'CHF' }, { d: '2025-01-01', v: -900, c: 'CHF' }] };
assert.equal(C.setBalance(db, kr, 800, '2024-06-01'), true); assert.equal(kr.asof, '2024-06-01'); assert.deepEqual(kr.history.map(h => h.d), ['2024-01-01', '2024-06-01', T]);
// Kurse nachtragen: Lücken füllen, Stückzahl von damals, vorhandene Einträge, heute und Zeit vor dem Kauf bleiben
const wp = { type: 'wertpapier', ccy: 'USD', qty: 20, price: 9, history: [{ d: '2026-01-05', v: 50, c: 'USD', q: 10 }, { d: '2026-01-08', v: 120, c: 'USD', q: 20 }] };
const closes = [['2026-01-02', 1], ['2026-01-05', 1], ['2026-01-06', 6], ['2026-01-07', 6], ['2026-01-08', 1], ['2026-01-09', 7], ['2026-01-12', 8]];
C.fillHistory(db, wp, closes, 'USD', '2026-01-12');
assert.deepEqual(wp.history.map(h => [h.d, h.v, h.q]), [['2026-01-05', 50, 10], ['2026-01-06', 60, 10], ['2026-01-08', 120, 20], ['2026-01-09', 140, 20]]);
const same = structuredClone(wp.history); C.fillHistory(db, wp, closes, 'USD', '2026-01-12'); C.fillHistory(db, wp, [['2026-01-10', 5]], 'EUR', '2026-01-12'); assert.deepEqual(wp.history, same);
const oh = { ...op, history: [{ d: '2026-05-01', v: 0, c: 'USD', q: 0 }] }; C.fillHistory(taxed, oh, [['2026-05-20', 150], ['2026-06-02', 160]], 'USD', '2026-06-05');
assert.deepEqual(oh.history, [{ d: '2026-05-01', v: 0, c: 'USD', q: 0 }, { d: '2026-06-02', v: 360, c: 'USD', q: 10 }]);
// Älter als ein Jahr: nur der letzte Tag je Woche. 2024-01-05 ist ein Freitag
assert.deepEqual(C.thin([['2024-01-04'], ['2024-01-05'], ['2024-01-08'], ['2026-01-05'], ['2026-01-06']], '2026-01-12').map(x => x[0]), ['2024-01-05', '2024-01-08', '2026-01-05', '2026-01-06']);
assert.ok(C.datesIn([kt], '2026-03-01', '2026-04-01', ['2026-02-27', '2026-03-15']).includes('2026-03-15')); assert.ok(!C.datesIn([kt], '2026-03-01', '2026-04-01', ['2026-02-27']).includes('2026-02-27'));
near(C.fxAt({ fx: { '2026-01-02': 1, '2026-01-30': 2 } }, '2026-01-29'), 1); near(C.fxAt({ fx: { '2026-01-02': 1, '2026-01-30': 2 } }, '2026-02-01'), 2);
// Todesfall
db.items = [
  { id: 1, type: 'konto', owner: 'all', access: 'gemeinsam', balance: 12000, ccy: 'CHF' }, { id: 2, type: 'einkommen', owner: 'a', amount: 9000, perYear: 12, ccy: 'CHF' },
  { id: 3, type: 'ausgabe', amount: 3000, perYear: 12, ccy: 'CHF' }, { id: 4, type: 'pension', owner: 'a', model: 'bvg', survivor: 24000, deathSum: 50000, ccy: 'CHF', start: '2050-01-01' }];
const dc = C.deathCase(db, 'a', T);
near(dc.monthly, -1000); near(dc.months, 12); near(dc.lump[0].base, 50000); near(C.cashflow(db).income, 108000);
// Verschlüsselung
const k = await newKey('korrektes passwort'), text = await seal(k, { geheim: 'Käse' });
assert.ok(!text.includes('Käse'));
assert.equal((await open('korrektes passwort', JSON.parse(text))).db.geheim, 'Käse');
await assert.rejects(open('falsch', JSON.parse(text)));
// Dokumente und Sicherungsdatei
const doc = new TextEncoder().encode('%PDF Reisepass'), sf = await sealFile(doc);
assert.ok(!Buffer.from(sf.data).includes('Reisepass'));
assert.deepEqual(new Uint8Array(await openFile(sf.key, sf.data)), doc);
await assert.rejects(openFile((await sealFile(doc)).key, sf.data));
const bad = sf.data.slice(); bad[20] ^= 1; await assert.rejects(openFile(sf.key, bad));
const id = crypto.randomUUID(), vault = JSON.parse(text), bak = new Blob(pack(vault, [{ id, data: sf.data }, { id: 'zwei', data: doc }]));
const un = await unpack(bak);
assert.deepEqual(un.vault, vault); assert.deepEqual(un.files.map(f => f.id), [id, 'zwei']);
assert.deepEqual(new Uint8Array(await un.files[0].blob.arrayBuffer()), sf.data); assert.equal(await un.files[1].blob.text(), '%PDF Reisepass');
assert.deepEqual(await unpack(new Blob([text])), { vault, files: [] }); // Sicherungen ohne Dokumente
await assert.rejects(unpack(bak.slice(0, bak.size - 1)), /unvollständig/);
await assert.rejects(unpack(new Blob(['{}'])), /keine FinTracker-Sicherung/);
// Zugänge: Daten landen nur in db.logins, nie in der Anlage
const ld = { logins: [] }, d1 = { name: 'Haushalt', login: '', l_url: 'axa.ch', l_via: 'hier', l_user: 'max', l_secret: 'geheim', l_codes: '' };
C.takeLogin(ld, d1, { id: 'l1', name: 'AXA' });
assert.deepEqual(d1, { name: 'Haushalt', login: 'l1' }); assert.equal(ld.logins[0].secret, 'geheim');
const d2 = { ...C.loginDraft(ld.logins[0]), l_url: 'axa.ch/login' }; C.takeLogin(ld, d2, { id: 'l2' });
assert.equal(ld.logins.length, 1); assert.equal(ld.logins[0].url, 'axa.ch/login'); assert.equal(ld.logins[0].name, 'AXA');
const d3 = C.loginDraft(); assert.equal(d3.l_via, 'pm'); C.takeLogin(ld, d3, { id: 'l3' }); assert.equal(d3.login, ''); assert.equal(ld.logins.length, 1);
// Passwort-Manager: der frühere einzelne Eintrag wird zur Liste, eine vorhandene Liste bleibt
const pm = { base: 'CHF', pmName: 'Bitwarden', pmUrl: 'bitwarden.com' }, none = {}; C.listManagers(pm, 'm1'); C.listManagers(pm, 'm2'); C.listManagers(none, 'm3');
assert.deepEqual(pm, { base: 'CHF', managers: [{ id: 'm1', name: 'Bitwarden', url: 'bitwarden.com' }] }); assert.deepEqual(none, { managers: [] });
// IBAN
for (const x of ['CH9300762011623852957', 'iban: ch93 0076-2011.6238 5295 7', 'CH93\u00a00076 2011 6238 5295 7']) assert.deepEqual(C.iban(x), { text: 'CH93 0076 2011 6238 5295 7', error: '' });
assert.equal(C.iban('AT611904300234573201').text, 'AT61 1904 3002 3457 3201'); assert.equal(C.iban('GB82WEST12345698765432').error, '');
assert.equal(C.iban('AE070331234567890123456').text, 'AE07 0331 2345 6789 0123 456'); // Land ohne Längenangabe
assert.match(C.iban('CH9300762011623852975').error, /Prüfziffer/); assert.match(C.iban('CH930076201162385295').error, /21 Zeichen, eingegeben sind 20/);
assert.match(C.iban('CHO300762011623852957').error, /ungültige Zeichen/); assert.match(C.iban('HC9300762011623852957').error, /Prüfziffer/);
for (const x of ['', '0240-12345678.01', 'DU1234567', 'Konto 12 bei der Bank']) assert.deepEqual(C.iban(x), { text: x, error: '' });
// Sprachen: jeder benutzte Text ist übersetzt, nichts ist verwaist, Platzhalter stimmen, kein ' oder " im HTML
const src = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8'), used = new Set(), use = x => { if (x) used.add(x); };
for (const f of ['app', 'calc', 'crypto']) for (const m of src(`./public/${f}.js`).matchAll(/\btr\((?:[^'()]*\? )?'([^'\n]+)'(?: : '([^'\n]+)')?|\b(?:l|h|sec): '([^'\n]+)'/g)) m.slice(1).forEach(use);
for (const m of src('./public/calc.js').matchAll(/add\(it, '([^']+)'/g)) use(m[1]);
for (const m of src('./server.mjs').matchAll(/HttpError\(\d+, '([^']+)'|: '(Interner Fehler)'/g)) m.slice(1).forEach(use);
for (const f of [...Object.values(S.TYPES).flatMap(t => { use(t.one); use(t.many); return t.f; }), ...S.LOGIN, ...S.INFO]) { [f.l, f.h, f.sec, f.due].forEach(use); if (f.k !== 'ccy') f.o?.forEach(o => use(o[1])); }
for (const o of [S.CLASSES, S.PHASES, S.LOGIN_KINDS, S.METALS]) Object.values(o).forEach(use);
S.TASKS.forEach(t => t.slice(1).forEach(use));
assert.deepEqual([...used].filter(x => !Object.hasOwn(DICT, x)), [], 'ohne Übersetzung'); assert.deepEqual(Object.keys(DICT).filter(x => !used.has(x)), [], 'nicht mehr benutzt');
const holes = x => (x.match(/\{\d\}|<\/?\w+>/g) || []).sort().join();
for (const [k, v] of Object.entries(DICT)) { assert.equal(v.length, 2, k); for (const x of v) { assert.ok(x && !/['"]/.test(x), k); assert.equal(holes(x), holes(k), k); } }
assert.deepEqual(Object.keys(LANGS), ['de', 'en', 'fr']);
setLang('fr'); assert.equal(tr('Kurs vom {0}', '$&'), 'Cours du $&'); assert.equal(tr('Mein Konto'), 'Mein Konto'); setLang('xx'); assert.equal(tr('Konto'), 'Account'); setLang('de'); assert.equal(tr('Konto'), 'Konto');
// Kommentare: geprüft, bis zur Freigabe verborgen, neueste zuerst, seitenweise
{
  const { default: api, check } = await import('./comments-api/index.js'), { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:'); db.exec(src('./comments-api/schema.sql'));
  const prepare = (sql, args = []) => ({ bind: (...a) => prepare(sql, a), all: async () => ({ results: db.prepare(sql).all(...args) }), first: async () => db.prepare(sql).get(...args), run: async () => db.prepare(sql).run(...args) });
  let free = true;
  const site = 'https://maierhoferl.github.io', own = 'https://mosaic.example', env = { ALLOWED_ORIGINS: `${site} ${own}`, DB: { prepare }, LIMIT: { limit: async () => ({ success: free }) } };
  const good = { name: ' Mo\u202esaic ', text: 'A <b>cat</b>\r\nfor Mum', stars: 5, lang: 'de' };
  const post = (d, origin = site) => { const body = JSON.stringify(d); return api.fetch(new Request('https://x/comments', { method: 'POST', body, headers: { origin, 'content-length': Buffer.byteLength(body) } }), env); };
  const get = async (q = '') => (await api.fetch(new Request(`https://x/comments${q}`), env)).json();
  assert.deepEqual(check(good), { name: 'Mosaic', text: 'A <b>cat</b>\nfor Mum', stars: 5, lang: 'de' });
  for (const bad of [{ stars: 0 }, { stars: 6 }, { stars: 4.5 }, { stars: '5' }, { name: ' ' }, { name: 'x'.repeat(41) }, { text: '' }, { text: 'x'.repeat(1001) }, { text: 7 }]) assert.equal((await post({ ...good, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal(check(null), null); assert.equal((await post(good, 'https://evil.example')).status, 403); assert.equal((await post(good, '')).status, 403);
  assert.equal((await post({ ...good, website: 'spam' }, own)).headers.get('access-control-allow-origin'), own); assert.equal((await post({ ...good, text: 'x'.repeat(10001) })).status, 413);
  assert.equal((await post({ ...good, website: 'spam' })).status, 201); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM comments').get().n, 0, 'decoy field');
  for (let i = 0; i < 25; i++) assert.equal((await post({ ...good, stars: i % 2 ? 5 : 4 })).status, 201);
  assert.deepEqual(await get(), { count: 0, average: null, comments: [], more: false }, 'nothing shows before approval');
  db.exec('UPDATE comments SET approved = 1 WHERE id < 25');
  const one = await get(), two = await get(`?before=${one.comments.at(-1).id}`);
  assert.equal(one.count, 24); assert.equal(one.average, 4.5); assert(one.more && !two.more); assert.deepEqual([...one.comments, ...two.comments].map(d => d.id), Array.from({ length: 24 }, (_, i) => 24 - i));
  assert(!('approved' in one.comments[0])); free = false; assert.equal((await post(good)).status, 429);

  // Mail an den Betreiber und die Seite hinter dem Link
  free = true; const mails = [], jobs = [], ctx = { waitUntil: p => jobs.push(p) };
  const send = async (d, EMAIL = { send: async m => { mails.push(m); } }) => {
    const body = JSON.stringify(d), req = new Request('https://x/comments', { method: 'POST', body, headers: { origin: site, 'content-length': Buffer.byteLength(body) } });
    const res = await api.fetch(req, { ...env, EMAIL, MAIL_FROM: 'a@x', MAIL_TO: 'b@x', REVIEW_KEY: 'k' }, ctx); await Promise.all(jobs); return res.status;
  };
  const open = (link, action) => api.fetch(new Request(link, action && { method: 'POST', body: new URLSearchParams({ action }) }), { ...env, REVIEW_KEY: 'k' });
  const state = id => db.prepare('SELECT approved FROM comments WHERE id = ?').get(id)?.approved;
  assert.equal(await send({ ...good, website: 'spam' }), 201); assert.equal(mails.length, 0, 'no mail for spam');
  assert.equal(await send(good), 201); assert.equal(mails.length, 1); assert.equal(mails[0].to, 'b@x');
  const link = mails[0].text.match(/https:\S+/)[0], id = Number(new URL(link).searchParams.get('id'));
  const html = await (await open(link)).text(); assert(!html.includes('<b>cat') && html.includes('&#60;b&#62;cat')); assert.equal(state(id), 0, 'opening the link changes nothing');
  for (const bad of [link.replace(`id=${id}`, 'id=1'), link.slice(0, -1), link.replace(/key=.*/, ''), link.replace(/key=.*/, `key=${'0'.repeat(64)}`)]) assert.equal((await open(bad, 'delete')).status, 403, bad);
  assert.equal((await api.fetch(new Request(link), env)).status, 403, 'closed without a secret');
  assert.equal((await open(link, 'x')).status, 400); assert.equal(state(id), 0); assert.equal(state(1), 1);
  assert.equal((await open(link, 'publish')).status, 200); assert.equal(state(id), 1);
  assert.equal((await open(link, 'delete')).status, 200); assert.equal(state(id), undefined); assert.equal((await open(link)).status, 404);
  const { error } = console; console.error = () => {};
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM comments').get().n, before = count();
  assert.equal(await send(good, { send: async () => { throw new Error('down'); } }), 201); assert.equal(count(), before + 1, 'kept although the mail failed'); console.error = error;
}
// Kommentarseite: jede Sprache hat jeden Text, Adresse des Speichers steht auch in der Sicherheitsregel
{
  const P = await import('./docs/comments/texts.js'), page = src('./docs/comments/index.html'), js = src('./docs/comments/comments.js'), keys = Object.keys(P.TEXTS.en).sort();
  assert.deepEqual(Object.keys(P.LANGS), Object.keys(LANGS));
  for (const l of Object.keys(P.LANGS)) { assert.deepEqual(Object.keys(P.TEXTS[l]).sort(), keys, l); for (const x of keys) assert.deepEqual(P.TEXTS[l][x].match(/\{\w+\}/g)?.sort(), P.TEXTS.en[x].match(/\{\w+\}/g)?.sort(), x); }
  for (const [, x] of (page + js).matchAll(/data-(?:t|aria)="(\w+)|\bt\('(\w+)'/g)) if (x) assert.ok(keys.includes(x), x);
  assert.ok(page.includes(`connect-src ${new URL(js.match(/API = '([^']+)'/)[1]).origin};`));
}
// Server
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fintracker-'));
process.env.PORT = '4799'; process.env.FINTRACKER_DATA = dir;
const { server, parseSnb, parseCloses } = await import('./server.mjs');
assert.deepEqual(parseSnb('"Date";"D0";"D1";"D2";"Value"\r\n"2026-Q3";"EW";"RG0";"T";"350.5"\r\n"2026-Q4";"EW";"RG0";"T";""'), { '2026-Q3': 350.5 });
// Schlusskurse: Datum am Börsenplatz (auch Sommerzeit), Pence, Lücken, Aktiensplit zurückgerechnet
const ts = d => Date.parse(d) / 1000;
assert.deepEqual(parseCloses({ meta: { currency: 'GBp', exchangeTimezoneName: 'America/New_York' }, timestamp: [ts('2026-07-01T04:00Z'), ts('2026-07-02T04:00Z'), ts('2026-07-03T04:00Z')], events: { splits: { x: { date: ts('2026-07-03T04:00Z'), numerator: 4, denominator: 1 } } }, indicators: { quote: [{ close: [100, null, 110] }] } }),
  { currency: 'GBP', days: [['2026-07-01', 4], ['2026-07-03', 1.1]] });
assert.deepEqual(parseCloses({ meta: { currency: 'USD', exchangeTimezoneName: 'UTC' }, indicators: { quote: [{}] } }).days, []);
if (!server.listening) await new Promise(r => server.once('listening', r));
const req = (p, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => {
  const r = http.request({ host: '127.0.0.1', port: 4799, path: p, method, headers: { host: 'localhost:4799', 'x-fintracker': '1', ...headers } }, s => { const c = []; s.on('data', x => c.push(x)).on('end', () => { const raw = Buffer.concat(c); ok({ status: s.statusCode, b: raw.toString(), raw, h: s.headers }); }); });
  r.on('error', no); r.end(body);
});
assert.equal((await req('/')).status, 200);
assert.equal((await req('/', { headers: { host: 'evil.example' } })).status, 403);
assert.equal((await req('/api/vault', { headers: { 'x-fintracker': '' } })).status, 403);
assert.equal((await req('/../server.mjs')).status, 404);
assert.equal((await req('/api/quote?s=../x')).status, 400);
for (const x of ['closes?s=AAPL', 'closes?s=AAPL&from=2026-99-99', 'closes?s=../x&from=2026-01-01', 'fxrange?from=latest']) assert.equal((await req('/api/' + x)).status, 400, x);
assert.equal((await req('/api/vault', { method: 'PUT', headers: { 'if-match': 'none' }, body: '{}' })).status, 400);
const p1 = await req('/api/vault', { method: 'PUT', headers: { 'if-match': 'none' }, body: text });
assert.equal(p1.status, 200);
assert.equal((await req('/api/vault', { method: 'PUT', headers: { 'if-match': 'none' }, body: text })).status, 409);
const g = await req('/api/vault'); assert.equal(g.b, text); assert.equal(g.h['x-rev'], JSON.parse(p1.b).rev);
assert.equal((await req('/api/vault', { method: 'PUT', headers: { 'if-match': g.h['x-rev'] }, body: await seal(k, {}) })).status, 200);
assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 1);
assert.equal(fs.statSync(path.join(dir, 'vault.json')).mode & 0o777, 0o600);
// Dokumente: nur UUID als Name, Inhalt bleibt Byte für Byte gleich
const f = '/api/file?id=' + id;
assert.equal((await req(f)).status, 404);
assert.equal((await req(f, { method: 'PUT', body: sf.data })).status, 200);
assert.deepEqual(new Uint8Array((await req(f)).raw), sf.data);
assert.equal(fs.statSync(path.join(dir, 'files', id)).mode & 0o777, 0o600);
for (const x of ['../vault.json', '', id + '/..']) for (const method of ['GET', 'PUT', 'DELETE']) assert.equal((await req('/api/file?id=' + encodeURIComponent(x), { method, body: method === 'PUT' ? 'x' : undefined })).status, 400);
assert.equal((await req(f, { method: 'PUT' })).status, 400);
assert.equal((await req(f, { method: 'DELETE', headers: { 'x-fintracker': '' } })).status, 403);
assert.equal((await req(f, { method: 'DELETE' })).status, 200); assert.equal((await req(f)).status, 404);
server.close(); fs.rmSync(dir, { recursive: true });
console.log('Alle Prüfungen bestanden.');
