// Register-dump ingest: detects the delivered format (XML / CSV / JSON) and
// maps fields defensively into one record shape. Fails loudly, naming every
// expected field it could not find.
//
// Unified record shape:
//   { registerId, name, acronym?, category?, country?, website?, goals?,
//     interests: string[], cost: {kind:'absolute',value} | {kind:'range',min,max} | null,
//     financialYear: {start,end} | null, registrationDate: 'YYYY' | null }
//
// The shipped dump is the EU Transparency Register open-data XML export
// (schema of <ListOfIRPublicDetail>, parsed by lib/odp.mjs). CSV and JSON
// inputs follow the documented schema in the README (see data/samples/).

import fs from 'node:fs';
import { parseOdp } from './odp.mjs';

const REQUIRED_FIELDS = ['registerId', 'name'];

// Accepted spellings per logical field (compared after normalisation).
const FIELD_ALIASES = {
  registerId: ['registerid', 'register_id', 'identificationcode', 'identification_code', 'identification number', 'registrationnumber', 'registration_number', 'registration number', 'id'],
  name: ['name', 'originalname', 'original_name', 'original name', 'organisationname', 'organisation_name', 'organisation name', 'organizationname', 'legalname', 'legal_name', 'legal name'],
  acronym: ['acronym', 'acronyme'],
  category: ['category', 'registrationcategory', 'registration_category', 'registration category'],
  country: ['country', 'headofficecountry', 'head_office_country', 'head office country', 'headoffice country'],
  registrationDate: ['registrationdate', 'registration_date', 'registration date', 'dateofregistration', 'date_of_registration'],
  website: ['website', 'websiteurl', 'website_url', 'website url', 'web site url', 'url', 'websitenl'],
  goals: ['goals', 'goal', 'mission'],
  interests: ['fieldsofinterest', 'fields_of_interest', 'fields of interest', 'interests', 'fieldsinterest'],
  costKind: ['costkind', 'cost_kind', 'cost kind', 'costtype', 'cost_type'],
  costMin: ['costmin', 'cost_min', 'cost min', 'costsmin', 'costs_min', 'costsmin', 'cost from', 'costfrom', 'costs>='],
  costMax: ['costmax', 'cost_max', 'cost max', 'costsmax', 'costs_max', 'cost to', 'costto', 'costs<='],
  costExact: ['costexact', 'cost_exact', 'cost exact', 'costvalue', 'cost_value', 'costs', 'cost', 'declaredcosts', 'declared_costs', 'declared costs'],
};

function normHeader(h) {
  return String(h ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9>= ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Aliases are compared after the same normalisation the headers go through,
// so "register_id", "Register ID" and "register id" all match.
const FIELD_ALIASES_NORM = new Map(
  Object.entries(FIELD_ALIASES).map(([field, aliases]) => [field, new Set(aliases.map(normHeader))]),
);

function mapHeaders(headers, where) {
  const mapping = {};
  const used = new Set();
  for (const [field, aliases] of FIELD_ALIASES_NORM) {
    for (const h of headers) {
      const nh = normHeader(h);
      if (used.has(nh)) continue;
      if (aliases.has(nh)) {
        mapping[field] = h;
        used.add(nh);
        break;
      }
    }
  }
  const missing = REQUIRED_FIELDS.filter((f) => !mapping[f]);
  if (missing.length) {
    throw new Error(
      `${where}: required register field(s) not found: ${missing.map((m) => FIELD_ALIASES[m][0]).join(', ')}. ` +
        `Columns found: ${headers.join(', ')}. See README section "Register dump schema".`,
    );
  }
  return mapping;
}

// Minimal CSV parser: quoted fields, embedded commas/newlines, ; or , separators.
export function parseCsv(text) {
  const delim = (() => {
    const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
    return (firstLine.split(';').length > firstLine.split(',').length) ? ';' : ',';
  })();
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows;
}

function toCost(kind, minS, maxS, exactS) {
  const num = (v) => {
    if (v == null || String(v).trim() === '') return null;
    const n = Number(String(v).replace(/[^\d.]/g, ''));
    return Number.isFinite(n) ? n : null;
  };
  const min = num(minS);
  const max = num(maxS);
  const exact = num(exactS);
  if (exact != null) return { kind: 'absolute', value: exact };
  if ((kind ?? '').toLowerCase().startsWith('abs') && (min != null || max != null)) {
    return min != null ? { kind: 'absolute', value: min } : { kind: 'absolute', value: max };
  }
  if (min != null || max != null) return { kind: 'range', min, max };
  return null;
}

function splitInterests(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return String(v ?? '')
    .split(/[;|]|\s*,\s*/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function fromTabular(rows, where) {
  const headers = rows[0];
  const m = mapHeaders(headers, where);
  const get = (r, field) => (m[field] != null ? r[headers.indexOf(m[field])] : undefined);
  return rows.slice(1).map((r) => {
    const year = String(get(r, 'registrationDate') ?? '').slice(0, 4);
    return {
      registerId: String(get(r, 'registerId') ?? '').trim() || null,
      name: String(get(r, 'name') ?? '').trim() || null,
      acronym: String(get(r, 'acronym') ?? '').trim() || null,
      category: String(get(r, 'category') ?? '').trim() || null,
      country: String(get(r, 'country') ?? '').trim() || null,
      website: String(get(r, 'website') ?? '').trim() || null,
      goals: String(get(r, 'goals') ?? '').trim() || null,
      interests: splitInterests(get(r, 'interests')),
      cost: toCost(get(r, 'costKind'), get(r, 'costMin'), get(r, 'costMax'), get(r, 'costExact')),
      financialYear: null,
      registrationDate: /^\d{4}/.test(year) ? year : null,
    };
  }).filter((r) => r.registerId || r.name);
}

function fromJson(data, where) {
  let list = null;
  if (Array.isArray(data)) list = data;
  else if (Array.isArray(data?.records)) list = data.records;
  else if (Array.isArray(data?.resultList)) list = data.resultList;
  else if (Array.isArray(data?.resultList?.interestRepresentative)) list = data.resultList.interestRepresentative;
  else if (Array.isArray(data?.questions)) throw new Error(`${where}: this looks like a question bank, not a register dump.`);
  if (!list) throw new Error(`${where}: JSON dump must be an array of records or an object with a "records" array. Got keys: ${Object.keys(data ?? {}).join(', ') || '(empty)'}.`);
  if (!list.length) throw new Error(`${where}: JSON dump contains no records.`);
  const probe = list[0];
  const keys = Object.keys(probe ?? {});
  const mapping = mapHeaders(keys, where);
  const get = (r, field) => r[mapping[field]];
  return list.map((r) => {
    const year = String(get(r, 'registrationDate') ?? '').slice(0, 4);
    const fy = r.financialYear ?? r.financial_year;
    return {
      registerId: String(get(r, 'registerId') ?? '').trim() || null,
      name: String(get(r, 'name') ?? '').trim() || null,
      acronym: String(get(r, 'acronym') ?? '').trim() || null,
      category: String(get(r, 'category') ?? '').trim() || null,
      country: String(get(r, 'country') ?? '').trim() || null,
      website: String(get(r, 'website') ?? '').trim() || null,
      goals: String(get(r, 'goals') ?? '').trim() || null,
      interests: splitInterests(get(r, 'interests')),
      cost: r.cost ?? toCost(get(r, 'costKind'), get(r, 'costMin'), get(r, 'costMax'), get(r, 'costExact')),
      financialYear: fy && fy.start ? { start: String(fy.start).slice(0, 4), end: String(fy.end ?? fy.start).slice(0, 4) } : null,
      registrationDate: /^\d{4}/.test(year) ? year : null,
    };
  }).filter((r) => r.registerId || r.name);
}

// Detect the format of the delivered register dump and parse it.
export function parseRegisterDump(file) {
  if (!fs.existsSync(file)) {
    throw new Error(`Register dump not found: ${file}. Place a dump (XML/CSV/JSON) as documented in the README, or run: make fetch`);
  }
  const stat = fs.statSync(file);
  if (!stat.isFile()) {
    throw new Error(`Register dump is not a readable file: ${file}`);
  }
  const head = fs.readFileSync(file, { encoding: 'utf8', start: 0, end: 4095 }) ?? '';
  const trimmed = head.replace(/^\uFEFF/, '').trimStart();
  let format;
  if (trimmed.startsWith('<')) format = 'xml';
  else if (trimmed.startsWith('[') || trimmed.startsWith('{')) format = 'json';
  else format = 'csv';

  if (format === 'xml') {
    const odp = parseOdp(file);
    if (!odp.records.length) {
      throw new Error(`${file}: parsed the XML but found 0 <interestRepresentative> records — not an EU Transparency Register ODP export?`);
    }
    return { format, exportDate: odp.exportDate, declaredCount: odp.declaredCount, records: odp.records };
  }
  if (format === 'json') {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const records = fromJson(data, file);
    return { format, exportDate: data?.exportDate ?? data?.metaData?.exportDate ?? null, declaredCount: data?.numberOfIR ?? records.length, records };
  }
  const rows = parseCsv(fs.readFileSync(file, 'utf8'));
  if (rows.length < 2) throw new Error(`${file}: CSV dump has no data rows.`);
  const records = fromTabular(rows, file);
  return { format, exportDate: null, declaredCount: records.length, records };
}
