// The page comments/: rate FinTracker and browse what others wrote. Server side in comments-api/.
import { LANGS, TEXTS } from './texts.js';

const API = 'https://fintracker-comments.maierhofer-l.workers.dev/comments'; // also in the security policy of index.html
const $ = id => document.getElementById(id);
let lang = 'en', loaded = [], sum = null, failed = false, answer = '', busy = false;

const t = (key, args = {}) => TEXTS[lang][key].replace(/\{(\w+)\}/g, (_, k) => args[k]);
const num = n => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n);
function make(tag, props, ...children) { const el = Object.assign(document.createElement(tag), props); el.append(...children); return el; }

/** Comments are strangers' text: only ever set as text, never as HTML. */
function card(c) {
  const stars = make('span', { className: 'rated', role: 'img', ariaLabel: t('cStar', { n: c.stars }) }, '★'.repeat(c.stars), make('span', {}, '★'.repeat(5 - c.stars)));
  const day = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(c.created));
  return make('article', {}, stars, make('p', { lang: c.lang, dir: 'auto' }, c.text), make('footer', {}, make('b', { dir: 'auto' }, c.name), make('time', { dateTime: c.created }, day)));
}

function show() {
  $('average').textContent = failed && !loaded.length ? t('cLoadBad') : !sum ? '' : sum.count ? t('cAverage', { avg: num(sum.average), n: num(sum.count) }) : t('cNone');
  $('list').replaceChildren(...loaded.map(card));
  $('more').hidden = !sum?.more && !failed;
  $('answer').textContent = answer && t(answer);
}

async function load() {
  $('more').disabled = true;
  try {
    const res = await fetch(API + (loaded.length ? `?before=${loaded.at(-1).id}` : ''));
    if (!res.ok) throw new Error(res.status);
    sum = await res.json(); loaded.push(...sum.comments); failed = false;
  } catch { failed = true; }
  $('more').disabled = false; show();
}

function relabel() {
  document.documentElement.lang = $('lang').value = lang;
  document.title = `${t('comments')} | FinTracker`;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-aria]')) el.ariaLabel = t(el.dataset.aria);
  for (const el of $('stars').querySelectorAll('input')) el.ariaLabel = t('cStar', { n: el.value });
  show();
}

$('write').onsubmit = async e => {
  e.preventDefault();
  if (busy) return;
  busy = $('send').disabled = true; answer = ''; show();
  try {
    const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      name: $('name').value, text: $('text').value, stars: Number(new FormData($('write')).get('stars')), lang, website: $('website').value,
    }) });
    answer = res.ok ? 'cThanks' : res.status === 429 ? 'cWait' : 'cBad';
    if (res.ok) $('write').hidden = true;
  } catch { answer = 'cBad'; }
  busy = $('send').disabled = false; show();
};
$('more').onclick = load;
$('stars').append(...[1, 2, 3, 4, 5].map(n => make('label', {}, make('input', { type: 'radio', name: 'stars', value: n, required: true }), '★')));
$('lang').append(...Object.entries(LANGS).map(([code, name]) => make('option', { value: code, lang: code }, name)));
$('lang').onchange = () => { lang = $('lang').value; relabel(); };
// The app passes its language along (?lang=de), otherwise the browser decides.
lang = [new URLSearchParams(location.search).get('lang'), ...navigator.languages.map(l => l.slice(0, 2))].find(l => l && Object.hasOwn(LANGS, l)) ?? 'en';
relabel();
await load();
