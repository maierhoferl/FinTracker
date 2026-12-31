// Felddefinitionen je Anlagetyp und Vorlagen für den Notfall.
// Feld: { k: Schlüssel, l: Beschriftung, t: num|date|sel|area|person|ref|iban|text, o: Auswahl, h: Hilfe, w: Sichtbarkeit, due: Termin }
export const CCY = ['CHF', 'EUR', 'USD', 'GBP', 'JPY', 'SEK', 'NOK', 'DKK', 'CAD', 'AUD', 'PLN', 'CZK', 'HUF', 'SGD', 'HKD'];
const opt = o => Object.entries(o);
const ccy = { k: 'ccy', l: 'Währung', t: 'sel', o: CCY.map(c => [c, c]) };
const name = { k: 'name', l: 'Bezeichnung', req: true };
const owner = { k: 'owner', l: 'Inhaber', t: 'person' };
const num = (k, l, h, w) => ({ k, l, t: 'num', h, w });
const date = (k, l, due, h, w) => ({ k, l, t: 'date', due, h, w });
const is = (k, ...v) => i => v.includes(i[k]);

export const ACCESS = opt({ '': 'Noch offen', gemeinsam: 'Gemeinschaftskonto, Familie hat Zugriff', vollmacht: 'Vollmacht über den Tod hinaus vorhanden', gesperrt: 'Bis zur Erbbescheinigung gesperrt' });
const family = [
  { sec: 'Für die Familie' },
  { k: 'contact', l: 'Ansprechperson, Telefon, E-Mail' },
  { k: 'docs', l: 'Wo liegen die Unterlagen?' },
  { k: 'note', l: 'Was ist im Ernstfall zu tun?', t: 'area', h: 'Erscheint in der Notfallmappe. Passwörter gehören in den Bereich „Passwörter“.' },
];

export const PRESETS = {
  phil_au: ['Wiener Philharmoniker Gold 1 oz', 'XAU', 31.1035], kruger: ['Krügerrand 1 oz', 'XAU', 31.1035], maple: ['Maple Leaf Gold 1 oz', 'XAU', 31.1035],
  vreneli20: ['Goldvreneli 20 Franken', 'XAU', 5.806], vreneli10: ['Goldvreneli 10 Franken', 'XAU', 2.903],
  dukat1: ['Dukat Österreich, einfach', 'XAU', 3.442], dukat4: ['Dukat Österreich, vierfach', 'XAU', 13.769],
  krone100: ['100 Kronen Österreich', 'XAU', 30.488], krone20: ['20 Kronen Österreich', 'XAU', 6.098], krone10: ['10 Kronen Österreich', 'XAU', 3.049],
  phil_ag: ['Wiener Philharmoniker Silber 1 oz', 'XAG', 31.1035], bar100: ['Goldbarren 100 g', 'XAU', 100], bar1000: ['Silberbarren 1 kg', 'XAG', 1000],
};
export const METALS = { XAU: 'Gold', XAG: 'Silber', XPT: 'Platin', XPD: 'Palladium' };

const capital = is('model', 'bvg', 'firma', '3a', 'bvk'), fund = is('model', 'bvg', 'firma');

export const TYPES = {
  konto: { one: 'Konto', many: 'Konten', f: [
    name, { k: 'kind', l: 'Art', t: 'sel', o: opt({ privat: 'Privat-/Girokonto', spar: 'Sparkonto', fest: 'Festgeld', krypto: 'Krypto-Guthaben', bar: 'Bargeld', andere: 'Anderes' }) },
    { k: 'inst', l: 'Bank' }, { k: 'ref', l: 'IBAN / Kontonummer', t: 'iban' }, owner, ccy, num('balance', 'Saldo'), num('rate', 'Zinssatz in %'),
    date('due', 'Fälligkeit', 'Festgeld wird fällig', '', is('kind', 'fest')),
    { k: 'access', l: 'Zugriff im Ernstfall', t: 'sel', o: ACCESS }, ...family] },
  depot: { one: 'Depot', many: 'Depots und Wertpapiere', f: [
    name, { k: 'kind', l: 'Art', t: 'sel', o: opt({ depot: 'Depot mit einzelnen Wertpapieren', robo: 'Robo-Advisor / verwaltetes Portfolio' }) },
    { k: 'inst', l: 'Bank / Broker' }, { k: 'ref', l: 'Depotnummer' }, owner, ccy,
    num('balance', 'Guthaben im Depot', 'Nur Geld ohne eigenes Konto. Wertpapiere separat erfassen und diesem Depot zuordnen.', i => i.kind !== 'robo'),
    num('balance', 'Gesamtwert heute', 'Wert des ganzen Portfolios laut Anbieter. Enthaltene ETFs nicht zusätzlich erfassen, sonst zählen sie doppelt.', is('kind', 'robo')),
    num('paid', 'Bisher eingezahlt, netto', 'Alle Einzahlungen minus alle Auszahlungen, steht meist in der App des Anbieters. Trennt Einzahlungen vom Gewinn.', is('kind', 'robo')),
    { k: 'access', l: 'Zugriff im Ernstfall', t: 'sel', o: ACCESS }, ...family] },
  wertpapier: { one: 'Wertpapier', many: 'Wertpapiere', f: [
    { k: 'symbol', l: 'Börsensymbol', search: true, h: 'ISIN, Name oder Symbol eingeben und suchen. Beispiele: AAPL, NESN.SW, VWCE.DE' },
    name, { k: 'kind', l: 'Art', t: 'sel', o: opt({ aktie: 'Aktie', etf: 'ETF', fonds: 'Fonds', anleihe: 'Anleihe', option: 'Mitarbeiteroption', rsu: 'RSU / gesperrte Aktie', krypto: 'Krypto', andere: 'Anderes' }) },
    { k: 'ref', l: 'ISIN' }, { k: 'depot', l: 'Depot', t: 'ref' }, owner, ccy,
    num('qty', 'Stückzahl', 'Bei Anleihen: Nennwert'), num('price', 'Aktueller Kurs', 'Mit Börsensymbol automatisch. Bei Anleihen: Kurs in %'),
    num('cost', 'Einstandskurs pro Stück'), num('dividend', 'Ausschüttung pro Stück und Jahr'), num('ter', 'Laufende Kosten (TER) in %', '', is('kind', 'etf', 'fonds')),
    num('strike', 'Ausübungspreis', '', is('kind', 'option')), date('vest', 'Ausübbar / frei ab', 'Wird frei', 'Optionen zählen erst ab diesem Tag zum Vermögen. Leer: bereits ausübbar.', is('kind', 'option', 'rsu')),
    date('due', 'Verfall / Fälligkeit', 'Verfällt oder wird fällig', '', is('kind', 'option', 'anleihe')), ...family] },
  immobilie: { one: 'Immobilie', many: 'Immobilien', f: [
    name, { k: 'usage', l: 'Nutzung', t: 'sel', o: opt({ selbst: 'Selbstbewohnt', vermietet: 'Vermietet', ferien: 'Ferienimmobilie', andere: 'Grundstück / anderes' }) },
    { k: 'kind', l: 'Art', t: 'sel', o: opt({ wohnung: 'Wohnung', haus: 'Haus', land: 'Grundstück / anderes' }) },
    { k: 'region', l: 'Wert fortschreiben mit', t: 'sel', o: opt({ GE: 'Preisindex Region Genfersee (SNB)', CH: 'Preisindex Schweiz (SNB)', AT: 'Preisindex Österreich (Eurostat)', none: 'Nicht fortschreiben' }), h: 'Schätzung anhand des Marktdurchschnitts, ersetzt kein Gutachten.' },
    { k: 'address', l: 'Adresse' }, owner, ccy, num('value', 'Letzte Bewertung (100 %)'), date('asof', 'Bewertet am'), num('share', 'Eigentumsanteil in %'),
    num('area', 'Wohnfläche in m²'), num('buyPrice', 'Kaufpreis'), date('buyDate', 'Kaufdatum'),
    { k: 'ref', l: 'Grundbuch', h: 'Genf: Gemeinde und Parzelle. Österreich: KG und EZ.' }, num('taxValue', 'Steuerwert / Einheitswert'),
    num('imputed', 'Eigenmietwert pro Jahr', 'Nur zur Information, zählt nicht als Einkommen.', i => i.usage === 'selbst' && i.region !== 'AT'),
    num('rent', 'Nettomiete pro Monat', '', is('usage', 'vermietet')), num('costs', 'Nebenkosten und Unterhalt pro Jahr'), ...family] },
  schuld: { one: 'Hypothek / Kredit', many: 'Hypotheken und Kredite', f: [
    name, { k: 'kind', l: 'Art', t: 'sel', o: opt({ fest: 'Festhypothek', saron: 'SARON-/variable Hypothek', kredit: 'Kredit', andere: 'Anderes' }) },
    { k: 'inst', l: 'Kreditgeber' }, { k: 'ref', l: 'Vertragsnummer' }, { k: 'property', l: 'Immobilie', t: 'ref' }, owner, ccy,
    num('balance', 'Restschuld'), date('asof', 'Restschuld per'), num('rate', 'Zinssatz in %'),
    num('amort', 'Direkte Tilgung pro Jahr', 'Senkt die Restschuld laufend. Indirekte Amortisation über Säule 3a hier nicht eintragen.'),
    date('due', 'Zinsbindung / Laufzeit bis', 'Verlängern oder ablösen'), ...family] },
  pension: { one: 'Pension / Vorsorge', many: 'Pensionen und Vorsorge', f: [
    name, { k: 'model', l: 'Modell', t: 'sel', o: opt({ ahv: 'Schweiz, 1. Säule (AHV)', bvg: 'Genf / Schweiz, Pensionskasse (2. Säule)', firma: 'Firmenpension / Pensionszusage', '3a': 'Schweiz, Säule 3a / Freizügigkeit', at: 'Österreich, Pensionskonto (PV)', bvk: 'Österreich, Vorsorgekasse (Abfertigung neu)', rente: 'Andere Rente' }) },
    { k: 'inst', l: 'Kasse / Träger' }, { k: 'ref', l: 'Versichertennummer' }, owner, ccy,
    date('start', 'Pensionsbeginn', '', 'Leer: 65. Geburtstag des Inhabers.'),
    num('monthly', 'Erwartete Monatsrente', 'Laut Rentenvorausberechnung. AHV-Maximum ab 2027: 2560 CHF bei voller Beitragsdauer.', is('model', 'ahv', 'rente')),
    num('payments', 'Auszahlungen pro Jahr', 'AHV-Altersrente: 13', is('model', 'ahv', 'rente')),
    num('credit', 'Gesamtgutschrift', 'Betrag aus dem Pensionskonto. Geteilt durch 14 ergibt die Monatsrente brutto.', is('model', 'at')),
    num('contribBase', 'Beitragsgrundlage pro Jahr', 'Künftiges Jahresbrutto in Österreich, davon werden 1,78 % gutgeschrieben. Leer, wenn keine Beiträge mehr fließen.', is('model', 'at')),
    num('adjust', 'Abschlag (−) / Zuschlag (+) in %', '', is('model', 'at')),
    num('capital', 'Aktuelles Kapital', 'Freizügigkeitsleistung laut letztem Ausweis', capital), num('contrib', 'Einzahlung pro Jahr', 'Arbeitnehmer und Arbeitgeber zusammen', capital),
    num('rate', 'Verzinsung / Aufwertung pro Jahr in %', 'Annahme für die Hochrechnung', is('model', 'bvg', 'firma', '3a', 'bvk', 'at')),
    num('convRate', 'Umwandlungssatz in %', 'Laut Reglement der Kasse', fund),
    num('fixedAnnual', 'Zugesagte Jahresrente', 'Falls eine feste Rente zugesagt ist. Ersetzt die Berechnung aus dem Umwandlungssatz.', fund),
    { sec: 'Leistungen im Todesfall' },
    num('survivor', 'Partnerrente pro Jahr'), num('orphan', 'Kinderrenten pro Jahr, gesamt'), num('deathSum', 'Todesfallkapital'), ...family] },
  wertgegenstand: { one: 'Münze / Wertgegenstand', many: 'Münzen und Wertgegenstände', f: [
    { k: 'preset', l: 'Vorlage', t: 'sel', o: [['', 'Keine'], ...Object.entries(PRESETS).map(([k, v]) => [k, v[0]])] },
    name, { k: 'kind', l: 'Art', t: 'sel', o: opt({ muenze: 'Münze', barren: 'Barren', schmuck: 'Schmuck', uhr: 'Uhr', kunst: 'Kunst', auto: 'Fahrzeug', andere: 'Anderes' }) },
    { k: 'valuation', l: 'Bewertung', t: 'sel', o: opt({ metall: 'Nach Metallkurs, automatisch', manuell: 'Eigene Schätzung' }) }, owner, num('qty', 'Anzahl'),
    { k: 'metal', l: 'Metall', t: 'sel', o: opt(METALS), w: is('valuation', 'metall') }, num('fine', 'Feingewicht pro Stück in g', '', is('valuation', 'metall')),
    num('premium', 'Aufschlag (+) / Abschlag (−) in %', 'Sammlerwert über oder Händlerabschlag unter Metallwert', is('valuation', 'metall')),
    { ...ccy, w: is('valuation', 'manuell') }, num('value', 'Schätzwert pro Stück', '', is('valuation', 'manuell')), date('asof', 'Geschätzt am', '', '', is('valuation', 'manuell')),
    num('buyPrice', 'Kaufpreis gesamt'), date('buyDate', 'Kaufdatum'), { k: 'ref', l: 'Jahrgang, Serien- oder Zertifikatsnummer' },
    { k: 'place', l: 'Aufbewahrungsort' }, { k: 'insured', l: 'Versichert bei' }, ...family] },
  versicherung: { one: 'Versicherung', many: 'Versicherungen', f: [
    name, { k: 'inst', l: 'Gesellschaft' }, { k: 'ref', l: 'Polizzennummer' }, owner, ccy,
    num('deathSum', 'Auszahlung im Todesfall'), { k: 'beneficiary', l: 'Begünstigte' }, num('surrender', 'Rückkaufswert heute'), num('premium', 'Prämie pro Jahr'),
    date('end', 'Läuft bis', 'Versicherung läuft aus'), ...family] },
  einkommen: { one: 'Einkommen', many: 'Einkommen', f: [
    name, { k: 'kind', l: 'Art', t: 'sel', o: opt({ gehalt: 'Gehalt', bonus: 'Bonus', selbst: 'Selbständig', familie: 'Familienzulage', andere: 'Anderes' }), h: 'Mieten, Zinsen, Ausschüttungen und laufende Pensionen rechnet die App aus den Anlagen dazu.' },
    { k: 'inst', l: 'Arbeitgeber / Quelle' }, owner, ccy, num('amount', 'Nettobetrag pro Zahlung'), num('perYear', 'Zahlungen pro Jahr'),
    date('start', 'Beginn'), date('end', 'Ende', 'Einkommen endet'), { k: 'survives', l: 'Läuft nach dem Tod des Inhabers weiter?', t: 'sel', o: opt({ nein: 'Nein', ja: 'Ja' }) }, ...family] },
  ausgabe: { one: 'Fixkosten', many: 'Fixkosten', f: [
    name, { k: 'inst', l: 'Empfänger' }, owner, ccy, num('amount', 'Betrag pro Zahlung', 'Hypothekarzinsen, Tilgung, Prämien und Nebenkosten der Immobilien zählen bereits mit.'), num('perYear', 'Zahlungen pro Jahr'),
    date('start', 'Beginn'), date('end', 'Ende', 'Zahlung endet'), ...family] },
};
export const DEFAULTS = {
  konto: { ccy: 'CHF' }, depot: { ccy: 'CHF' }, wertpapier: { ccy: 'USD' }, immobilie: { ccy: 'CHF', region: 'GE', share: 100 }, schuld: { ccy: 'CHF' },
  pension: { ccy: 'CHF', payments: 13 }, wertgegenstand: { ccy: 'CHF', valuation: 'metall', qty: 1, premium: 0 }, versicherung: { ccy: 'CHF' },
  einkommen: { ccy: 'CHF', perYear: 12, survives: 'nein' }, ausgabe: { ccy: 'CHF', perYear: 12 },
};
export const CLASSES = { konto: 'Konten', wertpapier: 'Wertpapiere', immobilie: 'Immobilien', vorsorge: 'Vorsorge', wertgegenstand: 'Wertgegenstände', schuld: 'Schulden' };

export const PHASES = { 1: 'In den ersten Tagen', 2: 'In den ersten Wochen', 3: 'In den ersten drei Monaten', 4: 'Bis zu einem Jahr' };
export const TASKS = [
  [1, 'Vertrauensperson anrufen', 'Niemand muss das allein erledigen. Kontakte stehen weiter unten.'],
  [1, 'Todesfall melden', 'Genf: innerhalb von 2 Tagen beim Zivilstandsamt am Sterbeort. Spital oder Heim meldet selbst. Zu Hause zuerst Arzt rufen, der den Tod bescheinigt.'],
  [1, 'Testament suchen und abgeben', 'Gefundene Testamente müssen der Behörde übergeben werden (Genf: Justice de paix). Notar anrufen.'],
  [1, 'Arbeitgeber informieren', 'Nach Lohnfortzahlung, Pensionskasse, Todesfallleistungen sowie Aktien und Optionen samt Fristen fragen.'],
  [1, 'Geld für die nächsten Wochen sichern', 'Banken sperren Konten oft, sobald sie vom Todesfall erfahren. Gemeinschaftskonto und Vollmachten prüfen.'],
  [2, 'Mehrere Todesurkunden bestellen', 'Banken, Kassen und Versicherungen verlangen je ein Exemplar. Für Österreich internationale Fassung bestellen.'],
  [2, 'Banken und Broker informieren', 'Vermögensstand per Todestag verlangen. Keine Wertpapiere überstürzt verkaufen.'],
  [2, 'Lebensversicherungen melden', 'Meldefristen in der Polizze beachten.'],
  [2, 'Hinterbliebenenrenten in der Schweiz beantragen', 'AHV-Ausgleichskasse und Pensionskasse. Renten kommen nur auf Antrag.'],
  [2, 'Erbbescheinigung beantragen', 'Über Notar oder Justice de paix. Ohne sie geben Banken Guthaben meist nicht frei.'],
  [3, 'Erbe annehmen oder ausschlagen', 'Schweiz: Ausschlagung nur innerhalb von 3 Monaten. Vorher keine Nachlasswerte verbrauchen oder verkaufen.'],
  [3, 'Erbschaftserklärung in Genf einreichen', 'In der Regel 3 Monate, Verlängerung möglich. Vereinfachte Erklärung: 30 Tage ab Erhalt des Schreibens der Steuerverwaltung.'],
  [3, 'Witwen- oder Waisenpension in Österreich beantragen', 'Innerhalb von 6 Monaten nach dem Todesfall, dann gilt sie rückwirkend. Später erst ab Antragstag.'],
  [3, 'Hypotheken besprechen', 'Mit der Bank Tragbarkeit, Übernahme und Ablaufdaten klären.'],
  [3, 'Österreichische Vermögenswerte klären', 'Notar in Österreich zu Immobilien und Konten fragen, wegen Zuständigkeit und Grundbuch.'],
  [4, 'Steuererklärungen abgeben', 'Steuererklärung bis zum Todestag und danach für die Hinterbliebenen.'],
  [4, 'Verträge und Abos kündigen oder umschreiben', 'Miete, Strom, Telefon, Fahrzeuge, Versicherungen, Online-Konten.'],
  [4, 'Finanzen neu ordnen', 'Ohne Eile. Große Anlageentscheide erst nach unabhängiger Beratung.'],
];
// Zugänge. Felder mit t: 'secret' werden verdeckt gezeigt, nie in der Notfallmappe gedruckt und nie protokolliert.
export const LOGIN_KINDS = { bank: 'Banken und Broker', email: 'E-Mail', behoerde: 'Behörden und Steuern', vorsorge: 'Pensionen und Versicherungen', geraet: 'Geräte und Telefon', haushalt: 'Haushalt und Verträge', andere: 'Anderes' };
export const LOGIN_VIA = { pm: 'In einem Passwort-Manager', hier: 'In FinTracker speichern' };
const stored = d => d.via === 'hier' || !!(d.secret || d.codes); // Gespeichertes nie verstecken
export const LOGIN = [
  { k: 'name', l: 'Bezeichnung', req: true }, { k: 'kind', l: 'Bereich', t: 'sel', o: opt(LOGIN_KINDS) },
  { k: 'url', l: 'Internetadresse' }, { k: 'via', l: 'Wo liegt das Passwort?', t: 'sel', o: opt(LOGIN_VIA) }, { k: 'user', l: 'Benutzername / E-Mail / Kundennummer' },
  { k: 'secret', l: 'Passwort / PIN', t: 'secret', w: stored }, owner,
  { k: 'codes', l: 'Zweiter Faktor und Wiederherstellungscodes', t: 'secret', area: true, w: stored, h: 'Auch notieren, welches Telefon oder Gerät den Code erhält.' },
  { k: 'address', l: 'Postadresse / Telefon des Anbieters', t: 'area' }, { k: 'note', l: 'Hinweis für die Familie', t: 'area', h: 'Erscheint in der gedruckten Notfallmappe. Keine Passwörter eintragen.' },
];
export const INFO = [
  ['letter', 'Persönliche Nachricht an die Familie'], ['will', 'Testament / Erbvertrag: Ort und Datum'], ['mandate', 'Vorsorgeauftrag und Vollmachten: Ort'],
  ['medical', 'Patientenverfügung: Ort'], ['safe', 'Safe / Schließfach: Ort und Schlüssel'], ['passwords', 'Passwort-Manager: Wo liegt der Notfallzugang?'],
  ['app', 'FinTracker: Auf welchem Gerät, wo liegt das Passwort?'], ['funeral', 'Wünsche für die Bestattung'], ['other', 'Weiteres'],
].map(([k, l]) => ({ k, l, t: 'area' }));
