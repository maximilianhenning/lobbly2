import fs from 'node:fs';

export function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function textOf(block, tag) {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return m ? decodeEntities(m[1]) : null;
}

function sub(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
  return m ? m[1] : null;
}

export function costOf(block) {
  const fd = sub(block, 'financialData');
  if (!fd) return null;
  for (const yearTag of ['closedYear', 'currentYear']) {
    const y = sub(fd, yearTag);
    if (!y) continue;
    const abs = y.match(/<absoluteCost>([\d.]+)<\/absoluteCost>/);
    if (abs) return { kind: 'absolute', value: Number(abs[1]) };
    const min = y.match(/<range>[\s\S]*?<min>([\d.]+)<\/min>/);
    const max = y.match(/<range>[\s\S]*?<max>(([\d.]+))<\/max>/);
    if (min || max) {
      const lo = min ? Number(min[1]) : null;
      const hi = max ? Number(max[1]) : null;
      return { kind: 'range', min: lo, max: hi };
    }
  }
  return null;
}

export function financialYearOf(block) {
  const fd = sub(block, 'financialData');
  if (!fd) return null;
  const y = sub(fd, 'closedYear');
  if (!y) return null;
  const start = textOf(y, 'startDate');
  const end = textOf(y, 'endDate');
  if (!start || !end) return null;
  return { start: start.slice(0, 4), end: end.slice(0, 4) };
}

export function parseOdp(file) {
  const xml = fs.readFileSync(file, 'utf8');
  const header = xml.match(/<exportDate>([^<]+)<\/exportDate>/);
  const count = xml.match(/<numberOfIR>(\d+)<\/numberOfIR>/);
  const blocks = xml.split('<interestRepresentative>').slice(1);
  const records = blocks.map((b) => {
    const interests = sub(b, 'interests');
    const interestNames = interests
      ? [...interests.matchAll(/<interest>\s*<name>([^<]+)<\/name>/g)].map((m) => decodeEntities(m[1]))
      : [];
    const goals = textOf(b, 'goals');
    const registrationDate = textOf(b, 'registrationDate');
    return {
      registerId: textOf(b, 'identificationCode'),
      name: textOf(b, 'originalName'),
      acronym: textOf(b, 'acronym'),
      category: textOf(b, 'registrationCategory'),
      country: textOf(b, 'headOffice') ? textOf(b, 'country') : null,
      website: textOf(b, 'webSiteURL'),
      goals,
      interests: interestNames,
      cost: costOf(b),
      financialYear: financialYearOf(b),
      registrationDate: registrationDate ? registrationDate.slice(0, 4) : null,
    };
  });
  return {
    exportDate: header ? header[1] : null,
    declaredCount: count ? Number(count[1]) : null,
    records,
  };
}

export function headOfficeCountry(record) {
  return record.country;
}
