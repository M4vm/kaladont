// Word handling for Kaladont.
//
// Serbian treats lj, nj and dž as single letters (Cyrillic љ, њ, џ), so "the last
// two letters" of "konj" are "o" + "nj". Players often type without diacritics
// (kuca instead of kuća) or in Cyrillic, so every comparison is done on a
// "folded" form: Cyrillic -> Latin, č/ć -> c, š -> s, ž -> z, đ -> dj.

const fs = require('fs');
const path = require('path');

const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'đ', е: 'e', ж: 'ž', з: 'z', и: 'i',
  ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', ћ: 'ć', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'č', џ: 'dž', ш: 'š',
};
const FOLD = { č: 'c', ć: 'c', š: 's', ž: 'z', đ: 'dj' };
const DIGRAPHS = ['lj', 'nj', 'dž', 'dj', 'dz'];
const VALID = /^[a-zčćšžđ]+$/;

function clean(raw) {
  const lower = String(raw || '').trim().toLowerCase();
  let out = '';
  for (const ch of lower) out += CYR[ch] ?? ch;
  return out;
}

// Split a cleaned Latin word into Serbian letters (digraphs count as one).
function letters(word) {
  const out = [];
  for (let i = 0; i < word.length; ) {
    const two = word.slice(i, i + 2);
    if (DIGRAPHS.includes(two)) { out.push(two); i += 2; }
    else { out.push(word[i]); i += 1; }
  }
  return out;
}

const foldLetter = (l) => [...l].map((c) => FOLD[c] ?? c).join('');
const fold = (word) => letters(word).map(foldLetter).join('');

// Folded two-letter key a word ends with / starts with.
const tailKey = (word) => letters(word).slice(-2).map(foldLetter).join('|');
const headKey = (word) => letters(word).slice(0, 2).map(foldLetter).join('|');
// The last two letters exactly as written, for display ("ka", "nj" + "e", ...).
const tailText = (word) => letters(word).slice(-2).join('');

// ---- Dictionary ----------------------------------------------------------
// folded key -> proper spelling(s), e.g. "kuca" -> "kuća", "kasa" -> ["kasa", "kaša"]
let dictionary = null;
function addSpelling(map, word) {
  const key = fold(word);
  const prev = map.get(key);
  if (prev === undefined) map.set(key, word);
  else if (Array.isArray(prev)) { if (!prev.includes(word)) prev.push(word); }
  else if (prev !== word) map.set(key, [prev, word]);
}
const spellingsOf = (map, key) => {
  const v = map?.get(key);
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
};
function loadDictionary() {
  try {
    const file = path.join(__dirname, '..', 'node_modules', 'dictionary-sr-latn', 'index.dic');
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    dictionary = new Map();
    for (const line of lines) {
      const w = line.split('/')[0].trim();
      // Skip proper nouns (capitalised) and anything that isn't a plain word.
      if (!w || w !== w.toLowerCase() || !VALID.test(w)) continue;
      addSpelling(dictionary, w);
    }
    addSpelling(dictionary, 'kaladont');
    console.log(`Dictionary loaded: ${dictionary.size.toLocaleString()} words`);
  } catch (err) {
    console.warn('Could not load Serbian dictionary, dictionary mode disabled:', err.message);
    dictionary = null;
  }
  loadFrequencies();
  loadSlang();
}

// Common slang (data/slang.txt), accepted when the lobby's slang setting is on.
let slang = new Map();
function loadSlang() {
  try {
    const file = path.join(__dirname, '..', 'data', 'slang.txt');
    const map = new Map();
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const w = clean(line);
      if (!w || w.startsWith('#') || !VALID.test(w)) continue;
      addSpelling(map, w);
    }
    slang = map;
    console.log(`Slang words loaded: ${slang.size.toLocaleString()}`);
  } catch (err) {
    console.warn('No slang list found:', err.message);
  }
}

// How often each spelling is used (data/sr_50k.txt, from OpenSubtitles via
// github.com/hermitdave/FrequencyWords, CC BY-SA 4.0). Decides between two real
// spellings, e.g. kuca vs kuća or pas vs paš.
const frequency = new Map();
function loadFrequencies() {
  try {
    const file = path.join(__dirname, '..', 'data', 'sr_50k.txt');
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const [raw, count] = line.split(' ');
      const w = clean(raw);
      if (!w || !VALID.test(w)) continue;
      frequency.set(w, (frequency.get(w) || 0) + Number(count || 0));
    }
    console.log(`Word frequencies loaded: ${frequency.size.toLocaleString()} words`);
  } catch (err) {
    console.warn('No word frequency list, spelling fixes will be less accurate:', err.message);
  }
}
const hasDictionary = () => dictionary !== null;

// Normalise a host-supplied custom word list into folded keys.
function parseCustomWords(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(/[\s,;]+/);
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const w = clean(raw);
    if (!w || !VALID.test(w) || w.length > 40) continue;
    const key = fold(w);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(w);
    if (out.length >= 2000) break;
  }
  return out;
}

// Could `typed` be a lazy spelling of `proper`? Plain letters may stand in for
// their diacritic versions (z for ž, s for š, c for č/ć, dj for đ, dz for dž),
// but a diacritic the player actually typed has to match.
function compatible(typed, proper) {
  const a = letters(typed);
  const b = letters(proper);
  if (a.length !== b.length) return false;
  return a.every((l, i) => l === b[i] || l === foldLetter(b[i]));
}

// Turn what the player typed into the word's proper spelling, e.g. sator -> šator.
// When several spellings are real words (zena / žena), the most common one wins;
// with no frequency data the typed spelling is kept if it is a real word.
function properSpelling(word, key, customMap, useSlang) {
  const custom = [...spellingsOf(customMap, key), ...(useSlang ? spellingsOf(slang, key) : [])]
    .filter((o) => compatible(word, o));
  if (custom.includes(word)) return word;
  if (custom.length) return custom[0];
  const options = spellingsOf(dictionary, key).filter((o) => compatible(word, o));
  if (!options.length) return word;
  const freq = (w) => frequency.get(w) || 0;
  let best = options[0];
  for (const o of options) if (freq(o) > freq(best)) best = o;
  // A real word as typed only loses to a clearly more common spelling
  // (zena -> žena, but kasa stays kasa rather than becoming kaša).
  if (options.includes(word) && freq(best) < 2 * freq(word) + 1) return word;
  return best;
}

/**
 * Validate a played word.
 * ctx: { previous: string|null, used: Set<foldedKey>, settings, customMap: Map<foldedKey, spelling> }
 */
function check(raw, ctx) {
  let word = clean(raw);
  if (!word) return { ok: false, reason: 'Type a word first' };
  if (!VALID.test(word)) return { ok: false, reason: 'Letters only, please' };
  if (word.length > 40) return { ok: false, reason: 'That word is too long' };

  const { settings, previous, used, customMap } = ctx;
  if (letters(word).length < settings.minLength) {
    return { ok: false, reason: `Words need at least ${settings.minLength} letters` };
  }
  if (previous && headKey(word) !== tailKey(previous)) {
    return { ok: false, reason: `Must start with "${tailText(previous)}"` };
  }
  const key = fold(word);
  const useSlang = settings.slang && settings.wordMode === 'dictionary';
  word = properSpelling(word, key, customMap, useSlang);
  if (used.has(key)) return { ok: false, reason: `"${word}" was already used` };

  const endsNt = tailKey(word) === 'n|t';
  if (!previous && endsNt && settings.kaladontRule) {
    return { ok: false, reason: 'You can\'t open a round with a word ending in "nt"' };
  }

  const custom = customMap.has(key);
  const isSlang = useSlang && slang.has(key);
  if (settings.wordMode === 'dictionary' && dictionary && !dictionary.has(key) && !custom && !isSlang) {
    return { ok: false, reason: `"${word}" isn't in the dictionary` };
  }
  if (settings.wordMode === 'custom' && !custom) {
    return { ok: false, reason: `"${word}" isn't in the lobby's word list` };
  }
  return { ok: true, word, key, endsNt };
}

// Custom words as a folded key -> spelling map for check().
function customMapOf(list) {
  const map = new Map();
  for (const w of list) addSpelling(map, w);
  return map;
}

module.exports = { loadDictionary, hasDictionary, parseCustomWords, customMapOf, check, fold, tailText, clean };
