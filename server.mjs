// FinTracker: lokaler Server. Speichert nur den verschlüsselten Tresor und holt öffentliche Kurse.
// Start: node server.mjs  (keine Abhängigkeiten)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = import.meta.dirname;
const PORT = Number(process.env.PORT || 4747);
const DATA = process.env.FINTRACKER_DATA || path.join(ROOT, 'data');
const VAULT = path.join(DATA, 'vault.json');
const BACKUPS = path.join(DATA, 'backups');
const FILES = path.join(DATA, 'files');
const KEEP_BACKUPS = 90;
const MAX_BODY = 50e6;

for (const d of [BACKUPS, FILES]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const STATIC = new Map(fs.readdirSync(path.join(ROOT, 'public')).map(f => ['/' + f, path.join(ROOT, 'public', f)]));
STATIC.set('/', path.join(ROOT, 'public', 'index.html'));

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; frame-src blob:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
};

// Meldungen übersetzt der Browser (public/i18n.js), args füllen die Platzhalter.
class HttpError extends Error { constructor(status, msg, ...args) { super(msg); this.status = status; this.args = args; } }

/* ---------- Tresor ---------- */
const revOf = buf => createHash('sha256').update(buf).digest('hex');
const readVault = () => fs.existsSync(VAULT) ? fs.readFileSync(VAULT) : null;

function writeVault(body, expectedRev) {
  let v;
  try { v = JSON.parse(body); } catch { throw new HttpError(400, 'Kein gültiges JSON'); }
  if (!['salt', 'iv', 'data'].every(k => typeof v[k] === 'string') || !Number.isInteger(v.iter)) throw new HttpError(400, 'Kein Tresor-Format');
  const old = readVault();
  if ((old ? revOf(old) : 'none') !== expectedRev) throw new HttpError(409, 'Daten wurden in einem anderen Fenster geändert');
  if (old) {
    // Erster Stand jedes Tages bleibt als Sicherung erhalten.
    const b = path.join(BACKUPS, `vault-${new Date().toLocaleDateString('sv-SE')}.json`);
    if (!fs.existsSync(b)) fs.writeFileSync(b, old, { mode: 0o600 });
    fs.readdirSync(BACKUPS).filter(f => /^vault-\d{4}-\d\d-\d\d\.json$/.test(f)).sort().slice(0, -KEEP_BACKUPS)
      .forEach(f => fs.unlinkSync(path.join(BACKUPS, f)));
  }
  writeSafe(VAULT, body);
  return revOf(Buffer.from(body));
}
function writeSafe(file, body) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w', 0o600);
  fs.writeFileSync(fd, body); fs.fsyncSync(fd); fs.closeSync(fd);
  fs.renameSync(tmp, file);
}
/* ---------- Dokumente: im Browser verschlüsselt, hier nur Bytes unter einer UUID ---------- */
function filePath(id) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id ?? '')) throw new HttpError(400, 'Ungültige Kennung');
  return path.join(FILES, id);
}

/* ---------- Öffentliche Kurse. Hinaus gehen nur Symbole, Suchtext und Datum. ---------- */
async function get(url, as = 'json') {
  let r;
  try { r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(12000) }); }
  catch { throw new HttpError(502, 'Quelle nicht erreichbar'); }
  if (r.status === 404) throw new HttpError(404, 'Nicht gefunden');
  if (!r.ok) throw new HttpError(502, 'Quelle antwortet mit {0}', r.status);
  return r[as]();
}
const MINOR = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' }; // Kurse in Pence/Cent
const check = (v, re) => { if (!re.test(v ?? '')) throw new HttpError(400, 'Ungültiger Parameter'); return v; };
const positive = n => { if (!(Number.isFinite(n) && n > 0)) throw new HttpError(502, 'Quelle liefert keinen Kurs'); return n; };

export function parseSnb(csv) {
  const out = {};
  for (const line of csv.split(/\r?\n/)) {
    const c = line.split(';').map(x => x.replace(/"/g, ''));
    const v = Number(c.at(-1));
    if (/^\d{4}-Q[1-4]$/.test(c[0]) && c.at(-1) !== '' && v > 0) out[c[0]] = v;
  }
  return out;
}

// Tägliche Schlusskurse. Yahoo rechnet Aktiensplits rückwirkend ein; hier zurück zum Kurs von damals, passend zur Stückzahl von damals.
export function parseCloses(r) {
  const { currency: c, exchangeTimezoneName: timeZone } = r.meta, minor = MINOR[c], splits = Object.values(r.events?.splits || {}), close = r.indicators?.quote?.[0]?.close || [];
  const days = (r.timestamp || []).map((t, i) => [new Date(t * 1000).toLocaleDateString('sv-SE', { timeZone }), splits.filter(s => s.date > t).reduce((p, s) => p * s.numerator / s.denominator, close[i]) / (minor ? 100 : 1)]);
  return { currency: minor || c, days: days.filter(([, p]) => Number.isFinite(p) && p > 0) };
}
const since = q => { const d = check(q.get('from'), /^\d{4}-\d\d-\d\d$/); if (!Date.parse(d)) throw new HttpError(400, 'Ungültiger Parameter'); return d; };

const MARKET = {
  async quote(q) {
    const s = check(q.get('s'), /^[A-Za-z0-9.\-=^]{1,25}$/);
    const m = (await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=1d&interval=1d`))?.chart?.result?.[0]?.meta;
    const p = positive(m?.regularMarketPrice);
    const minor = MINOR[m.currency];
    return { price: minor ? p / 100 : p, currency: minor || m.currency, time: new Date(m.regularMarketTime * 1000).toISOString(), name: m.longName || m.shortName || s, kind: m.instrumentType };
  },
  async closes(q) {
    const s = check(q.get('s'), /^[A-Za-z0-9.\-=^]{1,25}$/), from = Date.parse(since(q)) / 1000;
    const r = (await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?period1=${from}&period2=${Math.floor(Date.now() / 1000)}&interval=1d&events=split`))?.chart?.result?.[0];
    if (!r?.meta) throw new HttpError(502, 'Quelle liefert keinen Kurs');
    return parseCloses(r);
  },
  async search(q) {
    const s = check(q.get('q'), /^.{2,60}$/u);
    const r = await get(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(s)}&quotesCount=10&newsCount=0`);
    return (r.quotes || []).filter(x => x.symbol).map(x => ({ symbol: x.symbol, name: x.longname || x.shortname || x.symbol, exchange: x.exchDisp || x.exchange, kind: x.quoteType }));
  },
  async fx(q) {
    const d = check(q.get('date') || 'latest', /^(latest|\d{4}-\d\d-\d\d)$/);
    const r = await get(`https://api.frankfurter.dev/v1/${d}?base=CHF`);
    return { date: r.date, rates: { CHF: 1, ...r.rates } };
  },
  async fxrange(q) {
    const r = await get(`https://api.frankfurter.dev/v1/${since(q)}..?base=CHF`);
    return Object.entries(r.rates).sort(([a], [b]) => a < b ? -1 : 1).map(([d, x]) => [d, { CHF: 1, ...x }]);
  },
  async metal(q) {
    const m = check(q.get('m'), /^(XAU|XAG|XPT|XPD)$/);
    const r = await get(`https://api.gold-api.com/price/${m}`);
    return { usd: positive(r.price), time: r.updatedAt };
  },
  async hpi(q) {
    const r = check(q.get('r'), /^(GE|CH|AT)-(EW|EH)$/);
    const [region, kind] = r.split('-');
    let series;
    if (region === 'AT') {
      const j = await get('https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hpi_q?format=JSON&geo=AT&purchase=TOTAL&unit=I15_Q');
      series = Object.fromEntries(Object.entries(j.dimension.time.category.index).filter(([, i]) => j.value[i] > 0).map(([t, i]) => [t, j.value[i]]));
    } else {
      series = parseSnb(await get(`https://data.snb.ch/api/cube/plimoinregq/data/csv/de?dimSel=D0(${kind}),D1(${region === 'GE' ? 'RG0' : 'GS'}),D2(T)`, 'text'));
    }
    if (!Object.keys(series).length) throw new HttpError(502, 'Quelle liefert keinen Index');
    return series;
  },
};

/* ---------- HTTP ---------- */
async function readBody(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_BODY) throw new HttpError(413, 'Zu groß'); chunks.push(c); }
  return Buffer.concat(chunks);
}

async function handle(req, res) {
  const send = (status, body, extra = {}) => { res.writeHead(status, { ...HEADERS, ...extra }); res.end(body); };
  const json = (o, extra) => send(200, JSON.stringify(o), { 'Content-Type': 'application/json', ...extra });
  try {
    // Schutz vor DNS-Rebinding und Anfragen fremder Webseiten.
    if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) throw new HttpError(403, 'Nur lokal');
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      if (req.headers['x-fintracker'] !== '1') throw new HttpError(403, 'Nur aus der App');
      const name = url.pathname.slice(5);
      if (name === 'vault' && req.method === 'GET') {
        const v = readVault();
        return v ? send(200, v, { 'Content-Type': 'application/json', 'X-Rev': revOf(v) }) : json(null, { 'X-Rev': 'none' });
      }
      if (name === 'vault' && req.method === 'PUT') return json({ rev: writeVault((await readBody(req)).toString('utf8'), req.headers['if-match']) });
      if (name === 'file') {
        const file = filePath(url.searchParams.get('id'));
        if (req.method === 'PUT') {
          const body = await readBody(req); if (!body.length) throw new HttpError(400, 'Leere Datei');
          writeSafe(file, body); return json({ ok: true });
        }
        if (req.method === 'DELETE') { fs.rmSync(file, { force: true }); return json({ ok: true }); }
        if (!fs.existsSync(file)) throw new HttpError(404, 'Dokument fehlt im Ordner data/files');
        return send(200, fs.readFileSync(file), { 'Content-Type': 'application/octet-stream' });
      }
      if (req.method === 'GET' && Object.hasOwn(MARKET, name)) return json(await MARKET[name](url.searchParams));
      throw new HttpError(404, 'Unbekannt');
    }
    const file = req.method === 'GET' && STATIC.get(url.pathname);
    if (!file) throw new HttpError(404, 'Nicht gefunden');
    send(200, fs.readFileSync(file), { 'Content-Type': `${TYPES[path.extname(file)] || 'application/octet-stream'}; charset=utf-8` });
  } catch (e) {
    if (!e.status) console.error(e);
    send(e.status || 500, JSON.stringify({ error: e.status ? e.message : 'Interner Fehler', args: e.args }), { 'Content-Type': 'application/json' });
  }
}

export const server = http.createServer(handle);
server.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT}: already in use / belegt / déjà utilisé. FinTracker: http://localhost:${PORT}` : e);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => console.log(`FinTracker: http://localhost:${PORT}  (Stop / Beenden / Arrêter: Ctrl+C)`));
