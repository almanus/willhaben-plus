/* Willhaben Plus — category-aware facet extraction (WHP.facets).
 * Contract: smart/INTERFACE.md. Plain ES2020, no dependencies.
 * All extractors are pattern based and emit canonical strings, so new models
 * ("RTX 6070 Ti", "iPhone 19 Pro") appear automatically. Static lists are only
 * used for slowly-changing vocabularies (brands, themes) and always have a
 * pattern fallback where that makes sense.
 *
 * Extension to the contract (optional, ignorable by the panel):
 *   Facet.sortKey?: (value) => number   numeric key for sort:"natural"
 *   Profile.broad?: true                 broad parent profile; a matching
 *                                        keyword profile may override it
 */
(function (root) {
  'use strict';
  const WHP = root.WHP = root.WHP || {};

  /* ------------------------------------------------------------------ *
   * Text normalisation (cached per listing)
   * ------------------------------------------------------------------ */
  const B = '(?<![a-z0-9äöüß])';   // unicode-aware word start
  const E = '(?![a-z0-9äöüß])';    // unicode-aware word end
  const cache = new WeakMap();

  function norm(s) {
    if (!s) return '';
    return String(s).toLowerCase()
      .replace(/[‐-―−]/g, '-')
      .replace(/[“”„″«»]|''/g, '"')
      .replace(/[‘’′´`]/g, "'")
      .replace(/½/g, ',5')
      .replace(/[×]/g, 'x')
      .replace(/black\s?(?:friday|week)|cyber\s?monday/g, ' ')
      .replace(/[\s ]+/g, ' ')
      .trim();
  }

  function bodyOf(l) {
    if (l.description) return l.description;
    if (l.teaser) return l.teaser;
    if (l.text) { const i = l.text.indexOf('\n'); return i >= 0 ? l.text.slice(i + 1) : ''; }
    return '';
  }

  /** {t: title, b: body, a: both} lower-cased + normalised. */
  function T(l) {
    const src = bodyOf(l);
    let c = cache.get(l);
    if (c && c.src === src && c.title === l.title) return c;
    const t = norm(l.title || (l.text ? l.text.split('\n')[0] : ''));
    const b = norm(src);
    c = { src, title: l.title, t, b, a: t + ' \n ' + b };
    cache.set(l, c);
    return c;
  }

  /* ------------------------------------------------------------------ *
   * Generic helpers
   * ------------------------------------------------------------------ */
  const isEmpty = (v) => v == null || (Array.isArray(v) && v.length === 0);
  const uniq = (a) => Array.from(new Set(a));

  /** Run fn on the title, fall back to the body. */
  function first(l, fn) {
    const x = T(l);
    let v = fn(x.t, l, true);
    if (isEmpty(v)) v = fn(x.b, l, false);
    return isEmpty(v) ? null : v;
  }
  /** Multi-value: values from title, else values from body. fn returns array. */
  function multi(l, fn) {
    const x = T(l);
    let v = fn(x.t, l, true) || [];
    if (!v.length) v = fn(x.b, l, false) || [];
    v = uniq(v.filter((s) => s != null && s !== ''));
    return v.length ? v : null;
  }
  function scanAll(str, re, map) {
    const out = [];
    if (!str) return out;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(str))) {
      if (m[0] === '') { re.lastIndex++; continue; }
      const v = map(m, str);
      if (v != null) { if (Array.isArray(v)) out.push(...v); else out.push(v); }
    }
    return out;
  }
  function scanFirst(str, re, map) {
    if (!str) return null;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(str))) {
      if (m[0] === '') { re.lastIndex++; continue; }
      const v = map(m, str);
      if (v != null) return v;
    }
    return null;
  }
  const has = (l, re) => re.test(T(l).a);
  const hasT = (l, re) => re.test(T(l).t);

  function num(s) {
    if (s == null) return NaN;
    s = String(s).trim();
    if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) return +s.replace(/\./g, '');
    return parseFloat(s.replace(',', '.'));
  }
  const de = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
  const firstNum = (v) => { const m = /\d+(?:[.,]\d+)?/.exec(String(v)); return m ? num(m[0]) : 0; };
  const cap1 = (s) => s.replace(/(^|[\s\-/(])([a-zäöü])/g, (m, a, b) => a + b.toUpperCase());

  /** Classify by ordered rules [[value, re(title), reBody?], ...]. */
  function classify(l, rules, dflt) {
    const x = T(l);
    for (const r of rules) if (r[1] && r[1].test(x.t)) return r[0];
    for (const r of rules) if (r[2] && r[2].test(x.b)) return r[0];
    return typeof dflt === 'function' ? dflt(l) : (dflt == null ? null : dflt);
  }

  const GUARD = /(?:^|[^a-z])(?:inkl|incl|inklusive|mit|samt|plus|sowie|dazu|gratis|geschenkt|with|including|und|zzgl|extra)(?:[^a-z]|$)|[+&]/;
  /** Accessory/secondary term in the title that is not preceded by "inkl./mit/+". */
  function accTerm(t, re) {
    re.lastIndex = 0;
    const m = re.exec(t);
    if (!m) return false;
    return !GUARD.test(t.slice(0, m.index));
  }
  const FOR_DEVICE = (dev) => new RegExp('(?:^|[^a-z])(?:für|for|passend|kompatibel|compatible|fits)[^a-z].{0,30}?' + dev);

  /* ---- vocabularies (brands etc.) ---------------------------------- */
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  /** entries: "Canonical|alias-regex|alias-regex" (aliases are regex sources). */
  function V(entries) {
    const canon = [], alts = [];
    for (const e of entries) {
      const parts = e.split('|');
      const c = parts[0];
      const auto = esc(c.toLowerCase()).replace(/[\s-]+/g, '[\\s-]?');
      const list = [auto].concat(parts.slice(1).map((p) => p.replace(/\((?!\?)/g, '(?:')));
      canon.push(c);
      alts.push('(' + list.join('|') + ')');
    }
    const re = new RegExp(B + '(?:' + alts.join('|') + ')' + E, 'g');
    const which = (m) => { for (let i = 1; i < m.length; i++) if (m[i] !== undefined) return canon[i - 1]; return null; };
    return {
      canon,
      first: (s) => scanFirst(s, re, which),
      all: (s) => uniq(scanAll(s, re, which)),
      in: (l) => first(l, (s) => scanFirst(s, re, which)),
    };
  }

  /* ---- capacities --------------------------------------------------- */
  function capGB(n, unit) {
    unit = unit.toLowerCase();
    if (unit[0] === 't') return n * 1000;
    if (unit[0] === 'm') return n / 1024;
    return n;
  }
  function fmtCap(gb) {
    if (!(gb > 0)) return null;
    if (gb >= 1000) {
      const tb = gb % 1024 === 0 ? gb / 1024 : gb / 1000;
      return de(tb) + ' TB';
    }
    if (gb < 1) return Math.round(gb * 1024) + ' MB';
    return de(gb) + ' GB';
  }
  function capKey(v) {
    const m = /([\d.,]+)\s*(tb|gb|mb)/i.exec(String(v));
    return m ? capGB(num(m[1]), m[2]) : 0;
  }
  const CAP_RE = /(?<![\d.,a-wyz])(\d{1,4}(?:[.,]\d{1,2})?)\s?(tb|gb|mb|gigabyte|terabyte|g)(?![a-z0-9/])/g;

  /* ---- colours ------------------------------------------------------ */
  const COLORS = V([
    'Schwarz|schwarz\\w*|black|midnight|mitternacht|onyx|obsidian|jet\\s?black|space\\s?black|nero|noir',
    'Grau|grau|grey|gray|space\\s?gr[ae]y|spacegrau|graphit\\w*|anthrazit|titan\\s?grau',
    'Weiß|weiß\\w*|weiss\\w*|white|polar(?:stern|weiß)?|starlight|sternenlicht|creme|cream|elfenbein|offwhite|off-white',
    'Silber|silber\\w*|silver',
    'Gold|gold(?!\\s?(?:zertifi|plus))|golden|champagner|roségold|rosegold',
    'Blau|blau\\w*|blue|navy|marine|türkis|petrol|deep\\s?blue|sierra\\s?blue|pacific\\s?blue|hellblau|dunkelblau',
    'Rot|rot(?![a-zäöü])|red(?![a-z])|burgunder|bordeaux|weinrot|dunkelrot',
    'Grün|grün\\w*|green|oliv\\w*|mint|khaki|salbei|sage',
    'Lila|lila|violett|violet|purple|lavendel|lavender|flieder',
    'Rosa|rosa|pink|rosé|rose(?!\\s?gold)|altrosa|koralle|coral',
    'Gelb|gelb\\w*|yellow|senf',
    'Orange|orange',
    'Braun|braun\\w*|brown|cognac|camel|beige|taupe|sand|natur(?:holz)?',
    'Mehrfarbig|mehrfarbig|bunt|multicolou?r',
  ]);
  const colorFacet = () => F('color', 'Farbe', 'enum', (l) => first(l, (s) => COLORS.first(s)));

  /* ------------------------------------------------------------------ *
   * Facet builder
   * ------------------------------------------------------------------ */
  function F(id, label, type, extract, o) {
    const fn = function (l) {
      try { const v = extract(l); return isEmpty(v) || (typeof v === 'number' && !isFinite(v)) ? null : v; }
      catch (e) { return null; }
    };
    return Object.assign({ id, label, type, extract: fn }, o || {});
  }
  const NAT = { sort: 'natural' };
  const CAPF = { sort: 'natural', sortKey: capKey };

  /* ------------------------------------------------------------------ *
   * Shared parser: GPUs
   * ------------------------------------------------------------------ */
  const NV_CTX = /nvidia|geforce|founders|zotac|gainward|palit|pny|kfa2|galax|evga|inno3d|(?<![a-z])(?:rtx|gtx)(?![a-z])/;
  const AMD_CTX = /radeon|amd|sapphire|powercolor|xfx|(?<![a-z])ati(?![a-z])/;
  function nvSeries(num, prefix) {
    if (num.length === 4) {
      if (/^16[5-6]0$/.test(num)) return 'GTX';
      if (num === '1030') return 'GT';
      if (/^10[5-8]0$/.test(num)) return 'GTX';
      if (/^[2-9]0[5-9]0$/.test(num)) return 'RTX';
      return null;
    }
    if (num.length === 3) {
      if (!prefix) return null;
      const n = +num;
      if (n < 200) return null;
      if (prefix === 'gt' || prefix === 'gts') return prefix.toUpperCase();
      return n % 100 >= 50 ? 'GTX' : 'GT';
    }
    return null;
  }
  function nvName(num, prefix, ti, sup, mob) {
    const s = nvSeries(num, prefix);
    if (!s) return null;
    return s + ' ' + num + (mob ? 'M' : '') + (ti ? ' Ti' : '') + (sup ? ' Super' : '');
  }
  const GPU_RES = [
    // RTX 3060 Ti, rtx3060ti, GTX 1660-Super, GT 730, GTX 960M
    [/(?<![a-z0-9])(rtx|gtx|gts|gt)[\s-]?(\d{3,4})(m)?(?:[\s-]?(ti))?(?:[\s-]?(super|s(?![a-z0-9])))?(?![0-9])/g,
      (m) => nvName(m[2], m[1], m[4], m[5], m[3])],
    // "3080 RTX", "4090 rtx"
    [/(?<![a-z0-9])(\d{4})(?:[\s-]?(ti))?(?:[\s-]?(super))?\s?(rtx|gtx)(?![a-z0-9])/g,
      (m) => nvName(m[1], m[4], m[2], m[3])],
    // Workstation: Quadro P4000, Quadro RTX 3000, RTX A3000, RTX 4000 Ada, NVS 315
    [/(?<![a-z0-9])quadro\s?(rtx\s?)?([kmptax]?\d{3,4})(?![0-9])/g,
      (m) => /^a/.test(m[2]) ? 'RTX ' + m[2].toUpperCase() : 'Quadro ' + (m[1] ? 'RTX ' : '') + m[2].toUpperCase()],
    [/(?<![a-z0-9])rtx\s?a(\d{3,4})(?![0-9])/g, (m) => 'RTX A' + m[1]],
    [/(?<![a-z0-9])rtx\s?([4-8]000)\s?(ada)?(?![0-9])/g, (m) => 'RTX ' + m[1] + (m[2] ? ' Ada' : '')],
    [/(?<![a-z0-9])nvs\s?(\d{3})(?![0-9])/g, (m) => 'NVS ' + m[1]],
    // Old GeForce: GeForce 9800 GTX, GeForce4 MX 440, 8500 GT
    [/(?<![a-z0-9])([5-9]\d{2}0)\s?(gtx\+?|gts|gt|gso)(?![a-z0-9])/g,
      (m) => 'GeForce ' + m[1] + ' ' + m[2].toUpperCase()],
    [/(?<![a-z0-9])geforce\s?(\d{1,4})(?:\s?(mx|gtx|gts|gt|le|ultra))?(?:\s?(\d{3}))?(?![0-9])/g, (m) => {
      if (m[1].length === 4 && nvSeries(m[1])) return null;          // modern, handled by bare rule
      if (m[1].length === 3) return null;
      return 'GeForce' + (m[1].length === 1 ? m[1] : ' ' + m[1]) + (m[2] ? ' ' + m[2].toUpperCase() : '') + (m[3] ? ' ' + m[3] : '');
    }],
    [/(?<![a-z0-9])mx\s?([1-5][1-5]0)(?![0-9])/g, (m, s) => NV_CTX.test(s) ? 'MX ' + m[1] : null],
    // AMD RX 6650 XT, rx6600xt, RX 580, RX 7900 XTX
    [/(?<![a-z0-9])rx\s?-?(\d{3,4})(?:\s?(xtx|xt|gre))?(?![0-9])/g, (m) => {
      const n = +m[1];
      if (m[1].length === 3 && !(n >= 460 && n <= 599)) return null;
      if (m[1].length === 4 && n < 5000) return null;
      return 'RX ' + m[1] + (m[2] ? ' ' + m[2].toUpperCase() : '');
    }],
    [/(?<![a-z0-9])(?:rx\s?)?vega\s?(56|64)(?![0-9])/g, (m) => 'RX Vega ' + m[1]],
    [/radeon\s?vii(?![a-z])/g, () => 'Radeon VII'],
    [/(?<![a-z0-9])r([579])\s?-?([23]\d0)(x)?(?![0-9])/g, (m) => 'R' + m[1] + ' ' + m[2] + (m[3] ? 'X' : '')],
    [/(?<![a-z0-9])(?:radeon\s?)?hd\s?-?([2-8]\d{3})(?![0-9a-z])/g, (m, s) => {
      const pre = s.slice(Math.max(0, m.index - 14), m.index);
      if (/intel|full|ultra/.test(pre)) return null;
      return 'HD ' + m[1];
    }],
    [/radeon\s?(?:pro\s?)(w?\d{4}x?)(?![0-9])/g, (m) => 'Radeon Pro ' + m[1].toUpperCase()],
    [/firepro\s?(w?\d{3,4})(?![0-9])/g, (m) => 'FirePro ' + m[1].toUpperCase()],
    [/radeon\s?(?!hd|rx|pro|vii)(\d{4})(?:\s?(xtx|xt))?(?![0-9])/g, (m) => {
      if (!m[2] && /^9\d00$/.test(m[1])) return 'Radeon ' + m[1];
      if (m[2] || /00$/.test(m[1]) || m[1][0] === '9') return 'RX ' + m[1] + (m[2] ? ' ' + m[2].toUpperCase() : '');
      return 'HD ' + m[1];
    }],
    [/(?<![a-z0-9])([5-9]\d{2}0)\s?(xtx|xt)(?![a-z0-9])/g, (m) => 'RX ' + m[1] + ' ' + m[2].toUpperCase()],
    // Intel Arc
    [/(?<![a-z0-9])arc\s?(?:pro\s?)?([ab]\d{3})(m)?(?![0-9])/g, (m) => 'Arc ' + m[1].toUpperCase() + (m[2] ? 'M' : '')],
    [/intel.{0,20}?(?<![a-z0-9])(a[3-7][5-8]0|b5\d0)(?![0-9])/g, (m) => 'Arc ' + m[1].toUpperCase()],
    // Bare NVIDIA numbers with context: "Gainward Python 5070", "MSI 1660 super"
    [/(?<![a-z0-9.,€$-])([1-9]0[5-9]0|16[56]0)(?:[\s-]?(ti))?(?:[\s-]?(super))?(?![0-9a-z])(?!\s?(?:€|euro|eur|mhz|w(?![a-z])|watt|mm|mah|gb|tb|mb|stk|km|h(?![a-z])))/g,
      (m, s) => (NV_CTX.test(s) || m[2] || m[3]) ? nvName(m[1], null, m[2], m[3]) : null],
  ];
  function parseGPUs(s) {
    if (!s) return [];
    const out = [];
    for (const [re, fn] of GPU_RES) for (const v of scanAll(s, re, fn)) out.push(v);
    // drop "RTX 3060" when "RTX 3060 Ti" is also present
    const u = uniq(out);
    return u.filter((v) => !u.some((w) => w !== v && w.startsWith(v + ' ')));
  }
  function gpuGroup(v) {
    let m;
    if ((m = /^RTX (\d)0\d0/.exec(v))) return 'NVIDIA RTX ' + m[1] + '0';
    if (/^GTX 16/.test(v)) return 'NVIDIA GTX 16';
    if (/^GTX 10/.test(v)) return 'NVIDIA GTX 10';
    if (/^(GTX|GT|GTS) \d{3}/.test(v)) return 'NVIDIA GTX/GT (älter)';
    if (/^(Quadro|RTX A|RTX \d000|NVS)/.test(v)) return 'NVIDIA Workstation';
    if (/^(GeForce|MX)/.test(v)) return 'NVIDIA (sonstige)';
    if ((m = /^RX (\d)\d{3}/.exec(v))) return 'AMD RX ' + m[1] + '000';
    if (/^RX [45]\d\d/.test(v)) return 'AMD RX 400/500';
    if (/^(RX Vega|Radeon VII|R[579] )/.test(v)) return 'AMD R9/R7/Vega';
    if (/^HD /.test(v)) return 'AMD/ATI HD';
    if (/^(Radeon Pro|FirePro)/.test(v)) return 'AMD Workstation';
    if (/^Radeon \d/.test(v)) return 'AMD/ATI (Retro)';
    if (/^Arc/.test(v)) return 'Intel Arc';
    return 'Sonstige';
  }
  function gpuMaker(v) {
    if (/^(RTX|GTX|GT|GTS|Quadro|GeForce|MX|NVS)/.test(v)) return 'NVIDIA';
    if (/^(RX|R[579]|HD|Radeon|FirePro)/.test(v)) return 'AMD';
    if (/^Arc/.test(v)) return 'Intel';
    return null;
  }
  function gpuKey(v) {
    const m = /(\d{3,4})/.exec(v);
    const mk = gpuMaker(v);
    return (mk === 'NVIDIA' ? 0 : mk === 'AMD' ? 100000 : 200000) + (m ? +m[1] : 0) + (/Ti/.test(v) ? 0.5 : 0) + (/Super|XT/.test(v) ? 0.3 : 0);
  }

  /* ------------------------------------------------------------------ *
   * Shared parser: CPUs
   * ------------------------------------------------------------------ */
  const NOT_SIZE = '(?!\\s?(?:gb|tb|mb|ghz|mhz|hz|w(?![a-z])|zoll|"|mm|cm|%))';
  function intelGen(d) {
    if (d.length === 5) return +d.slice(0, 2);
    if (d.length === 4) return d[0] === '1' ? +d.slice(0, 2) : +d[0];
    if (d.length === 3) return 1;
    return null;
  }
  function intelTier(d) {   // 12700 -> i7, 8350 -> i5
    const c = d.length === 5 ? d[2] : d[1];
    return c >= '9' ? 'i9' : c >= '7' ? 'i7' : c >= '4' ? 'i5' : 'i3';
  }
  function ryzenTier(d) {
    const c = d[1];
    return c === '9' ? '9' : c >= '7' ? '7' : c >= '4' ? '5' : '3';
  }
  const MOBILE_SFX = /^(u|h|hq|hk|hs|hx|m|y|g\d|p|mq)$/;
  const CPU_RES = [
    [/(?<![a-z0-9])(?:intel\s?)?core\s?ultra\s?([3579])(?:[\s-]?(\d{3})([a-z]{0,2}))?(?![a-z0-9])/g, (m) => ({
      brand: 'Intel', family: 'Core Ultra ' + m[1],
      model: m[2] ? 'Core Ultra ' + m[1] + ' ' + m[2] + m[3].toUpperCase() : null,
      gen: m[2] ? 'Core Ultra Serie ' + m[2][0] : null, sfx: m[3] || '', serie: m[2] ? +m[2][0] : null })],
    [/(?<![a-z0-9])ultra\s?([579])(?:\s?(\d{3})([a-z]{0,2}))?(?![a-z0-9])/g, (m, s) => /galaxy|iphone|watch|s\d{2}\s?ultra|qc|quiet|ultra\s?\d\s?(?:zoll|")/.test(s) ? null : ({
      brand: 'Intel', family: 'Core Ultra ' + m[1], model: m[2] ? 'Core Ultra ' + m[1] + ' ' + m[2] + m[3].toUpperCase() : null,
      gen: m[2] ? 'Core Ultra Serie ' + m[2][0] : null, sfx: m[3] || '', serie: m[2] ? +m[2][0] : null })],
    [new RegExp('(?<![a-z0-9])(?:intel\\s?)?(?:core\\s?)?(i[3579])(?:[\\s-]?(\\d{3,5})([a-z]{0,2}\\d?)' + NOT_SIZE + ')?(?![a-z0-9])', 'g'), (m) => {
      const d = m[2];
      if (d && d.length === 5 && !/^1[0-5]/.test(d)) return null;
      const g = d ? intelGen(d) : null;
      return { brand: 'Intel', family: 'Core ' + m[1], model: d ? 'Core ' + m[1] + '-' + d + (m[3] || '').toUpperCase() : null,
        gen: g ? 'Intel ' + g + '. Gen' : null, ign: g, sfx: m[3] || '' };
    }],
    [/(?<![a-z0-9])(?:intel\s?)?(?:\d+\.\s?gen(?:eration)?\s?)?(?:core\s?)?(i[3579])\s?(?:der\s?)?(\d{1,2})\.?\s?gen/g, (m) => ({
      brand: 'Intel', family: 'Core ' + m[1], model: null, gen: 'Intel ' + m[2] + '. Gen', ign: +m[2] })],
    [/xeon\s?(?:cpu\s?)?(e[357]|w|d|gold|silver|platinum|bronze|e|x|l)?[\s-]?(\d{4,5})([a-uw-z]{0,2})(?:[\s-]?v(\d))?/g, (m) => {
      const f = m[1] ? (m[1].length === 2 && m[1][0] === 'e' ? m[1].toUpperCase() + '-' : cap1(m[1]) + (m[1].length > 2 ? ' ' : '')) : '';
      return { brand: 'Intel', family: 'Xeon', model: 'Xeon ' + f + m[2] + (m[3] || '').toUpperCase() + (m[4] ? ' v' + m[4] : ''), gen: null };
    }],
    [/xeon/g, () => ({ brand: 'Intel', family: 'Xeon', model: null, gen: null })],
    [/core\s?2\s?(duo|quad|extreme)(?:\s?([a-z]\d{3,4}))?/g, (m) => ({
      brand: 'Intel', family: 'Core 2 ' + cap1(m[1]), model: m[2] ? 'Core 2 ' + cap1(m[1]) + ' ' + m[2].toUpperCase() : null, gen: null, sock: 'LGA775' })],
    [/intel\s?(?:cpu\s?)?([qe])(\d{4})(?![0-9])/g, (m) => ({
      brand: 'Intel', family: m[1] === 'q' ? 'Core 2 Quad' : 'Core 2 Duo', model: (m[1] === 'q' ? 'Core 2 Quad ' : 'Core 2 Duo ') + m[1].toUpperCase() + m[2], gen: null, sock: 'LGA775' })],
    [/(pentium|celeron|atom)(?:\s?(gold|silver|dual[\s-]?core|4|iii|ii|m))?(?:[\s-]?([a-z]?\d{3,4}[a-z]?))?(?![a-z0-9])/g, (m) => ({
      brand: 'Intel', family: cap1(m[1]), model: m[3] ? cap1(m[1]) + (m[2] ? ' ' + cap1(m[2]) : '') + ' ' + m[3].toUpperCase() : null, gen: null })],
    [/ryzen\s?ai\s?(max\+?\s?)?(?:pro\s?)?([3579])?\s?(hx\s?)?(\d{3})?(?![0-9])/g, (m) => {
      const fam = 'Ryzen AI ' + (m[1] ? 'Max' + (m[1].includes('+') ? '+' : '') : (m[2] || '')).trim();
      return { brand: 'AMD', family: fam.trim(), model: m[4] ? fam + (m[1] && m[2] ? ' ' + m[2] : '') + (m[3] ? ' HX' : '') + ' ' + m[4] : null,
        gen: m[4] ? 'Ryzen AI ' + m[4][0] + '00' : null };
    }],
    [/ryzen\s?(?:pro\s?)?([3579])(?:\s?pro)?(?:[\s-]?(\d{4})([a-z]{0,2}\d?d?))?(?![a-z0-9])/g, (m) => ({
      brand: 'AMD', family: 'Ryzen ' + m[1], model: m[2] ? 'Ryzen ' + m[1] + ' ' + m[2] + (m[3] || '').toUpperCase() : null,
      gen: m[2] ? 'Ryzen ' + m[2][0] + '000' : null, rgen: m[2] ? +m[2][0] : null, sfx: m[3] || '' })],
    [/ryzen\s?(\d{4})([a-z]{0,2}\d?d?)(?![a-z0-9])/g, (m) => ({
      brand: 'AMD', family: 'Ryzen ' + ryzenTier(m[1]), model: 'Ryzen ' + ryzenTier(m[1]) + ' ' + m[1] + m[2].toUpperCase(),
      gen: 'Ryzen ' + m[1][0] + '000', rgen: +m[1][0], sfx: m[2] })],
    [/threadripper\s?(pro\s?)?(\d{4}[a-z]{0,2})?/g, (m) => ({
      brand: 'AMD', family: 'Threadripper', model: m[2] ? 'Threadripper ' + (m[1] ? 'Pro ' : '') + m[2].toUpperCase() : null, gen: null,
      sock: m[2] ? (m[2][0] === '3' ? 'sTRX4' : /^[12]/.test(m[2]) ? 'TR4' : null) : null })],
    [/(?<![a-z0-9])fx[\s-]?(\d{4})(?![0-9])/g, (m, s) => AMD_CTX.test(s) || /fx[\s-]?[4-9][1-3]\d0/.test(m[0]) ? ({ brand: 'AMD', family: 'FX', model: 'FX-' + m[1], gen: null, sock: 'AM3+' }) : null],
    [/phenom\s?(ii)?\s?(x\d)?\s?(\d{3,4}[a-z]?)?/g, (m) => ({ brand: 'AMD', family: 'Phenom', model: m[3] ? 'Phenom ' + (m[1] ? 'II ' : '') + (m[2] ? m[2].toUpperCase() + ' ' : '') + m[3].toUpperCase() : null, gen: null })],
    [/athlon\s?(64|ii|silver|gold)?\s?(x2|x4)?\s?(\d{3,4}[a-z]{0,2})?/g, (m) => ({ brand: 'AMD', family: 'Athlon', model: m[3] ? 'Athlon ' + m[3].toUpperCase() : null, gen: null })],
    [/(?<![a-z0-9.])m([1-9])(?:\s?(pro|max|ultra))?(?![a-z0-9.])(?!\s?(?:ssd|nvme|sata|slot|2280|steckplatz|schraube|key|festplatte|anschluss))/g, (m, s) =>
      /apple|mac|imac|ipad/.test(s) ? ({ brand: 'Apple', family: 'Apple M' + m[1] + (m[2] ? ' ' + cap1(m[2]) : ''), model: 'Apple M' + m[1] + (m[2] ? ' ' + cap1(m[2]) : ''), gen: 'Apple M' + m[1] }) : null],
    [/snapdragon\s?x\s?(elite|plus)?/g, (m) => ({ brand: 'Qualcomm', family: 'Snapdragon X' + (m[1] ? ' ' + cap1(m[1]) : ''), model: null, gen: null })],
    // Bare desktop models (only used where cpuBare=true): 12700K, 5800X3D
    [/(?<![a-z0-9-])(1[0-5]\d{3}|[2-9]\d{3})(ks|kf|k|f)(?![a-z0-9])/g, (m, s, bare) => bare ? ({
      brand: 'Intel', family: 'Core ' + intelTier(m[1]), model: 'Core ' + intelTier(m[1]) + '-' + m[1] + m[2].toUpperCase(),
      gen: 'Intel ' + intelGen(m[1]) + '. Gen', ign: intelGen(m[1]), sfx: m[2] }) : null],
    [/(?<![a-z0-9-])([1-9]\d{3})(x3d|x|g|ge)(?![a-z0-9])/g, (m, s, bare) => (bare && (m[2] === 'x3d' || /amd|ryzen|am4|am5/.test(s))) ? ({
      brand: 'AMD', family: 'Ryzen ' + ryzenTier(m[1]), model: 'Ryzen ' + ryzenTier(m[1]) + ' ' + m[1] + m[2].toUpperCase(),
      gen: 'Ryzen ' + m[1][0] + '000', rgen: +m[1][0], sfx: m[2] }) : null],
  ];
  /** Returns CPU objects in order of appearance (deduplicated by model/family). */
  function parseCPUs(s, bare) {
    if (!s) return [];
    const found = [];
    for (const [re, fn] of CPU_RES) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(s))) {
        if (m[0] === '') { re.lastIndex++; continue; }
        const v = fn(m, s, bare);
        if (v) { v.idx = m.index; found.push(v); }
      }
    }
    found.sort((a, b) => a.idx - b.idx);
    // keep the most specific per family
    const out = [];
    for (const c of found) {
      const same = out.find((o) => o.family === c.family);
      if (same) { if (!same.model && c.model) Object.assign(same, c); if (!same.gen && c.gen) same.gen = c.gen; continue; }
      out.push(c);
    }
    return out;
  }
  function cpuSocket(c) {
    if (c.sock) return c.sock;
    const sfx = (c.sfx || '').toLowerCase();
    if (MOBILE_SFX.test(sfx)) return null;
    if (c.ign) {
      const g = c.ign;
      if (g === 2 || g === 3) return 'LGA1155';
      if (g === 4 || g === 5) return 'LGA1150';
      if (g >= 6 && g <= 9) return 'LGA1151';
      if (g === 10 || g === 11) return 'LGA1200';
      if (g >= 12 && g <= 14) return 'LGA1700';
    }
    if (c.serie === 2 && /^(k|kf|f|)$/.test(sfx) && c.model) return 'LGA1851';
    if (c.rgen) {
      if (c.rgen >= 1 && c.rgen <= 5) return 'AM4';
      if (c.rgen >= 7) return 'AM5';
    }
    return null;
  }
  const SOCKET_RE = /(?<![a-z0-9])(?:(?:fc)?lga|sockel|socket|so[ck]kel)\s?-?(\d{3,4})(?:[\s-]?(v\d|r\d|3))?(?![0-9])|(?<![a-z0-9])(am[2-5]\+?|fm[12]\+?|tr4|strx4|swrx8|sp[356])(?![a-z0-9])/g;
  function socketText(s) {
    return scanFirst(s, SOCKET_RE, (m) => {
      if (m[3]) return m[3].toUpperCase().replace('STRX4', 'sTRX4').replace('SWRX8', 'sWRX8');
      const n = +m[1];
      if ([775, 1150, 1151, 1155, 1156, 1200, 1366, 1700, 1851, 2011, 2066, 3647, 4677, 771].includes(n))
        return 'LGA' + n + (n === 2011 && m[2] ? '-3' : '');
      if ([754, 939, 940, 478, 370, 462, 423].includes(n)) return 'Sockel ' + n;
      return null;
    });
  }
  const sockKey = (v) => firstNum(v);

  /* ---- RAM / storage inside computers ------------------------------ */
  const RAM_VALUES = new Set([1, 2, 3, 4, 6, 8, 12, 16, 18, 20, 24, 32, 36, 40, 48, 64, 96, 128, 192, 256]);
  const RAM_RE1 = /(?<![\d.,])(\d{1,3})(?:[.,]0{1,2})?\s?gb?\s?(?:ram|arbeitsspeicher|memory|lpddr\d?x?|ddr\d?|unified|gemeinsamer|hauptspeicher|ram-?speicher)/g;
  const RAM_RE2 = /(?:ram|arbeitsspeicher|memory|speicher\s?\(ram\))\s?:?\s?(\d{1,3})(?:[.,]0{1,2})?\s?gb(?!\s?(?:ssd|hdd|nvme|emmc|speicher|festplatte|flash))/g;
  const SLASH_RE = /(?<![\d.,])(\d{1,2})\s?(?:gb)?\s?\/\s?(\d{3,4}|[1248])\s?(gb|tb)(?![a-z])/g;
  function ramOf(s) {
    let v = scanFirst(s, RAM_RE1, (m) => RAM_VALUES.has(+m[1]) ? +m[1] : null);
    if (v == null) v = scanFirst(s, RAM_RE2, (m) => RAM_VALUES.has(+m[1]) ? +m[1] : null);
    if (v == null) v = scanFirst(s, SLASH_RE, (m) => RAM_VALUES.has(+m[1]) && capGB(+m[2], m[3]) >= 32 ? +m[1] : null);
    if (v == null) {   // "16gb; 512gb ssd": a small lone capacity next to a bigger storage capacity
      const caps = scanAll(s, /(?<![\d.,a-z])(\d{1,4})\s?(gb|tb)(?![a-z0-9])(\s?(?:ssd|hdd|nvme|emmc|speicher|festplatte|flash|m\.2))?/g, (m) => ({ g: capGB(+m[1], m[2]), st: !!m[3] }));
      const small = caps.find((c) => !c.st && c.g <= 64 && RAM_VALUES.has(c.g));
      if (small && caps.some((c) => c.g >= 64 && c.g > small.g)) v = small.g;
    }
    return v == null ? null : v + ' GB';
  }
  const SSD_RE1 = /(?<![\d.,])(\d{1,4}(?:[.,]\d{1,2})?)\s?(gb|tb)\s?\+?\s?(?:pcie\s?|m\.?2\s?|nvme\s?|sata\s?)*(?:ssd|nvme|m\.2|hdd|festplatte|speicher(?!\s?\(ram)|storage|emmc|flash|fusion)/g;
  const SSD_RE2 = /(?:ssd|nvme|hdd|festplatte|speicher|storage|emmc)\s?:?\s?(\d{1,4}(?:[.,]\d{1,2})?)\s?(gb|tb)/g;
  function storageOf(s) {
    let v = scanFirst(s, SSD_RE1, (m) => { const g = capGB(num(m[1]), m[2]); return g >= 16 && g <= 32000 ? g : null; });
    if (v == null) v = scanFirst(s, SSD_RE2, (m) => { const g = capGB(num(m[1]), m[2]); return g >= 16 && g <= 32000 ? g : null; });
    if (v == null) v = scanFirst(s, SLASH_RE, (m) => RAM_VALUES.has(+m[1]) ? capGB(+m[2], m[3]) : null);
    return v == null ? null : fmtCap(v);
  }

  /* ---- inches, percentages, years ---------------------------------- */
  const INCH_RE = /(?<![\d.,])(\d{1,3}(?:[.,]\d{1,2})?)\s?(?:"|''|zoll|inch|-inch|-zoll|”|″|in(?![a-zäöü]))/g;
  function inchOf(s, min, max) {
    return scanFirst(s, INCH_RE, (m) => { const v = num(m[1]); return v >= min && v <= max ? v : null; });
  }
  const BATT_RE = /(?:akku|batterie|battery|kapazität|zustand|health|bh|status)[^0-9%\n]{0,28}?(\d{2,3})\s?%|(?<![\d.,])(\d{2,3})\s?%\s?(?:akku|batterie|battery|bh|kapazität|akkukapazität|batteriekapazität|batteriezustand|max|maximale|health|zustand)/g;
  function batteryOf(l) {
    return first(l, (s) => scanFirst(s, BATT_RE, (m) => { const v = +(m[1] || m[2]); return v >= 50 && v <= 100 ? v : null; }));
  }

  /* ------------------------------------------------------------------ *
   * COMMON facets (every profile)
   * ------------------------------------------------------------------ */
  const NEG = '(?<!nicht |kein |keine |ohne |nie |kaum |nichts |nix )';
  const RE_DEFEKT = new RegExp(NEG + B + '(?:defekt\\w*|defective|bastler\\w*|für teile|als teile\\w*|teilespender|ersatzteilspender|ersatzteillager|kaputt\\w*|broken|not working|funktioniert nicht|geht nicht( mehr)? an|startet nicht|lässt sich nicht einschalten|for parts|zum ausschlachten|ausschlachten|wasserschaden|displaybruch|display gebrochen)' + E);
  const RE_NEUWERTIG = new RegExp(B + '(?:neuwertig\\w*|neu ?wertig|wie neu|wie-neu|fast neu|so gut wie neu|like new|mint|neuzustand|top zustand|topzustand|tadellos\\w*|kaum benutzt|kaum getragen|kaum gebraucht|selten benutzt|nur \\d+ ?(?:x|mal) (?:benutzt|getragen|verwendet)|einmal (?:benutzt|getragen)|1x (?:benutzt|getragen))' + E);
  const RE_NEU_T = new RegExp(B + '(?:neu|new|nagelneu|brandneu|fabriksneu|fabrikneu|neuware|ungeöffnet|ungeoeffnet|originalverschweißt|originalversiegelt|versiegelt|sealed|unbenutzt|ungetragen|ungebraucht|mit etikett|neu mit etikett|nwt|bnib|bnwt|ovp neu|neu ovp)' + E + '(?! ?(?:wertig|preis|gerät|kauf))');
  const RE_NEU_B = new RegExp(B + '(?:nagelneu|brandneu|fabriksneu|fabrikneu|neuware|ungeöffnet|originalverschweißt|originalversiegelt|versiegelt|sealed|unbenutzt|ungetragen|ungebraucht|neu und unbenutzt|neu & ovp|neu mit etikett|(?:ist|sind|absolut|komplett|ganz|zustand:?) neu)' + E + '(?! ?(?:wertig|preis))');
  const RE_GEBRAUCHT = new RegExp(B + '(?:gebraucht\\w*|benutzt|used|getragen|gebrauchsspuren|abnutzung\\w*|kratzer\\w*|guter zustand|gut erhalten\\w*|gepflegt\\w*|sehr gut|funktionstüchtig|voll funktionsfähig|funktioniert einwandfrei|vintage|retro)' + E);
  function zustand(l) {
    const x = T(l);
    if (RE_DEFEKT.test(x.t)) return 'Defekt/Bastler';
    if (RE_NEUWERTIG.test(x.t)) return 'Neuwertig';
    if (RE_NEU_T.test(x.t)) return 'Neu/OVP';
    if (RE_DEFEKT.test(x.b)) return 'Defekt/Bastler';
    if (RE_NEUWERTIG.test(x.b)) return 'Neuwertig';
    if (RE_NEU_B.test(x.b)) return 'Neu/OVP';
    if (RE_GEBRAUCHT.test(x.a)) return 'Gebraucht';
    return null;
  }
  const ZUSTAND_ORDER = { 'Neu/OVP': 1, 'Neuwertig': 2, 'Gebraucht': 3, 'Defekt/Bastler': 4 };

  const RE_SUCHE = /^(?:\W*)(?:suche|such|ich suche|wir suchen|suchen|kaufe|ankauf|wtb|looking for|gesucht|biete geld für)(?![a-zäöü])|^(?:\W*)\[?suche\]?|(?<![a-z])(?:suche|kaufe|gesucht)!?$/;
  const RE_TAUSCH = /^(?:\W*)(?:tausch|tausche|trade|swap)(?![a-zäöü])|(?<![a-z])(?:tausche|tausch gegen|tauschen gegen|trade for)(?![a-z])/;
  const RE_SERVICE = /(?<![a-z])(?:wir reparieren|reparatur(?:service|dienst)?|reparaturen|repariere|reparieren alle|wir kaufen|service für|vermietung|vermiete|zu vermieten|verleih|leihe|nachhilfe|montage service)(?![a-z])/;
  function anzeigentyp(l) {
    const x = T(l);
    if (RE_SERVICE.test(x.t)) return 'Dienstleistung';
    if (RE_SUCHE.test(x.t)) return 'Suche';
    if (RE_TAUSCH.test(x.t)) return 'Tausch';
    if (/^(?:\W*)(?:suche|ich suche|kaufe)(?![a-zäöü])/.test(x.b) && !x.t) return 'Suche';
    return 'Biete';
  }

  const RE_OVP = /(?<![a-z])(?:ovp|originalverpackung|originalverpackt|original ?verpackt|original ?verpackung|originalkarton|original ?karton|orig\.? ?verpackung|mit karton|in der box|mit box|original box|box vorhanden|verpackung vorhanden|full ?box|fullset|full set|versiegelt|sealed)(?![a-z])/;
  const RE_NO_OVP = /(?:ohne|keine|kein|leider keine)\s(?:original)?\s?(?:ovp|verpackung|karton|box)/;
  const RE_RECHNUNG = /(?<![a-z])(?:rechnung\w*|kaufbeleg|kassabon|kassenbon|kaufnachweis|beleg vorhanden|receipt|kaufquittung|quittung)(?![a-z])/;
  const RE_NO_RECHNUNG = /(?:ohne|keine|kein)\s(?:\w+\s)?(?:rechnung|beleg)/;
  const RE_GARANTIE = /(?<![a-z])(?:garantie\w*|herstellergarantie|gewährleistung|warranty|applecare\+?)(?![a-z])/g;
  function hasGarantie(s) {
    return scanFirst(s, RE_GARANTIE, (m) => {
      const pre = s.slice(Math.max(0, m.index - 40), m.index);
      const post = s.slice(m.index, m.index + 60);
      if (/(?:kein|keine|ohne|jegliche|jede|ausschluss|nicht|privatverkauf)\W*(?:\w+\W+){0,3}$/.test(pre)) return null;
      if (/ausgeschlossen|ausschluss|keine rücknahme|übernommen|abgelaufen|vorbei|nicht mehr/.test(post)) return null;
      if (/(?:privat\w*|da)\W+(?:\w+\W+){0,3}$/.test(pre) && /keine|ausgeschlossen/.test(post)) return null;
      return true;
    }) === true;
  }
  const RE_VERSAND = /(?<![a-z])(?:versand\w*|verschick\w*|zusend\w*|postversand|paketversand|paylivery|shipping|ship|per post|mit der post)(?![a-z])/g;
  function hasVersand(s) {
    if (/(?:kein|keinen|nicht)\s(?:\w+\s)?versand|nur (?:selbst)?abholung|ausschließlich abholung|versand nicht möglich|kein verschicken|nur persönliche übergabe/.test(s)) return false;
    return scanFirst(s, RE_VERSAND, () => true) === true;
  }
  function extras(l) {
    const a = T(l).a, out = [];
    if (RE_OVP.test(a) && !RE_NO_OVP.test(a)) out.push('OVP');
    if (RE_RECHNUNG.test(a) && !RE_NO_RECHNUNG.test(a)) out.push('Rechnung');
    if (hasGarantie(a)) out.push('Garantie');
    if (hasVersand(a) || l.paylivery === true) out.push('Versand möglich');
    return out;
  }
  function verhandelbar(l) {
    const a = T(l).a;
    if (/fixpreis|festpreis|preis ist fix|preis fix|fix preis|nicht verhandelbar|keine verhandlung|kein handeln|letzter preis|preis ist final/.test(a)) return false;
    if (/(?<![a-z])(?:vb|vhb|verhandelbar|verhandlungsbasis|verhandlungssache|preisvorschlag|preisvorschläge|preis vorschlag|angebote? (?:willkommen|gerne)|preis ist verhandelbar|obo|nvb)(?![a-z])/.test(a)) return true;
    return null;
  }
  const COMMON = [
    F('ad_type', 'Anzeigentyp', 'enum', anzeigentyp, { sort: 'count' }),
    F('condition', 'Zustand (Text)', 'enum', zustand, { sort: 'natural', sortKey: (v) => ZUSTAND_ORDER[v] || 9 }),
    F('extras', 'Extras', 'enum', (l) => extras(l), { multi: true }),
    F('negotiable', 'Verhandelbar', 'bool', verhandelbar),
    F('seller', 'Verkäufer', 'enum', (l) => l.isPrivate === true ? 'Privat' : l.isPrivate === false ? 'Händler' : null),
    F('paylivery', 'PayLivery', 'bool', (l) => typeof l.paylivery === 'boolean' ? l.paylivery : null),
  ];

  /* ------------------------------------------------------------------ *
   * PROFILES: PC components
   * ------------------------------------------------------------------ */
  const GPU_BRANDS = V([
    'ASUS|asus|rog|strix|tuf gaming', 'MSI|msi', 'Gigabyte|gigabyte|aorus|giga byte', 'Zotac|zotac|zotag', 'Palit|palit', 'Gainward|gainward',
    'Sapphire|sapphire', 'PowerColor|power ?color', 'XFX|xfx', 'EVGA|evga', 'PNY|pny', 'KFA2|kfa2|kfa²', 'Galax|galax|galaxy(?= geforce)',
    'Inno3D|inno ?3d', 'ASRock|asrock', 'Founders Edition|founders(?: edition)?|\\bfe\\b(?= ?(?:edition|\\d))', 'Colorful|colorful', 'Manli|manli',
    'Club 3D|club ?3d', 'Point of View|point of view', 'HIS|his(?= (?:radeon|hd|rx|r9))', 'Biostar|biostar', 'Matrox|matrox',
    'Acer|acer|predator(?= (?:bifrost|rtx|geforce))', 'Sparkle|sparkle', 'Dell|dell', 'HP|hp', 'Lenovo|lenovo', 'Fujitsu|fujitsu', 'Apple|apple',
  ]);
  const RE_GPU_ACC = /(?<![a-z])(?:halter\w*|halterung|stütze|support ?bracket|bracket|riser\w*|backplate\w*|wasserblock|waterblock|wasserkühl\w*|kühler|kühlkörper|lüfter|fan(?:s)?|wärmeleit\w*|thermal ?pad\w*|kabel|adapter|splitter|verlängerung\w*|bridge|sli[\s-]?brücke|egpu|gehäuse|enclosure|dock|verpackung|ovp only|nur ovp|nur verpackung|leerkarton|karton|box only)(?![a-z])/;
  const RE_PC = /(?<![a-z])(?:gaming[\s-]?pc|komplett[\s-]?pc|pc[\s-]?system|desktop[\s-]?pc|tower[\s-]?pc|computer|rechner|gaming[\s-]?rechner|pc set|gamingsetup|gaming setup)(?![a-z])/;
  const RE_LAPTOP = /(?<![a-z])(?:laptop|notebook|macbook|thinkpad|zenbook|elitebook)(?![a-z])/;
  const gpuProfile = {
    id: 'gpu', label: 'Grafikkarten',
    match: { categoryIds: [5882], categoryNames: [/grafikkarte/i],
      keywords: [/grafikkarte|graka|(?<![a-z])gpu(?![a-z])|geforce|radeon|(?<![a-z])(?:rtx|gtx)\s?\d{3,4}|(?<![a-z])rx\s?\d{3,4}|(?<![a-z])arc\s?[ab]\d{3}/i] },
    facets: [
      F('gpu_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        if (RE_DEFEKT.test(x.t)) return 'Defekt/Bastler';
        if (RE_PC.test(x.t) && !/grafikkarte (?:aus|von)/.test(x.t)) return 'Komplett-PC';
        if (RE_LAPTOP.test(x.t) && !/für (?:laptop|notebook)|egpu/.test(x.t)) return 'Laptop';
        if (accTerm(x.t, RE_GPU_ACC) || (!parseGPUs(x.t).length && /(?<![a-z])(?:kühler|lüfter|riser|backplate|halter|bracket)/.test(x.t))) return 'Zubehör';
        if (/(?:mining|miner)[\s-]?(?:rig|gehäuse|rahmen|frame)/.test(x.t)) return 'Mining-Rig';
        return 'Grafikkarte';
      }, { primary: true }),
      F('gpu_model', 'Modell', 'enum', (l) => multi(l, parseGPUs), { multi: true, primary: true, group: gpuGroup, sortKey: gpuKey }),
      F('gpu_vram', 'VRAM', 'enum', (l) => first(l, vramOf), CAPF),
      F('gpu_maker', 'Chiphersteller', 'enum', (l) => {
        const g = multi(l, parseGPUs);
        if (g) return gpuMaker(g[0]);
        const a = T(l).a;
        return NV_CTX.test(a) ? 'NVIDIA' : AMD_CTX.test(a) ? 'AMD' : /intel\s?(?:arc|iris|uhd)|(?<![a-z])arc\s?[ab]\d/.test(a) ? 'Intel' : null;
      }),
      F('gpu_brand', 'Hersteller (Board)', 'enum', (l) => GPU_BRANDS.in(l)),
    ],
  };
  const VRAM_VALUES = new Set([0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 11, 12, 16, 20, 24, 32, 48]);
  const VRAM_RE = /(?<![\d.,])(\d{1,4}(?:[.,]5)?)\s?(gb|g|mb)(?![a-z0-9])/g;
  const VRAM_CODE = /(?<![a-z0-9])(?:[a-z]{0,8}-)?o?(\d{1,2})g(?:d\d)?(?![a-z0-9])/g;
  function vramOf(s) {
    const v = scanFirst(s, VRAM_RE, (m, str) => {
      const gb = capGB(num(m[1]), m[2] === 'g' ? 'gb' : m[2]);
      if (!VRAM_VALUES.has(gb) && !(m[2] === 'mb' && [32, 64, 128, 256, 512, 768].includes(+m[1]))) return null;
      const post = str.slice(m.index + m[0].length, m.index + m[0].length + 22);
      if (/^\W*(?:lp)?ddr[45]x?|^\W*(?:ram\W+ddr|arbeitsspeicher|system|unified)|^\W*(?:ssd|hdd|nvme|emmc|festplatte|speicherkarte|speicher(?!\s?gddr))/.test(post)) return null;
      if (gb >= 8 && /^\W*ram/.test(post)) return null;
      if (/(?:ram|arbeitsspeicher)\W*$/.test(str.slice(Math.max(0, m.index - 14), m.index)) && gb >= 16) return null;
      return gb;
    });
    if (v != null) return fmtCap(v);
    const c = scanFirst(s, VRAM_CODE, (m) => VRAM_VALUES.has(+m[1]) && +m[1] >= 2 ? +m[1] : null);
    return c != null ? fmtCap(c) : null;
  }

  const CPU_BRAND_RE = /intel|amd|ryzen|apple/;
  const cpuProfile = {
    id: 'cpu', label: 'Prozessoren (CPUs)',
    match: { categoryIds: [5880], categoryNames: [/cpu|prozessor/i],
      keywords: [/(?<![a-z])(?:cpu|prozessor|ryzen\s?[3579]\s?\d{4}|core\s?i[3579]\s?-?\d{4,5}|i[3579]-\d{4,5}|threadripper|xeon)(?![a-z])/i] },
    facets: [
      F('cpu_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        const cpus = parseCPUs(x.t, true);
        if ((/(?<![a-z])(?:mainboard|motherboard|board|mobo|ga-)/.test(x.t) || chipsetOf(x.t)) && cpus.length) return 'Bundle (CPU + Board)';
        if (/(?<![a-z])(?:kühler|lüfter|cooler|aio|wasserkühlung|wärmeleitpaste|kühlkörper)(?![a-z])/.test(x.t) && !cpus.length) return 'Kühler/Zubehör';
        if (cpus.length || /(?<![a-z])(?:cpu|prozessor|processor)(?![a-z])/.test(x.t)) return 'CPU';
        if (/arduino|esp32|esp8266|raspberry|simatic|mikrocontroller|microchip|mcu|siemens|servo|miner/.test(x.t)) return 'Elektronik/Sonstiges';
        return 'Sonstiges';
      }, { primary: true }),
      F('cpu_model', 'Modell', 'enum', (l) => multi(l, (s) => parseCPUs(s, true).filter((c) => c.model).map((c) => c.model)),
        { multi: true, primary: true, group: (v) => v.replace(/[-\s]\w*\d\w*( v\d)?$/, '') }),
      F('cpu_family', 'Serie', 'enum', (l) => first(l, (s) => { const c = parseCPUs(s, true)[0]; return c ? c.family : null; }), NAT),
      F('cpu_gen', 'Generation', 'enum', (l) => first(l, (s) => { const c = parseCPUs(s, true).find((x) => x.gen); return c ? c.gen : null; }),
        { sort: 'natural', sortKey: firstNum }),
      F('cpu_socket', 'Sockel', 'enum', (l) => first(l, socketText) || first(l, (s) => { const c = parseCPUs(s, true)[0]; return c ? cpuSocket(c) : null; }),
        { sort: 'natural', sortKey: sockKey }),
      F('cpu_brand', 'Hersteller', 'enum', (l) => first(l, (s) => { const c = parseCPUs(s, true)[0]; return c ? c.brand : (/intel/.test(s) ? 'Intel' : /amd/.test(s) ? 'AMD' : null); })),
      F('cpu_cooler', 'Kühler dabei', 'bool', (l) => /(?:mit|inkl\.?|samt|\+|plus)\s?(?:\w+\s)?(?:boxed[\s-]?)?(?:kühler|lüfter|cooler)|boxed/.test(T(l).a) ? true : (/tray|ohne kühler/.test(T(l).a) ? false : null)),
    ],
  };

  const RAM_BRANDS = V(['Corsair|corsair|vengeance|dominator', 'G.Skill|g\\.? ?skill|trident ?z|ripjaws', 'Kingston|kingston|hyperx|fury(?= (?:beast|renegade|impact))', 'Crucial|crucial|ballistix',
    'Samsung|samsung', 'SK Hynix|sk ?hynix|hynix', 'Micron|micron', 'TeamGroup|team ?group|t-?force', 'Patriot|patriot|viper', 'ADATA|a-?data|xpg', 'Lexar|lexar',
    'Ramaxel|ramaxel', 'Transcend|transcend', 'Mushkin|mushkin', 'Apacer|apacer', 'GeIL|geil', 'Thermaltake|thermaltake', 'OCZ|ocz', 'Elpida|elpida', 'Infineon|infineon|qimonda']);
  const RAM_SPEEDS = [266, 333, 400, 533, 667, 800, 1066, 1333, 1600, 1866, 2133, 2400, 2666, 2933, 3000, 3200, 3466, 3600, 3733, 3866, 4000, 4133, 4266, 4400, 4600, 4800, 5200, 5600, 6000, 6200, 6400, 6600, 6800, 7200, 7600, 8000, 8200, 8400, 8800, 9600];
  function snapSpeed(v) {
    let best = null, bd = 1e9;
    for (const s of RAM_SPEEDS) { const d = Math.abs(s - v); if (d < bd) { bd = d; best = s; } }
    return bd / best <= 0.03 ? best : null;
  }
  const RAMSPD_RE = /(?<![\d.,])(\d{3,4})\s?(?:mhz|mt\/?\s?s|mts)|ddr\s?[2-5]l?[\s-](\d{3,4})(?![0-9])|(?<![a-z0-9])pc([2-5])l?-(\d{4,5})/g;
  function ramSpeed(s) {
    return scanFirst(s, RAMSPD_RE, (m) => {
      let v;
      if (m[1]) v = +m[1];
      else if (m[2]) v = +m[2];
      else { const n = +m[4]; v = (m[4].length === 5 || m[3] !== '4' && m[3] !== '5') ? n / 8 : n; }
      const sp = snapSpeed(v);
      return sp ? sp + ' MHz' : null;
    });
  }
  const RAMTYPE_RE = /(?<![a-z0-9])(lp)?ddr\s?-?([2-5])(?![0-9])|(?<![a-z0-9])pc([2-5])l?-\d{4}|(?<![a-z0-9])(sdram|ddr)(?![0-9a-z\s-]?\d)/g;
  function ramType(s) {
    return scanFirst(s, RAMTYPE_RE, (m) => m[2] ? (m[1] ? 'LPDDR' : 'DDR') + m[2] : m[3] ? 'DDR' + m[3] : m[4] === 'sdram' ? 'SDRAM' : null);
  }
  const KIT_RE = /(?<![\d.,])(\d)\s?(?:x|stk\.?|stück)\s?(\d{1,3})\s?(gb|g|mb)(?![a-z])/g;
  const ramProfile = {
    id: 'ram', label: 'Arbeitsspeicher (RAM)',
    match: { categoryIds: [5887], categoryNames: [/ram|arbeitsspeicher/i], keywords: [/(?<![a-z])(?:ram|arbeitsspeicher|ddr[2-5]|so-?dimm)(?![a-z])/i] },
    facets: [
      F('ram_type', 'Typ', 'enum', (l) => first(l, ramType), { primary: true, sort: 'natural', sortKey: firstNum }),
      F('ram_total', 'Kapazität (gesamt)', 'enum', (l) => first(l, (s) => {
        const kit = scanFirst(s, KIT_RE, (m) => ({ n: +m[1], gb: capGB(+m[2], m[3] === 'g' ? 'gb' : m[3]) }));
        if (kit && kit.n >= 1 && kit.n <= 16) return fmtCap(kit.n * kit.gb);
        return scanFirst(s, CAP_RE, (m, str) => {
          const g = capGB(num(m[1]), m[2] === 'g' ? 'gb' : m[2]);
          if (/^\s?\/\s?s|^\s?(?:ssd|hdd|nvme)/.test(str.slice(m.index + m[0].length, m.index + m[0].length + 6))) return null;
          return g >= 0.0625 && g <= 1024 ? fmtCap(g) : null;
        });
      }), Object.assign({ primary: true }, CAPF)),
      F('ram_kit', 'Module', 'enum', (l) => first(l, (s) => scanFirst(s, KIT_RE, (m) => +m[1] >= 1 && +m[1] <= 16 ? m[1] + '× ' + fmtCap(capGB(+m[2], m[3] === 'g' ? 'gb' : m[3])) : null)),
        { sort: 'natural', sortKey: (v) => { const m = /(\d+)× (.*)/.exec(v); return m ? +m[1] * capKey(m[2]) : 0; } }),
      F('ram_speed', 'Takt', 'enum', (l) => first(l, ramSpeed), { sort: 'natural', sortKey: firstNum }),
      F('ram_form', 'Bauform', 'enum', (l) => classify(l, [
        ['Server (ECC/REG)', /(?<![a-z])(?:ecc|registered|reg|rdimm|lrdimm|server|fb-?dimm)(?![a-z])/, /(?<![a-z])(?:ecc|registered|rdimm|lrdimm)(?![a-z])/],
        ['SO-DIMM (Laptop)', /so[\s-]?dimm|sodimm|notebook|laptop|macbook|imac/, /so[\s-]?dimm|sodimm|notebook|laptop/],
        ['DIMM (Desktop)', /(?<![a-z])(?:u?dimm|desktop|pc[\s-]?ram|gaming)(?![a-z])|(?:vengeance|trident|ripjaws|fury beast|ballistix|dominator)/, /(?<![a-z])(?:u?dimm|desktop)(?![a-z])/],
      ])),
      F('ram_cl', 'Latenz', 'enum', (l) => first(l, (s) => scanFirst(s, /(?<![a-z])cl\s?-?(\d{1,2})(?![0-9])/g, (m) => +m[1] >= 5 && +m[1] <= 50 ? 'CL' + m[1] : null)), { sort: 'natural', sortKey: firstNum }),
      F('ram_rgb', 'RGB', 'bool', (l) => /(?<![a-z])rgb(?![a-z])/.test(T(l).a) ? true : null),
      F('ram_brand', 'Hersteller', 'enum', (l) => RAM_BRANDS.in(l)),
    ],
  };

  const STORAGE_BRANDS = V(['Samsung|samsung', 'Western Digital|western digital|wd(?=[\\s_-]?(?:black|blue|red|green|purple|gold|elements|my|passport|\\d))|wd', 'Seagate|seagate|barracuda|ironwolf|exos',
    'Crucial|crucial', 'Kingston|kingston', 'SanDisk|sandisk|san disk', 'Toshiba|toshiba', 'Intenso|intenso', 'Corsair|corsair', 'Lexar|lexar', 'HGST/Hitachi|hgst|hitachi',
    'Synology|synology', 'QNAP|qnap', 'Transcend|transcend', 'Verbatim|verbatim', 'LaCie|lacie', 'ADATA|a-?data|xpg', 'Kioxia|kioxia', 'Intel|intel', 'Micron|micron',
    'SK Hynix|sk ?hynix|hynix', 'Teamgroup|team ?group', 'Patriot|patriot', 'PNY|pny', 'Fanxiang|fanxiang', 'Netac|netac', 'Sabrent|sabrent', 'Gigabyte|gigabyte|aorus',
    'MSI|msi', 'Fujitsu|fujitsu', 'HP|hp|hpe', 'Dell|dell', 'Lenovo|lenovo', 'Maxtor|maxtor', 'Buffalo|buffalo', 'Hama|hama', 'Sony|sony', 'Apple|apple']);
  const storageProfile = {
    id: 'storage', label: 'Festplatten & SSDs',
    match: { categoryIds: [5867, 5868, 5869, 5870, 7117, 6914, 2761], categoryNames: [/festplatte|speicherkarte|usb-stick|ssd/i],
      keywords: [/(?<![a-z])(?:ssd|hdd|nvme|festplatte|m\.2|speicherkarte|micro\s?sd|usb-?stick|nas)(?![a-z])/i] },
    facets: [
      F('st_kind', 'Typ', 'enum', (l) => classify(l, [
        ['NAS', /(?<![a-z])(?:nas|synology|qnap|diskstation|netzwerkspeicher)(?![a-z])/],
        ['Zubehör (Gehäuse/Adapter)', /(?<![a-z])(?:gehäuse|adapter|dock\w*|einbaurahmen|rahmen|caddy|kabel|enclosure|kühlkörper|heatsink)(?![a-z])(?!.*\d\s?(?:gb|tb))/],
        ['SSD (NVMe)', /nvme|pcie|(?<![a-z])m\.?2(?![0-9]).{0,15}(?:2280|nvme|pcie)|(?<![a-z])(?:sn\d{3,4}|9[89]0 ?pro|970 ?evo)/],
        ['SSD (SATA/M.2)', /(?<![a-z])(?:ssd|solid state|msata)(?![a-z])/],
        ['Speicherkarte', /micro\s?sd|(?<![a-z])sd[\s-]?(?:karte|card|hc|xc)|speicherkarte|sdxc|sdhc|cf[\s-]?(?:karte|card)|compact ?flash|cfexpress|memory ?stick|xqd/],
        ['USB-Stick', /usb[\s-]?stick|usb[\s-]?flash|speicherstick|pendrive|usb-?speicher/],
        ['HDD', /(?<![a-z])(?:hdd|festplatte\w*|hard ?dis[ck]|harddisk|\d{4,5}\s?(?:u\/?\s?min|rpm)|sas|ironwolf|barracuda|wd (?:red|blue|green|purple)|exos|scorpio)(?![a-z])/],
      ], (l) => /(?<![a-z])(?:nvme|m\.2)(?![a-z0-9])/.test(T(l).b) ? 'SSD (NVMe)' : /(?<![a-z])ssd(?![a-z])/.test(T(l).b) ? 'SSD (SATA/M.2)' : /hdd|festplatte/.test(T(l).b) ? 'HDD' : null), { primary: true }),
      F('st_capacity', 'Kapazität', 'enum', (l) => first(l, (s) => scanFirst(s, CAP_RE, (m, str) => {
        if (m[2] === 'g' || m[2] === 'mb') return null;
        if (/^\s?\/\s?s/.test(str.slice(m.index + m[0].length, m.index + m[0].length + 4))) return null;
        const g = capGB(num(m[1]), m[2]);
        return g >= 1 && g <= 40000 ? fmtCap(g) : null;
      })), Object.assign({ primary: true }, CAPF)),
      F('st_form', 'Bauform', 'enum', (l) => first(l, (s) => {
        if (/(?<![a-z])m\.?2(?![0-9])|2280|2242|2230/.test(s)) return 'M.2';
        if (/msata/.test(s)) return 'mSATA';
        if (/(?<![a-z])u\.2(?![0-9])/.test(s)) return 'U.2';
        if (/(?<![\d,.])2[,.]5\s?(?:"|''|'|zoll|inch|-zoll)|2[,.]5"|(?<![\d,.])2[,.]5 (?:hdd|ssd|festplatte|sata)/.test(s)) return '2,5"';
        if (/(?<![\d,.])3[,.]5\s?(?:"|''|'|zoll|inch|-zoll)|(?<![\d,.])3[,.]5 (?:hdd|festplatte|sata)/.test(s)) return '3,5"';
        if (/extern|portable|usb[\s-]?(?:3|c|festplatte)|my passport|elements|t7|t5/.test(s)) return 'Extern';
        return null;
      })),
      F('st_iface', 'Schnittstelle', 'enum', (l) => first(l, (s) => {
        const p = /pcie\s?(?:gen\s?)?([345])(?:[.,]0)?/.exec(s);
        if (p) return 'PCIe ' + p[1] + '.0';
        if (/nvme|pcie/.test(s)) return 'PCIe (NVMe)';
        if (/(?<![a-z])sas(?![a-z])/.test(s)) return 'SAS';
        if (/(?<![a-z])sata(?![a-z])/.test(s)) return 'SATA';
        if (/thunderbolt/.test(s)) return 'Thunderbolt';
        if (/usb[\s-]?c|usb[\s-]?3|usb(?![a-z])/.test(s)) return 'USB';
        if (/(?<![a-z])ide(?![a-z])|(?<![a-z])pata(?![a-z])/.test(s)) return 'IDE';
        return null;
      })),
      F('st_rpm', 'Drehzahl', 'enum', (l) => first(l, (s) => scanFirst(s, /(?<![\d.,])(4200|5400|5900|7200|10\.?000|15\.?000|10k|15k)\s?(?:u\/?min|rpm|upm|umdrehungen|k(?![a-z]))?(?![0-9])/g,
        (m, str) => /rpm|u\/?min|upm|k|umdreh/.test(m[0]) || /hdd|festplatte/.test(str) ? String(num(m[1].replace('k', '000'))).replace(/(\d)(?=(\d{3})+$)/, '$1.') + ' U/min' : null)), { sort: 'natural', sortKey: (v) => num(v.replace('.', '')) }),
      F('st_hours', 'Betriebsstunden', 'range', (l) => first(l, (s) => scanFirst(s, /(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+|\d{2,6})\s?(?:h|std\.?|stunden|betriebsstunden|power[\s-]?on[\s-]?hours?)(?![a-z])/g,
        (m) => { const v = num(m[1]); return v >= 1 && v <= 200000 ? v : null; })), { unit: 'h' }),
      F('st_health', 'Gesundheit', 'range', (l) => first(l, (s) => scanFirst(s, /(?:gesundheit|health|zustand|lebensdauer)[^0-9%]{0,15}(\d{2,3})\s?%/g, (m) => +m[1] <= 100 ? +m[1] : null)), { unit: '%' }),
      F('st_brand', 'Hersteller', 'enum', (l) => STORAGE_BRANDS.in(l)),
    ],
  };

  const MB_BRANDS = V(['ASUS|asus|rog|tuf|prime|maximus|strix', 'MSI|msi|mpg|mag(?= [bxz]\\d)', 'Gigabyte|gigabyte|aorus|ga-', 'ASRock|asrock|as rock', 'Biostar|biostar',
    'EVGA|evga', 'Supermicro|supermicro', 'Intel|intel', 'Fujitsu|fujitsu', 'Dell|dell', 'HP|hp', 'Lenovo|lenovo', 'Acer|acer', 'NZXT|nzxt']);
  const CHIPSET_RE = /(?<![a-z0-9])(?:p\d)?([abhqxz])(\d{2,3})([em]?)(?![0-9])/g;
  function chipsetOf(s) {
    return scanFirst(s, CHIPSET_RE, (m) => {
      const L = m[1], n = m[2];
      if (n.length === 2 && !/^[5-9]\d$/.test(n)) return null;
      if (n.length === 3 && !(/^[1-9][1-9]0$/.test(n) || n === '299')) return null;
      if (n.length === 3 && L === 'a' && !/^[3-9]20$/.test(n)) return null;
      return (L + n + (m[3] === 'e' ? 'E' : '')).toUpperCase();
    }) || scanFirst(s, /(?<![a-z0-9])(990fx|970|890fx|880g|780g)(?![0-9])/g, (m, str) => /amd|am3/.test(str) ? m[1].toUpperCase() : null);
  }
  const mbProfile = {
    id: 'mainboard', label: 'Mainboards',
    match: { categoryIds: [5885], categoryNames: [/mainboard/i], keywords: [/mainboard|motherboard|(?<![a-z])mobo(?![a-z])/i] },
    facets: [
      F('mb_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        if (/arduino|esp32|esp8266|esp-\d|raspberry|nodemcu|(?<![a-z])pico(?![a-z])|mikrocontroller|breadboard|shield|sensor|rp2040/.test(x.t)) return 'Mikrocontroller/Elektronik';
        if (RE_DEFEKT.test(x.t)) return 'Defekt/Bastler';
        if (RE_PC.test(x.t)) return 'Komplett-PC/Set';
        if (parseCPUs(x.t, true).length || /(?:mit|inkl\.?|\+|und|samt)\s?(?:\w+\s)?(?:cpu|prozessor|ram)|bundle|aufrüst|kombo|combo/.test(x.t)) return 'Bundle (Board + CPU/RAM)';
        if (/notebook|laptop|logicboard|logic board|imac|macbook/.test(x.t)) return 'Notebook-/OEM-Board';
        if (/(?<![a-z])(?:adapter|kabel|blende|i\/o|backplate|halter|cpu[\s-]?kühler)(?![a-z])/.test(x.t) && !chipsetOf(x.t)) return 'Zubehör';
        return 'Mainboard';
      }, { primary: true }),
      F('mb_socket', 'Sockel', 'enum', (l) => first(l, socketText) || first(l, (s) => { const c = parseCPUs(s, true)[0]; return c ? cpuSocket(c) : null; }) || first(l, (s) => {
        const c = chipsetOf(s); if (!c) return null;
        if (/^[ABX](3|4|5)[257]0/.test(c) || /^A320|^A520/.test(c)) return 'AM4';
        if (/^[ABX](6|8)[2-7]0|^B840|^B850|^X870/.test(c)) return 'AM5';
        if (/^[BHZQ](6|7)[1-9]0/.test(c)) return 'LGA1700';
        if (/^[BHZQ]8[0-9]0/.test(c)) return 'LGA1851';
        if (/^[BHZQ](4|5)[1-9]0/.test(c)) return 'LGA1200';
        if (/^[BHZQ](1|2|3)[1-9]0/.test(c)) return 'LGA1151';
        if (/^[BHZQ](8|9)\d$/.test(c)) return 'LGA1150';
        if (/^[BHZQ](6|7)\d$/.test(c)) return 'LGA1155';
        if (/^990FX|^970/.test(c)) return 'AM3+';
        if (c === 'X99') return 'LGA2011-3';
        return null;
      }), { primary: true, sort: 'natural', sortKey: sockKey }),
      F('mb_chipset', 'Chipsatz', 'enum', (l) => first(l, chipsetOf), { sort: 'natural', sortKey: firstNum }),
      F('mb_form', 'Formfaktor', 'enum', (l) => first(l, (s) => {
        if (/e-?atx/.test(s)) return 'E-ATX';
        if (/mini[\s-]?itx|(?<![a-z])itx(?![a-z])|(?<![a-z0-9])[abhxz]\d{3}[\s-]?i(?![a-z0-9])/.test(s)) return 'Mini-ITX';
        if (/micro[\s-]?atx|(?<![a-z])m-?atx|µ-?atx|u-?atx|(?<![a-z0-9])[abhxz]\d{2,3}m(?![a-z0-9])|-m(?:\s|$)/.test(s)) return 'Micro-ATX';
        if (/(?<![a-z])atx(?![a-z])/.test(s)) return 'ATX';
        return null;
      })),
      F('mb_ram', 'RAM-Typ', 'enum', (l) => first(l, ramType), { sort: 'natural', sortKey: firstNum }),
      F('mb_wifi', 'WLAN', 'bool', (l) => /wi-?fi|wlan|(?<![a-z])ax(?![a-z])|wireless/.test(T(l).a) ? true : null),
      F('mb_brand', 'Hersteller', 'enum', (l) => MB_BRANDS.in(l)),
    ],
  };

  const PSU_BRANDS = V(['be quiet!|be ?quiet|bequiet', 'Corsair|corsair', 'Seasonic|seasonic|sea sonic', 'Thermaltake|thermaltake', 'Cooler Master|cooler ?master', 'EVGA|evga', 'NZXT|nzxt',
    'MSI|msi', 'ASUS|asus|rog thor', 'Enermax|enermax', 'FSP|fsp', 'Antec|antec', 'Gigabyte|gigabyte|aorus', 'Super Flower|super ?flower', 'LC-Power|lc-?power', 'Chieftec|chieftec',
    'Xilence|xilence', 'Fractal Design|fractal', 'SilverStone|silverstone', 'Sharkoon|sharkoon', 'Deepcool|deepcool', 'Lian Li|lian ?li', 'Phanteks|phanteks', 'Cougar|cougar', 'Inter-Tech|inter-?tech',
    'Dell|dell', 'HP|hp', 'Lenovo|lenovo', 'Apple|apple', 'Asus|asus', 'Acer|acer', 'Toshiba|toshiba', 'Sony|sony', 'Fujitsu|fujitsu', 'LiteOn|lite-?on', 'Delta|delta', 'APC|apc', 'Hama|hama']);
  const RE_PSU_ATX = /(?<![a-z])(?:atx|sfx|80\s?(?:\+|plus|pl\.)|modular|psu|pc[\s-]?netzteil\w*|pc[\s-]?nezteil|netzteil\s?(?:für|fuer)\s?(?:pc|gaming)|be ?quiet|seasonic|straight power|pure power|dark power|system power|[3-9][05]0\s?w(?:att)?\s?(?:pc|atx|netzteil)|1[0-6]00\s?w)(?![a-z])/;
  const psuProfile = {
    id: 'psu', label: 'Netzteile',
    match: { categoryIds: [5886], categoryNames: [/netzteil/i], keywords: [/(?<![a-z])(?:netzteil|psu|atx-?netzteil)(?![a-z])/i] },
    facets: [
      F('psu_type', 'Artikeltyp', 'enum', (l) => classify(l, [
        ['USV', /(?<![a-z])(?:usv|ups|back-?ups|smart-?ups)(?![a-z])/],
        ['Dockingstation', /dock(?:ing)?/],
        ['PC-Netzteil (ATX/SFX)', RE_PSU_ATX],
        ['Laptop-Netzteil/Ladegerät', /laptop|notebook|ladegerät|ladegeraet|charger|usb-?c|thinkpad|macbook|magsafe|elitebook|latitude|vaio|satellite|19[.,]5\s?v|(?<![\d.,])(?:19|20)\s?v(?![a-z])|65\s?w|90\s?w|45\s?w|ac adapt/],
        ['PC-Netzteil (ATX/SFX)', /corsair|thermaltake|cooler ?master|enermax|chieftec|xilence|super ?flower|lc-?power|fsp|antec|nzxt|(?<![\d.,])[3-9][05]0\s?(?:w|watt)(?![a-z])|rm\d{3}|cx\d{3}|hx\d{3,4}/],
        ['Kabel', /kabel|cable/],
        ['Steckernetzteil/Labornetzteil', /(?<![\d.,])\d{1,2}(?:[.,]\d)?\s?v(?![a-z])|stecker|labor|adapter|trafo|transformator|hohlstecker|led/],
      ], (l) => {
        const x = T(l);
        const w = first(l, (s) => scanFirst(s, /(?<![\d.,])(\d{2,4})\s?(?:w|watt)(?![a-z])|(?<![a-z0-9])(?:a|fx|bn)[\s-]?(\d{3})(?![0-9])/g, (m) => +(m[1] || m[2])));
        if (/netzteil|netzgerät|netzgerat|power supply|psu/.test(x.t)) {
          if (w >= 300 && w <= 2000) return 'PC-Netzteil (ATX/SFX)';
          if (/computer|(?<![a-z])pc(?![a-z])|server|desktop|z\d{3}|workstation|tower|mini-?pc/.test(x.t)) return 'PC-Netzteil (ATX/SFX)';
          if (/(?<![a-z])(?:hp|lenovo|dell|acer|asus|apple|fujitsu|toshiba|sony|msi|samsung|compaq|medion|packard)(?![a-z])|slimtip|folio/.test(x.t) || (w && w <= 240 && w >= 30)) return 'Laptop-Netzteil/Ladegerät';
          if (/(?<![\d.,])\d{1,2}(?:[.,]\d)?\s?(?:v|volt|vdc)(?![a-z])|(?<![a-z])dc(?![a-z])|ampere|amper/.test(x.t)) return 'Steckernetzteil/Labornetzteil';
        }
        return 'Sonstiges';
      }), { primary: true }),
      F('psu_watt', 'Leistung', 'enum', (l) => first(l, (s) => scanFirst(s, /(?<![\d.,])(\d{2,4})\s?(?:w|watt)(?![a-z])|(?<![a-z0-9])(?:rm[xei]?|hx|tx|cx|cxm|sf|sfx|gx|px|ax|axi|a|mwe|v|g)[\s-]?(\d{3,4})[a-z]{0,2}(?![0-9])/g, (m) => {
        const v = +(m[1] || m[2]);
        if (m[2] && !(v >= 300 && v <= 1700)) return null;
        return v >= 10 && v <= 2500 ? v + ' W' : null;
      })), { primary: true, sort: 'natural', sortKey: firstNum }),
      F('psu_eff', 'Effizienz', 'enum', (l) => first(l, (s) => {
        const m = /80\s?(?:\+|plus|pl\.?)\s?(bronze|silver|silber|gold|platinum|platin|titanium|titan|white|weiß|standard)?/.exec(s)
          || /(?<![a-z])(bronze|gold|platinum|platin|titanium)[\s-]?(?:zertifi\w*|effizienz|rating|netzteil)/.exec(s);
        if (!m) return null;
        const c = (m[1] || '').replace('silber', 'silver').replace(/^platin$/, 'platinum').replace(/^titan$/, 'titanium').replace('weiß', 'white');
        return c ? '80+ ' + cap1(c) : '80+';
      }), { sort: 'natural', sortKey: (v) => ['80+', '80+ White', '80+ Standard', '80+ Bronze', '80+ Silver', '80+ Gold', '80+ Platinum', '80+ Titanium'].indexOf(v) }),
      F('psu_modular', 'Kabelmanagement', 'enum', (l) => first(l, (s) =>
        /voll[\s-]?modular|full[\s-]?modular|fully modular|komplett modular/.test(s) ? 'Vollmodular'
          : /teil[\s-]?modular|semi[\s-]?modular|halb[\s-]?modular/.test(s) ? 'Teilmodular'
            : /nicht modular|non[\s-]?modular|nicht-modular/.test(s) ? 'Nicht modular'
              : /modular/.test(s) ? 'Modular' : null)),
      F('psu_form', 'Formfaktor', 'enum', (l) => first(l, (s) => /(?<![a-z])sfx-?l(?![a-z])/.test(s) ? 'SFX-L' : /(?<![a-z])sfx(?![a-z])/.test(s) ? 'SFX' : /(?<![a-z])tfx(?![a-z])/.test(s) ? 'TFX' : /(?<![a-z])atx(?![a-z])/.test(s) ? 'ATX' : null)),
      F('psu_brand', 'Hersteller', 'enum', (l) => PSU_BRANDS.in(l)),
    ],
  };

  const COMPONENT_RULES = [
    ['Komplett-PC', RE_PC],
    ['Grafikkarte', /grafikkarte|graka|(?<![a-z])gpu(?![a-z])|geforce|radeon|(?<![a-z])(?:rtx|gtx)\s?\d|(?<![a-z])rx\s?\d{3}/],
    ['CPU', /(?<![a-z])(?:cpu|prozessor)(?![a-z])|ryzen\s?[3579]|core\s?i[3579]|(?<![a-z])i[3579][\s-]\d{4}|xeon/],
    ['Mainboard', /mainboard|motherboard/],
    ['Arbeitsspeicher', /(?<![a-z])(?:ram|arbeitsspeicher|ddr[2-5]|dimm)(?![a-z])/],
    ['SSD/HDD', /(?<![a-z])(?:ssd|hdd|nvme|festplatte)(?![a-z])/],
    ['Netzteil', /netzteil|(?<![a-z])psu(?![a-z])/],
    ['Gehäuse', /gehäuse|(?<![a-z])case(?![a-z])|tower(?![a-z])/],
    ['Kühlung/Lüfter', /kühl\w*|lüfter|cooler|(?<![a-z])aio(?![a-z])|wasserkühlung|radiator|wärmeleit|(?<![a-z])fans?(?![a-z])/],
    ['Laufwerk', /laufwerk|brenner|dvd|blu-?ray|cd-?rom/],
    ['Soundkarte', /soundkarte|sound ?blaster|audio ?interface/],
    ['Netzwerk/WLAN', /wlan|wi-?fi|netzwerkkarte|bluetooth|lan-?karte/],
    ['Schnittstellenkarte', /pcie?[\s-]?karte|controller ?karte|usb[\s-]?karte|raid|capture/],
  ];
  const pccompProfile = {
    id: 'pccomp', label: 'PC-Komponenten', broad: true,
    match: { categoryIds: [5878, 5879, 5881, 5883, 5884, 5888, 5889, 5890], categoryNames: [/pc-komponenten|gehäuse|lüfter|kühlung|laufwerk/i],
      keywords: [/pc-?komponente|pc-?teile|hardware|gehäuse|cpu-?kühler|wasserkühlung/i] },
    facets: [
      F('comp_type', 'Komponente', 'enum', (l) => classify(l, COMPONENT_RULES.map((r) => [r[0], r[1]]), 'Sonstiges'), { primary: true }),
      F('comp_gpu', 'Grafikkarte', 'enum', (l) => multi(l, parseGPUs), { multi: true, group: gpuGroup, sortKey: gpuKey }),
      F('comp_cpu', 'Prozessor', 'enum', (l) => multi(l, (s) => parseCPUs(s, true).filter((c) => c.model).map((c) => c.model)), { multi: true }),
      F('comp_socket', 'Sockel', 'enum', (l) => first(l, socketText), { sort: 'natural', sortKey: sockKey }),
      F('comp_size', 'Größe (Lüfter/Radiator)', 'enum', (l) => first(l, (s) => scanFirst(s, /(?<![\d.,])(80|92|120|140|200|240|280|360|420|480)\s?mm(?![a-z])/g, (m) => m[1] + ' mm')), { sort: 'natural', sortKey: firstNum }),
      F('comp_rgb', 'RGB', 'bool', (l) => /(?<![a-z])a?rgb(?![a-z])/.test(T(l).a) ? true : null),
      F('comp_brand', 'Hersteller', 'enum', (l) => first(l, (s) => GPU_BRANDS.first(s) || PSU_BRANDS.first(s) || RAM_BRANDS.first(s))),
    ],
  };

  const MON_BRANDS = V(['Dell|dell|alienware', 'LG|lg|ultragear', 'Samsung|samsung|odyssey', 'ASUS|asus|rog|tuf', 'AOC|aoc|agon', 'BenQ|benq|zowie|mobiuz', 'Acer|acer|predator|nitro',
    'MSI|msi|optix', 'Philips|philips', 'HP|hp|omen', 'Lenovo|lenovo|legion', 'Eizo|eizo', 'iiyama|iiyama', 'ViewSonic|view ?sonic', 'Fujitsu|fujitsu', 'Gigabyte|gigabyte|aorus',
    'Xiaomi|xiaomi', 'Apple|apple|studio display|pro display', 'NEC|nec|multisync', 'Huawei|huawei', 'Sony|sony', 'Medion|medion', 'Hannspree|hannspree|hanns', 'Belinea|belinea', 'Terra|terra', 'Corsair|corsair', 'KTC|ktc']);
  const RES_RULES = [
    ['8K', /(?<![a-z0-9])8k(?![a-z0-9])|7680\s?x\s?4320/],
    ['5K/6K', /(?<![a-z0-9])[56]k(?![a-z0-9])|5120\s?x\s?(?:2880|2160)|6016\s?x\s?3384/],
    ['UWQHD (3440×1440)', /3440\s?x\s?1440|uwqhd|ultra[\s-]?wide\s?qhd/],
    ['DQHD (5120×1440)', /5120\s?x\s?1440|dqhd/],
    ['4K UHD', /(?<![a-z0-9])4k(?![a-z0-9])|uhd|3840\s?x\s?2160|2160p|ultra\s?hd/],
    ['WQHD (1440p)', /wqhd|(?<![a-z])qhd|2560\s?x\s?1440|1440p|2k(?![a-z0-9])/],
    ['UW-FHD (2560×1080)', /2560\s?x\s?1080/],
    ['WUXGA (1920×1200)', /1920\s?x\s?1200|wuxga/],
    ['Full HD (1080p)', /full[\s-]?hd|fullhd|(?<![a-z])fhd|1920\s?x\s?1080|1080p/],
    ['HD / niedriger', /1680\s?x\s?1050|1600\s?x\s?900|1440\s?x\s?900|1366\s?x\s?768|1280\s?x\s?1024|1280\s?x\s?800|1024\s?x\s?768|hd[\s-]?ready|720p|wsxga|sxga/],
  ];
  const monitorProfile = {
    id: 'monitor', label: 'Monitore',
    match: { categoryIds: [5849, 5850, 5851], categoryNames: [/monitor/i], keywords: [/monitor|bildschirm|display(?!port)/i] },
    facets: [
      F('mon_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        if (accTerm(x.t, /(?<![a-z])(?:halterung|monitorarm|monitor-?arm|tischhalterung|wandhalterung|standfuß|standfuss|fuß|ständer|kabel|netzteil|adapter|lichtleiste|light ?bar|schutzfolie|blende)(?![a-z])/) && !inchOf(x.t, 15, 60)) return 'Zubehör';
        if (/all[\s-]?in[\s-]?one|aio[\s-]?pc|imac|(?<![a-z])pc(?![a-z])\s?(?:mit|\+|und)/.test(x.t)) return 'PC/All-in-One';
        if (/fernseher|(?<![a-z])tv(?![a-z])/.test(x.t) && !/monitor/.test(x.t)) return 'Fernseher';
        if (/tragbar|portable|mobiler monitor|usb-?c monitor/.test(x.t)) return 'Portabler Monitor';
        return 'Monitor';
      }, { primary: true }),
      F('mon_size', 'Bildschirmgröße', 'range', (l) => first(l, (s) => inchOf(s, 10, 65)), { unit: 'Zoll', primary: true }),
      F('mon_res', 'Auflösung', 'enum', (l) => first(l, (s) => { for (const r of RES_RULES) if (r[1].test(s)) return r[0]; return null; }),
        { primary: true, sort: 'natural', sortKey: (v) => -RES_RULES.findIndex((r) => r[0] === v) }),
      F('mon_hz', 'Bildwiederholrate', 'enum', (l) => first(l, (s) => scanFirst(s, /(?<![\d.,])(\d{2,3})\s?hz(?![a-z])/g, (m) => { const v = +m[1]; return v >= 50 && v <= 600 ? v + ' Hz' : null; })),
        { sort: 'natural', sortKey: firstNum }),
      F('mon_panel', 'Panel', 'enum', (l) => first(l, (s) =>
        /qd[\s-]?oled/.test(s) ? 'QD-OLED' : /oled/.test(s) ? 'OLED' : /mini[\s-]?led/.test(s) ? 'Mini-LED' : /(?<![a-z])(?:ips|ah-?ips|nano ?ips|fast ?ips|pls)(?![a-z])/.test(s) ? 'IPS'
          : /(?<![a-z])va(?:[\s-]?panel)?(?![a-z])/.test(s) ? 'VA' : /(?<![a-z])tn(?:[\s-]?panel)?(?![a-z])/.test(s) ? 'TN' : null)),
      F('mon_curved', 'Curved', 'bool', (l) => /curved|gebogen|gekrümmt|1000r|1500r|1800r/.test(T(l).a) ? true : null),
      F('mon_hdr', 'HDR', 'bool', (l) => /(?<![a-z])hdr\d*(?![a-z])|displayhdr/.test(T(l).a) ? true : null),
      F('mon_height', 'Höhenverstellbar', 'bool', (l) => /höhenverstell|hoehenverstell|pivot|ergonomisch/.test(T(l).a) ? true : null),
      F('mon_brand', 'Hersteller', 'enum', (l) => MON_BRANDS.in(l)),
    ],
  };

  const MORE_PROFILES = [];

  /* ------------------------------------------------------------------ *
   * PROFILES: computers (notebooks, desktop PCs)
   * ------------------------------------------------------------------ */
  const NB_LINES = V([
    'MacBook Pro|macbook\\s?pro', 'MacBook Air|macbook\\s?air', 'MacBook|macbook|mac book', 'PowerBook/iBook|powerbook|ibook',
    'ThinkPad|thinkpad|think pad', 'ThinkBook|thinkbook', 'IdeaPad|ideapad', 'Legion|legion', 'Yoga|yoga',
    'EliteBook|elitebook|elite book', 'ProBook|probook', 'ZBook|zbook', 'Pavilion|pavilion', 'Omen|omen', 'Victus|victus', 'Envy|envy', 'Spectre|spectre',
    'Latitude|latitude', 'XPS|xps', 'Inspiron|inspiron', 'Precision|precision', 'Vostro|vostro', 'Alienware|alienware',
    'ZenBook|zenbook|zen book', 'VivoBook|vivobook|vivo book', 'ROG|rog|zephyrus|strix scar', 'TUF|tuf', 'ExpertBook|expertbook',
    'Aspire|aspire', 'Swift|swift', 'Nitro|nitro', 'Predator|predator|helios', 'TravelMate|travelmate', 'Chromebook|chromebook',
    'Surface Laptop|surface\\s?laptop', 'Surface Pro|surface\\s?pro', 'Surface Book|surface\\s?book', 'Surface Go|surface\\s?go',
    'Galaxy Book|galaxy\\s?book', 'MateBook|matebook', 'Razer Blade|razer\\s?blade|blade\\s?1[4-8]', 'LIFEBOOK|lifebook', 'Celsius|celsius',
    'Satellite|satellite', 'Portégé|portege|portégé', 'Tecra|tecra', 'Akoya|akoya', 'Erazer|erazer', 'VAIO|vaio', 'LG Gram|lg\\s?gram|gram\\s?1[4-7]',
    'Framework|framework', 'XMG|xmg|schenker', 'Aorus|aorus', 'MSI Katana|katana', 'MSI Stealth|stealth', 'MSI Raider|raider', 'MSI Titan|msi titan', 'MSI Prestige|prestige', 'MSI Modern|msi modern', 'MSI Cyborg|cyborg',
  ]);
  const LINE_BRAND = { 'MacBook Pro': 'Apple', 'MacBook Air': 'Apple', 'MacBook': 'Apple', 'PowerBook/iBook': 'Apple', ThinkPad: 'Lenovo', ThinkBook: 'Lenovo', IdeaPad: 'Lenovo', Legion: 'Lenovo', Yoga: 'Lenovo',
    EliteBook: 'HP', ProBook: 'HP', ZBook: 'HP', Pavilion: 'HP', Omen: 'HP', Victus: 'HP', Envy: 'HP', Spectre: 'HP', Latitude: 'Dell', XPS: 'Dell', Inspiron: 'Dell', Precision: 'Dell', Vostro: 'Dell', Alienware: 'Dell',
    ZenBook: 'ASUS', VivoBook: 'ASUS', ROG: 'ASUS', TUF: 'ASUS', ExpertBook: 'ASUS', Aspire: 'Acer', Swift: 'Acer', Nitro: 'Acer', Predator: 'Acer', TravelMate: 'Acer',
    'Surface Laptop': 'Microsoft', 'Surface Pro': 'Microsoft', 'Surface Book': 'Microsoft', 'Surface Go': 'Microsoft', 'Galaxy Book': 'Samsung', MateBook: 'Huawei', 'Razer Blade': 'Razer',
    LIFEBOOK: 'Fujitsu', Celsius: 'Fujitsu', Satellite: 'Toshiba', 'Portégé': 'Toshiba', Tecra: 'Toshiba', Akoya: 'Medion', Erazer: 'Medion', VAIO: 'Sony', 'LG Gram': 'LG', Framework: 'Framework', XMG: 'XMG/Schenker', Aorus: 'Gigabyte',
    'MSI Katana': 'MSI', 'MSI Stealth': 'MSI', 'MSI Raider': 'MSI', 'MSI Titan': 'MSI', 'MSI Prestige': 'MSI', 'MSI Modern': 'MSI', 'MSI Cyborg': 'MSI' };
  const PC_BRANDS = V(['Apple|apple|imac|mac ?mini|mac ?studio|mac ?pro', 'Lenovo|lenovo', 'HP|hp|hewlett|compaq', 'Dell|dell', 'ASUS|asus', 'Acer|acer', 'MSI|msi', 'Microsoft|microsoft|surface',
    'Samsung|samsung', 'Huawei|huawei', 'Xiaomi|xiaomi', 'Fujitsu|fujitsu|fujitsu siemens', 'Toshiba|toshiba|dynabook', 'Medion|medion', 'Razer|razer', 'Gigabyte|gigabyte', 'Sony|sony',
    'LG|lg', 'Panasonic|panasonic|toughbook', 'Alienware|alienware', 'Captiva|captiva', 'Terra|terra', 'Corsair|corsair', 'NZXT|nzxt', 'Intel NUC|nuc', 'Zotac|zotac', 'Beelink|beelink',
    'Minisforum|minisforum', 'Chuwi|chuwi', 'Trekstor|trekstor', 'Commodore|commodore|amiga|c64', 'Atari|atari']);
  const nbBrand = (l) => { const ln = NB_LINES.in(l); return (ln && LINE_BRAND[ln]) || PC_BRANDS.in(l); };
  const cpuFirst = (l, pick) => first(l, (s) => { const cs = parseCPUs(s, false); const c = pick ? cs.find(pick) : cs[0]; return c || null; });
  function chipLabel(c) { return c ? c.family : null; }
  const genKey = (v) => (/Apple/.test(v) ? 1000 : /Ryzen/.test(v) ? 2000 : /Ultra/.test(v) ? 3000 : 0) + firstNum(v);
  const NB_YEAR_RE = /\((?:\w+\s)?(20[0-3]\d)\)|(?:mid|late|early|ende|anfang|mitte|modell(?:jahr)?|baujahr|bj\.?|jahrgang|aus|von|model)\s?(20[0-3]\d)(?![0-9])/g;
  function yearOf(l, appleAny) {
    return first(l, (s) => scanFirst(s, NB_YEAR_RE, (m) => +(m[1] || m[2])) ||
      ((appleAny && /apple|macbook|imac|mac/.test(s)) ? scanFirst(s, /(?<![\d.,€])(20[0-3]\d)(?![0-9]|\s?(?:€|eur|mah|mm|w(?![a-z])|gb))/g, (m) => +m[1]) : null));
  }
  function nbGpu(l) {
    const g = first(l, (s) => parseGPUs(s)[0]);
    if (g) return g;
    const a = T(l).a;
    if (/apple|macbook/.test(a) && /(?<![a-z0-9.])m[1-9](?![a-z0-9.])/.test(a)) return 'Apple (integriert)';
    if (/iris|intel\s?(?:uhd|hd)|radeon\s?(?:graphics|vega\s?\d)|integriert|onboard/.test(a)) return 'Integriert';
    return null;
  }
  const KEYB = (l) => first(l, (s) =>
    /qwertz|de[\s-]?tastatur|deutsche\w* tastatur|deutsche\w* layout|de[\s-]?layout|tastatur:?\s?deutsch|german keyboard|(?<![a-z])de(?![a-z])\s?(?:-\s?)?(?:keyboard|layout)/.test(s) ? 'Deutsch (QWERTZ)'
      : /ch[\s-]?(?:layout|tastatur)|schweizer\w* tastatur/.test(s) ? 'Schweiz (QWERTZ)'
        : /qwerty|(?:us|uk|en|englisch\w*|amerikanisch\w*|international\w*)[\s-]?(?:tastatur|layout|keyboard)/.test(s) ? 'Englisch (QWERTY)'
          : /azerty|französisch\w* tastatur/.test(s) ? 'AZERTY'
            : /(?:nordic|skandinavisch\w*|italienisch\w*|spanisch\w*|nl)[\s-]?(?:tastatur|layout)/.test(s) ? 'Andere' : null);
  const OSF = (l) => first(l, (s) => /windows\s?11|win\s?11/.test(s) ? 'Windows 11' : /windows\s?10|win\s?10/.test(s) ? 'Windows 10' : /windows\s?(?:7|8|xp|vista)/.test(s) ? 'Windows (alt)'
    : /mac\s?os|macos|sonoma|sequoia|ventura|monterey|big sur|tahoe/.test(s) ? 'macOS' : /chrome\s?os|chromebook/.test(s) ? 'ChromeOS' : /linux|ubuntu|debian|fedora|mint/.test(s) ? 'Linux' : null);

  const notebookProfile = {
    id: 'notebook', label: 'Notebooks & Laptops',
    match: { categoryIds: [5831, 5829, 5830, 5832], categoryNames: [/notebook|laptop|netbook/i],
      keywords: [/notebook|laptop|macbook|thinkpad|elitebook|zenbook|chromebook|ultrabook|(?<![a-z])xps\s?1\d/i] },
    facets: [
      F('nb_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        const noSpecs = !parseCPUs(x.t, false).length && !ramOf(x.t);
        if (noSpecs && accTerm(x.t, /(?<![a-z])(?:netzteil|ladegerät|ladekabel|charger|adapter|tasche|hülle|sleeve|rucksack|dock\w*|hub|ständer|stand|maus|webcam|folie|skin|cover|tastaturen|ladestation|stecker|power adapter|magsafe(?! ?\d? ?(?:anschluss|port)))(?![a-z])/)) return 'Zubehör/Ersatzteil';
        if (noSpecs) {
          const wm = /(?<![a-z])(?:tastatur(?!\s?(?:de|deutsch|qwert|beleuchtung))|keyboard|akku(?!\s?(?:\d|zustand|kapazität|laufzeit|top|gut|neu))|ersatzakku|display(?:\s?(?:ersatz|panel|einheit))|bildschirm ?ersatz|lcd|scharnier|gehäuse|lüfter|mainboard|logicboard|ram|ssd|festplatte|kühler)(?![a-z])/.exec(x.t);
          if (wm && !GUARD.test(x.t.slice(0, wm.index)) && !/\d\s?(?:gb|tb)\s?$/.test(x.t.slice(0, wm.index))) {
            const ln = /macbook|thinkpad|elitebook|latitude|probook|ideapad|zenbook|vivobook|aspire|pavilion|inspiron|notebook|laptop/.exec(x.t);
            if (!ln || wm.index < ln.index || wm.index + wm[0].length >= x.t.length - 12 || /für|for|passend/.test(x.t.slice(0, ln.index))) return 'Zubehör/Ersatzteil';
          }
        }
        if (RE_DEFEKT.test(x.t)) return 'Defekt/Bastler';
        if (/(?<![a-z])(?:tablet|ipad)(?![a-z])/.test(x.t) && !/notebook|laptop|2[\s-]?in[\s-]?1|surface/.test(x.t)) return 'Tablet';
        if (/(?<![a-z])(?:desktop|tower|all[\s-]?in[\s-]?one|mini[\s-]?pc)(?![a-z])/.test(x.t) && !/notebook|laptop/.test(x.t)) return 'Desktop-PC';
        if (/gaming|rtx|gtx|rog|legion|omen|predator|nitro|alienware|katana|raider|victus|tuf/.test(x.t)) return 'Gaming-Notebook';
        if (/(?<![a-z])(?:2[\s-]?in[\s-]?1|convertible|x360|flip|yoga|detachable)(?![a-z])/.test(x.t)) return 'Convertible / 2-in-1';
        return 'Notebook';
      }, { primary: true }),
      F('nb_brand', 'Marke', 'enum', nbBrand),
      F('nb_line', 'Serie', 'enum', (l) => NB_LINES.in(l), { primary: true, group: (v) => LINE_BRAND[v] || 'Andere' }),
      F('nb_chip', 'Prozessor', 'enum', (l) => chipLabel(cpuFirst(l)), { primary: true, group: (v) => v.split(' ')[0] }),
      F('nb_cpu_gen', 'CPU-Generation', 'enum', (l) => { const c = cpuFirst(l, (c) => c.gen); return c ? c.gen : null; }, { sort: 'natural', sortKey: genKey, group: (v) => v.split(' ')[0] }),
      F('nb_cpu_model', 'CPU-Modell', 'enum', (l) => { const c = cpuFirst(l, (c) => c.model); return c ? c.model : null; }),
      F('nb_ram', 'RAM', 'enum', (l) => first(l, ramOf), CAPF),
      F('nb_ssd', 'Speicher (SSD)', 'enum', (l) => first(l, storageOf), CAPF),
      F('nb_screen', 'Bildschirm', 'range', (l) => first(l, (s) => inchOf(s, 10, 18.4) ||
        scanFirst(s, /macbook\s?(?:pro|air)?\s?(1[1-7](?:[.,]\d)?)(?![0-9])(?!\s?(?:gb|tb))/g, (m) => num(m[1]))), { unit: 'Zoll' }),
      F('nb_gpu', 'Grafik', 'enum', nbGpu, { group: gpuGroup, sortKey: gpuKey }),
      F('nb_year', 'Baujahr', 'range', (l) => yearOf(l, true), { unit: '' }),
      F('nb_battery', 'Akku-Zustand', 'range', batteryOf, { unit: '%' }),
      F('nb_keyboard', 'Tastatur', 'enum', KEYB),
      F('nb_os', 'Betriebssystem', 'enum', OSF),
      F('nb_touch', 'Touchscreen', 'bool', (l) => /touch(?:screen|display)?(?![a-z])|x360|2[\s-]?in[\s-]?1|convertible/.test(T(l).a) ? true : null),
    ],
  };

  const pcProfile = {
    id: 'pc', label: 'Desktop-PCs',
    match: { categoryIds: [5833], categoryNames: [/^pcs?$|desktop|computer$/i],
      keywords: [/gaming[\s-]?pc|desktop[\s-]?pc|(?<![a-z])pc(?![a-z])|computer|rechner|mac\s?mini|mac\s?studio|imac/i] },
    facets: [
      F('pc_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        if (/(?<![a-z])(?:rank|boost|account|elo|coaching)(?![a-z])/.test(x.t)) return 'Sonstiges';
        if (accTerm(x.t, /(?<![a-z])(?:tastatur|keyboard|maus|mouse|mauspad|headset|webcam|lautsprecher|kabel|monitor(?!e?\s?(?:inkl|\+))|controller|lenkrad|joystick|starter ?kit)(?![a-z])/) &&
          !parseCPUs(x.t, true).length && !parseGPUs(x.t).length && !/(?<![a-z])pc(?![a-z])\s?(?:\+|mit|inkl|und|set)/.test(x.t)) return 'Zubehör';
        if (/notebook|laptop|thinkpad|macbook/.test(x.t)) return 'Laptop';
        if (/rog\s?ally|steam\s?deck|legion\s?go|msi\s?claw/.test(x.t)) return 'Handheld';
        if (/(?<![a-z])(?:server|nas|miner|mining|rack|homelab)(?![a-z])/.test(x.t)) return 'Server/Mining';
        if (/mac\s?mini|mac\s?studio|imac|mac\s?pro|power\s?mac/.test(x.t)) return 'Mac';
        if (/all[\s-]?in[\s-]?one|(?<![a-z])aio(?![a-z])/.test(x.t)) return 'All-in-One';
        if (/amiga|commodore|c64|atari|(?<![a-z0-9])[34]86(?![0-9])|pentium\s?(?:ii|iii|4|pro|mmx)|windows\s?(?:95|98|xp)|retro|vintage/.test(x.t)) return 'Retro';
        if (/gaming|gamer|zocker|(?<![a-z])(?:rtx|gtx)|radeon\s?rx|(?<![a-z])rx\s?\d{3,4}|fortnite|warzone/.test(x.a)) return 'Gaming-PC';
        if (/workstation|xeon|quadro|threadripper|precision|celsius|(?<![a-z])z\d\s?g\d/.test(x.t)) return 'Workstation';
        if (/mini[\s-]?pc|tiny|(?<![a-z])nuc(?![a-z])|micro|usff|(?<![a-z])sff(?![a-z])|thin\s?client/.test(x.t)) return 'Mini-PC';
        if (/office|büro|optiplex|elitedesk|prodesk|thinkcentre|esprimo|veriton|vostro/.test(x.t)) return 'Office-PC';
        return 'PC';
      }, { primary: true }),
      F('pc_gpu', 'Grafikkarte', 'enum', (l) => multi(l, parseGPUs), { multi: true, primary: true, group: gpuGroup, sortKey: gpuKey }),
      F('pc_chip', 'Prozessor', 'enum', (l) => { const c = first(l, (s) => parseCPUs(s, true)[0] || null); return c ? c.family : null; }, { primary: true, group: (v) => v.split(' ')[0] }),
      F('pc_cpu_gen', 'CPU-Generation', 'enum', (l) => { const c = first(l, (s) => parseCPUs(s, true).find((c) => c.gen) || null); return c ? c.gen : null; }, { sort: 'natural', sortKey: genKey }),
      F('pc_cpu_model', 'CPU-Modell', 'enum', (l) => { const c = first(l, (s) => parseCPUs(s, true).find((c) => c.model) || null); return c ? c.model : null; }),
      F('pc_ram', 'RAM', 'enum', (l) => first(l, ramOf), CAPF),
      F('pc_storage', 'Speicher', 'enum', (l) => first(l, storageOf), CAPF),
      F('pc_os', 'Betriebssystem', 'enum', OSF),
      F('pc_brand', 'Marke', 'enum', (l) => PC_BRANDS.in(l)),
    ],
  };
  MORE_PROFILES.push(notebookProfile, pcProfile);

  /* ------------------------------------------------------------------ *
   * PROFILES: phones, tablets, watches
   * ------------------------------------------------------------------ */
  const PHONE_BRANDS = V(['Apple|apple|iphone', 'Samsung|samsung|galaxy', 'Google|google|pixel', 'Xiaomi|xiaomi|redmi|poco', 'Huawei|huawei', 'Honor|honor', 'OnePlus|one ?plus',
    'Oppo|oppo', 'Realme|realme', 'Motorola|motorola|moto(?= ?[gez]\\d)', 'Nokia|nokia', 'Sony|sony|xperia', 'Nothing|nothing(?= ?phone)', 'Fairphone|fairphone', 'Vivo|vivo',
    'ASUS|asus|zenfone|rog phone', 'Emporia|emporia', 'Doro|doro', 'CAT|cat(?= ?s\\d\\d)', 'Ulefone|ulefone', 'Doogee|doogee', 'Blackview|blackview', 'TCL|tcl', 'ZTE|zte',
    'Alcatel|alcatel', 'HTC|htc', 'LG|lg', 'BlackBerry|blackberry', 'Gigaset|gigaset', 'Medion|medion', 'Crosscall|crosscall', 'Microsoft|microsoft|lumia', 'Siemens|siemens', 'Sony Ericsson|sony ericsson']);
  const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7 };
  const PHONE_RES = [
    [/iphone\s?(\d{1,2}|xr|xs|x|se|air|duo|fold|flip)(?:\s?(s|e|c)(?![a-z]))?(?:\s?(pro\s?max|promax|pro|max|plus|mini|\+))?(?:\s?\(?(20(?:16|20|22)|[123]\.?\s?gen\w*)\)?)?/g, (m) => {
      let n = m[1].toUpperCase().replace('SE', 'SE').replace(/^(AIR|DUO|FOLD|FLIP)$/, (w) => cap1(w.toLowerCase()));
      if (/^\d/.test(m[1])) n = m[1] + (m[2] || '');
      let v = (m[3] || '').replace(/\s/g, '').replace('promax', 'Pro Max').replace(/^pro$/, 'Pro').replace(/^max$/, 'Max').replace('plus', 'Plus').replace('+', 'Plus').replace('mini', 'mini');
      if (v === 'Max' && /^X/.test(n)) n = 'XS';
      let s = 'iPhone ' + n + (v ? ' ' + v : '');
      if (m[1] === 'se' && m[4]) { const g = /20(16|20|22)/.exec(m[4]); const gn = g ? { 16: 1, 20: 2, 22: 3 }[g[1]] : +m[4][0]; s += ' (' + gn + '. Gen)'; }
      return s;
    }],
    [/(?:galaxy\s?)?(?<![a-z0-9])z\s?(fold|flip)\s?(\d)?(?:\s?(fe))?/g, (m, s) => /samsung|galaxy/.test(s) ? 'Galaxy Z ' + cap1(m[1]) + (m[2] ? ' ' + m[2] : '') + (m[3] ? ' FE' : '') : null],
    [/(?:galaxy\s?)?(?<![a-z0-9])s\s?(\d{1,2})(?!\d)\s?(fe|ultra|plus|\+|edge|lite|active)?(?![a-z])/g, (m, s) => {
      if (!/samsung|galaxy/.test(s)) return null;
      const n = +m[1]; if (n < 2 || n > 40) return null;
      const v = m[2] ? (m[2] === 'plus' || m[2] === '+' ? '+' : ' ' + (m[2] === 'fe' ? 'FE' : cap1(m[2]))) : '';
      return 'Galaxy S' + n + v;
    }],
    [/galaxy\s?s\s?(iii|ii|iv)(?![a-z])/g, (m) => 'Galaxy S' + ROMAN[m[1]]],
    [/(?:galaxy\s?)?note\s?(\d{1,2})(?:\s?(ultra|plus|\+|lite))?/g, (m, s) => /samsung|galaxy/.test(s) ? 'Galaxy Note ' + m[1] + (m[2] ? (m[2] === '+' || m[2] === 'plus' ? '+' : ' ' + cap1(m[2])) : '') : null],
    [/(?:galaxy\s?)?(?<![a-z0-9]|sm-)([amf])\s?(\d{2})(s|e)?(?![0-9])(?:\s?5g)?/g, (m, s) => /samsung|galaxy/.test(s) && !/^0/.test(m[2]) ? 'Galaxy ' + m[1].toUpperCase() + m[2] + (m[3] || '') : null],
    [/galaxy\s?xcover\s?(\d)(?:\s?(pro))?/g, (m) => 'Galaxy XCover ' + m[1] + (m[2] ? ' Pro' : '')],
    [/pixel\s?(\d{1,2})(?:\s?(a|pro\s?xl|pro\s?fold|pro|xl))?(?![a-z0-9])/g, (m) => 'Pixel ' + m[1] + (m[2] ? (m[2] === 'a' ? 'a' : ' ' + cap1(m[2].replace(/\s/g, ' ')).replace('Xl', 'XL').replace('Pro xl', 'Pro XL').replace('Pro fold', 'Pro Fold')) : '')],
    [/pixel\s?fold/g, () => 'Pixel Fold'],
    [/redmi\s?(note\s?)?(\d{1,2})([a-z]?)(?:\s?(pro\s?\+|pro\+|pro|plus|s|c))?/g, (m) => 'Redmi ' + (m[1] ? 'Note ' : '') + m[2] + (m[3] || '').toUpperCase() + (m[4] ? ' ' + cap1(m[4].replace(/\s/g, '')) : '')],
    [/xiaomi\s?(?:mi\s?)?(\d{1,2})(t)?(?:\s?(pro|ultra|lite))?(?![0-9])/g, (m) => 'Xiaomi ' + m[1] + (m[2] ? 'T' : '') + (m[3] ? ' ' + cap1(m[3]) : '')],
    [/poco\s?([xfmc]\d{1,2})(?:\s?(pro|gt|ultra))?/g, (m) => 'Poco ' + m[1].toUpperCase() + (m[2] ? ' ' + m[2].toUpperCase().replace('PRO', 'Pro').replace('ULTRA', 'Ultra') : '')],
    [/(?<![a-z0-9])(p|mate|nova)\s?(\d{1,2})(?:\s?(pro\+?|lite|plus|x))?(?![0-9])/g, (m, s) => /huawei/.test(s) ? 'Huawei ' + (m[1] === 'p' ? 'P' : cap1(m[1]) + ' ') + m[2] + (m[3] ? ' ' + cap1(m[3]) : '') : null],
    [/honor\s?(magic\s?)?(\d{1,3})(?:\s?(pro|lite|x))?/g, (m) => 'Honor ' + (m[1] ? 'Magic ' : '') + m[2] + (m[3] ? ' ' + cap1(m[3]) : '')],
    [/oneplus\s?(nord\s?(?:ce\s?)?\d?|\d{1,2})(t|r)?(?:\s?(pro))?/g, (m) => 'OnePlus ' + cap1(m[1].trim()).replace('Ce', 'CE') + (m[2] ? m[2].toUpperCase() : '') + (m[3] ? ' Pro' : '')],
    [/nothing\s?phone\s?\(?(\d)(a)?\)?/g, (m) => 'Nothing Phone (' + m[1] + (m[2] || '') + ')'],
    [/fairphone\s?(\d)/g, (m) => 'Fairphone ' + m[1]],
    [/xperia\s?(1|5|10|xz\d?|z\d)\s?(vi|v|iv|iii|ii)?(?![a-z])/g, (m) => 'Xperia ' + m[1].toUpperCase() + (m[2] ? ' ' + m[2].toUpperCase() : '')],
    [/moto(?:rola)?\s?(g|e|edge)\s?(\d{1,2})?(?:\s?(plus|power|pro|ultra))?/g, (m) => m[2] || m[1] === 'edge' ? (m[1] === 'edge' ? 'Motorola Edge' + (m[2] ? ' ' + m[2] : '') : 'Moto ' + m[1].toUpperCase() + m[2]) + (m[3] ? ' ' + cap1(m[3]) : '') : null],
    [/nokia\s?(\d{3,4}|[cgx]\d{1,3}|\d\.\d)/g, (m) => 'Nokia ' + m[1].toUpperCase()],
  ];
  function phoneModels(s) { const out = []; for (const [re, fn] of PHONE_RES) for (const v of scanAll(s, re, fn)) out.push(v); return uniq(out); }
  function phoneGroup(v) {
    let m;
    if ((m = /^iPhone (\d+)/.exec(v))) return 'iPhone ' + m[1];
    if (/^iPhone/.test(v)) return 'iPhone (sonstige)';
    if ((m = /^Galaxy (S|Note|Z Fold|Z Flip|A|M|F|XCover)/.exec(v))) return 'Galaxy ' + m[1];
    if ((m = /^(Pixel|Redmi|Xiaomi|Poco|Huawei|Honor|OnePlus|Xperia|Moto|Motorola|Nokia|Nothing|Fairphone)/.exec(v))) return m[1];
    return 'Andere';
  }
  const PHONE_STORAGE = new Set([4, 8, 16, 32, 64, 128, 256, 512, 1000, 2000]);
  function phoneStorage(s) {
    return scanFirst(s, CAP_RE, (m, str) => {
      if (m[2] === 'g' || m[2] === 'mb') return null;
      const g = capGB(num(m[1]), m[2]);
      const post = str.slice(m.index + m[0].length, m.index + m[0].length + 14);
      const pre = str.slice(Math.max(0, m.index - 8), m.index);
      if (/^\s?(?:ram|arbeitsspeicher)|^\s?\+\s?\d+\s?gb\s?ram/.test(post) || /ram\s?:?\s?$/.test(pre)) return null;
      if (g <= 16 && /^\s?\/\s?\d{2,4}\s?(?:gb|tb)/.test(post)) return null;   // "8/256GB" -> 8 is RAM
      if (!PHONE_STORAGE.has(g)) return null;
      return fmtCap(g);
    }) || scanFirst(s, /(?<![\d.,])(\d{1,2})\s?\/\s?(\d{2,4}|[12])\s?(gb|tb)/g, (m) => { const g = capGB(+m[2], m[3]); return PHONE_STORAGE.has(g) ? fmtCap(g) : null; });
  }
  const RE_PHONE_ACC = /(?<![a-z])(?:hülle\w*|huelle|case|cases|cover|schutzhülle|bumper|flipcase|book ?case|panzerglas|panzerfolie|schutzglas|schutzfolie|displayschutz\w*|folie|ladekabel|ladegerät|ladestation|netzteil|kabel|adapter|halterung|halter|ständer|popsocket|lanyard|handykette|magsafe|wallet|kartenhalter|tasche|powerbank|kopfhörer|airpods|earbuds|sim[\s-]?karte|smartwatch)(?![a-z])/;
  const RE_PHONE_PART = /(?<![a-z])(?:ersatzteil\w*|ersatz-?display|display\s?(?:ersatz|einheit|modul|für|tausch)|lcd|digitizer|backcover|back ?glass|rückglas|rückseite|akku\s?(?:für|ersatz)|ersatzakku|mainboard|logicboard|kamera\s?modul|flexkabel|gehäuse|rahmen)(?![a-z])/;
  const phoneProfile = {
    id: 'smartphone', label: 'Smartphones',
    match: { categoryIds: [2722, 2723, 2724, 2732, 2733, 5014402, 2734, 2735, 2736, 2737, 2738, 2739, 2740, 2747, 2748, 7283, 2749, 2750, 2751, 2763, 2691],
      categoryNames: [/smartphone|handy/i], keywords: [/smartphone|handy|iphone|galaxy\s?(?:s|a|z|note)\s?\d|pixel\s?\d|redmi|xiaomi|oneplus|huawei\s?p\d/i] },
    facets: [
      F('ph_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        if (RE_PHONE_PART.test(x.t) && (accTerm(x.t, RE_PHONE_PART) || FOR_DEVICE('').test(x.t))) return 'Ersatzteil';
        if (accTerm(x.t, RE_PHONE_ACC) || /^(?:für|for|passend)\s/.test(x.t)) return 'Zubehör';
        if (/(?<![a-z])(?:tablet|ipad|galaxy\s?tab)(?![a-z])/.test(x.t)) return 'Tablet';
        if (/(?<![a-z])(?:festnetz|schnurlos|dect|seniorenhandy|tastenhandy|klapphandy)/.test(x.t)) return 'Tasten-/Seniorenhandy';
        return 'Smartphone';
      }, { primary: true }),
      F('ph_brand', 'Marke', 'enum', (l) => PHONE_BRANDS.in(l)),
      F('ph_model', 'Modell', 'enum', (l) => multi(l, phoneModels), { multi: true, primary: true, group: phoneGroup, sortKey: firstNum }),
      F('ph_storage', 'Speicher', 'enum', (l) => first(l, phoneStorage), Object.assign({ primary: true }, CAPF)),
      F('ph_battery', 'Akku-Zustand', 'range', batteryOf, { unit: '%' }),
      colorFacet(),
      F('ph_unlocked', 'Entsperrt / ohne Simlock', 'bool', (l) => /simlock[\s-]?frei|ohne simlock|entsperrt|offen für alle(?: netze)?|netzunabhängig|unlocked|alle netze/.test(T(l).a) ? true : (/simlock(?![\s-]?frei)|netlock|gesperrt|nur (?:a1|magenta|drei)/.test(T(l).a) ? false : null)),
      F('ph_5g', '5G', 'bool', (l) => /(?<![a-z0-9])5g(?![a-z0-9])/.test(T(l).a) ? true : null),
    ],
  };

  const TAB_RES = [
    [/ipad\s?(pro|air|mini)?\s?(?:(1[0-3](?:[.,]\d)?|9[.,]7|10[.,][59]|11|12[.,]9|13)\s?(?:"|''|zoll|inch|-inch|-zoll)?)?/g, (m) => 'iPad' + (m[1] ? ' ' + (m[1] === 'mini' ? 'mini' : cap1(m[1])) : '') + (m[1] === 'pro' && m[2] ? ' ' + m[2].replace('.', ',') + '"' : '')],
    [/galaxy\s?tab\s?([as]\d{1,2}|a|s|e|active\s?\d?)(?:\s?(fe\+?|ultra|plus|\+|lite|\+?\s?5g))?/g, (m) => 'Galaxy Tab ' + m[1].toUpperCase().replace('ACTIVE', 'Active') + (m[2] ? (/^\+|plus/.test(m[2]) ? '+' : ' ' + m[2].toUpperCase().replace('ULTRA', 'Ultra').replace('LITE', 'Lite').replace(/\s?5G/, '')) : '').replace(/ $/, '')],
    [/surface\s?(pro|go|book)\s?(\d{1,2}|x)?/g, (m) => 'Surface ' + cap1(m[1]) + (m[2] ? ' ' + m[2].toUpperCase() : '')],
    [/(?:amazon\s?)?fire\s?(hd\s?)?(\d{1,2})(?:\s?(plus|kids))?/g, (m) => 'Fire ' + (m[1] ? 'HD ' : '') + m[2] + (m[3] ? ' ' + cap1(m[3]) : '')],
    [/(redmi|xiaomi|honor|lenovo|huawei|oneplus|realme|oppo)\s?(?:tab\s?|matepad\s?)?pad\s?(\d{0,2})(?:\s?(pro|se|plus|lite|x))?/g, (m) => cap1(m[1]) + ' Pad' + (m[2] ? ' ' + m[2] : '') + (m[3] ? ' ' + cap1(m[3]) : '')],
    [/matepad\s?(pro|air|se|\d{1,2})?/g, (m) => 'MatePad' + (m[1] ? ' ' + cap1(m[1]) : '')],
    [/lenovo\s?tab\s?([mpk]\d{1,2})/g, (m) => 'Lenovo Tab ' + m[1].toUpperCase()],
    [/kindle(?:\s?(paperwhite|oasis|scribe|colorsoft))?/g, (m) => 'Kindle' + (m[1] ? ' ' + cap1(m[1]) : '')],
    [/tolino\s?(shine|vision|page|epos)?/g, (m) => 'Tolino' + (m[1] ? ' ' + cap1(m[1]) : '')],
  ];
  const tabModels = (s) => { const out = []; for (const [re, fn] of TAB_RES) for (const v of scanAll(s, re, fn)) out.push(v); return uniq(out).filter((v, i, a) => !a.some((w) => w !== v && w.startsWith(v + ' '))); };
  const ORD = '(\\d{1,2})\\s?(?:\\.|st|nd|rd|th|te)?\\s?(?:gen(?:eration)?\\.?|generation)';
  const tabletProfile = {
    id: 'tablet', label: 'Tablets & E-Reader',
    match: { categoryIds: [5834, 2772, 5835, 7202], categoryNames: [/tablet|e-book/i], keywords: [/tablet|ipad|galaxy\s?tab|surface\s?(?:pro|go)|kindle|tolino|e-?reader/i] },
    facets: [
      F('tab_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        if (accTerm(x.t, /(?<![a-z])(?:hülle|case|cover|smart ?folio|folio|tastatur|keyboard|magic keyboard|pencil|stift|pen(?![a-z])|folie|panzerglas|schutzglas|ladekabel|ladegerät|netzteil|halterung|ständer|tasche|zubehör)(?![a-z])/) && !TAB_RES.slice(1).some(([re]) => { re.lastIndex = 0; return false; })) return 'Zubehör';
        if (/kindle|tolino|e-?book|e-?reader|kobo|pocketbook|remarkable/.test(x.t)) return 'E-Reader';
        if (RE_PHONE_PART.test(x.t) && accTerm(x.t, RE_PHONE_PART)) return 'Ersatzteil';
        return 'Tablet';
      }, { primary: true }),
      F('tab_brand', 'Marke', 'enum', (l) => PHONE_BRANDS.in(l) || first(l, (s) => /amazon|kindle|fire\s?hd/.test(s) ? 'Amazon' : /lenovo/.test(s) ? 'Lenovo' : /microsoft|surface/.test(s) ? 'Microsoft' : /tolino/.test(s) ? 'Tolino' : /remarkable/.test(s) ? 'reMarkable' : null)),
      F('tab_model', 'Modell', 'enum', (l) => multi(l, tabModels), { multi: true, primary: true, group: (v) => v.split(' ').slice(0, v.startsWith('Galaxy') ? 2 : 1).join(' ') }),
      F('tab_gen', 'Generation', 'enum', (l) => first(l, (s) => scanFirst(s, new RegExp(ORD, 'g'), (m) => +m[1] >= 1 && +m[1] <= 20 ? m[1] + '. Gen' : null)), { sort: 'natural', sortKey: firstNum }),
      F('tab_chip', 'Chip', 'enum', (l) => first(l, (s) => /ipad|apple/.test(s) ? scanFirst(s, /(?<![a-z0-9.])(m[1-9]|a1[0-9](?:\s?(?:pro|bionic|fusion|x|z))?|a[89]x?)(?![a-z0-9])/g, (m) => m[1].toUpperCase().replace(/\s?(PRO|BIONIC|FUSION)/, (w) => ' ' + cap1(w.trim().toLowerCase()))) : null), { sort: 'natural' }),
      F('tab_storage', 'Speicher', 'enum', (l) => first(l, phoneStorage), CAPF),
      F('tab_screen', 'Bildschirm', 'range', (l) => first(l, (s) => inchOf(s, 6, 15)), { unit: 'Zoll' }),
      F('tab_cellular', 'Mobilfunk (SIM)', 'bool', (l) => { const a = T(l).a; return /cellular|lte|(?<![a-z0-9])[45]g(?![a-z0-9])|sim(?![a-z])|mobilfunk/.test(a) ? true : (/wi-?fi only|nur wlan|nur wifi|wlan only|(?<![a-z])wi-?fi(?![a-z])/.test(a) ? false : null); }),
      F('tab_bundle', 'Mit Zubehör', 'enum', (l) => { const a = T(l).a, o = []; if (/pencil|stift|(?<![a-z])pen(?![a-z])|s ?pen|crayon/.test(a)) o.push('Stift'); if (/tastatur|keyboard|folio/.test(a)) o.push('Tastatur'); if (/hülle|case|cover/.test(a)) o.push('Hülle'); return o; }, { multi: true }),
      F('tab_battery', 'Akku-Zustand', 'range', batteryOf, { unit: '%' }),
      colorFacet(),
    ],
  };

  const WATCH_SMART_RES = [
    [/apple\s?watch\s?(?:series\s?|s)?(\d{1,2}|se|ultra)(?![0-9])(?:\s?(\d)(?![0-9]))?/g, (m) => 'Apple Watch ' + (/^\d/.test(m[1]) ? 'Series ' + m[1] : (m[1] === 'se' ? 'SE' : 'Ultra') + (m[2] ? ' ' + m[2] : ''))],
    [/galaxy\s?watch\s?(\d{1,2})?(?:\s?(classic|pro|ultra|active|fe))?/g, (m) => 'Galaxy Watch' + (m[1] ? ' ' + m[1] : '') + (m[2] ? ' ' + cap1(m[2]).replace('Fe', 'FE') : '')],
    [/(fenix|fēnix|forerunner|venu|vivoactive|vivomove|epix|instinct|enduro|marq|approach|descent|vivosmart|lily)\s?(\d{1,3})?(?:\s?(pro|plus|x|s|sq|solar|sapphire))?/g, (m) => 'Garmin ' + cap1(m[1].replace('ē', 'e')) + (m[2] ? ' ' + m[2] : '') + (m[3] ? ' ' + cap1(m[3]) : '')],
    [/pixel\s?watch\s?(\d)?/g, (m) => 'Pixel Watch' + (m[1] ? ' ' + m[1] : '')],
    [/fitbit\s?(versa|sense|charge|inspire|luxe|ionic)\s?(\d)?/g, (m) => 'Fitbit ' + cap1(m[1]) + (m[2] ? ' ' + m[2] : '')],
    [/huawei\s?watch\s?(gt\s?\d|fit\s?\d?|\d|ultimate|d)?(?:\s?(pro))?/g, (m) => 'Huawei Watch' + (m[1] ? ' ' + m[1].toUpperCase().replace('FIT', 'Fit').replace('ULTIMATE', 'Ultimate') : '') + (m[2] ? ' Pro' : '')],
    [/amazfit\s?(gtr|gts|t-rex|bip|balance|active|cheetah)\s?(\d)?/g, (m) => 'Amazfit ' + m[1].toUpperCase().replace('BALANCE', 'Balance').replace('ACTIVE', 'Active').replace('CHEETAH', 'Cheetah') + (m[2] ? ' ' + m[2] : '')],
    [/(?:mi|xiaomi)\s?(?:smart\s?)?band\s?(\d)/g, (m) => 'Xiaomi Smart Band ' + m[1]],
  ];
  const smartwatchProfile = {
    id: 'smartwatch', label: 'Smartwatches & Fitnesstracker',
    match: { categoryIds: [2771, 2653, 2654, 4597], categoryNames: [/smartwatch|fitnesstracker/i], keywords: [/smartwatch|apple\s?watch|galaxy\s?watch|garmin|fitbit|fitnesstracker|amazfit/i] },
    facets: [
      F('sw_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        if (accTerm(x.t, /(?<![a-z])(?:armband|bänder|band(?! ?\d)|strap|loop|ladekabel|ladegerät|ladestation|ladedock|hülle|case|bumper|schutzglas|panzerglas|folie|ständer)(?![a-z])/)) return 'Zubehör (Armband etc.)';
        if (/(?<![a-z])(?:tracker|fitbit (?:charge|inspire|luxe)|smart ?band|mi band|vivosmart|whoop)(?![a-z])/.test(x.t)) return 'Fitnesstracker';
        return 'Smartwatch';
      }, { primary: true }),
      F('sw_brand', 'Marke', 'enum', (l) => first(l, (s) => /apple/.test(s) ? 'Apple' : /garmin|fenix|forerunner/.test(s) ? 'Garmin' : /samsung|galaxy/.test(s) ? 'Samsung' : /fitbit/.test(s) ? 'Fitbit' : /huawei/.test(s) ? 'Huawei'
        : /amazfit|xiaomi|(?<![a-z])mi band/.test(s) ? 'Xiaomi/Amazfit' : /google|pixel/.test(s) ? 'Google' : /fossil/.test(s) ? 'Fossil' : /polar/.test(s) ? 'Polar' : /suunto/.test(s) ? 'Suunto' : /withings/.test(s) ? 'Withings'
          : /coros/.test(s) ? 'Coros' : /ticwatch|mobvoi/.test(s) ? 'Mobvoi' : /honor/.test(s) ? 'Honor' : null)),
      F('sw_model', 'Modell', 'enum', (l) => multi(l, (s) => { const o = []; for (const [re, fn] of WATCH_SMART_RES) o.push(...scanAll(s, re, fn)); return o; }), { multi: true, primary: true, group: (v) => v.split(' ').slice(0, 2).join(' ') }),
      F('sw_size', 'Gehäusegröße', 'enum', (l) => first(l, (s) => scanFirst(s, /(?<![\d.,])(3[8-9]|4[0-9]|5[0-2])\s?mm(?![a-z])/g, (m) => m[1] + ' mm')), { primary: true, sort: 'natural', sortKey: firstNum }),
      F('sw_cellular', 'Cellular/LTE', 'bool', (l) => /cellular|lte|esim|(?<![a-z0-9])4g(?![a-z0-9])/.test(T(l).a) ? true : (/(?<![a-z])gps(?![a-z])(?!\s?\+\s?cellular)/.test(T(l).a) ? false : null)),
      F('sw_battery', 'Akku-Zustand', 'range', batteryOf, { unit: '%' }),
      colorFacet(),
    ],
  };
  MORE_PROFILES.push(phoneProfile, tabletProfile, smartwatchProfile);

  /* ------------------------------------------------------------------ *
   * PROFILES: consoles & video games
   * ------------------------------------------------------------------ */
  const PLATFORM_RES = [
    [/(?<![a-z0-9])(?:playstation|play\s?station|ps)[\s-]?([1-6])(?![0-9])/g, (m) => 'PlayStation ' + m[1]],
    [/(?<![a-z0-9])(?:ps\s?one|psx|psone)(?![a-z0-9])/g, () => 'PlayStation 1'],
    [/(?<![a-z0-9])(?:ps|playstation)\s?vita(?![a-z])/g, () => 'PS Vita'],
    [/(?<![a-z0-9])(?:psp|playstation\s?portable)(?![a-z0-9])/g, () => 'PSP'],
    [/(?:playstation|ps)\s?portal/g, () => 'PlayStation Portal'],
    [/x[\s-]?box\s?series\s?(x|s)(?![a-z])|(?<![a-z])series\s?(x|s)(?![a-z])(?=.*(?:xbox|konsole|microsoft))/g, (m) => 'Xbox Series ' + (m[1] || m[2]).toUpperCase()],
    [/x[\s-]?box\s?one/g, () => 'Xbox One'],
    [/x[\s-]?box\s?360/g, () => 'Xbox 360'],
    [/x[\s-]?box(?!\s?(?:one|360|series|live|game\s?pass))(?![a-z])/g, () => 'Xbox'],
    [/switch\s?2(?![0-9])|switch2/g, () => 'Switch 2'],
    [/(?:nintendo\s?)?switch(?!\s?2)(?![a-z0-9])/g, (m, s) => /nintendo|switch\s?(?:lite|oled)|joy-?con|konsole|mario|zelda|pokemon|pokémon/.test(s) ? 'Switch' : null],
    [/wii\s?u(?![a-z])/g, () => 'Wii U'],
    [/(?<![a-z])wii(?!\s?u(?![a-z]))(?![a-z])/g, () => 'Wii'],
    [/game\s?cube|(?<![a-z])ngc(?![a-z])/g, () => 'GameCube'],
    [/(?<![a-z0-9])n64(?![a-z0-9])|nintendo\s?64/g, () => 'Nintendo 64'],
    [/(?<![a-z])snes(?![a-z])|super\s?nintendo|super\s?nes/g, () => 'SNES'],
    [/(?<!super\s?)(?<![a-z])nes(?![a-z])|nintendo entertainment system/g, () => 'NES'],
    [/game\s?boy\s?advance|(?<![a-z])gba(?![a-z])/g, () => 'Game Boy Advance'],
    [/game\s?boy\s?colou?r|(?<![a-z])gbc(?![a-z])/g, () => 'Game Boy Color'],
    [/game\s?boy(?!\s?(?:advance|colou?r))/g, () => 'Game Boy'],
    [/(?<![a-z0-9])(?:new\s?)?(?:nintendo\s?)?3ds(?![a-z0-9])/g, () => 'Nintendo 3DS'],
    [/(?<![a-z0-9])(?:new\s?)?(?:nintendo\s?)?2ds(?![a-z0-9])/g, () => 'Nintendo 2DS'],
    [/(?<![a-z0-9])(?:nintendo\s?)?ds(?:i|\s?lite)?(?![a-z0-9])/g, (m, s) => /nintendo|(?<![a-z])dsi|ds\s?lite|konsole/.test(s) ? 'Nintendo DS' : null],
    [/steam\s?deck/g, () => 'Steam Deck'],
    [/rog\s?ally/g, () => 'ROG Ally'], [/legion\s?go/g, () => 'Legion Go'], [/msi\s?claw/g, () => 'MSI Claw'],
    [/mega\s?drive|genesis/g, () => 'Sega Mega Drive'], [/dreamcast/g, () => 'Sega Dreamcast'], [/sega\s?saturn/g, () => 'Sega Saturn'],
    [/master\s?system/g, () => 'Sega Master System'], [/game\s?gear/g, () => 'Sega Game Gear'],
    [/atari\s?(2600|7800|jaguar|lynx|vcs)?/g, (m) => 'Atari' + (m[1] ? ' ' + cap1(m[1]).replace('Vcs', 'VCS') : '')],
    [/neo\s?geo/g, () => 'Neo Geo'],
    [/anbernic|miyoo|r36s|retroid|powkiddy|ayaneo|retro[\s-]?handheld/g, () => 'Retro-Handheld'],
    [/(?<![a-z])pc[\s-]?(?:spiel|game|version|dvd|cd)|(?<![a-z])(?:steam|uplay|origin|gog)(?:[\s-]?key)?(?![a-z])|cd-?rom|dvd-?rom/g, () => 'PC'],
  ];
  function platforms(s) {
    const o = [];
    for (const [re, fn] of PLATFORM_RES) { re.lastIndex = 0; let m; while ((m = re.exec(s))) { const v = fn(m, s); if (v) o.push([m.index, v]); } }
    o.sort((a, b) => a[0] - b[0]);
    return uniq(o.map((x) => x[1]));
  }
  const platGroup = (v) => /PlayStation|PS |PSP/.test(v) ? 'PlayStation' : /Xbox/.test(v) ? 'Xbox' : /Switch|Wii|GameCube|Nintendo|NES|Game Boy/.test(v) ? 'Nintendo' : /Sega/.test(v) ? 'Sega' : /PC|Steam Deck|ROG|Legion|Claw/.test(v) ? 'PC/Handheld' : 'Retro/Andere';
  function consoleModel(l) {
    return first(l, (s) => {
      const p = platforms(s)[0];
      if (!p) return null;
      const has = (re) => re.test(s);
      if (p === 'PlayStation 5') return 'PS5' + (has(/(?<![a-z])pro(?![a-z])/) ? ' Pro' : '') + (has(/slim/) ? ' Slim' : '') + (has(/digital|ohne laufwerk|ohne disc/) ? ' Digital' : has(/disc|laufwerk|standard/) ? ' Disc' : '');
      if (p === 'PlayStation 4') return 'PS4' + (has(/(?<![a-z])pro(?![a-z])/) ? ' Pro' : has(/slim/) ? ' Slim' : has(/fat|original|phat/) ? ' Fat' : '');
      if (p === 'PlayStation 3') return 'PS3' + (has(/super\s?slim/) ? ' Super Slim' : has(/slim/) ? ' Slim' : has(/fat|phat/) ? ' Fat' : '');
      if (p === 'PlayStation 2') return 'PS2' + (has(/slim/) ? ' Slim' : has(/fat|phat/) ? ' Fat' : '');
      if (p === 'Switch') return 'Switch' + (has(/oled/) ? ' OLED' : has(/lite/) ? ' Lite' : '');
      if (p === 'Switch 2') return 'Switch 2';
      if (p === 'Xbox One') return 'Xbox One' + (has(/one\s?x(?![a-z])/) ? ' X' : has(/one\s?s(?![a-z])/) ? ' S' : '');
      if (p === 'Nintendo 3DS' || p === 'Nintendo 2DS') return (has(/new\s?(?:nintendo\s?)?[23]ds/) ? 'New ' : '') + p.replace('Nintendo ', '') + (has(/(?<![a-z])xl(?![a-z])|ll(?![a-z])/) ? ' XL' : '');
      if (p === 'Nintendo DS') return has(/dsi\s?xl/) ? 'DSi XL' : has(/dsi/) ? 'DSi' : has(/ds\s?lite/) ? 'DS Lite' : 'DS';
      if (p === 'Steam Deck') return 'Steam Deck' + (has(/oled/) ? ' OLED' : has(/lcd/) ? ' LCD' : '');
      if (p === 'Game Boy Advance') return 'Game Boy Advance' + (has(/(?<![a-z])sp(?![a-z])/) ? ' SP' : '');
      return p;
    });
  }
  const RE_CONTROLLER = /(?<![a-z])(?:controller\w*|gamepad|joy-?cons?|dualsense|dual ?shock|pro controller|lenkrad|joystick|arcade ?stick|fight ?stick|nunchuk|wiimote|fernbedienung)(?![a-z])/;
  const RE_CON_ACC = /(?<![a-z])(?:ladestation|ladekabel|ladegerät|kabel|hdmi|netzteil|hülle|tasche|case|cover|skin|folie|schutzglas|festplatte|ssd|speicherkarte|memory ?card|headset|kamera|move|vr(?:2)?|brille|ständer|stand|halterung|dock|lüfter|faceplate|grip|cooling|adapter|zubehör\w*)(?![a-z])/;
  const RE_GAME = /(?<![a-z])(?:spiel(?:e|en)?(?![a-z])|game(?:s)?(?![a-z])|edition|fifa|ea\s?fc|mario|zelda|pokemon|pokémon|call of duty|gta|grand theft|minecraft|assassin|need for speed|gran turismo|god of war|spider-?man|uncharted|horizon|halo|forza|elden ring|diablo|resident evil|final fantasy|kirby|metroid|smash bros|animal crossing|crash|spyro|sonic|lego\s\w+\s?(?:spiel|game)?)/;
  const consoleProfile = {
    id: 'console', label: 'Konsolen',
    match: { categoryIds: [2786, 2787, 2800, 2807, 2811, 2812, 2813, 2814, 2815, 2816, 2817, 2818, 2819, 2820, 2821, 2822, 2823, 2824, 2825, 2826, 2827, 2828, 2829, 2785],
      categoryNames: [/konsole|controller/i], keywords: [/konsole|(?<![a-z])ps[2-6](?![0-9])|playstation|xbox|nintendo|switch\s?(?:2|oled|lite)|steam\s?deck|game\s?boy|wii|gamecube/i] },
    facets: [
      F('con_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        if (RE_SERVICE.test(x.t)) return 'Reparatur/Service';
        if (accTerm(x.t, RE_CONTROLLER) && !/konsole|console/.test(x.t.slice(0, x.t.search(RE_CONTROLLER)))) return 'Controller';
        if (accTerm(x.t, RE_CON_ACC) && !/konsole|console/.test(x.t)) return 'Zubehör';
        if (!/konsole|console|handheld/.test(x.t) && (accTerm(x.t, /(?<![a-z])(?:spiel|game|videospiel)(?![a-z])/) || (RE_GAME.test(x.t) && !consoleModel({ title: x.t })))) return 'Spiel';
        if (!platforms(x.t).length && RE_GAME.test(x.t)) return 'Spiel';
        return 'Konsole';
      }, { primary: true }),
      F('con_platform', 'Plattform', 'enum', (l) => multi(l, platforms), { multi: true, primary: true, group: platGroup }),
      F('con_model', 'Modell', 'enum', consoleModel, { primary: true, group: (v) => v.split(' ')[0] }),
      F('con_storage', 'Speicher', 'enum', (l) => first(l, (s) => scanFirst(s, CAP_RE, (m) => { if (m[2] === 'g') return null; const g = capGB(num(m[1]), m[2]); return g >= 0.25 && g <= 8000 ? fmtCap(g) : null; })), CAPF),
      F('con_bundle', 'Lieferumfang', 'enum', (l) => {
        const a = T(l).a, o = [];
        if (/(?:(?<!\d)\d{1,3}|mit|inkl\.?|\+|und|plus|samt)\s?(?:\w+\s)?(?:spiele|spielen|games)|(?<![a-z])bundle(?![a-z])/.test(a)) o.push('Spiele dabei');
        if (/(?<![\d])([2-9]|zwei|drei|vier)\s?(?:x\s?)?(?:original\s?)?(?:controller|dualsense|joy-?con|gamepads?)/.test(a)) o.push('2+ Controller');
        if (/(?:mit|inkl\.?|\+|und|samt)\s?(?:\w+\s)?(?:controller|dualsense|joy-?con)/.test(a) && !o.includes('2+ Controller')) o.push('Controller dabei');
        return o;
      }, { multi: true }),
    ],
  };

  const FRANCHISES = V(['Pokémon|pok[eé]mon', 'Mario|mario(?! ?kart)', 'Mario Kart|mario ?kart', 'Zelda|zelda', 'FIFA / EA FC|fifa|ea ?(?:sports )?fc', 'Call of Duty|call of duty|cod(?= ?(?:bo|mw|ww|black|modern))', 'GTA|gta|grand theft auto',
    'Assassin\'s Creed|assassin\'?s? creed', 'Minecraft|minecraft', 'LEGO|lego', 'Need for Speed|need for speed|nfs', 'Gran Turismo|gran turismo', 'God of War|god of war', 'Spider-Man|spider-?man',
    'Uncharted|uncharted', 'Horizon|horizon (?:zero|forbidden)', 'Halo|halo', 'Forza|forza', 'Final Fantasy|final fantasy', 'Resident Evil|resident evil', 'Diablo|diablo', 'Elden Ring|elden ring',
    'The Last of Us|last of us', 'Red Dead|red dead', 'Battlefield|battlefield', 'Star Wars|star wars', 'Harry Potter|harry potter|hogwarts', 'Sonic|sonic', 'Crash Bandicoot|crash bandicoot', 'Kirby|kirby',
    'Metroid|metroid', 'Smash Bros|smash bros', 'Animal Crossing|animal crossing', 'Donkey Kong|donkey kong', 'Splatoon|splatoon', 'Fire Emblem|fire emblem', 'Metal Gear|metal gear', 'Tekken|tekken',
    'Mortal Kombat|mortal kombat', 'NBA 2K|nba ?2k', 'F1|(?<![a-z0-9])f1 ?(?:20)?\\d\\d', 'Tomb Raider|tomb raider', 'The Witcher|witcher', 'Fallout|fallout', 'The Elder Scrolls|elder scrolls|skyrim', 'Sims|(?:die )?sims',
    'Just Dance|just dance', 'Singstar|singstar', 'Gothic|gothic', 'Anno|anno(?= \\d)', 'Age of Empires|age of empires', 'Hogwarts Legacy|hogwarts legacy', 'Cyberpunk|cyberpunk']);
  const gamesProfile = {
    id: 'games', label: 'Videospiele',
    match: { categoryIds: [2830, 2831, 2832, 2845, 2852, 2856, 2857, 2858, 2859], categoryNames: [/spiele$|games/i], keywords: [/(?:ps[2-5]|switch|xbox|pc|nintendo)[\s-]?spiel|videospiel|(?<![a-z])games?(?![a-z])/i] },
    facets: [
      F('game_type', 'Artikeltyp', 'enum', (l) => classify(l, [
        ['Code/Download', /(?<![a-z])(?:code|key|download|digital(?:er)? code|gutschein|guthaben|psn[\s-]?card|ingame|account)(?![a-z])/],
        ['Sammlung/Konvolut', /konvolut|sammlung|paket|bundle|lot(?![a-z])|(?<![\d])(?:[3-9]|\d{2,3})\s?(?:x\s?)?(?:spiele|games|stück)|spielesammlung|verschiedene spiele/],
        ['Konsole', /konsole|console(?![a-z])/],
        ['Zubehör', /controller|lenkrad|headset|hülle|ladestation|kabel|memory ?card|speicherkarte/],
        ['Lösungsbuch/Merch', /lösungsbuch|guide|artbook|poster|figur|amiibo|steelbook(?! edition)/],
      ], 'Spiel'), { primary: true }),
      F('game_platform', 'Plattform', 'enum', (l) => multi(l, platforms), { multi: true, primary: true, group: platGroup }),
      F('game_franchise', 'Reihe', 'enum', (l) => multi(l, FRANCHISES.all), { multi: true, primary: true }),
      F('game_edition', 'Edition', 'enum', (l) => first(l, (s) => {
        const m = /(collector'?s?|limited|steelbook|special|deluxe|goty|game of the year|gold|ultimate|premium|day ?one|complete|definitive|signature|platinum|classics|essentials|greatest hits|player'?s choice|nintendo selects)\s?(?:edition)?/.exec(s);
        if (!m) return null;
        const k = m[1].replace(/'s?$/, '').replace(/s$/, '');
        const map = { collector: "Collector's Edition", limited: 'Limited Edition', steelbook: 'Steelbook', special: 'Special Edition', deluxe: 'Deluxe Edition', goty: 'GOTY', 'game of the year': 'GOTY', gold: 'Gold Edition', ultimate: 'Ultimate Edition',
          premium: 'Premium Edition', 'day one': 'Day One Edition', dayone: 'Day One Edition', complete: 'Complete Edition', definitive: 'Definitive Edition', signature: 'Signature Edition', platinum: 'Budget (Platinum/Classics)', classic: 'Budget (Platinum/Classics)',
          essential: 'Budget (Platinum/Classics)', 'greatest hit': 'Budget (Platinum/Classics)', "player's choice": 'Budget (Platinum/Classics)', 'players choice': 'Budget (Platinum/Classics)', 'nintendo select': 'Budget (Platinum/Classics)' };
        return map[k] || map[m[1]] || null;
      })),
      F('game_sealed', 'Versiegelt', 'bool', (l) => /versiegelt|sealed|eingeschweißt|ungeöffnet|originalverschweißt|neu (?:&|und) ovp/.test(T(l).a) ? true : null),
      F('game_complete', 'Vollständig (CIB)', 'bool', (l) => { const a = T(l).a; return /(?<![a-z])cib(?![a-z])|mit anleitung|inkl\.? anleitung|vollständig|komplett mit|mit hülle und anleitung/.test(a) ? true : (/ohne anleitung|nur (?:cd|disc|modul|cartridge|spiel)|loose|lose/.test(a) ? false : null); }),
    ],
  };
  MORE_PROFILES.push(consoleProfile, gamesProfile);

  /* ------------------------------------------------------------------ *
   * PROFILES: cameras, headphones, TVs
   * ------------------------------------------------------------------ */
  const CAM_BRANDS = V(['Canon|canon', 'Nikon|nikon|nikkor', 'Sony|sony', 'Fujifilm|fuji ?film|fujinon|fuji', 'Panasonic|panasonic|lumix', 'Olympus|olympus|zuiko', 'OM System|om system|om-?[135](?![0-9])',
    'Leica|leica', 'Pentax|pentax', 'Ricoh|ricoh', 'Sigma|sigma', 'Tamron|tamron', 'Tokina|tokina', 'Samyang|samyang|rokinon|walimex', 'Viltrox|viltrox', 'Zeiss|zeiss', 'Voigtländer|voigtl[äa]e?nder',
    'Hasselblad|hasselblad', 'GoPro|go ?pro', 'DJI|dji', 'Insta360|insta ?360', 'Minolta|minolta', 'Konica|konica', 'Polaroid|polaroid', 'Instax|instax', 'Kodak|kodak', 'Yashica|yashica',
    'Contax|contax', 'Mamiya|mamiya', 'Rollei|rollei\\w*', 'Praktica|praktica', 'Zenit|zenit', 'Helios|helios', 'Meyer-Optik|meyer', 'Laowa|laowa', 'TTArtisan|ttartisan|7artisans', 'Godox|godox', 'Manfrotto|manfrotto', 'Metz|metz', 'Lowepro|lowepro', 'Peak Design|peak design']);
  const roman = (s) => { if (!s) return ''; s = s.replace(/^(?:mark|mk|m)\s?/, ''); const n = /^\d$/.test(s) ? +s : ROMAN[s]; return n ? ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][n] : ''; };
  const MK = '(?:\\s?(mark\\s?(?:i{1,3}|iv|v|\\d)|mk\\s?(?:i{1,3}|iv|\\d)|m\\d(?![0-9])|iii|iv|ii|v(?![a-z0-9])))?';
  const CAM_RES = [
    [new RegExp('(sony\\s?|alpha\\s?|α\\s?)?(?<![a-z0-9])(?:alpha\\s?)?(a7[rsc]?|a9|a1|a6\\d{3}|a\\d{3}|zv-?e?\\d{1,2}|rx\\s?\\d{2,3}|nex-?\\d\\w?)(?![0-9])' + MK, 'g'), (m, s) => {
      if (/^a\d{3}$/.test(m[2]) && !/^a6/.test(m[2]) && !m[1]) return null;
      m = [m[0], m[2], m[3]];
      return (/sony|alpha|α|(?<![a-z])(?:fe|e-mount)/.test(s) || /^a7|^a6\d{3}|^zv/.test(m[1])) ? 'Sony ' + m[1].toUpperCase().replace(/\s/g, '').replace(/^ZVE/, 'ZV-E').replace(/^RX/, 'RX') + (roman(m[2]) ? ' ' + roman(m[2]) : '') : null; }],
    [new RegExp('(?:canon\\s?)?eos\\s?(r\\d{0,3}|m\\d{0,3}|\\d{1,4}d[sx]?|\\d{3,4}d)(?![a-z0-9])' + MK, 'g'), (m) => 'Canon EOS ' + m[1].toUpperCase() + (roman(m[2]) ? ' Mark ' + roman(m[2]) : '')],
    [/canon\s?(powershot|ixus|ae-1|a-1|f-1|ftb|eos)\s?([a-z]{0,3}\d{0,4}[a-z]?(?:\s?(?:hs|is|program))?)?/g, (m) => m[1] === 'eos' ? null : 'Canon ' + (m[1].length <= 4 ? m[1].toUpperCase() : cap1(m[1])) + (m[2] ? ' ' + m[2].toUpperCase() : '')],
    [/nikon\s?(z\s?f[c]?|z\s?\d{1,2}(?:[\s-]?(?:ii|iii))?|d\d{1,4}[a-z]?|f\d{1,3}|fm\d?|fe\d?|coolpix\s?\w+)/g, (m) => 'Nikon ' + m[1].toUpperCase().replace(/^Z\s?/, 'Z').replace(/(\d)[\s-]?(II+)$/, '$1 $2').replace('COOLPIX', 'Coolpix')],
    [/fuji(?:film)?\s?(x-?(?:t|e|s|h|pro|a|m)\d{1,3}\w?|x100\w*|x-?\d{2}|gfx\s?\d+\w*|instax\s?\w+)/g, (m) => 'Fujifilm ' + m[1].toUpperCase().replace(/^X(?=[A-Z])/, 'X-').replace('INSTAX', 'Instax')],
    [/(?<![a-z0-9])(x-?(?:t|e|s|h|pro)\d{1,3})(?![0-9])/g, (m, s) => /fuji/.test(s) ? 'Fujifilm ' + m[1].toUpperCase().replace(/^X(?=[A-Z])/, 'X-') : null],
    [/lumix\s?(?:dc-?|dmc-?)?(gh\d|g\d{1,3}|gx\d{1,3}|s\d[rhm]?\d?|fz\d+|tz\d+|lx\d+)/g, (m) => 'Lumix ' + m[1].toUpperCase()],
    [/(?:om-?d\s?)?(?<![a-z0-9])e-?m(1|5|10)(?![0-9])\s?(mark\s?(?:ii|iii|iv)|ii|iii|iv)?(?:\s?x)?/g, (m) => 'Olympus OM-D E-M' + m[1] + (roman(m[2]) ? ' Mark ' + roman(m[2]) : '')],
    [/leica\s?(m\d{0,2}|q\d?|sl\d?|cl|tl\d?|d-?lux\s?\d?|x\d?)(?![a-z0-9])/g, (m) => 'Leica ' + m[1].toUpperCase()],
    [/gopro\s?(?:hero\s?)?(\d{1,2}|max)(?:\s?(black|silver|white))?/g, (m) => 'GoPro ' + (m[1] === 'max' ? 'Max' : 'Hero ' + m[1]) + (m[2] ? ' ' + cap1(m[2]) : '')],
    [/pentax\s?(k-?\d{1,4}\w?|k\s?\d+|me|mx|lx|spotmatic)/g, (m) => 'Pentax ' + m[1].toUpperCase()],
  ];
  const camModels = (s) => { const o = []; for (const [re, fn] of CAM_RES) o.push(...scanAll(s, re, fn)); return uniq(o); };
  const MOUNT_RULES = [
    ['Sony E/FE', /(?<![a-z])(?:fe|e)[\s-]?mount|(?<![a-z0-9])fe\s?\d{2}|sony\s?(?:fe|e)\s?\d|(?<![a-z0-9])sel\s?\d|sony\s?(?:alpha\s?)?(?:a7|a9|a1|a6\d{3}|zv-?e|nex)/],
    ['Canon RF', /(?<![a-z0-9])rf(?:-s)?\s?\d{2}|rf[\s-]?mount|canon\s?rf|eos\s?r\d{0,3}(?![a-z0-9])/],
    ['Canon EF-M', /(?<![a-z0-9])ef-?m\s?\d|eos\s?m\d{0,3}(?![a-z0-9])/],
    ['Canon EF-S', /(?<![a-z0-9])ef-?s\s?\d/],
    ['Canon EF', /(?<![a-z0-9])ef\s?\d{2}|ef[\s-]?mount|canon\s?ef|eos\s?\d{1,4}d/],
    ['Canon FD', /(?<![a-z0-9])fd\s?\d{2}|canon\s?fd|fd[\s-]?mount|canon\s?(?:ae-1|a-1|f-1|ftb)/],
    ['Nikon Z', /nikkor\s?z|z[\s-]?mount|nikon\s?z\s?(?:\d|f)/],
    ['Nikon F', /nikon\s?f[\s-]?mount|af-?[sp]\s?(?:dx\s?)?(?:nikkor)?|af\s?nikkor|nikkor\s?(?:af|ai)|(?<![a-z])ai-?s(?![a-z])|nikon\s?(?:d\d{1,4}|f\d|fm|fe)/],
    ['Fujifilm X', /(?<![a-z0-9])x[\s-]?mount|(?<![a-z0-9])xf\s?\d|(?<![a-z0-9])xc\s?\d|fujinon\s?xf|fuji(?:film)?\s?x-?(?:t|e|s|h|pro|a|m)\d/],
    ['Fujifilm G', /gfx|(?<![a-z0-9])gf\s?\d/],
    ['Micro Four Thirds', /micro\s?four\s?thirds|mft|m4\/3|(?<![a-z])m\.?\s?zuiko|lumix\s?g(?:h|x)?\s?\d|olympus\s?(?:om-?d|e-?m|pen)|om-?d|panasonic\s?g(?:h|x)\d/],
    ['L-Mount', /l[\s-]?mount|leica\s?(?:sl|tl|cl)|sigma\s?fp|lumix\s?s\d/],
    ['Leica M', /leica\s?m(?:\d|\s|-|$)|(?<![a-z])m[\s-]mount/],
    ['Pentax K', /pentax\s?k|k[\s-]?mount|pk[\s-]?mount/],
    ['M42', /(?<![a-z0-9])m\s?42(?![0-9])/],
    ['Minolta/Sony A', /minolta\s?(?:af|md|mc)|sony\s?a[\s-]?mount|(?<![a-z])a[\s-]mount/],
  ];
  const camMount = (l) => first(l, (s) => { for (const r of MOUNT_RULES) if (r[1].test(s)) return r[0]; return null; });
  const FOCAL_RE = /(?<![\d.,])(\d{1,3}(?:[.,]\d)?)(?:\s?-\s?(\d{2,4}))?\s?mm(?![a-z])/g;
  function focalOf(s) {
    return scanFirst(s, FOCAL_RE, (m, str) => {
      const pre = str.slice(Math.max(0, m.index - 10), m.index), post = str.slice(m.index + m[0].length, m.index + m[0].length + 12);
      if (/filter|ø|gewinde|durchmesser|film/.test(pre + post) || /^\s?(?:film|kleinbild|negativ|kamera)/.test(post)) return null;
      const a = num(m[1]), b = m[2] ? +m[2] : null;
      if (a < 4 || a > 1200 || (b && (b <= a || b > 2000))) return null;
      if (a !== Math.round(a) && a >= 15) return null;   // 23,5 mm = sensor size, not a focal length
      if (!b && !/objektiv|lens|f\s?\/?\s?\d|1:\d|brennweite|festbrennweite|prime|nikkor|zuiko|fujinon|kit|macro|makro|af-?[sp]|(?<![a-z])(?:rf|ef|xf|fe|sel)\s?\d|\d[.,]\d\s?[a-z]?(?![0-9])/.test(str)) return null;
      return de(a) + (b ? '-' + b : '') + ' mm';
    });
  }
  const camProfile = {
    id: 'camera', label: 'Kameras & Objektive',
    match: { categoryIds: [6895, 6896, 6897, 6898, 6899, 6900, 5007352, 5007354, 6901, 6902, 6903, 6904, 6905, 6906, 6907, 6908, 6909], categoryNames: [/kamera|objektiv|camcorder/i],
      keywords: [/kamera|camera|objektiv|(?<![a-z])lens(?![a-z])|dslr|dslm|spiegelreflex|systemkamera|nikon|canon\s?eos|fujifilm|sony\s?a7|gopro/i] },
    facets: [
      F('cam_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l), t = x.t;
        const body = camModels(t).length > 0;
        if (/drohne|drone|mavic|dji\s?(?:mini|air|avata)/.test(t)) return 'Drohne';
        if (/gopro|insta360|action[\s-]?cam|osmo/.test(t)) return 'Action-Cam';
        if (accTerm(t, /(?<![a-z])(?:blitz\w*|speedlite|flash)(?![a-z])/)) return 'Blitz';
        if (accTerm(t, /(?<![a-z])(?:stativ\w*|tripod|gimbal|einbeinstativ|kugelkopf)(?![a-z])/)) return 'Stativ/Gimbal';
        if (accTerm(t, /(?<![a-z])(?:tasche|rucksack|backpack|bag|koffer|case)(?![a-z])/)) return 'Tasche';
        if (accTerm(t, /(?<![a-z])(?:akku\w*|batterie\w*|ladegerät|charger|batteriegriff|handgriff)(?![a-z])/) && !body) return 'Akku/Ladegerät';
        if (accTerm(t, /(?<![a-z])(?:filter|nd-?filter|polfilter|uv-?filter)(?![a-z])/)) return 'Filter';
        const lens = /objektiv|(?<![a-z])lens(?![a-z])|nikkor|zuiko|fujinon|(?<![a-z])(?:xf|xc|rf|ef(?:-s)?|fe|sel|af-?[sp])\s?\d{2}|(?<![\d.,])\d{2,3}\s?mm(?![a-z])|(?<![\d.,])\d{1,3}\s?-\s?\d{2,4}\s?mm|\d{2,3}\s?mm\s?f|f\s?\/?\s?\d[.,]\d|1:\d[.,]\d/.test(t);
        if (body && /(?<![a-z])(?:body|gehäuse|nur body)(?![a-z])/.test(t)) return 'Kamera (Body)';
        if (body && (lens || /(?<![a-z])kit(?![a-z])/.test(t))) return 'Kamera + Objektiv';
        if (body) return 'Kamera';
        if (lens) return 'Objektiv';
        if (/kamera|camera|spiegelreflex|dslr|camcorder|sofortbild|instax|polaroid/.test(t)) return 'Kamera';
        if (accTerm(t, /(?<![a-z])(?:adapter|kabel|fernauslöser|auslöser|sucher|gegenlichtblende|deckel|cap|speicherkarte|zubehör)(?![a-z])/)) return 'Zubehör';
        return (l.categoryIds || []).includes(6901) ? 'Zubehör' : null;
      }, { primary: true }),
      F('cam_brand', 'Marke', 'enum', (l) => CAM_BRANDS.in(l)),
      F('cam_model', 'Kameramodell', 'enum', (l) => multi(l, camModels), { multi: true, group: (v) => v.split(' ')[0] }),
      F('cam_mount', 'Bajonett', 'enum', camMount, { primary: true, group: (v) => v.split(' ')[0] }),
      F('lens_focal', 'Brennweite', 'enum', (l) => first(l, focalOf), { primary: true, sort: 'natural', sortKey: firstNum }),
      F('lens_kind', 'Objektivart', 'enum', (l) => { const f = first(l, focalOf); if (!f) return null; const a = firstNum(f); const zoom = /-/.test(f); const b = zoom ? +/-(\d+)/.exec(f)[1] : a;
        return (zoom ? 'Zoom' : 'Festbrennweite') + ' · ' + (b <= 24 ? 'Weitwinkel' : a >= 85 || b > 135 ? 'Tele' : 'Standard'); }),
      F('lens_aperture', 'Lichtstärke', 'enum', (l) => first(l, (s) => scanFirst(s, /(?<![a-z])(?:f\s?\/?\s?|1\s?:\s?)(\d{1,2}(?:[.,]\d)?)(?:\s?-\s?(\d(?:[.,]\d)?))?(?![0-9])/g, (m) => { const a = num(m[1]); return a >= 0.7 && a <= 32 ? 'f/' + de(a) + (m[2] ? '-' + de(num(m[2])) : '') : null; })),
        { sort: 'natural', sortKey: (v) => num(v.slice(2)) }),
      F('cam_sensor', 'Sensor', 'enum', (l) => first(l, (s) => /vollformat|full[\s-]?frame|kleinbild(?!film)|(?<![a-z])ff(?![a-z])/.test(s) ? 'Vollformat' : /aps-?c|(?<![a-z])dx(?![a-z])/.test(s) ? 'APS-C'
        : /mittelformat|medium format|gfx|hasselblad/.test(s) ? 'Mittelformat' : /micro four thirds|mft|m4\/3/.test(s) ? 'MFT' : null) || first(l, (s) => {
        const c = camModels(s)[0]; if (!c) return null;
        if (/Sony A(7|9|1)(?![0-9])|Canon EOS R[135678]?(?![0-9])|Canon EOS [156]D|Nikon Z ?[5-9]|Nikon Zf(?!c)|Nikon D(6|7)\d0(?!0)|Nikon D[58]\d{2}(?!\d)|Lumix S/.test(c)) return 'Vollformat';
        if (/Sony A6|ZV-E10|Canon EOS (R10|R50|R100|R7|M)|Canon EOS \d{2,4}D|Nikon Z ?(50|30|fc)|Nikon D\d{4}|Fujifilm X/.test(c)) return 'APS-C';
        if (/Lumix G|Olympus/.test(c)) return 'MFT';
        return null;
      })),
      F('cam_tech', 'Technik', 'enum', (l) => {
        const ids = l.categoryIds || [];
        if (ids.includes(6896) || ids.includes(6897)) return 'Analog';
        if (ids.includes(5007352)) return 'Sofortbild';
        const a = T(l).a;
        return /instax|polaroid|sofortbild/.test(a) ? 'Sofortbild' : /analog\w*|kleinbildfilm|35\s?mm[\s-]?film|rollfilm|filmkamera|(?<![a-z])film(?![a-z])/.test(a) ? 'Analog' : /digital|megapixel|(?<![a-z0-9])\d{2}[.,]?\d?\s?mp(?![a-z])|dslr|dslm|spiegellos|systemkamera|4k/.test(a) ? 'Digital' : null;
      }),
      F('cam_shutter', 'Auslösungen', 'range', (l) => first(l, (s) => scanFirst(s, /(?:auslösungen|auslösezähler|shutter\s?count|klicks|auslöser|sc)\s?:?\s?(?:ca\.?|nur|unter|<)?\s?(\d{1,3}(?:[.,]\d{3})+|\d{1,7}|\d+(?:[.,]\d+)?\s?k)(?![0-9])|(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+|\d{2,7}|\d+(?:[.,]\d+)?\s?k)\s?(?:auslösungen|auslöser|klicks|shutter(?:\s?count)?|actuations|shots|aufnahmen)/g, (m) => {
        const r = (m[1] || m[2]).replace(/\s/g, ''); const v = /k$/.test(r) ? num(r.slice(0, -1)) * 1000 : num(r); return v >= 1 && v <= 2000000 ? v : null; })), { unit: '' }),
    ],
  };

  const HP_BRANDS = V(['Apple|apple|airpods', 'Beats|beats', 'Sony|sony', 'Bose|bose', 'Sennheiser|sennheiser', 'JBL|jbl', 'Samsung|samsung|galaxy buds', 'Bang & Olufsen|bang ?(?:&|und) ?olufsen|b ?& ?o|beoplay',
    'AKG|akg', 'Beyerdynamic|beyer ?dynamic', 'Audio-Technica|audio-?technica|ath-', 'Marshall|marshall', 'Jabra|jabra', 'Shure|shure', 'Skullcandy|skullcandy', 'Nothing|nothing ear', 'Huawei|huawei|freebuds',
    'Anker Soundcore|soundcore|anker', 'Logitech|logitech', 'SteelSeries|steelseries|arctis', 'HyperX|hyperx', 'Razer|razer', 'Corsair|corsair', 'Turtle Beach|turtle ?beach', 'Grado|grado', 'Focal|focal',
    'HiFiMAN|hifiman', 'Koss|koss', 'Philips|philips', 'Panasonic|panasonic|technics', 'Google|pixel buds', 'Xiaomi|xiaomi|redmi buds', 'Teufel|teufel', 'Bowers & Wilkins|bowers|b ?& ?w', 'Plantronics|plantronics|poly', 'Astro|astro a\\d+']);
  const HP_RES = [
    [/airpods\s?(pro|max)?\s?\(?(\d)?\s?(?:\.|nd|rd|th|st)?\s?(?:gen\w*)?\)?/g, (m) => 'AirPods' + (m[1] ? ' ' + cap1(m[1]) : '') + (m[2] ? ' ' + m[2] : '')],
    [/(?<![a-z])(wh|wf|wi|mdr)[\s-]?(1000\s?xm\s?\d|ch\d{3}n?|xb\d{3}n?|c\d{3}|h\d{3}n?|\d{3,4}\w*)/g, (m) => m[1].toUpperCase() + '-' + m[2].replace(/\s/g, '').toUpperCase().replace('1000MX', '1000XM')],
    [/(?:bose\s?)?(?:quiet\s?comfort|(?<![a-z])qc)\s?(ultra|\d{2}|ii|se)?(\s?earbuds(?:\s?ii)?)?(?![a-z0-9])/g, (m, s) => /bose|quiet/.test(s) ? 'Bose QuietComfort' + (m[1] ? ' ' + (m[1].length <= 3 ? m[1].toUpperCase() : cap1(m[1])) : '') + (m[2] ? ' ' + cap1(m[2].trim()).replace(/ii$/, 'II') : '') : null],
    [/bose\s?(?:nc\s?|noise cancelling headphones\s?)?(700)/g, () => 'Bose 700'],
    [/momentum\s?(\d|true wireless\s?\d?)/g, (m) => 'Sennheiser Momentum ' + cap1(m[1])],
    [/(?<![a-z])(hd|ie|cx|hd\s?)\s?(\d{3})(s|pro|bt)?(?![0-9])/g, (m, s) => /sennheiser/.test(s) ? 'Sennheiser ' + m[1].trim().toUpperCase() + ' ' + m[2] + (m[3] ? ' ' + m[3].toUpperCase().replace('PRO', 'Pro') : '') : null],
    [/(?<![a-z])dt\s?(\d{3})(\s?pro)?/g, (m) => 'Beyerdynamic DT ' + m[1] + (m[2] ? ' Pro' : '')],
    [/galaxy\s?buds\s?(\d|pro|live|fe|plus|\+)?\s?(pro|fe)?/g, (m) => 'Galaxy Buds' + (m[1] ? (/\d/.test(m[1]) ? m[1] : ' ' + cap1(m[1]).replace('Fe', 'FE').replace('Plus', '+')) : '') + (m[2] ? ' ' + cap1(m[2]).replace('Fe', 'FE') : '')],
    [/beats\s?(studio\s?(?:pro|buds\+?|\d)?|solo\s?\d?|powerbeats\s?pro|fit\s?pro|flex|fit)/g, (m) => 'Beats ' + cap1(m[1])],
    [/jbl\s?(tune|live|tour|quantum|endurance|reflect|club|wave)\s?(\d{3}\w*|pro\s?\d?\+?|one|beam|buds)?/g, (m) => 'JBL ' + cap1(m[1]) + (m[2] ? ' ' + m[2].toUpperCase().replace('PRO', 'Pro').replace('ONE', 'One') : '')],
    [/pixel\s?buds\s?(pro\s?\d?|a)?/g, (m) => 'Pixel Buds' + (m[1] ? ' ' + cap1(m[1]) : '')],
    [/nothing\s?ear\s?\(?(\d|a|open)?\)?/g, (m) => 'Nothing Ear' + (m[1] ? ' (' + m[1] + ')' : '')],
    [/ath[\s-]?(m\d{2}x?|\w+)/g, (m) => 'Audio-Technica ATH-' + m[1].toUpperCase()],
    [/marshall\s?(major|monitor|minor|motif|mode)\s?(i{1,3}|iv|v|\d)?/g, (m) => 'Marshall ' + cap1(m[1]) + (m[2] ? ' ' + m[2].toUpperCase() : '')],
    [/hyperx\s?cloud\s?(ii|iii|alpha|flight|stinger|core|mix)?/g, (m) => 'HyperX Cloud' + (m[1] ? ' ' + (m[1].length <= 3 ? m[1].toUpperCase() : cap1(m[1])) : '')],
    [/(?<![a-z])akg\s?(k\s?\d{3}|n\d{2,3}|y\d{2,3})/g, (m) => 'AKG ' + m[1].toUpperCase().replace(/\s/, '')],
  ];
  const hpModels = (s) => { const o = []; for (const [re, fn] of HP_RES) o.push(...scanAll(s, re, fn)); return uniq(o).filter((v, i, a) => !a.some((w) => w !== v && w.startsWith(v + ' '))); };
  const headphoneProfile = {
    id: 'headphones', label: 'Kopfhörer',
    match: { categoryIds: [6813, 2757], categoryNames: [/kopfhörer|headset/i], keywords: [/kopfhörer|headphone|headset|airpods|earbuds|in-?ear|over-?ear|galaxy\s?buds/i] },
    facets: [
      F('hp_type', 'Bauart', 'enum', (l) => classify(l, [
        ['Zubehör/Ersatzteil', /(?<![a-z])(?:ohrpolster|earpads?|polster|ersatz\w*|ladecase(?! ?(?:und|mit|\+))|nur (?:das )?case|einzeln|linke?r?|rechte?r?|left|right|kabel(?! ?(?:gebunden|los))|ständer|halter|adapter)(?![a-z])/],
        ['Over-Ear', /over-?ear|ohrumschließend|airpods max|(?<![a-z])wh-|quiet ?comfort (?:\d{2}|ultra)(?! earbuds)|qc ?(?:\d{2}|ultra)(?! earbuds)|momentum \d|(?<![a-z])dt ?\d{3}|hd ?[5-8]\d0|bose 700|studio pro|major|ath-m\d/],
        ['On-Ear', /on-?ear|ohraufliegend|solo ?\d/],
        ['True Wireless (In-Ear)', /airpods(?! max)|buds|earbuds|true wireless|(?<![a-z])tws(?![a-z])|(?<![a-z])wf-|freebuds|nothing ear|powerbeats|kabellose? in-?ear/],
        ['In-Ear (Kabel/Neckband)', /in-?ear|earphones|ohrstöpsel|(?<![a-z])iem(?![a-z])|neckband|(?<![a-z])wi-/],
        ['Headset (Gaming/Office)', /headset|gaming|mikrofon|arctis|cloud|kraken|blackshark/],
      ]), { primary: true }),
      F('hp_brand', 'Marke', 'enum', (l) => HP_BRANDS.in(l), { primary: true }),
      F('hp_model', 'Modell', 'enum', (l) => multi(l, hpModels), { multi: true, primary: true, group: (v) => v.split(' ')[0] }),
      F('hp_wireless', 'Kabellos', 'bool', (l) => { const a = T(l).a; return /bluetooth|wireless|kabellos|(?<![a-z])funk|(?<![a-z])tws|true wireless|airpods|buds|(?<![a-z])w[hf]-|freebuds/.test(a) ? true : (/kabelgebunden|wired|mit kabel|klinke|3[.,]5\s?mm/.test(a) ? false : null); }),
      F('hp_anc', 'Noise Cancelling', 'bool', (l) => /(?<![a-z])anc(?![a-z])|noise[\s-]?cancel\w*|geräuschunterdrückung|rauschunterdrückung|quiet\s?comfort|1000\s?xm|airpods (?:pro|max)/.test(T(l).a) ? true : null),
      colorFacet(),
    ],
  };

  const TV_BRANDS = V(['Samsung|samsung', 'LG|lg', 'Sony|sony|bravia', 'Philips|philips|ambilight', 'Panasonic|panasonic', 'TCL|tcl', 'Hisense|hisense', 'Grundig|grundig', 'Telefunken|telefunken',
    'Toshiba|toshiba', 'Sharp|sharp', 'Metz|metz', 'Loewe|loewe', 'Xiaomi|xiaomi', 'Medion|medion', 'Thomson|thomson', 'JVC|jvc', 'Blaupunkt|blaupunkt', 'Hitachi|hitachi', 'Nokia|nokia',
    'Gran Prix|gran ?prix', 'Strong|strong', 'Technisat|technisat', 'Vestel|vestel', 'Finlux|finlux', 'Bang & Olufsen|bang ?(?:&|und) ?olufsen|b ?& ?o|beovision', 'Nordmende|nordmende', 'Sky|sky(?= ?q)']);
  const TV_SIZES = [19, 22, 24, 27, 28, 32, 39, 40, 42, 43, 46, 47, 48, 49, 50, 55, 58, 60, 65, 70, 75, 77, 82, 83, 85, 86, 97, 98, 100];
  function tvInch(s) {
    const i = inchOf(s, 13, 120);
    if (i) return i;
    const code = scanFirst(s, /(?<![a-z0-9])(?:ue|qe|gq|gu|tq|ku|kd|xr|kdl|ke|tx|tv)[\s-]?(\d{2})[a-z]|oled\s?(\d{2})[a-z]|(?<![a-z0-9])(\d{2})(?:oled|pus|pfs|pml|pos|un|up|uq|ur|ut|nano|qned|lm|lh|uk|uj|pf|ph|hu|uh|lk)\d/g,
      (m) => { const v = +(m[1] || m[2] || m[3]); return v >= 19 && v <= 100 ? v : null; });
    if (code) return code;
    return scanFirst(s, /(?<![\d.,])(\d{2,3})\s?cm(?![a-z])/g, (m, str) => {
      if (!/zoll|diagonale|bildschirm|tv|fernseher/.test(str)) return null;
      const inch = +m[1] / 2.54; let best = null, bd = 9;
      for (const z of TV_SIZES) { const d = Math.abs(z - inch); if (d < bd) { bd = d; best = z; } }
      return bd <= 1.5 ? best : null;
    });
  }
  const tvProfile = {
    id: 'tv', label: 'Fernseher',
    match: { categoryIds: [6875, 6876, 6887, 6888, 6889, 6890, 6891], categoryNames: [/fernseher/i], keywords: [/fernseher|(?<![a-z])tv(?![a-z])|smart[\s-]?tv|oled[\s-]?tv|qled/i] },
    facets: [
      F('tv_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        if (accTerm(x.t, /(?<![a-z])(?:fernbedienung|wandhalterung|halterung|standfuß|standfuss|fuß|füße|ständer|kabel|receiver|sat\w*|antenne|soundbar|ersatzteil|netzteil|mainboard|platine|backlight|led[\s-]?(?:streifen|leiste|strips?)|t-?con|stick|fire ?tv|chromecast|apple tv|tv[\s-]?(?:möbel|board|schrank|bank|tisch|wand))(?![a-z])/) && !tvInch(x.t)) return 'Zubehör/Ersatzteil';
        if (/beamer|projektor|projector/.test(x.t)) return 'Beamer';
        return 'Fernseher';
      }, { primary: true }),
      F('tv_size', 'Bildschirmgröße', 'range', (l) => first(l, tvInch), { unit: 'Zoll', primary: true }),
      F('tv_panel', 'Paneltyp', 'enum', (l) => first(l, (s) => /qd[\s-]?oled/.test(s) ? 'QD-OLED' : /oled/.test(s) ? 'OLED' : /neo\s?qled|mini[\s-]?led|qned/.test(s) ? 'Mini-LED / Neo QLED'
        : /qled/.test(s) ? 'QLED' : /plasma/.test(s) ? 'Plasma' : /röhre|crt|bildröhre/.test(s) ? 'Röhre' : /(?<![a-z])(?:led|lcd)(?![a-z])/.test(s) ? 'LED/LCD' : null) ||
        ((l.categoryIds || []).includes(6889) ? 'Plasma' : (l.categoryIds || []).includes(6890) ? 'Röhre' : null), { primary: true }),
      F('tv_res', 'Auflösung', 'enum', (l) => first(l, (s) => /(?<![a-z0-9])8k(?![a-z0-9])/.test(s) ? '8K' : /(?<![a-z0-9])4k(?![a-z0-9])|uhd|ultra\s?hd|2160p|3840/.test(s) ? '4K UHD'
        : /full[\s-]?hd|fullhd|(?<![a-z])fhd|1080p?(?![0-9])/.test(s) ? 'Full HD' : /hd[\s-]?ready|720p/.test(s) ? 'HD Ready' : null), { sort: 'natural', sortKey: (v) => ['HD Ready', 'Full HD', '4K UHD', '8K'].indexOf(v) }),
      F('tv_smart', 'Smart-TV', 'bool', (l) => /smart[\s-]?tv|android\s?tv|google\s?tv|webos|tizen|netflix|youtube|internetfähig|(?<![a-z])apps?(?![a-z])|wlan|wifi|wi-fi/.test(T(l).a) ? true : null),
      F('tv_hz', '100/120 Hz', 'bool', (l) => /(?<![\d])(?:100|120|144)\s?hz/.test(T(l).a) ? true : null),
      F('tv_brand', 'Marke', 'enum', (l) => TV_BRANDS.in(l)),
    ],
  };
  MORE_PROFILES.push(camProfile, headphoneProfile, tvProfile);

  /* ------------------------------------------------------------------ *
   * PROFILES: bikes & ski
   * ------------------------------------------------------------------ */
  const BIKE_BRANDS = V(['KTM|ktm', 'Cube|cube', 'Specialized|specialized|s-works', 'Trek|trek', 'Giant|giant|gaint', 'Liv|liv(?= \\w)', 'Scott|scott', 'Canyon|canyon', 'Focus|focus', 'Haibike|haibike|hai bike',
    'Ghost|ghost', 'Bulls|bulls', 'Merida|merida', 'Cannondale|cannondale', 'Santa Cruz|santa ?cruz', 'YT Industries|yt(?= (?:industries|capra|jeffsy|decoy|izzo|tues))|yt industries', 'Orbea|orbea', 'Lapierre|lapierre',
    'BMC|bmc', 'Bianchi|bianchi', 'Colnago|colnago', 'Pinarello|pinarello', 'Rose|rose(?= (?:bikes|backroad|xlite|reveal|root|pikes))', 'Radon|radon', 'Kalkhoff|kalkhoff', 'Riese & Müller|riese ?(?:&|und) ?m[üu]e?ller|r\\s?&\\s?m',
    'Flyer|flyer', 'Gazelle|gazelle', 'Puky|puky', 'Woom|woom', 'Kubikes|kubikes?', 'Kona|kona', 'Commencal|commencal', 'Nox|nox', 'Simplon|simplon', 'Raymon|raymon', 'Corratec|corratec', 'Stevens|stevens',
    'Kettler|kettler', 'Diamant|diamant(?! ?rahmen)', 'Hercules|hercules', 'Puch|puch|steyr puch', 'Steyr|steyr(?! puch)', 'Votec|votec', 'Rotwild|rotwild', 'Liteville|liteville', 'Mondraker|mondraker',
    'Propain|propain', 'Norco|norco', 'Marin|marin', 'GT|gt(?= (?:zaskar|avalanche|aggressor|force|sensor|grade|fury|bikes))', 'Fuji|fuji', 'Felt|felt', 'Wilier|wilier', 'Cervélo|cerv[eé]lo', 'Argon 18|argon ?18',
    'Moustache|moustache', 'Gocycle|gocycle', 'Brompton|brompton', 'VanMoof|van ?moof', 'Decathlon|decathlon|btwin|b\'twin|rockrider|triban|riverside|van rysel|elops', 'Fischer|fischer', 'Prophete|prophete', 'Winora|winora',
    'Conway|conway', 'Husqvarna|husqvarna', 'Pegasus|pegasus', 'Velo de Ville|velo de ville', 'Victoria|victoria', 'Lakes|lakes', 'Ridley|ridley', 'Factor|factor', 'Look|look(?= \\d{3})', 'Time|time(?= (?:alpe|adhx))',
    'Storck|storck', 'Centurion|centurion', 'Dahon|dahon', 'Tern|tern', 'Urban Arrow|urban ?arrow', 'Babboe|babboe', 'Carver|carver', 'Bergamont|bergamont', 'Morrison|morrison', 'Rocky Mountain|rocky ?mountain',
    'Transition|transition', 'Pivot|pivot', 'Evil|evil(?= (?:following|offering|wreckoning))', 'Nukeproof|nukeproof', 'Vitus|vitus', 'Ducati|ducati', 'Moto Parilla|moto parilla', 'Malaguti|malaguti', 'Samebike|samebike', 'Fiido|fiido', 'Engwe|engwe', 'Himiway|himiway']);
  const BIKE_TYPE_RULES = [
    ['Kinderrad', /kinder\w*|kids|jugend\w*|woom|puky|kubike|(?<![a-z])laufrad(?!satz|sätze|s(?![a-z]))|stützräder|(?<![\d.,])(?:12|14|16|18)\s?(?:"|zoll)/],
    ['Lastenrad', /lastenrad|lastenfahrrad|cargo|long ?john|bakfiets|urban arrow|babboe|packster|load ?\d/],
    ['Klapprad', /klapp\w*|falt\w*|brompton|folding|dahon|tern(?![a-z])/],
    ['Gravel', /gravel/],
    ['Rennrad', /rennrad|rennräder|road ?bike|roadbike|triathlon|zeitfahr|aero(?![a-z])|ultegra|dura-?ace|tiagra|(?<![a-z])sora(?![a-z])|claris|shimano 105|sram (?:rival|force|red|apex)|colnago|pinarello|cerv[eé]lo|emonda|tarmac|aethos|addict(?! rc)|venge/],
    ['Mountainbike', /(?<![a-z])(?:e-?)?mtb|mountain\s?bike|mountainbike|fully|full ?suspension|hardtail|enduro|downhill|(?<![a-z])dh(?![a-z])|trail|freeride|all-?mountain|(?<![a-z])am(?![a-z])|dirt|cross-?country|(?<![a-z])xc(?![a-z])|29er|spectral|stumpjumper|levo|kenevo|jam²|jam2|thron|sam²|nomad|hightower|capra|jeffsy|zaskar|rockrider|tahoe/],
    ['Trekking/Cross', /trekking|crossbike|cross-?rad|crossrad|touren\w*|reiserad|trekkingrad|e-?trekking/],
    ['City/Urban', /city|stadt\w*|holland\w*|damenrad|herrenrad|waffenrad|tiefeinsteiger|urban|comfort|alltags\w*|cruiser|beach|einkaufsrad/],
    ['BMX', /(?<![a-z])bmx(?![a-z])/],
    ['Singlespeed/Fixie', /singlespeed|single speed|fixie|fixed gear/],
    ['Einrad', /einrad/],
  ];
  const BIKE_CAT_TYPE = { 4553: 'BMX', 4554: 'City/Urban', 4555: 'City/Urban', 5010050: 'Gravel', 4558: 'Kinderrad', 4559: 'Mountainbike', 4560: 'Rennrad', 4561: 'Singlespeed/Fixie', 4562: 'Trekking/Cross', 4563: 'Rennrad', 4557: 'Einrad' };
  const RE_EBIKE = /(?<![a-z])(?:e-?bike\w*|ebike\w*|pedelec\w*|e-?mtb|emtb|e-?fully|e-?trekking\w*|e-?city|e-?gravel|e-?mountainbike|e-?rennrad|elektro\w*|e-?lastenrad|bosch|brose|yamaha pw|pw-?x|shimano (?:steps|ep\s?\d|e\d{4})|(?<![a-z])ep8|fazua|bafang|(?<![a-z])tq(?![a-z])|\d{3,4}\s?wh|levo|kenevo|turbo (?:vado|como|levo|creo)|sachs rs|mahle|motor)(?![a-z])/;
  const LETTER_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
  const letterKey = (v) => { const i = LETTER_SIZES.indexOf(v); return i < 0 ? 99 : i; };
  function frameCm(s) {
    return scanFirst(s, /(?:(?:rh|rahmenhöhe|rahmengröße|rahmengrösse|rahmen|größe|grösse|gr\.?|size)\s?:?\s?(?:[a-z]{1,3}\s?\/?\s?\(?\s?)?(\d{2})(?:[.,]\d)?\s?(?:cm|zoll|"|'')?|(?<![\d.,])(\d{2})(?:[.,]\d)?\s?cm(?![a-z])|(?<![a-z])(?:xxs|xs|s|m|l|xl|xxl)\s?\/\s?(\d{2})(?![0-9])|(?<![\d.,])(\d{2})\s?\/\s?(?:xxs|xs|s|m|l|xl|xxl)(?![a-z]))/g, (m) => {
      const v = +(m[1] || m[2] || m[3] || m[4]);
      if (m[1] && /zoll|"|''/.test(m[0])) { if (v >= 13 && v <= 24) return Math.round(v * 2.54); return null; }
      return v >= 30 && v <= 66 ? v : null;
    });
  }
  function frameLetter(s, l, isTitle) {
    return scanFirst(s, /(?:(?:größe|grösse|gr\.?|size|rahmengröße|rahmen|rh)\s?:?\s?\(?(xxs|xs|s|m|l|xl|xxl)(?![a-z0-9]))|(?<![a-z])(xxs|xs|s|m|l|xl|xxl)\s?\/\s?\d{2}(?![0-9])|(?<![\d.,])\d{2}\s?\/\s?(xxs|xs|s|m|l|xl|xxl)(?![a-z])|(?<![a-z])(xs|xl|xxl)(?![a-z0-9])/g, (m) => (m[4] && (!isTitle || !/bike|rad(?![a-z])|rad |mtb|fully|hardtail|rahmen/.test(s))) ? null : (m[1] || m[2] || m[3] || m[4]).toUpperCase());
  }
  const WHEEL = { '12': '12"', '14': '14"', '16': '16"', '18': '18"', '20': '20"', '24': '24"', '26': '26"', '27,5': '27,5"', '27.5': '27,5"', '28': '28"', '29': '29"' };
  function wheelOf(s) {
    return scanFirst(s, /(?<![\d.,])(12|14|16|18|20|24|26|27[.,]5|28|29)\s?(?:"|''|zoll|inch|er(?![a-z])|”|″|\+(?![0-9]))|(?<![a-z0-9])(650b|700c)(?![a-z0-9])/g, (m) =>
      m[2] ? (m[2] === '650b' ? '27,5"' : '28"') : WHEEL[m[1]] || null);
  }
  const MOTOR_RULES = [
    ['Bosch', /bosch|kiox|purion|nyon|powertube|powerpack|performance line|active line|cargo line/],
    ['Shimano', /shimano\s?(?:steps|ep\s?\d|e\d{4}|e-?\d{3,4})|(?<![a-z])steps(?![a-z])|(?<![a-z])ep8|ep801/],
    ['Yamaha', /yamaha|pw-?x\d?|pw-?s|syncdrive/],
    ['Brose', /brose|specialized turbo|turbo (?:levo|kenevo|vado|como)|(?<![a-z])levo(?![a-z])|kenevo/],
    ['Fazua', /fazua/], ['TQ', /(?<![a-z])tq(?![a-z])/], ['Bafang', /bafang/], ['Panasonic', /panasonic/], ['Sachs', /sachs/],
    ['Mahle', /mahle|ebikemotion|x20|x35/], ['Polini', /polini/], ['Pinion', /pinion\s?mgu/], ['DJI Avinox', /avinox|dji/], ['Specialized SL', /(?<![a-z])sl\s?1\.\d/],
  ];
  const GROUPSETS = [
    ['Shimano XTR', /(?<![a-z])xtr(?![a-z])/], ['Shimano XT', /deore\s?xt|shimano\s?xt|(?<![a-z])xt(?![a-z])/], ['Shimano SLX', /(?<![a-z])slx(?![a-z])/], ['Shimano Deore', /deore(?!\s?xt)/],
    ['Shimano Dura-Ace', /dura-?ace/], ['Shimano Ultegra', /ultegra/], ['Shimano 105', /shimano\s?105|105\s?(?:di2|r7\d{3})|(?<![\d])105er/], ['Shimano Tiagra', /tiagra/], ['Shimano Sora', /(?<![a-z])sora(?![a-z])/],
    ['Shimano Claris', /claris/], ['Shimano GRX', /(?<![a-z])grx(?![a-z])/], ['Shimano Cues', /(?<![a-z])cues(?![a-z])/], ['Shimano Alivio', /alivio/], ['Shimano Acera', /acera/], ['Shimano Altus', /altus/],
    ['Shimano Tourney', /tourney/], ['Shimano Nexus', /nexus/], ['Shimano Alfine', /alfine/],
    ['SRAM XX', /(?<![a-z])xx(?:1|\s?sl)?(?![a-z0-9])/], ['SRAM X01', /(?<![a-z])x0?1(?![0-9])(?=.*sram|.*eagle)/], ['SRAM GX', /(?<![a-z])gx(?![a-z])/], ['SRAM NX', /(?<![a-z])nx(?![a-z])/], ['SRAM SX', /(?<![a-z])sx(?![a-z])(?=.*(?:sram|eagle))/],
    ['SRAM Red', /sram\s?red/], ['SRAM Force', /sram\s?force/], ['SRAM Rival', /sram\s?rival/], ['SRAM Apex', /sram\s?apex/], ['SRAM Eagle', /eagle/],
    ['Campagnolo', /campagnolo|campa(?![a-z])|super record|chorus|ekar|centaur/], ['Enviolo/Nabe', /enviolo|nuvinci|rohloff|kettenschaltung nabe|nabenschaltung/],
  ];
  const bikeProfile = {
    id: 'bike', label: 'Fahrräder & E-Bikes',
    match: { categoryIds: [4552, 4553, 4554, 4555, 4556, 4557, 5010050, 4558, 4559, 4560, 4561, 4562, 4563], categoryNames: [/fahrr[äa]d|e-bike|mountainbike|rennr[äa]d/i],
      keywords: [/fahrrad|e-?bike|pedelec|mountainbike|(?<![a-z])mtb(?![a-z])|rennrad|gravel|trekkingrad|citybike|kinderfahrrad|lastenrad|(?<![a-z])bmx(?![a-z])/i] },
    facets: [
      F('bike_item', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        const bikeWord = /(?<![a-z])(?:fahrrad|fahrräder|rad(?![a-z])|\w+rad(?![a-z])|bike|e-?bike|ebike|pedelec|mtb|mountainbike|rennrad|fully|hardtail|gravel|bmx|cruiser|citybike|trekking)/;
        if (accTerm(x.t, /(?<![a-z])(?:akku(?!\s?\d)|ersatzakku|ladegerät|helm|schloss|pumpe|tasche\w*|korb|sattel\w*|laufradsatz|laufräder|felge\w*|reifen|mantel|schlauch|kette|kassette|kurbel\w*|pedale?|gabel|federgabel|dämpfer|rahmen(?!\s?(?:größe|höhe|\d))|ersatzteil\w*|gepäckträger|träger|fahrradträger|anhänger|kindersitz|trikot|radhose|schuhe|bremse\w*|schaltwerk|lenker|vorbau|display|motor(?![a-z]*rad)|nabe|ständer|beleuchtung|licht|spiegel|computer|tacho|rolle|trainer)(?![a-z])/) && !/(?<![a-z])(?:e-?bike|fahrrad|mtb|rennrad|fully|hardtail)\s?(?:mit|inkl)/.test(x.t)) return 'Teile/Zubehör';
        if (bikeWord.test(x.t) || (l.categoryIds || []).some((id) => id === 4552 || BIKE_CAT_TYPE[id] || id === 4556) || BIKE_BRANDS.first(x.t)) return 'Fahrrad';
        return 'Sonstiges';
      }, { primary: true }),
      F('bike_type', 'Radtyp', 'enum', (l) => {
        const x = T(l);
        for (const r of BIKE_TYPE_RULES) if (r[1].test(x.t)) return r[0];
        for (const id of (l.categoryIds || [])) if (BIKE_CAT_TYPE[id]) return BIKE_CAT_TYPE[id];
        for (const r of BIKE_TYPE_RULES) if (r[1].test(x.b)) return r[0];
        return null;
      }, { primary: true }),
      F('bike_ebike', 'E-Bike', 'bool', (l) => (l.categoryIds || []).includes(4556) || RE_EBIKE.test(T(l).t) || /(?<![a-z])(?:e-?bike|pedelec|\d{3}\s?wh|mittelmotor|nabenmotor|motor)(?![a-z])/.test(T(l).b) ? true : false, { primary: true }),
      F('bike_frame_cm', 'Rahmenhöhe', 'range', (l) => first(l, frameCm), { unit: 'cm' }),
      F('bike_frame_size', 'Rahmengröße', 'enum', (l) => first(l, frameLetter), { primary: true, sort: 'natural', sortKey: letterKey }),
      F('bike_wheel', 'Laufradgröße', 'enum', (l) => first(l, wheelOf), { sort: 'natural', sortKey: firstNum }),
      F('bike_susp', 'Federung', 'enum', (l) => first(l, (s) => /fully|full ?suspension|vollgefedert|enduro|downhill|(?<![a-z])dh(?![a-z])|hinterbaudämpfer|dämpfer/.test(s) ? 'Fully' : /hardtail|(?<![a-z])ht(?![a-z])/.test(s) ? 'Hardtail' : /starrgabel|ungefedert|rigid/.test(s) ? 'Starr' : null)),
      F('bike_motor', 'Motor', 'enum', (l) => first(l, (s) => { if (!RE_EBIKE.test(s) && !(l.categoryIds || []).includes(4556)) return null; for (const r of MOTOR_RULES) if (r[1].test(s)) return r[0]; return null; })),
      F('bike_battery', 'Akku', 'range', (l) => first(l, (s) => scanFirst(s, /(?<![\d.,])(\d{3,4})\s?(?:wh|er akku|er\s?batterie)(?![a-z])/g, (m) => +m[1] >= 150 && +m[1] <= 2000 ? +m[1] : null)), { unit: 'Wh' }),
      F('bike_groupset', 'Schaltgruppe', 'enum', (l) => first(l, (s) => { for (const g of GROUPSETS) if (g[1].test(s)) return g[0]; return null; }), { group: (v) => v.split(' ')[0] }),
      F('bike_material', 'Rahmenmaterial', 'enum', (l) => first(l, (s) => /carbon|(?<![a-z])cf(?![a-z])/.test(s) ? 'Carbon' : /alu\w*|aluminium|aluminum|(?<![a-z])al(?![a-z])/.test(s) ? 'Aluminium' : /stahl|steel|chromoly|crmo|cr-mo|reynolds|columbus/.test(s) ? 'Stahl' : /titan(?:ium)?(?![a-z])/.test(s) ? 'Titan' : null)),
      F('bike_year', 'Modelljahr', 'range', (l) => first(l, (s) => scanFirst(s, /(?:modell(?:jahr)?|mj|baujahr|bj\.?|jahrgang|model year|my|modell)\s?:?\s?(20[0-3]\d)|(?<![\d.,€])(20[12]\d)(?![0-9]|\s?(?:€|euro|eur|km|wh|w(?![a-z])|mm|g(?![a-z])))/g, (m) => +(m[1] || m[2]))), { unit: '' }),
      F('bike_gender', 'Rahmenform', 'enum', (l) => first(l, (s) => /damen|lady|ladies|women|wmn|(?<![a-z])wave|tiefeinsteiger|trapez|mixte/.test(s) ? 'Damen/Tiefeinsteiger' : /herren|(?<![a-z])men(?![a-z])|diamant\s?rahmen|diamantrahmen/.test(s) ? 'Herren/Diamant' : /unisex/.test(s) ? 'Unisex' : null)),
      F('bike_brand', 'Marke', 'enum', (l) => BIKE_BRANDS.in(l)),
    ],
  };

  const SKI_BRANDS = V(['Atomic|atomic', 'Fischer|fischer', 'Head|head', 'Blizzard|blizzard', 'Rossignol|rossignol', 'Salomon|salomon', 'Völkl|v[öo]e?lkl', 'Elan|elan', 'Nordica|nordica', 'K2|k2',
    'Dynastar|dynastar', 'Stöckli|st[öo]e?ckli', 'Kästle|k[äa]e?stle', 'Tecnica|tecnica', 'Lange|lange', 'Dalbello|dalbello', 'Marker|marker', 'Tyrolia|tyrolia', 'Look|look', 'Uvex|uvex', 'Leki|leki',
    'Komperdell|komperdell', 'Scott|scott', 'POC|poc', 'Burton|burton', 'Black Crows|black crows', 'Armada|armada', 'Line|line(?= ski)', 'Faction|faction', 'Dynafit|dynafit', 'Ski Trab|ski trab', 'Movement|movement',
    'Hagan|hagan', 'Madshus|madshus', 'Rottefella|rottefella', 'Alpina|alpina', 'Roxa|roxa', 'Full Tilt|full tilt', 'Oakley|oakley', 'Anon|anon', 'Giro|giro', 'Sweet Protection|sweet protection', 'Smith|smith', 'Casco|casco']);
  const skiProfile = {
    id: 'ski', label: 'Ski & Wintersport',
    match: { categoryIds: [4708, 4709, 4710, 4711, 4712, 4714, 4704, 4719, 4674], categoryNames: [/schi|ski|snowboard|langlauf|wintersport/i], keywords: [/(?<![a-z])(?:ski|schi)(?:er|schuhe?|stöcke|set)?(?![a-z])|skischuh|schischuh|snowboard|tourenski|langlauf/i] },
    facets: [
      F('ski_type', 'Artikeltyp', 'enum', (l) => classify(l, [
        ['Set (Ski + Schuhe/Stöcke)', /(?:ski|schi)[\s-]?set|(?<![a-z])(?:ski|schi|kinderschi|kinderski)(?![a-z]).{0,40}(?:mit|\+|und|inkl).{0,30}(?:schuh|stöcke|stöcken)/],
        ['Skischuhe', /(?:ski|schi)[\s-]?(?:schuh\w*|boots?)|(?<![a-z])boots?(?![a-z])|(?<![a-z])flex\s?\d/],
        ['Skistöcke', /stöcke|stock(?![a-z])|poles?(?![a-z])/],
        ['Bindung', /bindung\w*|binding/],
        ['Helm', /helm(?![a-z])|helmet/],
        ['Skibrille', /brille|goggle/],
        ['Snowboard', /snowboard/],
        ['Langlauf', /langlauf|skating ?ski|klassik ?ski|nordic/],
        ['Tourenski', /touren|skitour|freetour|splitboard|felle/],
        ['Bekleidung', /jacke|hose|anzug|overall|handschuh|pullover|unterwäsche|bekleidung/],
        ['Zubehör', /wachs|tasche|sack|bag|rucksack|halter|bügeleisen|tuning|service|kante|lawine|lvs|airbag/],
        ['Ski', /(?<![a-z])(?:ski|schi|skier|carver|freeride|twin ?tip)(?![a-z])|kinderschi|kinderski/],
      ]), { primary: true }),
      F('ski_length', 'Skilänge', 'range', (l) => first(l, (s) => {
        if (/schuh|boot|helm|brille|stöcke|stock/.test(s) && !/(?<![a-z])(?:ski|schi)(?![a-z]|schuh)/.test(s)) return null;
        return scanFirst(s, /(?<![\d.,])(\d{2,3})\s?cm(?![a-z])|(?<![\d.,])([12])[.,](\d{1,2})\s?m(?![a-z])|(?:ski|schi|skier)\s?(\d{3})(?![0-9])/g, (m, str) => {
          const pre = str.slice(Math.max(0, m.index - 12), m.index);
          if (/stöcke|stock|stöcken/.test(pre)) return null;
          const v = m[1] ? +m[1] : m[2] ? +(m[2] + (m[3] + '0').slice(0, 2)) : +m[4];
          return v >= 70 && v <= 215 ? v : null;
        });
      }), { unit: 'cm', primary: true }),
      F('ski_boot', 'Schuhgröße', 'enum', (l) => first(l, (s) => {
        if (!/schuh|boot|mondo|flex/.test(s)) return null;
        return scanFirst(s, /(?:mondo|gr\.?|größe|grösse|size)?\s?:?\s?(?<![\d.,])(1[5-9]|2\d|3\d|4[0-8])(?:[.,](0|5))?(?:\s?[-/]\s?\d{2}(?:[.,]\d)?)?(?![0-9])(?!\s?(?:cm|mm|€|kg))/g, (m) => {
          const v = +m[1] + (m[2] === '5' ? 0.5 : 0);
          const mondo = m[2] !== undefined || /mondo/.test(m[0]) || v <= 31;
          return (mondo ? 'Mondo ' : 'EU ') + de(v);
        });
      }), { sort: 'natural', sortKey: (v) => (/^EU/.test(v) ? 100 : 0) + firstNum(v), group: (v) => v.split(' ')[0] }),
      F('ski_flex', 'Flex', 'range', (l) => first(l, (s) => scanFirst(s, /flex\s?:?\s?(\d{2,3})(?![0-9])|(?<![a-z0-9])(?:bfc|hawx|speed ?machine|raptor|mach1?|mach sport|cochise|lupo)\s?\d?\s?(\d{2,3})(?![0-9])/g, (m) => { const v = +(m[1] || m[2]); return v >= 40 && v <= 150 ? v : null; })), { unit: '' }),
      F('ski_kind', 'Einsatzbereich', 'enum', (l) => first(l, (s) => /kinder|junior|kids|jugend/.test(s) ? 'Kinder/Junior' : /race|rennski|(?<![a-z])(?:sl|gs|rc4|rc|laser sl)(?![a-z])/.test(s) ? 'Race' : /freeride/.test(s) ? 'Freeride'
        : /touren|tour(?![a-z])/.test(s) ? 'Touren' : /park|twin ?tip|freestyle/.test(s) ? 'Park/Freestyle' : /all ?mountain|allmountain|allround/.test(s) ? 'Allmountain' : /piste|carv/.test(s) ? 'Piste/Carving' : null)),
      F('ski_brand', 'Marke', 'enum', (l) => SKI_BRANDS.in(l)),
    ],
  };
  MORE_PROFILES.push(bikeProfile, skiProfile);

  /* ------------------------------------------------------------------ *
   * PROFILES: fashion & shoes
   * ------------------------------------------------------------------ */
  const FASHION_BRANDS = V(['H&M|h ?& ?m|h und m', 'Zara|zara', 'Mango|mango', 'Esprit|esprit', 'C&A|c ?& ?a', 's.Oliver|s\\.? ?oliver', 'Only|only(?= (?:jeans|kleid|jacke|hose))', 'Vero Moda|vero moda', 'Orsay|orsay',
    'Tom Tailor|tom tailor', 'Street One|street one', 'Cecil|cecil', 'Marc O\'Polo|marc o\'? ?polo', 'Tommy Hilfiger|tommy hilfiger|hilfiger|tommy jeans', 'Calvin Klein|calvin klein|(?<![a-z])ck(?= jeans)',
    'Hugo Boss|hugo boss|(?<![a-z])boss(?![a-z])|hugo(?= (?:boss|red))', 'Ralph Lauren|ralph lauren|polo ralph', 'Lacoste|lacoste', 'Levi\'s|levi\'?s?', 'Wrangler|wrangler', 'Lee|lee(?= (?:jeans|cooper))',
    'Diesel|diesel', 'G-Star|g-?star', 'Pepe Jeans|pepe jeans', 'Guess|guess', 'Michael Kors|michael kors', 'Armani|(?:emporio |giorgio )?armani|armani exchange', 'Gucci|gucci', 'Prada|prada', 'Louis Vuitton|louis vuitton|(?<![a-z])lv(?![a-z])',
    'Chanel|chanel', 'Dior|dior', 'Versace|versace', 'Burberry|burberry', 'Moncler|moncler', 'Canada Goose|canada goose', 'Stone Island|stone island', 'Balenciaga|balenciaga', 'Saint Laurent|saint laurent|ysl',
    'Valentino|valentino', 'Dolce & Gabbana|dolce ?(?:&|und) ?gabbana|d ?& ?g', 'Fendi|fendi', 'Hermès|herm[eè]s', 'Max Mara|max ?mara', 'Liu Jo|liu jo', 'Desigual|desigual', 'Scotch & Soda|scotch ?& ?soda',
    'Superdry|superdry', 'Napapijri|napapijri', 'The North Face|north face|tnf', 'Patagonia|patagonia', 'Jack Wolfskin|jack wolfskin', 'Mammut|mammut', 'Arc\'teryx|arc\'?teryx', 'Columbia|columbia', 'Schöffel|sch[öo]e?ffel',
    'Icepeak|icepeak', 'Peak Performance|peak performance', 'Bogner|bogner', 'Napapijri|napapijri', 'Woolrich|woolrich', 'Barbour|barbour', 'Wellensteyn|wellensteyn', 'Nike|nike', 'Adidas|adidas', 'Puma|puma',
    'Under Armour|under armour', 'Reebok|reebok', 'Champion|champion', 'Fila|fila', 'Kappa|kappa', 'Ellesse|ellesse', 'Carhartt|carhartt', 'Dickies|dickies', 'Stüssy|st[üu]e?ssy', 'Supreme|supreme', 'Off-White|off-?white',
    'Palm Angels|palm angels', 'Kenzo|kenzo', 'Lululemon|lululemon', 'Gymshark|gymshark', 'Abercrombie & Fitch|abercrombie', 'Hollister|hollister', 'Gap|gap(?= (?:jeans|kids))', 'Uniqlo|uniqlo', 'Massimo Dutti|massimo dutti',
    'Pull & Bear|pull ?(?:&|and) ?bear', 'Bershka|bershka', 'Stradivarius|stradivarius', 'Primark|primark', 'Reserved|reserved', 'New Yorker|new yorker', 'Jack & Jones|jack ?(?:&|and|und) ?jones', 'Selected|selected',
    'Name it|name it', 'Benetton|benetton', 'Petit Bateau|petit bateau', 'Steiff|steiff', 'Sanetta|sanetta', 'Topomini|topomini', 'Tchibo|tchibo|tcm', 'Bonita|bonita', 'Gerry Weber|gerry weber', 'Betty Barclay|betty barclay',
    'Comma|comma', 'More & More|more ?& ?more', 'Opus|opus', 'Rich & Royal|rich ?& ?royal', 'Liebeskind|liebeskind', 'Gössl|g[öo]e?ssl', 'Lodenfrey|lodenfrey', 'Sportalm|sportalm', 'Hammerschmid|hammerschmid',
    'Krüger|kr[üu]e?ger(?= (?:dirndl|madl))', 'Spieth & Wensky|spieth', 'Almsach|almsach', 'Meindl|meindl', 'Ugg|ugg', 'Birkenstock|birkenstock', 'Converse|converse', 'Vans|vans', 'New Balance|new ?balance',
    'Asics|asics', 'Salomon|salomon', 'Hoka|hoka', 'On|(?<![a-z])on(?= (?:running|cloud))|on running', 'Jordan|jordan|air jordan', 'Yeezy|yeezy', 'Dr. Martens|dr\\.? ?martens|doc martens', 'Timberland|timberland',
    'Lowa|lowa', 'Hanwag|hanwag', 'La Sportiva|la sportiva', 'Scarpa|scarpa', 'Geox|geox', 'Ecco|ecco', 'Clarks|clarks', 'Tamaris|tamaris', 'Gabor|gabor', 'Rieker|rieker', 'Lloyd|lloyd', 'Think!|think!?(?= )',
    'Waldviertler|waldviertler|gea', 'Superfit|superfit', 'Ricosta|ricosta', 'Primigi|primigi', 'Crocs|crocs', 'Skechers|skechers', 'Veja|veja', 'Onitsuka Tiger|onitsuka', 'Mizuno|mizuno', 'Saucony|saucony',
    'Brooks|brooks', 'Diadora|diadora', 'Golden Goose|golden goose', 'Common Projects|common projects', 'Louboutin|louboutin', 'Jimmy Choo|jimmy choo', 'Buffalo|buffalo', 'Paul Green|paul green', 'Högl|h[öo]e?gl',
    'Ara|ara(?= (?:schuh|damen))', 'Mephisto|mephisto', 'Camper|camper', 'Bugatti|bugatti', 'Josef Seibel|josef seibel', 'Legero|legero', 'Kickers|kickers', 'Elefanten|elefanten', 'Bisgaard|bisgaard', 'Bobux|bobux',
    'Affenzahn|affenzahn', 'Lurchi|lurchi|salamander', 'Pom d\'Api|pom d\'?api', 'Naturino|naturino', 'Kavat|kavat', 'Viking|viking', 'Joules|joules', 'Hunter|hunter(?= (?:boots|gummi))', 'Aigle|aigle']);
  function brandFallback(s) {
    const m = /(?:marke|brand|label|hersteller)\s?:?\s?([a-z0-9äöüß&.'+-]+(?: [a-z0-9äöüß&.'+-]+)?)/.exec(s);
    if (!m) return null;
    let b = m[1].replace(/[.,;:]+$/, '');
    if (/^(?:unbekannt|keine|kein|no|noname|diverse|siehe|foto|bild|egal|neu|größe|gr|gebraucht|ohne|h|und|von)$/.test(b.split(' ')[0])) return null;
    const w2 = b.split(' ')[1] || '';
    if (w2 && (w2.length < 3 || /^(?:größe|gr|farbe|zustand|neu|mit|und|sehr|top|wie|ist|der|die|das|ein|eine|aus|von|für|nur|gut|guter|kaum|selten|original|echt|leder|schwarz|weiß|blau)/.test(w2))) b = b.split(' ')[0];
    return b.length >= 2 ? cap1(b) : null;
  }
  const brandOf = (l) => FASHION_BRANDS.in(l) || first(l, brandFallback);
  const FASHION_TYPES = [
    ['Tracht', /dirndl|lederhose|tracht\w*|janker|kropfband|trachten/],
    ['Schuhe', /schuh\w*|sneaker\w*|stiefel\w*|boots|pumps|sandal\w*|ballerina\w*|loafer|slipper|mokassin|high ?heels|(?<![a-z])heels|espadrilles|clogs|crocs/],
    ['Tasche', /tasche|handtasche|rucksack|clutch|shopper|geldbörse|portemonnaie|geldtasche|wallet|bag(?![a-z])/],
    ['Brautmode/Abendmode', /brautkleid|hochzeitskleid|abendkleid|ballkleid|cocktailkleid|abiball/],
    ['Kleid', /kleid(?!er(?:schrank|stange|bügel))|dress(?![a-z])/],
    ['Jacke/Mantel', /jacke|mantel|parka|blouson|weste|anorak|bomber|daunen\w*|winterjacke|lederjacke|softshell|regenjacke|trenchcoat|coat(?![a-z])|jacket/],
    ['Anzug/Blazer/Sakko', /anzug|blazer|sakko|smoking|kostüm(?! ?verkleidung)/],
    ['Hose/Jeans', /hose|jeans|chino|leggings|shorts|jogger|culotte|pants|trousers|bermuda|latzhose/],
    ['Rock', /(?<![a-z])rock(?![a-z])|röcke|minirock|skirt/],
    ['Pullover/Strick', /pullover|pulli|sweater|strick\w*|cardigan|hoodie|kapuzen\w*|sweatshirt|(?<![a-z])sweat(?![a-z])|rolli/],
    ['Hemd/Bluse', /hemd|bluse|blouse|tunika/],
    ['Shirt/Top', /shirt|t-?shirt|top(?![a-z])|polo(?![a-z])|tanktop|body(?![a-z])|longsleeve/],
    ['Bademode', /bikini|badeanzug|badehose|bademode|swim/],
    ['Wäsche', /(?<![a-z])bh(?![a-z])|unterwäsche|dessous|slip(?![a-z])|boxershorts|pyjama|schlafanzug|nachthemd|socken|strumpf\w*|bademantel/],
    ['Accessoires', /gürtel|schal|tuch|mütze|haube|hut(?![a-z])|kappe|cap(?![a-z])|handschuh\w*|sonnenbrille|krawatte|fliege|halstuch|stirnband/],
    ['Sport/Outdoor', /sport\w*|trikot|fußballtrikot|radhose|skihose|skijacke|funktions\w*|thermo\w*/],
    ['Paket/Konvolut', /paket|konvolut|kleiderpaket|bekleidungspaket|set aus|(?<![a-z])set(?![a-z])/],
  ];
  const LETTER_RE = /(?:(?:größe|grösse|groesse|gr\.?|size|gr:|in)\s?:?\s?(xxxs|xxs|xs|s|m|l|xl|xxl|xxxl|[2-6]xl)(?![a-z0-9])(?:\s?\/\s?(xs|s|m|l|xl|xxl)(?![a-z0-9]))?)|(?<![a-z0-9])(xxxs|xxs|xs|xl|xxl|xxxl|[2-6]xl)(?![a-z0-9])|(?<![a-z0-9.'])(xs|s|m|l|xl)\s?\/\s?(s|m|l|xl|xxl)(?![a-z0-9])/g;
  const normLetter = (v) => v.toUpperCase().replace(/^2XL$/, 'XXL').replace(/^3XL$/, 'XXXL');
  function sizesOf(s, kids) {
    const out = scanAll(s, LETTER_RE, (m) => [m[1], m[2], m[3], m[4], m[5]].filter(Boolean).map(normLetter));
    scanAll(s, /(?:größe|grösse|groesse|gr\.?|size|gr:|eu|konfektion)\s?:?\s?(\d{2,3})(?:\s?[\/-]\s?(\d{2,3}))?(?![0-9,.])/g, (m) => {
      for (const x of [m[1], m[2]]) if (x) {
        const v = +x;
        if (kids ? (v >= 44 && v <= 188) : (v >= 30 && v <= 64)) out.push(String(v));
        else if (!kids && v >= 80 && v <= 188 && /kinder|baby|mädchen|bub|kids|jungen/.test(s)) out.push(String(v));
      }
      return null;
    });
    scanAll(s, /(?<![a-z])w\s?(\d{2})(?:\s?\/?\s?l\s?(\d{2}))?(?![0-9])/g, (m) => { if (+m[1] >= 23 && +m[1] <= 44) out.push('W' + m[1] + (m[2] ? '/L' + m[2] : '')); return null; });
    return uniq(out);
  }
  function sizeKey(v) { const i = LETTER_SIZES.indexOf(v); if (i >= 0) return i; if (/^W/.test(v)) return 1000 + firstNum(v); return 100 + firstNum(v); }
  function sizeGroup(v) { if (LETTER_SIZES.includes(v)) return 'Buchstaben'; if (/^W/.test(v)) return 'Jeans (W/L)'; return +v >= 68 ? 'Kinder (cm)' : 'Zahl (DE)'; }
  const genderOf = (l) => {
    const ids = l.categoryIds || [];
    if (ids.includes(4000)) return 'Mädchen'; if (ids.includes(3930)) return 'Buben'; if (ids.includes(3929)) return 'Kinder';
    if (ids.includes(3276)) return 'Damen'; if (ids.includes(3393)) return 'Herren';
    return first(l, (s) => /mädchen|girls?(?![a-z])/.test(s) ? 'Mädchen' : /(?<![a-z])(?:bub|buben|jungen|boys?)(?![a-z])/.test(s) ? 'Buben' : /kinder|kids|baby/.test(s) ? 'Kinder'
      : /damen|frauen|women|ladies|(?<![a-z])wmns?(?![a-z])/.test(s) ? 'Damen' : /herren|männer|(?<![a-z])men(?![a-z])/.test(s) ? 'Herren' : /unisex/.test(s) ? 'Unisex' : null);
  };
  const isKids = (l) => { const g = genderOf(l); return g === 'Kinder' || g === 'Mädchen' || g === 'Buben'; };
  const MATERIALS = [['Leder', /(?<!kunst|öko|vegan\w* )leder|leather/], ['Wildleder', /wildleder|velours|suede/], ['Kunstleder', /kunstleder|lederimitat|vegan\w* leder|faux leather/], ['Wolle', /(?<![a-z])woll\w*|wool/],
    ['Kaschmir', /kaschmir|cashmere/], ['Merino', /merino/], ['Baumwolle', /baumwolle|cotton/], ['Leinen', /leinen|linen/], ['Seide', /seide|silk/], ['Daunen', /daune\w*|down(?![a-z])/], ['Denim', /denim|jeans/], ['Fleece', /fleece/],
    ['Polyester', /polyester/], ['Viskose', /viskose|viscose/], ['Fell/Pelz', /(?<![a-z])fell(?![a-z])|pelz|lammfell|kunstfell/]];
  const materialOf = (l) => { const a = T(l).a, o = []; for (const [k, re] of MATERIALS) if (re.test(a)) o.push(k); return o; };
  const fashionProfile = {
    id: 'fashion', label: 'Mode & Bekleidung',
    match: { categoryIds: [3275, 3276, 3393, 3929, 3930, 4000, 4081, 3474, 3480, 3493, 4479, 4487, 4526, 4567, 4675, 4686], categoryNames: [/mode|bekleidung|kleid|jacke|hose/i],
      keywords: [/jacke|mantel|kleid|hose|jeans|pullover|hoodie|shirt|bluse|dirndl|lederhose|blazer|anzug|rock(?![a-z])|tasche|handtasche/i] },
    facets: [
      F('fa_type', 'Kleidungsart', 'enum', (l) => classify(l, FASHION_TYPES.map((r) => [r[0], r[1]]), null), { primary: true }),
      F('fa_size', 'Größe', 'enum', (l) => multi(l, (s) => sizesOf(s, isKids(l))), { multi: true, primary: true, sort: 'natural', sortKey: sizeKey, group: sizeGroup }),
      F('fa_brand', 'Marke', 'enum', brandOf, { primary: true }),
      F('fa_gender', 'Für', 'enum', genderOf),
      colorFacet(),
      F('fa_material', 'Material', 'enum', materialOf, { multi: true }),
    ],
  };

  const SNEAKER_RES = [
    [/air\s?jordan\s?(\d{1,2})(?:\s?(retro|low|mid|high|og))?|(?<![a-z])jordan\s?(\d{1,2})(?![0-9])(?:\s?(retro|low|mid|high|og))?/g, (m) => { const v = m[2] || m[4]; return 'Air Jordan ' + (m[1] || m[3]) + (v && !/retro|og/.test(v) ? ' ' + cap1(v) : ''); }],
    [/air\s?force\s?1|(?<![a-z])af\s?1(?![0-9])/g, () => 'Air Force 1'],
    [/air\s?max\s?(\d{1,4}|plus|tn|dn|pulse|excee|sc|90|95|97|1)?/g, (m) => 'Air Max' + (m[1] ? ' ' + (/^\d/.test(m[1]) ? m[1] : m[1].toUpperCase().replace('PLUS', 'Plus').replace('PULSE', 'Pulse').replace('EXCEE', 'Excee')) : '')],
    [/(?<![a-z])dunk\s?(low|high|mid|sb)?/g, (m, s) => /nike|dunk low|dunk high|sb/.test(s) ? 'Nike Dunk' + (m[1] ? ' ' + cap1(m[1]).replace('Sb', 'SB') : '') : null],
    [/yeezy\s?(?:boost\s?)?(\d{3}|slide|foam)?(?:\s?v(\d))?/g, (m) => 'Yeezy' + (m[1] ? ' ' + cap1(m[1]) : '') + (m[2] ? ' V' + m[2] : '')],
    [/(?<![a-z])(samba|gazelle|superstar|stan smith|campus|spezial|forum|handball spezial|ultra ?boost|nmd|ozweego|sl ?72)(?![a-z])/g, (m, s) => /adidas|samba|gazelle|superstar|stan smith|ultra ?boost/.test(s) ? 'Adidas ' + cap1(m[1].replace(/\s/, ' ')).replace('Nmd', 'NMD').replace('Ultra boost', 'Ultraboost').replace('Ultraboost', 'Ultraboost') : null],
    [/new\s?balance\s?(\d{3,4}(?:v\d)?r?)|(?<![a-z0-9])nb\s?(\d{3,4}(?:v\d)?r?)(?![0-9])/g, (m) => 'New Balance ' + (m[1] || m[2]).toUpperCase().replace('V', 'v')],
    [/chuck\s?taylor|all\s?star|chucks(?![a-z])/g, (m, s) => /converse|chuck/.test(s) ? 'Converse Chuck Taylor' : null],
    [/(?<![a-z])(old skool|sk8-?hi|authentic|era|slip-?on)(?![a-z])/g, (m, s) => /vans/.test(s) ? 'Vans ' + cap1(m[1]).replace('Sk8-hi', 'Sk8-Hi') : null],
    [/(?<![a-z])(cortez|blazer|vomero|pegasus|p-6000|tn)(?![a-z])/g, (m, s) => /nike/.test(s) ? 'Nike ' + cap1(m[1]).replace('Tn', 'TN') : null],
    [/(?<![a-z])(gel-?(?:kayano|nimbus|lyte|1130|nyc)\s?\d*|mexico 66)/g, (m) => (/mexico/.test(m[1]) ? 'Onitsuka ' : 'Asics ') + cap1(m[1].replace('gel', 'Gel'))],
    [/(?<![a-z])(xt-?6|xt-?4|speedcross\s?\d?)/g, (m) => 'Salomon ' + m[1].toUpperCase().replace('SPEEDCROSS', 'Speedcross')],
    [/(?<![a-z])(cloud\w*|clifton\s?\d+|bondi\s?\d+|speedgoat\s?\d?)/g, (m, s) => /(?<![a-z])on(?![a-z])|cloud(?:monster|tec|x|flyer|surfer)/.test(s) && /^cloud/.test(m[1]) ? 'On ' + cap1(m[1]) : /hoka/.test(s) && !/^cloud/.test(m[1]) ? 'Hoka ' + cap1(m[1]) : null],
  ];
  const sneakerModels = (s) => { const o = []; for (const [re, fn] of SNEAKER_RES) o.push(...scanAll(s, re, fn)); return uniq(o).filter((v, i, a) => !a.some((w) => w !== v && w.startsWith(v + ' '))); };
  const FRAC = { '1/3': '⅓', '2/3': '⅔', '⅓': '⅓', '⅔': '⅔' };
  function shoeSizes(s, title) {
    const out = [];
    const push = (n, frac, kind) => {
      const v = num(n);
      if (kind === 'US' || kind === 'UK') { if (v >= 1 && v <= 16) out.push(kind + ' ' + de(v)); return; }
      if (v < 15 || v > 50) return;
      out.push(de(v) + (frac ? ' ' + FRAC[frac.replace(/\s/g, '')] : ''));
    };
    scanAll(s, /(us|uk)\s?(?:men'?s?\s?|w\s?)?(\d{1,2}(?:[.,]5)?)(?![0-9])/g, (m) => { push(m[2], null, m[1].toUpperCase()); return null; });
    scanAll(s, /(?:größe|grösse|groesse|gr\.?|size|eu|schuhgröße|gr:)\s?:?\s?(\d{2}(?:[.,]5)?)(\s?(?:[⅓⅔]|[12]\/3))?(?:\s?[\/-]\s?(\d{2}(?:[.,]5)?))?(?![0-9])/g, (m) => { push(m[1], m[2]); if (m[3]) push(m[3]); return null; });
    if (!out.length && title) {
      scanAll(s, /(?<![\d.,€$\/a-z-])(1[5-9]|[2-4]\d)([.,]5)?(\s?(?:[⅓⅔]|[12]\/3))?(?![0-9])(?!\s?(?:€|euro|eur|cm|mm|stk|stück|paar|%|x(?![a-z])|kg|jahre|monate|teile|l(?![a-z])))/g, (m, str) => {
        const pre = str.slice(Math.max(0, m.index - 12), m.index);
        if (/(?:air\s?max|jordan|nb|balance|boost|max|nr\.?|art\.?|model|gen|v|serie|ps|f)\s?$/.test(pre)) return null;
        push(m[1] + (m[2] || ''), m[3]);
        return null;
      });
    }
    return uniq(out);
  }
  const SHOE_TYPES = [
    ['Sneaker', /sneaker\w*|turnschuh\w*|air max|air force|jordan|dunk|yeezy|samba|gazelle|superstar|stan smith|chucks|old skool|new balance|(?<![a-z])nb\s?\d{3}/],
    ['Laufschuhe', /laufschuh\w*|running|joggingschuh|trailrunning|trail ?schuh/],
    ['Wander-/Bergschuhe', /wander\w*|bergschuh\w*|trekking\w*|hiking|outdoorschuh/],
    ['Fußballschuhe', /fußballschuh\w*|fussballschuh|stollen|nocken|hallenschuh/],
    ['Stiefel', /stiefel(?!ette)|boots|gummistiefel|winterstiefel|overknee|chelsea/],
    ['Stiefeletten', /stiefelette\w*|ankle ?boots/],
    ['Pumps/High Heels', /pumps|high ?heels|(?<![a-z])heels|stiletto|absatzschuh/],
    ['Sandalen', /sandal\w*|zehentrenner|flip ?flops|pantolette\w*|slides|badeschlappen|birkenstock/],
    ['Ballerinas', /ballerina\w*/],
    ['Halbschuhe', /halbschuh\w*|schnürschuh\w*|business ?schuh|anzugschuh|oxford|derby|loafer|mokassin|slipper|budapester/],
    ['Hausschuhe', /hausschuh\w*|patschen|pantoffel/],
    ['Kinderschuhe/Lauflern', /lauflern\w*|krabbelschuh/],
  ];
  const shoeProfile = {
    id: 'shoes', label: 'Schuhe & Sneaker',
    match: { categoryIds: [3345, 3346, 3347, 3348, 3349, 3350, 3351, 3352, 3353, 3354, 3355, 3444, 3445, 3446, 3447, 3448, 3449, 3450, 3451, 3452, 4521, 4595, 4551], categoryNames: [/schuh|sneaker|stiefel/i],
      keywords: [/schuh|sneaker|stiefel|boots|air\s?max|air\s?force|jordan\s?\d|yeezy|dunk\s?low|samba|new\s?balance\s?\d|birkenstock|sandalen/i] },
    facets: [
      F('shoe_type', 'Schuhart', 'enum', (l) => classify(l, SHOE_TYPES.map((r) => [r[0], r[1], r[1]]), null), { primary: true }),
      F('shoe_size', 'Schuhgröße', 'enum', (l) => multi(l, (s, ll, isTitle) => shoeSizes(s, isTitle)), { multi: true, primary: true, sort: 'natural',
        sortKey: (v) => (/^(US|UK)/.test(v) ? 100 : 0) + firstNum(v) + (/⅓/.test(v) ? 0.33 : /⅔/.test(v) ? 0.66 : 0), group: (v) => /^(US|UK)/.test(v) ? 'US/UK' : 'EU' }),
      F('shoe_brand', 'Marke', 'enum', brandOf, { primary: true }),
      F('shoe_model', 'Modell', 'enum', (l) => multi(l, sneakerModels), { multi: true, group: (v) => v.split(' ')[0] }),
      F('shoe_gender', 'Für', 'enum', genderOf),
      colorFacet(),
    ],
  };
  MORE_PROFILES.push(shoeProfile, fashionProfile);

  /* ------------------------------------------------------------------ *
   * PROFILES: LEGO, watches, strollers
   * ------------------------------------------------------------------ */
  const LEGO_THEMES = V(['Star Wars|star ?wars|ucs|millennium falcon|todesstern', 'Technic|technic|technik', 'City|city', 'Creator Expert|creator expert', 'Creator|creator|3 ?in ?1', 'Friends|friends', 'Ninjago|ninjago',
    'Harry Potter|harry potter|hogwarts', 'Marvel|marvel|avengers|spider-?man|iron ?man', 'DC|(?<![a-z])dc(?= )|batman|joker', 'Ideas|ideas', 'Icons|icons', 'Architecture|architecture', 'Duplo|duplo', 'Minecraft|minecraft',
    'Jurassic World|jurassic', 'Speed Champions|speed champions', 'Disney|disney|frozen|princess', 'Classic|classic|bausteine box', 'Chima|chima', 'Bionicle|bionicle', 'Elves|elves', 'Ritter/Castle|ritter|castle|burg',
    'Piraten|piraten|pirates', 'Space|(?<![a-z])space|weltraum|classic space', 'Western|western', 'Eisenbahn|eisenbahn|(?<![a-z])zug(?![a-z])|train', 'Hidden Side|hidden side', 'Dreamzzz|dreamzzz', 'Monkie Kid|monkie kid',
    'Art|lego art', 'Botanical|botanical|blumen|bonsai|orchidee', 'Herr der Ringe|herr der ringe|lord of the rings|hobbit', 'Super Mario|super mario|mario', 'Sonic|sonic', 'Animal Crossing|animal crossing', 'Fortnite|fortnite',
    'Indiana Jones|indiana jones', 'Avatar|avatar', 'Simpsons|simpsons', 'Ghostbusters|ghostbusters', 'Mindstorms|mindstorms', 'Fabuland|fabuland', 'Belville|belville', 'Scala|scala', 'Town|town', 'Overwatch|overwatch',
    'Wednesday|wednesday', 'Minifiguren-Serie|minifiguren serie|minifigures series|cmf', 'Gabby|gabby', 'Vidiyo|vidiyo', 'Batman|batman']);
  const legoSets = (s) => scanAll(s, /(?:(?:set|nr\.?|nummer|art\.?|lego)\s?:?\s?#?\s?)?(?<![\d.,€$#/-])(\d{4,6})(?:-\d)?(?![0-9]|[.,]\d|\s?(?:teile|stk|stück|pcs|pieces|€|euro|eur|g(?![a-z])|gramm|cm|mm|kg|x\s?\d|minifig|figuren))/g, (m, str) => {
    const n = +m[1];
    if (m[1].length === 4 && n >= 1950 && n <= 2035 && !/set|nr|nummer|lego/.test(m[0].slice(0, -4))) return null;
    if (/^0/.test(m[1])) return null;
    const pre = str.slice(Math.max(0, m.index - 6), m.index);
    if (/(?:plz|tel|\+43|0\d{3}\s?)$/.test(pre)) return null;
    return m[1];
  });
  const legoProfile = {
    id: 'lego', label: 'LEGO & Klemmbausteine',
    match: { categoryIds: [5191, 5192, 5193, 5194, 5195, 5196, 5197, 5198, 5199, 5200, 5183, 5012232, 5182], categoryNames: [/lego|klemmbaustein|duplo/i], keywords: [/lego|duplo|klemmbaustein|technic\s?\d{5}/i] },
    facets: [
      F('lego_type', 'Artikeltyp', 'enum', (l) => classify(l, [
        ['Fremdmarke/kompatibel', /kompatibel|compatible|mould ?king|cobi|lepin|bluebrixx|cada|xingbao|sluban|pantasy|(?<![a-z])moc(?![a-z])|nicht original|kein original/],
        ['Minifiguren', /minifig\w*|figur(?:en)?(?![a-z])|cmf|sammelfigur/],
        ['Konvolut/Kiloware', /konvolut|kiloware|(?<![a-z])kg(?![a-z])|kilo|sammlung|steine (?:lose|gemischt)|kiste|bausteine (?:gemischt|lose)|einzelteile|ersatzteile|lose steine|(?<![\d])\d+\s?(?:gramm|g)(?![a-z])/],
        ['Anleitung/Karton', /^(?:lego\s)?(?:[\w-]+\s)?(?:bau)?anleitung|^(?:lego\s)?(?:leer)?karton|nur (?:die )?(?:bau)?anleitung|nur (?:der |den )?(?:ovp|karton|verpackung)|leerkarton|ohne inhalt/],
        ['Zubehör', /beleuchtung|licht ?set|light ?kit|display|vitrine|acryl|aufbewahrung|bauplatte|grundplatte(?!.*set)|stickerbogen|sticker/],
        ['Duplo', /duplo/],
      ], 'Set'), { primary: true }),
      F('lego_set', 'Setnummer', 'enum', (l) => multi(l, legoSets), { multi: true, sort: 'natural', sortKey: (v) => +v }),
      F('lego_theme', 'Themenwelt', 'enum', (l) => first(l, LEGO_THEMES.first) || (() => {
        const ids = l.categoryIds || []; const m = { 5193: 'Bionicle', 5194: 'City', 5195: 'Creator', 5196: 'Friends', 5197: 'Ninjago', 5198: 'Star Wars', 5199: 'Technic', 5183: 'Duplo' };
        for (const id of ids) if (m[id]) return m[id]; return null; })(), { primary: true }),
      F('lego_sealed', 'Neu & versiegelt', 'bool', (l) => { const a = T(l).a; if (/ohne (?:ovp|karton|verpackung)|aufgebaut|bespielt|zusammengebaut|gebaut|zerlegt|geöffnet|offen(?![a-z])/.test(a)) return false;
        return /versiegelt|sealed|ungeöffnet|ungeoeffnet|originalverschweißt|eingeschweißt|neu (?:&|und|mit) ovp|neu ovp|misb|nisb|bnib|new in box/.test(a) ? true : null; }, { primary: true }),
      F('lego_complete', 'Vollständig', 'bool', (l) => { const a = T(l).a; if (/unvollständig|nicht (?:ganz )?(?:vollständig|komplett)|fehl(?:t|en|ende)|nicht geprüft|ungeprüft/.test(a)) return false;
        return /(?<!un)vollständig|100\s?%\s?(?:komplett|vollständig)|komplett(?![a-z])/.test(a) ? true : null; }),
      F('lego_manual', 'Anleitung dabei', 'bool', (l) => { const a = T(l).a; return /ohne (?:bau)?anleitung/.test(a) ? false : /(?:mit|inkl\.?|samt|\+|und)\s?(?:\w+\s)?(?:bau)?anleitung|anleitung (?:vorhanden|dabei|liegt bei)/.test(a) ? true : null; }),
      F('lego_pieces', 'Teile', 'range', (l) => first(l, (s) => scanFirst(s, /(?<![\d.,])(\d{1,2}[.,]\d{3}|\d{2,5})\s?(?:teile|pcs|pieces|bauteile|steine)(?![a-z])/g, (m) => { const v = num(m[1]); return v >= 10 && v <= 20000 ? v : null; })), { unit: 'Teile' }),
    ],
  };

  const WATCH_BRANDS = V(['Rolex|rolex', 'Omega|omega', 'Tudor|tudor', 'TAG Heuer|tag ?heuer|heuer', 'Breitling|breitling', 'IWC|iwc', 'Cartier|cartier', 'Patek Philippe|patek', 'Audemars Piguet|audemars|(?<![a-z])ap(?= royal)',
    'Hublot|hublot', 'Panerai|panerai', 'Longines|longines', 'Tissot|tissot', 'Grand Seiko|grand seiko', 'Seiko|seiko', 'Citizen|citizen', 'Casio|casio|g-?shock|edifice|baby-?g', 'Swatch|swatch', 'Fossil|fossil',
    'Michael Kors|michael kors', 'Jacques Lemans|jacques lemans', 'Junghans|junghans', 'Hamilton|hamilton', 'Oris|oris', 'Sinn|sinn(?= \\d)', 'Nomos|nomos', 'Mido|mido', 'Certina|certina', 'Rado|rado', 'Zenith|zenith',
    'Jaeger-LeCoultre|jaeger|lecoultre|jlc', 'Vacheron Constantin|vacheron', 'Glashütte Original|glash[üu]tte original', 'A. Lange & Söhne|lange (?:&|und) s[öo]e?hne', 'Bulova|bulova', 'Orient|orient', 'Festina|festina',
    'Lotus|lotus', 'Diesel|diesel', 'Armani|armani', 'Hugo Boss|hugo boss|(?<![a-z])boss(?![a-z])', 'Daniel Wellington|daniel wellington', 'Skagen|skagen', 'Garmin|garmin', 'Apple|apple watch', 'Breguet|breguet',
    'Baume & Mercier|baume', 'Raymond Weil|raymond weil', 'Maurice Lacroix|maurice lacroix', 'Frederique Constant|fr[eé]d[eé]rique constant', 'Victorinox|victorinox|swiss army', 'Luminox|luminox', 'Timex|timex', 'Guess|guess',
    'Tommy Hilfiger|tommy hilfiger', 'Calvin Klein|calvin klein', 'Ice-Watch|ice-?watch', 'Police|police', 's.Oliver|s\\.? ?oliver', 'Esprit|esprit', 'Lacoste|lacoste', 'Movado|movado', 'Christopher Ward|christopher ward',
    'Squale|squale', 'Steinhart|steinhart', 'Laco|laco', 'Stowa|stowa', 'Mühle Glashütte|m[üu]e?hle', 'Tutima|tutima', 'Union Glashütte|union glash', 'Ulysse Nardin|ulysse nardin', 'Chopard|chopard', 'Bell & Ross|bell ?(?:&|und) ?ross',
    'Montblanc|mont ?blanc', 'Gucci|gucci', 'Chanel|chanel', 'Bvlgari|bvlgari|bulgari', 'Corum|corum', 'Eterna|eterna', 'Zeppelin|zeppelin', 'Dugena|dugena', 'Ruhla|ruhla', 'Poljot|poljot', 'Vostok|vostok', 'Raketa|raketa',
    'Doxa|doxa', 'Edox|edox', 'Ball|ball(?= (?:watch|engineer))', 'Alpina|alpina', 'Invicta|invicta', 'Seiko 5|(?!)', 'Thomas Sabo|thomas sabo', 'Paul Hewitt|paul hewitt', 'Pierre Cardin|pierre cardin', 'Bering|bering', 'Withings|withings']);
  const watchProfile = {
    id: 'watch', label: 'Uhren',
    match: { categoryIds: [2650, 2651, 2652, 2655, 2656, 7271, 7272, 7273, 2657, 2658], categoryNames: [/uhr/i], keywords: [/armbanduhr|(?<![a-z])uhr(?:en)?(?![a-z])|rolex|omega|chronograph|automatikuhr|taucheruhr/i] },
    facets: [
      F('watch_type', 'Artikeltyp', 'enum', (l) => classify(l, [
        ['Armband/Ersatzteil', /(?<![a-z])(?:armband|uhrenarmband|band(?![a-z])|strap|glied\w*|schließe|faltschließe|ersatzteil\w*|uhrwerk(?! ?(?:automatik|quarz))|zifferblatt|lünette|krone|batterie)(?![a-z])/],
        ['Uhrenbox/Beweger', /uhrenbox|uhrenbeweger|watch ?winder|uhrenkasten|uhrenkoffer|aufbewahrung/],
        ['Taschenuhr', /taschenuhr/], ['Wand-/Standuhr', /wanduhr|standuhr|pendeluhr|kaminuhr|tischuhr|kuckucksuhr|wecker/],
        ['Smartwatch', /smartwatch|apple watch|galaxy watch|fitbit/],
      ], 'Armbanduhr'), { primary: true }),
      F('watch_brand', 'Marke', 'enum', (l) => WATCH_BRANDS.in(l), { primary: true }),
      F('watch_movement', 'Uhrwerk', 'enum', (l) => first(l, (s) => /automatik\w*|automatic|selbstaufzug|self-?winding|(?<![a-z])auto(?![a-z])|eta\s?2824|nh35/.test(s) ? 'Automatik' : /handaufzug|hand-?wound|manual wind/.test(s) ? 'Handaufzug'
        : /eco-?drive|solar/.test(s) ? 'Solar' : /kinetic/.test(s) ? 'Kinetic' : /funk(?:uhr|signal)?(?![a-z])|radio controlled|wave ceptor/.test(s) ? 'Funk' : /quarz|quartz|batterie/.test(s) ? 'Quarz' : /smartwatch|digital/.test(s) ? 'Digital/Smart' : null), { primary: true }),
      F('watch_size', 'Gehäuse-Ø', 'range', (l) => first(l, (s) => scanFirst(s, /(?<![\d.,])(\d{2}(?:[.,]\d)?)\s?mm(?![a-z])/g, (m, str) => { const pre = str.slice(Math.max(0, m.index - 14), m.index); if (/band|armband|steg|höhe|dicke|stärke/.test(pre)) return null; const v = num(m[1]); return v >= 18 && v <= 55 ? v : null; })), { unit: 'mm' }),
      F('watch_material', 'Material', 'enum', (l) => first(l, (s) => /bicolou?r|stahl\s?\/\s?gold|stahl-gold|rolesor|two[\s-]?tone/.test(s) ? 'Bicolor' : /(?<![a-z])(?:gelbgold|weißgold|rotgold|roségold|18\s?k|18\s?kt|750er|585er|massiv gold|gold)(?![a-z])/.test(s) ? 'Gold'
        : /titan/.test(s) ? 'Titan' : /keramik|ceramic/.test(s) ? 'Keramik' : /platin/.test(s) ? 'Platin' : /carbon/.test(s) ? 'Carbon' : /edelstahl|stainless|stahl|steel/.test(s) ? 'Edelstahl' : null)),
      F('watch_set', 'Box & Papiere', 'enum', (l) => { const a = T(l).a, o = []; if (/full ?set|fullset/.test(a)) return ['Full Set']; if (/(?<![a-z])(?:box|etui|originalbox|ovp)(?![a-z])/.test(a) && !/ohne (?:box|ovp)/.test(a)) o.push('Box'); if (/papiere|papers|zertifikat|garantiekarte|warranty card|kaufbeleg|rechnung/.test(a) && !/ohne papiere/.test(a)) o.push('Papiere'); return o; }, { multi: true }),
      F('watch_complications', 'Funktionen', 'enum', (l) => { const a = T(l).a, o = []; if (/chrono\w*/.test(a)) o.push('Chronograph'); if (/taucher\w*|diver|(?<![\d])[1-9]00\s?m(?![a-z])|wasserdicht bis \d{3}/.test(a)) o.push('Taucheruhr'); if (/(?<![a-z])gmt|zweite zeitzone/.test(a)) o.push('GMT'); if (/mondphase|moon ?phase/.test(a)) o.push('Mondphase'); if (/fliegeruhr|pilot/.test(a)) o.push('Fliegeruhr'); if (/skelett|skeleton/.test(a)) o.push('Skelett'); return o; }, { multi: true }),
      F('watch_gender', 'Für', 'enum', (l) => first(l, (s) => /damen\w*|lady|ladies|women/.test(s) ? 'Damen' : /herren\w*|(?<![a-z])men(?![a-z])|gents/.test(s) ? 'Herren' : /unisex/.test(s) ? 'Unisex' : /kinder/.test(s) ? 'Kinder' : null)),
    ],
  };

  const STROLLER_BRANDS = V(['Bugaboo|bugaboo', 'Cybex|cybex', 'Joolz|joolz', 'Stokke|stokke', 'ABC Design|abc[\\s-]?design', 'Hartan|hartan', 'Teutonia|teutonia', 'Maxi-Cosi|maxi[\\s-]?cosi', 'Britax Römer|britax|r[öo]e?mer',
    'Hauck|hauck', 'Moon|moon', 'Kinderkraft|kinderkraft', 'Thule|thule', 'Babyzen|babyzen|yoyo', 'Joie|joie', 'Chicco|chicco', 'Peg Perego|peg[\\s-]?perego', 'Emmaljunga|emmaljunga', 'Gesslein|gesslein', 'Knorr-Baby|knorr',
    'Mutsy|mutsy', 'Naturkind|naturkind', 'Silver Cross|silver cross', 'UPPAbaby|uppa ?baby', 'Inglesina|inglesina', 'Quinny|quinny', 'Recaro|recaro', 'Concord|concord', 'Bebecar|bebecar', 'iCandy|icandy', 'Easywalker|easywalker',
    'Mamas & Papas|mamas ?(?:&|and|und) ?papas', 'Lionelo|lionelo', 'TFK|tfk', 'Croozer|croozer', 'Nuna|nuna', 'Bumprider|bumprider', 'Valco|valco', 'Phil & Teds|phil ?& ?teds', 'Baby Jogger|baby ?jogger', 'GB|gb(?= (?:pockit|qbit))', 'Maclaren|maclaren', 'Doona|doona', 'Kiddy|kiddy', 'Osann|osann', 'Bergsteiger|bergsteiger']);
  const STROLLER_STOP = /(?:es|ung|lage|wagen|sack|schutz|teil|teile|tasche|set|schale|wanne|sitz|halter|board|zubehör)$|^.{10,}$|^[a-z]$|^(?:wenig|kaum|gut|top|sehr|super|neuwertig|gebraucht|schön|original|inkl|incl|samt|wie|für|plus|kinderwagen|buggy|kombi\w*|set|mit|inkl|neu|top|zubehör|babyschale|wanne|sportwagen|wagen|in|und|plus|komplett|gebraucht|farbe|schwarz|grau|blau|beige|grün|\d+in\d|2|3|4)$/;
  function strollerModel(l) {
    return ((s) => {
      const b = STROLLER_BRANDS.first(s); if (!b) return null;
      const m = new RegExp(esc(b.toLowerCase()).replace(/[\s-]+/g, '[\\s-]?') + '\\s+([a-z0-9äöüß+]+)(?:\\s([a-z0-9+]{1,3}))?').exec(s);
      if (!m || STROLLER_STOP.test(m[1])) return null;
      return b + ' ' + cap1(m[1]) + (m[2] && /^(?:\d|plus|\+|s|x|lite|pro|gt|ii|iii)$/.test(m[2]) ? ' ' + m[2].toUpperCase().replace('PLUS', 'Plus').replace('LITE', 'Lite').replace('PRO', 'Pro') : '');
    })(T(l).t);
  }
  const strollerProfile = {
    id: 'stroller', label: 'Kinderwagen & Buggys',
    match: { categoryIds: [4268, 4269, 4270, 4271, 4272, 4273, 4274, 4275, 4258, 4257], categoryNames: [/kinderw[äa]gen|buggy|kindertransport/i], keywords: [/kinderwagen|buggy|kombikinderwagen|babyschale|sportwagen\s?(?:kind|baby)/i] },
    facets: [
      F('kw_type', 'Artikeltyp', 'enum', (l) => {
        const x = T(l);
        if (accTerm(x.t, /(?<![a-z])(?:fußsack|fusssack|lammfell\w*|regenschutz|regenverdeck|sonnenschirm|sonnensegel|moskitonetz|insektenschutz|wickeltasche|getränkehalter|becherhalter|adapter|buggy ?board|mitfahrbrett|organizer|einkaufsnetz|winddecke|sitzauflage|ersatzteil\w*|räder|reifen|schlauch)(?![a-z])/)) return 'Zubehör';
        if (/zwilling|geschwister|twin|duo(?![a-z])/.test(x.t)) return 'Zwillings-/Geschwisterwagen';
        if (/babyschale|autositz|kindersitz|isofix|i-?size/.test(x.t) && !/kinderwagen|kombi|buggy/.test(x.t)) return 'Babyschale/Autositz';
        if (/jogger|jogging|lauf/.test(x.t)) return 'Jogger';
        if (/kombi\w*|[234][\s-]?in[\s-]?1|babywanne|tragewanne|wanne/.test(x.a)) return 'Kombikinderwagen';
        if (/buggy|reisebuggy|travel|kompakt/.test(x.t)) return 'Buggy';
        if (/sportwagen|sport(?:sitz|wagen)/.test(x.t)) return 'Sportwagen';
        return 'Kinderwagen';
      }, { primary: true }),
      F('kw_brand', 'Marke', 'enum', (l) => STROLLER_BRANDS.in(l), { primary: true }),
      F('kw_model', 'Modell', 'enum', strollerModel, { group: (v) => v.split(' ')[0] }),
      F('kw_parts', 'Lieferumfang', 'enum', (l) => { const a = T(l).a, o = []; if (/babywanne|tragewanne|(?<![a-z])wanne/.test(a)) o.push('Babywanne'); if (/sportsitz|sportaufsatz|sitzeinheit/.test(a)) o.push('Sportsitz');
        if (/babyschale|maxi-?cosi|autositz/.test(a)) o.push('Babyschale'); if (/adapter/.test(a)) o.push('Adapter'); if (/fußsack|fusssack/.test(a)) o.push('Fußsack'); if (/regenschutz|regenverdeck/.test(a)) o.push('Regenschutz'); if (/wickeltasche/.test(a)) o.push('Wickeltasche'); return o; }, { multi: true }),
      colorFacet(),
    ],
  };
  MORE_PROFILES.push(legoProfile, watchProfile, strollerProfile);

  /* ------------------------------------------------------------------ *
   * PROFILES: musical instruments, furniture
   * ------------------------------------------------------------------ */
  const INST_TYPES = [
    ['Effektpedal', /effekt\w*|overdrive|distortion|fuzz|delay|reverb|looper|multieffekt|(?<![a-z])wah|(?:gitarren|bass|effekt)[\s-]?pedal|pedalboard|tretmine/],
    ['Verstärker/Amp', /verstärker|(?<![a-z])amp(?![a-z])|combo|topteil|röhrenamp|head(?![a-z])|box\s?\d?x\d{1,2}|cabinet|(?<![a-z])cab(?![a-z])/],
    ['E-Bass', /e-?bass|bassgitarre|(?<![a-z])bass(?![a-z])(?!.*(?:drum|trommel))|precision bass|jazz bass/],
    ['E-Gitarre', /e-?gitarre|elektrische gitarre|electric guitar|stratocaster|telecaster|les paul|(?<![a-z])sg(?![a-z])|(?<![a-z])strat(?![a-z])|(?<![a-z])tele(?![a-z])|superstrat|hollowbody|semi-?akustik/],
    ['Konzertgitarre', /konzertgitarre|klassi\w* gitarre|nylon|flamenco|kindergitarre|(?<![\d])[1-4]\/[1-4]\s?gitarre/],
    ['Akustikgitarre', /akustik\w*|western\w*|acoustic|dreadnought|jumbo|gitarre|guitar/],
    ['Ukulele', /ukulele/], ['Geige/Violine', /geige|violine|violin(?![a-z])|bratsche|viola/], ['Cello/Kontrabass', /cello|kontrabass|contrabass/],
    ['Zither/Hackbrett', /zither|hackbrett/], ['Harfe', /harfe/],
    ['Steirische Harmonika', /steirische|harmonika|ziach|diatonisch/], ['Akkordeon', /akkordeon|accordion|schifferklavier/],
    ['Flügel', /flügel(?!horn)/], ['Klavier', /klavier|piano(?!.*digital)|pianino/], ['Digitalpiano/E-Piano', /e-?piano|digitalpiano|digital ?piano|stage ?piano|clavinova|clp-?\d/],
    ['Keyboard/Synthesizer', /keyboard|synthesizer|synth(?![a-z])|workstation|(?<![a-z])midi(?![a-z])|controller|groovebox|drum ?machine/], ['Orgel', /orgel|organ(?![a-z])/],
    ['E-Drums', /e-?drum|e-?schlagzeug|elektronisches schlagzeug|v-?drums/], ['Schlagzeug', /schlagzeug|drum ?set|drumset|drums|snare|becken|cymbal|hi-?hat|tom(?![a-z])|bassdrum/],
    ['Cajon/Percussion', /cajon|percussion|bongo|conga|djembe|glockenspiel|xylophon|marimba|vibraphon|handpan/],
    ['Trompete/Flügelhorn', /trompete|flügelhorn|kornett|cornet/], ['Posaune', /posaune|trombone/], ['Saxophon', /saxophon|saxofon|(?<![a-z])sax(?![a-z])/], ['Klarinette', /klarinette|clarinet/],
    ['Querflöte', /querflöte|flute(?![a-z])/], ['Blockflöte', /blockflöte|flöte/], ['Tenorhorn/Tuba/Horn', /tenorhorn|bariton|euphonium|tuba|waldhorn|(?<![a-z])horn(?![a-z])|helikon/],
    ['Mikrofon/Studio', /mikrofon|microphone|audio ?interface|mischpult|mixer|studio|monitor ?boxen|kopfhörer|recording/], ['DJ-Equipment', /(?<![a-z])dj(?![a-z])|plattenspieler|turntable|cdj|xdj|ddj/],
    ['Noten/Bücher', /noten(?!ständer)|songbook|lehrbuch|gitarrenschule|klavierschule/], ['Koffer/Gigbag', /koffer|gigbag|case|tasche/], ['Ständer', /ständer|stativ|stand(?![a-z])/],
    ['Zubehör', /saiten|kabel|stimmgerät|tuner|kapodaster|plektr\w*|gurt|bogen|kolophonium|mundstück|blatt|blätter|sticks|fell(?![a-z])/],
  ];
  const INST_BRANDS = V(['Fender|fender', 'Squier|squier', 'Gibson|gibson', 'Epiphone|epiphone', 'Ibanez|ibanez', 'Yamaha|yamaha', 'PRS|prs|paul reed smith', 'ESP|esp|ltd(?= [a-z]{1,2}-?\\d)', 'Jackson|jackson', 'Schecter|schecter',
    'Gretsch|gretsch', 'Martin|martin(?= (?:d-|00|000|gitarre|guitar))|c\\.? ?f\\.? martin', 'Taylor|taylor', 'Cort|cort', 'Harley Benton|harley benton', 'Washburn|washburn', 'Takamine|takamine', 'Ovation|ovation', 'Höfner|h[öo]e?fner',
    'Warwick|warwick', 'Music Man|music ?man|sterling', 'Rickenbacker|rickenbacker', 'G&L|g ?& ?l', 'Marshall|marshall', 'Boss|boss', 'Vox|vox', 'Orange|orange(?= (?:amp|crush|rocker|tiny|micro|tt|or\\d))', 'Peavey|peavey',
    'Line 6|line ?6', 'Kemper|kemper', 'Mesa Boogie|mesa', 'Engl|engl', 'Blackstar|blackstar', 'Laney|laney', 'Hughes & Kettner|hughes', 'Roland|roland', 'Korg|korg', 'Kawai|kawai', 'Steinway|steinway', 'Bechstein|bechstein',
    'Blüthner|bl[üu]e?thner', 'Bösendorfer|b[öo]e?sendorfer', 'Petrof|petrof', 'Schimmel|schimmel', 'Seiler|seiler', 'Grotrian|grotrian', 'Feurich|feurich', 'Thomann|thomann', 'Casio|casio', 'Nord|nord(?= (?:stage|piano|electro|lead))|clavia',
    'Moog|moog', 'Arturia|arturia', 'Novation|novation', 'Akai|akai', 'Native Instruments|native instruments|(?<![a-z])ni(?= (?:komplete|maschine|traktor))', 'Pioneer DJ|pioneer', 'Behringer|behringer', 'Elektron|elektron', 'Teenage Engineering|teenage engineering|op-1',
    'Pearl|pearl', 'Tama|tama', 'Sonor|sonor', 'Ludwig|ludwig', 'DW|dw(?= (?:drums|collector|design))', 'Mapex|mapex', 'Zildjian|zildjian', 'Sabian|sabian', 'Meinl|meinl', 'Paiste|paiste', 'Millenium|millenium',
    'Hohner|hohner', 'Selmer|selmer', 'Buffet Crampon|buffet', 'Jupiter|jupiter', 'Bach|bach(?= (?:stradivarius|trompete|\\d))|vincent bach', 'Schagerl|schagerl', 'Miraphone|miraphone', 'B&S|b ?& ?s', 'Kühnl & Hoyer|k[üu]hnl',
    'Strasser|strasser', 'Novak|novak', 'Kärntnerland|k[äa]e?rntnerland', 'Zupan|zupan', 'Weltmeister|weltmeister', 'Höfner|hoefner', 'Stentor|stentor', 'Gewa|gewa', 'Shure|shure', 'Rode|r[øo]de', 'Neumann|neumann', 'Sennheiser|sennheiser', 'Focusrite|focusrite', 'Universal Audio|universal audio']);
  const instProfile = {
    id: 'instrument', label: 'Musikinstrumente',
    match: { categoryIds: [6540, 6541, 6549, 6550, 6551, 6552, 6553, 6554, 6555, 6556, 6557, 6566, 6573, 6579, 6580, 6581, 5177], categoryNames: [/instrument|gitarre|klavier|schlag|blasinstr|tasteninstr|saiteninstr/i],
      keywords: [/gitarre|guitar|e-?bass|klavier|piano|keyboard|synthesizer|schlagzeug|geige|violine|trompete|saxophon|akkordeon|harmonika|verstärker|effektpedal|ukulele|cajon|querflöte/i] },
    facets: [
      F('inst_type', 'Instrument', 'enum', (l) => classify(l, INST_TYPES.map((r) => [r[0], r[1]]), null), { primary: true, group: (v) => {
        const i = INST_TYPES.findIndex((r) => r[0] === v); return i < 3 ? 'Gitarren-Equipment' : i < 11 ? 'Saiteninstrumente' : i < 18 ? 'Tasteninstrumente' : i < 21 ? 'Schlaginstrumente' : i < 27 ? 'Blasinstrumente' : 'Sonstiges'; } }),
      F('inst_brand', 'Marke', 'enum', (l) => INST_BRANDS.in(l), { primary: true }),
      F('inst_size', 'Größe', 'enum', (l) => first(l, (s) => scanFirst(s, /(?<![\d\/])([1-7])\s?\/\s?([248])(?![\d\/])/g, (m) => { const v = +m[1] / +m[2]; return v > 0 && v <= 1 && /geige|violin|cello|gitarre|guitar|bass|bratsche/.test(s) ? m[1] + '/' + m[2] : null; })), { sort: 'natural', sortKey: (v) => { const p = v.split('/'); return +p[0] / +p[1]; } }),
      F('inst_strings', 'Saiten', 'enum', (l) => first(l, (s) => scanFirst(s, /(?<![\d])(4|5|6|7|8|12)[\s-]?(?:saiter|saitig|saiten|string)/g, (m) => m[1] + '-saitig')), { sort: 'natural', sortKey: firstNum }),
      F('inst_lefthand', 'Linkshänder', 'bool', (l) => /linkshänder|lefty|left[\s-]?hand(?:ed)?|(?<![a-z])lh(?![a-z])/.test(T(l).a) ? true : null),
      F('inst_keys', 'Tasten', 'enum', (l) => first(l, (s) => scanFirst(s, /(?<![\d])(25|32|37|49|61|73|76|88)\s?(?:tasten|keys|key)(?![a-z])/g, (m) => m[1] + ' Tasten')), { sort: 'natural', sortKey: firstNum }),
    ],
  };

  const FURN_TYPES = [
    ['Wohnlandschaft/Ecksofa', /wohnlandschaft|ecksofa|eckcouch|ecksitz\w*|u-?form|l-?form|eckgarnitur/], ['Sofa/Couch', /sofa|couch|schlafsofa|schlafcouch|bettsofa|zweisitzer|dreisitzer|2-?sitzer|3-?sitzer|chaiselongue/],
    ['Sessel', /sessel|fauteuil|ohrensessel|relaxsessel|schaukelstuhl|lounge ?chair|sitzsack/], ['Bürostuhl', /bürostuhl|schreibtischstuhl|chefsessel|gaming ?stuhl|gaming ?chair|drehstuhl/],
    ['Stühle', /stuhl|stühle|barhocker|hocker|bank(?![a-z])|eckbank|sitzbank/], ['Esstisch', /esstisch|esszimmertisch|küchentisch|ausziehtisch|essgruppe/], ['Couchtisch', /couchtisch|beistelltisch|wohnzimmertisch|sofatisch|nachttisch/],
    ['Schreibtisch', /schreibtisch|computertisch|desk(?![a-z])/], ['Tisch', /tisch|tafel(?![a-z])/], ['Bett', /bett(?!wäsche|decke|zeug|en?bezug|laken)|boxspring|hochbett|stockbett|futon|bettgestell/],
    ['Matratze', /matratze|lattenrost|topper/], ['Kleiderschrank', /kleiderschrank|schwebetürenschrank|drehtürenschrank|garderobenschrank/], ['Kommode/Sideboard', /kommode|sideboard|anrichte|highboard|lowboard|tv-?möbel|tv-?board|fernsehmöbel|tv-?schrank/],
    ['Regal', /regal|bücherregal|wandregal|kallax|billy|usm/], ['Vitrine', /vitrine|glasvitrine/], ['Schrank', /schrank|kasten|spind|wohnwand|schränke/], ['Garderobe', /garderobe|schuhschrank|schuhregal|flurmöbel/],
    ['Küche', /küche(?!ngerät|nutensil)|küchenzeile|einbauküche|küchenblock/], ['Lampe', /lampe|leuchte|luster|kronleuchter/], ['Teppich', /teppich|läufer/],
  ];
  const FURN_FIRST = ['Wohnlandschaft/Ecksofa', 'Sofa/Couch', 'Esstisch', 'Couchtisch', 'Schreibtisch'];
  const FURN_RULES = FURN_TYPES.filter((r) => FURN_FIRST.includes(r[0])).sort((a, b) => FURN_FIRST.indexOf(a[0]) - FURN_FIRST.indexOf(b[0]))
    .concat(FURN_TYPES.filter((r) => !FURN_FIRST.includes(r[0]))).map((r) => [r[0], r[1]]);
  const FURN_MATERIALS = [['Massivholz', /massiv\w*|vollholz|massivholz/], ['Eiche', /eiche/], ['Buche', /buche/], ['Nussbaum', /nuss\w*|walnuss/], ['Kiefer', /kiefer/], ['Zirbe', /zirbe|zirben/], ['Fichte', /fichte/],
    ['Holz', /holz/], ['Metall', /metall|stahl|eisen|chrom|alu\w*/], ['Glas', /glas(?!ur)/], ['Leder', /(?<!kunst|öko)leder|leather/], ['Kunstleder', /kunstleder|lederoptik|lederimitat/], ['Stoff', /stoff|textil|bouclé|boucle|cord|webstoff|polster/],
    ['Samt/Velours', /samt|velours|velvet|mikrofaser/], ['Rattan', /rattan|geflecht|korb/], ['Marmor/Stein', /marmor|stein|keramik|granit/], ['Kunststoff', /kunststoff|plastik|acryl/], ['Spanplatte/MDF', /spanplatte|mdf|melamin|furnier/]];
  const FURN_BRANDS = V(['IKEA|ikea|kallax|billy|malm|hemnes|pax|ektorp|kivik|söderhamn|friheten|poäng', 'Ligne Roset|ligne roset|togo', 'Rolf Benz|rolf benz', 'Vitra|vitra|eames', 'USM Haller|usm', 'Hülsta|h[üu]e?lsta', 'Team 7|team ?7',
    'Bolia|bolia', 'BoConcept|bo ?concept', 'Musterring|musterring', 'Interlübke|interl[üu]e?bke', 'Thonet|thonet', 'Kare|kare(?= design)', 'XXXLutz|xxx ?lutz|lutz', 'Leiner|leiner', 'Kika|kika', 'Möbelix|m[öo]e?belix', 'Mömax|m[öo]e?max',
    'Wittmann|wittmann', 'Joka|joka', 'Sedda|sedda', 'Hukla|hukla', 'Koinor|koinor', 'W. Schillig|schillig', 'COR|(?<![a-z])cor(?= (?:sofa|conseta|jalis))', 'Walter Knoll|walter knoll', 'Freistil|freistil', 'Stressless|stressless|ekornes', 'Himolla|himolla',
    'Herman Miller|herman miller|aeron', 'Steelcase|steelcase', 'Hay|hay(?= (?:about|mags|sofa))', 'Muuto|muuto', 'Fritz Hansen|fritz hansen', 'Knoll|knoll', 'Cassina|cassina', 'B&B Italia|b ?& ?b italia', 'Poltrona Frau|poltrona', 'Voglauer|voglauer',
    'Sitwell|sitwell', 'Gebrüder Thonet|gebr[üu]der thonet', 'Wiesner-Hager|wiesner', 'Schösswender|sch[öo]sswender', 'Dan-Küchen|dan[\\s-]?k[üu]chen', 'Ewe|ewe(?= k[üu]che)', 'Nolte|nolte', 'Nobilia|nobilia', 'Häcker|h[äa]e?cker', 'Poggenpohl|poggenpohl', 'Sanktjohanser|sanktjohanser', 'Tempur|tempur', 'Emma|emma(?= matratze)']);
  function dims(s) {
    const m = /(?:(?:ma(?:ß|ss)e?|größe|abmessung\w*|dimension\w*)\s?:?\s?(?:ca\.?\s?)?)?(?<![\d.,])(\d{2,3}(?:[.,]\d)?)\s?(?:cm)?\s?[x*]\s?(\d{2,3}(?:[.,]\d)?)(?:\s?(?:cm)?\s?[x*]\s?(\d{2,3}(?:[.,]\d)?))?\s?(?:cm)?/.exec(s);
    const out = {};
    if (m) { out.w = num(m[1]); out.d = num(m[2]); if (m[3]) out.h = num(m[3]); }
    const lab = (re) => { const x = re.exec(s); return x ? num(x[1]) : null; };
    const b = lab(/(?<![a-z])(?:b|breite|länge|l)\s?:?\s?(?:ca\.?\s?)?(\d{2,3}(?:[.,]\d)?)\s?cm/); if (b) out.w = b;
    const t = lab(/(?<![a-z])(?:t|tiefe)\s?:?\s?(?:ca\.?\s?)?(\d{2,3}(?:[.,]\d)?)\s?cm/); if (t) out.d = t;
    const h = lab(/(?<![a-z])(?:h|höhe)\s?:?\s?(?:ca\.?\s?)?(\d{2,3}(?:[.,]\d)?)\s?cm/); if (h) out.h = h;
    if (out.w == null) { const d = lab(/(?<![\d.,])(?:ø|durchmesser\s?:?\s?)\s?(\d{2,3})\s?cm/); if (d) out.w = d; }
    return out;
  }
  const dimF = (k) => (l) => { const x = T(l); let v = dims(x.t)[k]; if (v == null) v = dims(x.b)[k]; return v != null && v >= 10 && v <= 600 ? v : null; };
  const furnitureProfile = {
    id: 'furniture', label: 'Möbel',
    match: { categoryIds: [5738, 5739, 5740, 5741, 5742, 5743, 5744, 5745, 5746, 5747, 5751, 5752, 5753, 5754, 5755, 5756, 5757, 5758, 5714, 5715, 5716, 5717, 5718, 5719, 5720, 5721, 5722, 5723, 5724,
      5725, 5726, 5732, 5733, 5734, 5735, 5736, 5737, 5418, 5428, 5430, 5431, 5432, 5686, 5470, 7003, 4168, 4170, 4187, 4189, 4192, 4193, 4194, 5595],
    categoryNames: [/sofa|sessel|tisch|regal|kästen|schrank|schlafzimmer|möbel|garderobe|betten/i], keywords: [/sofa|couch|wohnlandschaft|esstisch|couchtisch|schreibtisch|kommode|kleiderschrank|sideboard|regal|bett(?![a-z])|boxspring|matratze|sessel|möbel/i] },
    facets: [
      F('fur_type', 'Möbelart', 'enum', (l) => classify(l, FURN_RULES, null), { primary: true }),
      F('fur_width', 'Breite/Länge', 'range', dimF('w'), { unit: 'cm', primary: true }),
      F('fur_depth', 'Tiefe', 'range', dimF('d'), { unit: 'cm' }),
      F('fur_height', 'Höhe', 'range', dimF('h'), { unit: 'cm' }),
      F('fur_bed', 'Liegefläche', 'enum', (l) => first(l, (s) => /bett|matratze|lattenrost|boxspring|liegefläche|schlaf/.test(s) ? scanFirst(s, /(?<![\d.,])(70|80|90|100|120|140|160|180|200)\s?(?:cm)?\s?[x*]\s?(190|200|210|220)(?![0-9])/g, (m) => m[1] + '×' + m[2]) : null), { sort: 'natural', sortKey: firstNum }),
      F('fur_material', 'Material', 'enum', (l) => { const x = T(l); const pick = (s) => { const o = []; for (const [k, re] of FURN_MATERIALS) if (re.test(s)) o.push(k); return o; }; const o = pick(x.t); return o.length ? o : pick(x.b); }, { multi: true, primary: true }),
      F('fur_features', 'Ausstattung', 'enum', (l) => { const a = T(l).a, o = []; if (/schlaffunktion|bettfunktion|schlafsofa|schlafcouch|ausziehbar zum bett|bettsofa/.test(a)) o.push('Schlaffunktion'); if (/relaxfunktion|relax|motorisch|elektrisch verstellbar|fernbedienung/.test(a)) o.push('Relax-/Motorfunktion');
        if (/bettkasten|stauraum|staufach/.test(a)) o.push('Stauraum/Bettkasten'); if (/ausziehbar|ausziehtisch|erweiterbar/.test(a)) o.push('Ausziehbar'); if (/höhenverstellbar|elektrisch höhenverstell/.test(a)) o.push('Höhenverstellbar');
        if (/selbstabbau|selbst ab(?:zu)?bauen|abbau durch (?:den )?käufer|muss abgebaut|selbst abgebaut/.test(a)) o.push('Selbstabbau'); if (/zerlegt|bereits abgebaut|schon abgebaut/.test(a)) o.push('Bereits zerlegt'); return o; }, { multi: true }),
      F('fur_brand', 'Marke', 'enum', (l) => FURN_BRANDS.in(l)),
      colorFacet(),
    ],
  };
  MORE_PROFILES.push(instProfile, furnitureProfile);

  /* @@MORE_PROFILES@@ */

  /* ------------------------------------------------------------------ *
   * Registry + API
   * ------------------------------------------------------------------ */
  const genericProfile = { id: 'generic', label: 'Alle Kategorien', match: {}, facets: [] };
  // Order matters: specific profiles first (first declaration wins on shared ids/keywords).
  const PROFILE_LIST = [gpuProfile, cpuProfile, ramProfile, storageProfile, mbProfile, psuProfile, monitorProfile]
    .concat(typeof MORE_PROFILES !== 'undefined' ? MORE_PROFILES : [])
    .concat([pccompProfile, genericProfile]);

  const byCatId = new Map();
  for (const p of PROFILE_LIST) for (const id of (p.match.categoryIds || [])) if (!byCatId.has(+id)) byCatId.set(+id, p);

  function profileForIds(ids) {
    for (let i = ids.length - 1; i >= 0; i--) { const p = byCatId.get(+ids[i]); if (p) return { p, i }; }
    return null;
  }
  function byKeyword(kw) {
    if (!kw) return null;
    // earliest match in the keyword wins; ties -> longest match, then declaration order
    let best = null, bi = 1e9, bl = -1;
    for (const p of PROFILE_LIST) {
      for (const r of (p.match.keywords || [])) {
        r.lastIndex = 0;
        const m = r.exec(kw);
        if (m && (m.index < bi || (m.index === bi && m[0].length > bl))) { best = p; bi = m.index; bl = m[0].length; }
      }
    }
    return best;
  }

  function detectProfile(ctx, sampleListings) {
    try {
      ctx = ctx || {};
      const kw = String(ctx.keyword || '').toLowerCase().trim();
      const ids = Array.isArray(ctx.categoryIds) ? ctx.categoryIds : [];
      const hit = profileForIds(ids);
      if (hit) {
        if (hit.p.broad) { const k = byKeyword(kw); if (k && k !== hit.p) return k; }
        return hit.p;
      }
      const names = Array.isArray(ctx.categoryNames) ? ctx.categoryNames : [];
      for (let i = names.length - 1; i >= 0; i--) {
        const n = String(names[i] || '');
        for (const p of PROFILE_LIST) if (p.match.categoryNames && p.match.categoryNames.some((r) => r.test(n))) {
          if (p.broad) { const k = byKeyword(kw); if (k && k !== p) return k; }
          return p;
        }
      }
      const k = byKeyword(kw);
      if (k) return k;
      if (Array.isArray(sampleListings) && sampleListings.length) {
        const votes = new Map();
        let n = 0;
        for (const l of sampleListings.slice(0, 400)) {
          if (!l || !Array.isArray(l.categoryIds)) continue;
          n++;
          const h = profileForIds(l.categoryIds);
          if (h) votes.set(h.p, (votes.get(h.p) || 0) + 1);
        }
        let best = null, bc = 0;
        for (const [p, c] of votes) if (c > bc) { best = p; bc = c; }
        if (best && n && bc / n >= 0.4) return best;
      }
    } catch (e) { /* never throw */ }
    return genericProfile;
  }

  function facetsFor(profile) {
    profile = profile || genericProfile;
    if (!profile._all) {
      try { Object.defineProperty(profile, '_all', { value: (profile.facets || []).concat(COMMON), enumerable: false, configurable: true }); }
      catch (e) { return (profile.facets || []).concat(COMMON); }
    }
    return profile._all;
  }

  function extract(profile, listing) {
    const out = {};
    if (!listing) return out;
    for (const f of facetsFor(profile)) {
      let v = null;
      try { v = f.extract(listing); } catch (e) { v = null; }
      out[f.id] = v === undefined ? null : v;
    }
    return out;
  }

  WHP.facets = {
    profiles: PROFILE_LIST,
    detectProfile,
    facetsFor,
    extract,
    // internals exposed for tests / other modules
    _internal: { parseGPUs, parseCPUs, norm, T, fmtCap, capKey, COMMON },
  };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module !== 'undefined') module.exports = WHP.facets;
