#!/usr/bin/env node
// Offline analysis of saved traces, logs and clipboard dumps (no Python needed). Same arguments as the Python CLIs.
//   node cli.mjs tracer --file trace.xml --count ruleset
//   node cli.mjs tracer --rows trace.json --status FAIL,WARN --format md
//   node cli.mjs logs --log PegaRULES.log --level "ERROR|WARN" --top 15
//   node cli.mjs clipboard --dump clip.json --find MOCK500
import * as tracer from './lib/tracer.mjs';
import * as logs from './lib/logs.mjs';
import * as clipboard from './lib/clipboard.mjs';
import { CliError } from './lib/common.mjs';

const TOOLS = { tracer, logs, clipboard };
const [name, ...args] = process.argv.slice(2);
if (!TOOLS[name]) {
  process.stderr.write('usage: node cli.mjs tracer|logs|clipboard [options]  (options: see INSTALL.md or the Python CLIs --help)\n');
  process.exit(2);
}
try {
  process.stdout.write(TOOLS[name].main(args));
} catch (e) {
  process.stderr.write((e instanceof CliError ? e.message : e.stack || String(e)) + '\n');
  process.exit(e instanceof CliError ? 2 : 1);
}
