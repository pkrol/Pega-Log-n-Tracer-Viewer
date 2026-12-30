// Shared helpers for the analysis CLIs (JavaScript port of src/pega_*). Output must stay equal to the Python CLIs.
import fs from 'node:fs';
import path from 'node:path';

export class CliError extends Error {}

// Minimal argparse: spec = [{ flag: '--min-ms', kind: 'str'|'int'|'float'|'bool'|'opt', def, choices, required }].
// kind 'opt' = nargs='?' with const '' (flag alone gives '').
export function parseArgs(argv, spec, prog) {
  const out = {};
  const byFlag = new Map();
  for (const s of spec) {
    s.dest = s.dest || s.flag.replace(/^--/, '').replace(/-/g, '_');
    out[s.dest] = s.kind === 'bool' ? false : (s.def === undefined ? null : s.def);
    byFlag.set(s.flag, s);
  }
  for (let i = 0; i < argv.length; i++) {
    let a = String(argv[i]); let val;
    const eq = a.indexOf('=');
    if (a.startsWith('--') && eq > 0) { val = a.slice(eq + 1); a = a.slice(0, eq); }
    const s = byFlag.get(a);
    if (!s) throw new CliError(`${prog}: error: unrecognized arguments: ${a}`);
    if (s.kind === 'bool') { out[s.dest] = true; continue; }
    if (val === undefined) {
      const next = argv[i + 1];
      const isOpt = next !== undefined && /^--?[A-Za-z]/.test(String(next));
      if (s.kind === 'opt' && (next === undefined || isOpt)) { out[s.dest] = ''; continue; }
      if (next === undefined || isOpt) throw new CliError(`${prog}: error: argument ${s.flag}: expected one argument`);
      val = String(next); i++;
    }
    if (s.kind === 'int') {
      if (!/^\s*[-+]?\d+\s*$/.test(val)) throw new CliError(`${prog}: error: argument ${s.flag}: invalid int value: '${val}'`);
      val = parseInt(val, 10);
    } else if (s.kind === 'float') {
      if (Number.isNaN(Number(val)) || val.trim() === '') throw new CliError(`${prog}: error: argument ${s.flag}: invalid float value: '${val}'`);
      val = Number(val);
    }
    if (s.choices && !s.choices.includes(val)) throw new CliError(`${prog}: error: argument ${s.flag}: invalid choice: '${val}'`);
    out[s.dest] = val;
  }
  for (const s of spec) if (s.required && out[s.dest] === null) throw new CliError(`${prog}: error: the following arguments are required: ${s.flag}`);
  return out;
}

// Python regex -> JS RegExp (case-insensitive, like re.I). Covers the common differences only.
export function pyRe(s) {
  return s.replace(/^\(\?i\)/, '').replace(/\(\?P</g, '(?<').replace(/\(\?P=(\w+)\)/g, '\\k<$1>').replace(/\\A/g, '^').replace(/\\Z/g, '$(?![\\s\\S])');
}
export const rx = s => (s ? new RegExp(pyRe(s), 'i') : null);

// str() of Python for JSON values.
export function pyStr(v) {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
// Python truthiness of JSON values ({} and [] are false).
export const truthy = v => !!v && !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);

// s[:n] and len(s) by code points (Python), fast path for plain strings.
const ASTRAL = /[\uD800-\uDBFF]/;
export const cpLen = s => (ASTRAL.test(s) ? [...s].length : s.length);
export const cpCut = (s, n) => (s.length <= n ? s : ASTRAL.test(s) ? [...s].slice(0, n).join('') : s.slice(0, n));

// '%.Nf' of Python (exact ties round half to even) for N = 0 or 1.
export function pyFixed(x, d) {
  if (d === 0 && x - Math.floor(x) === 0.5) { const f = Math.floor(x); return String(f % 2 === 0 ? f : f + 1); }
  if (d === 1 && Number.isInteger(x * 4) && !Number.isInteger(x * 2)) {
    const t = Math.floor(x * 10); return ((t % 2 === 0 ? t : t + 1) / 10).toFixed(1);
  }
  return x.toFixed(d);
}

export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// json.dumps(x, indent=1) with ensure_ascii=True.
export const jsonAscii = x => JSON.stringify(x, null, 1).replace(/[\u0080-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

// sorted(glob.glob(pat)) or [pat]; wildcards only in the file name.
export function globFiles(pat) {
  pat = pat.trim();
  const base = path.basename(pat);
  if (!/[*?[]/.test(base)) return [pat];
  const dir = path.dirname(pat);
  const re = new RegExp('^' + base.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => re.test(n) && !n.startsWith('.')); } catch (e) { /* no dir */ }
  const files = names.map(n => path.join(dir, n)).sort(cmp);
  return files.length ? files : [pat];
}

export const readText = f => fs.readFileSync(f, 'utf8');

// Run a CLI main(argv) -> string; never throws (errors become text, like a failed Python run).
export function runCli(main, argv) {
  try { return main(argv); } catch (e) {
    return e instanceof CliError ? `[exit 2] ${e.message}\n` : `[exit 1] ${e && e.message ? e.message : e}\n`;
  }
}
