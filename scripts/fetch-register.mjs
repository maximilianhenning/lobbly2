#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RAW_DIR = path.join(ROOT, 'data/raw');
const URL = 'https://ec.europa.eu/transparencyregister/public/files/ODP/download/XML/latest';

const out = process.argv[2] ?? path.join(RAW_DIR, 'ODP_latest.xml');

if (!globalThis.fetch) {
  console.error('This script needs Node 18+ (global fetch) and network access to ec.europa.eu.');
  process.exit(1);
}

console.log(`Downloading EU Transparency Register open data export from
  ${URL}
This is a ~100 MB file. It may take a while.`);

const res = await fetch(URL, { redirect: 'follow' });
if (!res.ok) {
  console.error(`Download failed: HTTP ${res.status} ${res.statusText}`);
  process.exit(1);
}
const buf = Buffer.from(await res.arrayBuffer());
if (buf.length < 1_000_000 || !buf.subarray(0, 200).toString('utf8').includes('ListOfIRPublicDetail')) {
  console.error('Downloaded file does not look like a Transparency Register ODP XML export. Aborting.');
  process.exit(1);
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, buf);
const m = buf.toString('utf8').match(/<exportDate>([^<]+)<\/exportDate>/);
console.log(`Saved ${out} (${(buf.length / 1e6).toFixed(1)} MB)${m ? `, export date ${m[1]}` : ''}`);
console.log('Now run: node scripts/build-bank.mjs ' + out);
