// Secret masking shared by the tracer, logs and clipboard modules. Mirror of src/pega_mask.py (keep both equal).
// Defaults + the settings file ~/.pega-diag/config.json (PEGA_DIAG_CONFIG = other path) + env (added to the file):
//   mask.keys   / PEGA_DIAG_MASK        regex on property / key names
//   mask.pages  / PEGA_DIAG_MASK_PAGES  regex on page names: every value of such a page is masked
//   mask.values / PEGA_DIAG_MASK_VALUES regex on values / text: each match becomes *** (e.g. IBAN, e-mail)
//   noUnmask    / PEGA_DIAG_NO_UNMASK=1 ignore every unmask request
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rx } from './common.mjs';

export const configPath = (env = process.env) => env.PEGA_DIAG_CONFIG || path.join(os.homedir(), '.pega-diag', 'config.json');
export const CONFIG_TEMPLATE = {
  _help: 'pega-diag settings, read at every tool call. mask.keys = property / key names to mask, mask.pages = pages whose values are all masked, ' +
    'mask.values = value patterns (each match becomes ***). Each entry is a case-insensitive regex; a plain word matches anywhere in the name ' +
    '(use ^Name$ for an exact name). Env PEGA_DIAG_MASK* adds to these lists. noUnmask = ignore every unmask request. ' +
    'cleanupOnExit = delete the raw files of the session when the MCP server stops. maxAgeDays = at server start delete raw files older than N days (0 = keep).',
  mask: { keys: [], pages: [], values: [] },
  noUnmask: false,
  cleanupOnExit: false,
  maxAgeDays: 0,
};
// {} if the file does not exist; throws on invalid JSON, so a broken mask list is never ignored silently.
export function loadConfig(env = process.env) {
  const f = configPath(env);
  let txt;
  try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { return {}; }
  try { return JSON.parse(txt.replace(/^\ufeff/, '')); } catch (e) { throw new Error(`pega-diag settings file ${f} is not valid JSON: ${e.message}`); }
}
// Env value + config list -> one regex source (or '').
const join = (envVal, list) => [envVal, ...(Array.isArray(list) ? list : [])].filter(s => typeof s === 'string' && s).map(s => `(?:${s})`).join('|');

export const STARS = '***';
const DEFAULT_KEY = /(passw|pwd|secret|credential|apikey|api_key|privatekey|authorization|cookie|token$)/i;
const DEFAULT_PAGES = /^(AccessTokenPage|D_pzSSOAttributes)$/;
const DEFAULT_VALUES = [
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/gi, // JWT
  /(?<=\bBearer )[A-Za-z0-9._~+\/=-]+/gi,
  /(?<=\bBasic )[A-Za-z0-9+\/=]{8,}/gi,
];
// key=value, key: value, "key":"value", key="value"
const KV = /([A-Za-z_][A-Za-z0-9_.-]*)(["']?[ \t]*[:=][ \t]*["']?)([^\s"',;&<>]+)/g;
// <Key>value</Key>
const XML_EL = /<([A-Za-z_][A-Za-z0-9_.-]*)>([^<]+)<\/\1>/g;

const leaf = name => String(name).slice(String(name).lastIndexOf('.') + 1).replace(/\(\d+\)$/, '');

export class Masker {
  constructor(env = process.env) {
    const m = loadConfig(env), mk = (m && m.mask) || {};
    this.extraKey = rx(join(env.PEGA_DIAG_MASK, mk.keys));
    this.extraPages = rx(join(env.PEGA_DIAG_MASK_PAGES, mk.pages));
    const v = rx(join(env.PEGA_DIAG_MASK_VALUES, mk.values));
    this.values = v ? [...DEFAULT_VALUES, new RegExp(v.source, 'gi')] : DEFAULT_VALUES;
    this.noUnmask = env.PEGA_DIAG_NO_UNMASK === '1' || m.noUnmask === true;
  }
  allowUnmask(unmask) { return !!unmask && !this.noUnmask; }
  isKey(name) { const l = leaf(name); return DEFAULT_KEY.test(l) || (!!this.extraKey && this.extraKey.test(l)); }
  isPage(name) { name = name || ''; return DEFAULT_PAGES.test(name) || (!!this.extraPages && this.extraPages.test(name)); }
  // Value patterns only (for a value whose key is not secret).
  value(v) {
    if (!v) return v;
    for (const re of this.values) v = v.replace(re, STARS);
    return v;
  }
  // One property value: whole value if the page or key is secret, else value patterns.
  prop(pageName, path, v) {
    if (!v) return v;
    if (this.isPage(pageName) || this.isKey(path)) return STARS;
    return this.value(v);
  }
  // Free text (log message, stack line, step info, raw event): value patterns + key=value + <Key>value</Key>.
  text(s) {
    if (!s) return s;
    s = this.value(s);
    s = s.replace(XML_EL, (m, k) => (this.isKey(k) ? `<${k}>${STARS}</${k}>` : m));
    return s.replace(KV, (m, k, sep, v) => (this.isKey(k) && v !== STARS ? k + sep + STARS : m));
  }
  // Flat page {path: value} -> masked copy.
  page(pageName, obj) {
    if (!obj || typeof obj !== 'object') return obj;
    const out = {};
    for (const [k, v] of Object.entries(obj)) out[k] = typeof v === 'string' ? this.prop(pageName, k, v) : v;
    return out;
  }
}
