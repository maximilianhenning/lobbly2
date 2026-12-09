#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOdp } from './lib/odp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SEED = 20250622;
const PER_TIER = 50;
const MAX_DECLARED_COST = 20_000_000;
const REGISTER_URL = (id) =>
  `https://transparency-register.europa.eu/search-register-or-update/organisation-detail_en?id=${id}`;

const RAW_FILE = process.argv[2] ?? path.join(ROOT, 'data/raw/ODP_22-06-2025.xml');

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rngFor = (...parts) => mulberry32([...parts].reduce((h, p) => (h * 31 + String(p).length * 7 + [...String(p)].reduce((c, ch) => c + ch.charCodeAt(0), 0)) | 0, SEED));

export function normName(s) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP = new Set(['the', 'of', 'and', 'for', 'de', 'du', 'des', 'la', 'le', 'les', 'a', 'an', 'in', 'e', 'v', 'eu', 'european', 'international', 'association', 'federation', 'confederation', 'council', 'committee', 'organisation', 'organization', 'forum', 'institute', 'union', 'europe']);
function contentWords(s) {
  return new Set(normName(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)));
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 12) return 99;
  const prev = new Array(n + 1);
  const cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    for (let j = 0; j <= n; j++) prev[j] = cur[j];
  }
  return prev[n];
}

function similarToReal(fake, realNamesIndex) {
  const nf = normName(fake);
  const words = nf.split(' ');
  for (const real of realNamesIndex.exact) {
    if (normName(real) === nf) return true;
  }
  for (const real of realNamesIndex.fuzzy) {
    const nr = normName(real);
    if (nr === nf) return true;
    const shorter = Math.min(nr.length, nf.length);
    if (shorter >= 10 && (nr.includes(nf) || nf.includes(nr))) return true;
    const d = levenshtein(nr, nf);
    const denom = Math.max(nr.length, nf.length);
    if (denom >= 12 && d / denom <= 0.08) return true;
    const rf = new Set(nr.split(' '));
    const common = words.filter((w) => rf.has(w) && w.length > 3).length;
    if (common >= 3 && common / Math.max(words.length, rf.size ? [...rf].filter((w) => w.length > 3).length : 1) >= 0.75) return true;
  }
  return false;
}

const ORG_SUFFIXES = ['Federation', 'Association', 'Confederation', 'Council', 'Organisation', 'Alliance', 'Forum', 'Network', 'Institute', 'Platform'];

const EN_SECTORS = ['Chemical Industry', 'Steel Industry', 'Textile Industry', 'Glass Industry', 'Paper Industry', 'Machinery Industry', 'Rail Supply Industry', 'Aerospace Industry', 'Maritime Technology', 'Insurance Sector', 'Banking Sector', 'Agri-Food Sector', 'Forestry Sector', 'Fisheries Sector', 'Energy Sector', 'Mining Industry', 'Tourism Sector', 'Healthcare Sector', 'Education Sector', 'Telecommunications Sector', 'Consumer Electronics Industry', 'Waste Management Sector', 'Water Management Sector', 'Construction Industry', 'Cement Industry', 'Ceramics Industry', 'Pharmaceutical Industry', 'Cosmetics Industry', 'Food Processing Industry', 'Beverage Industry', 'Printing Industry', 'Packaging Industry', 'Logistics Sector', 'Postal Services Sector', 'Port Operators', 'Renewable Energy Industry', 'Nuclear Energy Industry', 'Biotechnology Industry', 'Medical Device Industry', 'Automotive Supply Industry', 'Rubber Industry', 'Plastics Industry', 'Leather Industry', 'Furniture Industry', 'Toy Industry', 'Sporting Goods Industry', 'Seed Industry', 'Fertiliser Industry', 'Detergents Industry', 'Adhesives Industry', 'Paints and Coatings Industry', 'Fragrance Industry', 'Tyre Industry', 'Boating Industry', 'Real Estate Sector', 'Risk Management Profession', 'Explosives Industry', 'Gas Industry', 'Electricity Industry'];

const FR_SECTOR_PHRASES = [
  "de l'Industrie Chimique", "de l'Industrie Sidérurgique", "de l'Industrie Textile", "de l'Industrie du Verre",
  "de l'Industrie du Papier", "de l'Industrie des Machines", "de l'Industrie Ferroviaire", "de l'Industrie Aéronautique",
  "des Transports Maritimes", "de l'Assurance", "de la Banque", "de l'Agroalimentaire", "de la Sylviculture",
  "de la Pêche", "de l'Énergie", "de l'Industrie Minière", "du Tourisme", "de la Santé", "de l'Éducation",
  "des Télécommunications", "de l'Électronique Grand Public", "de la Gestion des Déchets", "de la Gestion de l'Eau",
  "de la Construction", "de l'Industrie du Ciment", "de l'Industrie de la Céramique", "de l'Industrie Pharmaceutique",
  "de l'Industrie Cosmétique", "de l'Industrie des Boissons", "de l'Industrie de l'Imprimerie", "de l'Industrie de l'Emballage",
  "de la Logistique", "des Services Postaux", "des Opérateurs Portuaires", "de l'Énergie Renouvelable",
  "de l'Énergie Nucléaire", "de la Biotechnologie", "de l'Industrie des Dispositifs Médicaux",
  "de l'Industrie des Équipements Automobiles", "de l'Industrie du Caoutchouc", "de l'Industrie du Plastique",
  "de l'Industrie du Cuir", "de l'Industrie du Meuble", "de l'Industrie du Jouet", "de l'Industrie des Articles de Sport",
  "de l'Industrie des Semences", "de l'Industrie des Engrais", "de l'Industrie des Détergents",
  "de l'Industrie des Adhésifs", "de l'Industrie des Peintures", "de l'Industrie des Parfums", "de l'Industrie du Pneumatique",
  "de l'Industrie Nautique", "de l'Immobilier", "de la Gestion des Risques", "de l'Industrie des Explosifs",
  "de l'Industrie du Gaz", "de l'Industrie Électrique",
];

const TEMPLATES = [
  (s, o) => `European ${s} ${o}`,
  (s, o) => `European ${o} for the ${s}`,
  (s, o) => `European ${o} of ${s}`,
  (s, o) => `Association of European ${s.replace(/ Sector$/, '')} Stakeholders`,
  (s, o) => `Conseil Européen ${s}`,
  (s, o) => `Comité Européen ${s}`,
  (s, o) => `Confédération Européenne ${s}`,
  (s, o) => `${o} of the European ${s.replace(/ Sector$/, '').replace(/ Industry$/, '')} Sector`,
];

const SECTOR_POOLS = { default: EN_SECTORS };
const INTEREST_KEYWORDS = {
  'Climate action': 'Climate Policy',
  'Environment': 'Environmental Protection',
  'Energy': 'Energy',
  'Digital economy and society': 'Digital Services',
  'Agriculture and rural development': 'Agriculture',
  'Trade': 'Trade',
  'Employment and social affairs': 'Labour Affairs',
  'Public health': 'Public Health',
  'Research and innovation': 'Research',
  'Education and training': 'Vocational Training',
  'Transport and mobility': 'Transport',
  'Financial regulation': 'Financial Markets',
  'Consumers': 'Consumer Affairs',
  'Fisheries and maritime affairs': 'Fisheries',
  'Taxation': 'Taxation',
  'Competition': 'Competition Policy',
  'Industrial policy': 'Industry',
  'Justice and fundamental rights': 'Justice',
  'Regional policy': 'Regional Development',
  'External relations': 'External Relations',
  'Enlargement': 'Enlargement Policy',
  'Institutional affairs': 'Institutional Reform',
  'International trade': 'International Trade',
  'Migration and asylum': 'Migration',
  'Budget': 'Public Budgeting',
  'Culture and media': 'Media',
  'Youth': 'Youth Policy',
  'Food safety': 'Food Safety',
  'Animal welfare': 'Animal Welfare',
  'Customs': 'Customs',
  'Humanitarian aid': 'Humanitarian Aid',
  'Human rights': 'Human Rights',
};

function sectorCandidates(record, rng) {
  const pool = [];
  for (const i of record.interests) if (INTEREST_KEYWORDS[i]) pool.push(INTEREST_KEYWORDS[i]);
  return pool.length ? [...pool, ...SECTOR_POOLS.default] : SECTOR_POOLS.default;
}
function cap(s) { return s[0].toUpperCase() + s.slice(1); }

const NORM_CHAR = (ch) => ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u00df/g, 'ss').toUpperCase();

const EN_ORG = {
  A: ['Association', 'Alliance', 'Academy'], B: ['Board', 'Bureau'], C: ['Confederation', 'Council', 'Committee', 'Coalition'],
  E: ['European'], F: ['Federation', 'Forum', 'Foundation'], G: ['Group'], I: ['Institute', 'Initiative', 'International'],
  L: ['League'], N: ['Network'], O: ['Organisation', 'Observatory'], P: ['Platform'], R: ['Roundtable'], U: ['Union'],
};
const FR_ORG = {
  A: [['Association', 'f'], ['Alliance', 'f']], B: [['Bureau', 'm']],
  C: [['Confédération', 'f'], ['Conseil', 'm'], ['Comité', 'm'], ['Coalition', 'f']],
  D: [['Délégation', 'f'], ['Direction', 'f']], E: ['Entreprises', 'Établissements'],
  F: [['Fédération', 'f'], ['Fondation', 'f'], ['Forum', 'm']], G: [['Groupe', 'm']],
  I: [['Institut', 'm'], ['Initiative', 'f'], ['Internationale', 'f']], L: [['Ligue', 'f']],
  M: [['Mouvement', 'm']], O: [['Observatoire', 'm'], ['Organisation', 'f']],
  P: [['Plateforme', 'f'], ['Partenariat', 'm']], R: [['Réseau', 'm']],
  S: [['Syndicat', 'm'], ['Société', 'f']], U: [['Union', 'f']],
};
const FR_HEAD_GENDER = { m: 'Européen', f: 'Européenne' };
const DE_ORG = {
  A: ['Allianz', 'Arbeitsgemeinschaft'], B: ['Bundesverband', 'Büro'], E: ['Europäische'],
  F: ['Föderation', 'Forum', 'Fonds'], G: ['Gruppe'], I: ['Institut', 'Initiative'], K: ['Kammer'],
  L: ['Liga'], N: ['Netzwerk'], O: ['Observatorium'], R: ['Rat', 'Ring'], S: ['Stiftung'],
  U: ['Union'], V: ['Verband', 'Vereinigung'], W: ['Wirtschaftsverband'], Z: ['Zusammenschluss'],
};

const FAMILIES = {
  en: [
    ['Transport', 'Transports', 'Rail', 'Road', 'Aviation', 'Automotive', 'Maritime', 'Shipping', 'Ports', 'Logistics', 'Hauliers', 'Tyres', 'Vehicle', 'Navigation', 'Drivers', 'Tourism'],
    ['Energy', 'Gas', 'Coal', 'Nuclear', 'Hydrogen', 'Wind', 'Solar', 'Electricity', 'Utilities', 'Offshore', 'Turbines', 'Power', 'Renewables', 'Grids', 'Installers', 'Cables'],
    ['Waste', 'Recycling', 'Water', 'Environment', 'Nature', 'Compost', 'Sanitation', 'Landfill', 'Biogas', 'Packaging', 'Refuse', 'Cleanliness', 'Circular', 'Hydrology'],
    ['Agriculture', 'Food', 'Fisheries', 'Forestry', 'Dairy', 'Poultry', 'Livestock', 'Grain', 'Sugar', 'Seed', 'Wine', 'Wheat', 'Beverages', 'Brewers', 'Meat', 'Viticulture', 'Vintners', 'Fruit', 'Farmers'],
    ['Health', 'Doctors', 'Dentists', 'Nurses', 'Pharmacists', 'Medicines', 'Patients', 'Nutrition', 'Hospitals', 'Surgical', 'Veterinary', 'Clinics', 'Diagnostics', 'Opticians'],
    ['Industry', 'Steel', 'Cement', 'Ceramics', 'Chemistry', 'Cosmetics', 'Construction', 'Glass', 'Paper', 'Textiles', 'Plastics', 'Leather', 'Machinery', 'Manufacturers', 'Mining', 'Foundries', 'Footwear', 'Furniture', 'Brick', 'Kilns', 'Keels', 'Quarries', 'Zinc', 'Watchmakers'],
    ['Banking', 'Insurance', 'Investors', 'Pensions', 'Accounting', 'Actuaries', 'Finance', 'Credit', 'Savings', 'Retailers', 'Economics', 'Exporters', 'Importers', 'Underwriters', 'Brokers'],
    ['Telecommunications', 'Technology', 'Digital', 'Data', 'Electronics', 'Software', 'Media', 'Publishers', 'Innovation', 'Inventors', 'Engineers', 'Broadband'],
    ['Education', 'Teachers', 'Training', 'Universities', 'Students', 'Schools', 'Science', 'Scientists', 'Research', 'Knowledge', 'Learning', 'Youth', 'Academies'],
    ['Trade', 'Workers', 'Employment', 'Labour', 'Vocational', 'Crafts', 'Guilds', 'Cooperatives', 'Employers', 'Jewellers', 'Journalists', 'Jurists', 'Justice', 'Zoologists'],
  ],
  fr: [
    ['Transports', 'Routes', 'Rail', 'Aviation', 'Automobile', 'Maritime', 'Navigation', 'Ports', 'Logistique', 'Pneumatiques', 'Véhicules', 'Conducteurs', 'Routiers', 'Tourisme'],
    ['Énergie', 'Gaz', 'Charbon', 'Nucléaire', 'Éolien', 'Solaire', 'Électricité', 'Hydrogène', 'Renouvelables', 'Turbines', 'Câbles', 'Offshore'],
    ['Environnement', 'Déchets', 'Recyclage', 'Eau', 'Nature', 'Propreté', 'Assainissement', 'Compost', 'Écologie', 'Dépollution', 'Hydrologie'],
    ['Agriculture', 'Alimentation', 'Céréales', 'Viande', 'Lait', 'Pêche', 'Vin', 'Semences', 'Élevage', 'Boissons', 'Fruits', 'Viticulture', 'Brasseurs', 'Boulangers'],
    ['Santé', 'Médecins', 'Médecine', 'Dentistes', 'Pharmacie', 'Patients', 'Nutrition', 'Hôpitaux', 'Soins', 'Infirmières', 'Vétérinaires', 'Opticiens'],
    ['Industrie', 'Sidérurgie', 'Chimie', 'Ciment', 'Verre', 'Papier', 'Textiles', 'Plastiques', 'Caoutchouc', 'Métallurgie', 'Machines', 'Cuir', 'Zinc', 'Carrières', 'Chantiers'],
    ['Assurance', 'Banque', 'Banques', 'Épargne', 'Finance', 'Crédit', 'Investisseurs', 'Retraite', 'Comptabilité', 'Économie', 'Courtiers'],
    ['Numérique', 'Télécommunications', 'Données', 'Électronique', 'Informatique', 'Logiciels', 'Médias', 'Innovation', 'Ingénieurs'],
    ['Éducation', 'Enseignants', 'Formation', 'Universités', 'Étudiants', 'Sciences', 'Chercheurs', 'Jeunesse', 'Savoir'],
    ['Travail', 'Travailleurs', 'Emploi', 'Coopératives', 'Artisans', 'Bijoutiers', 'Journalistes', 'Juristes', 'Justice', 'Zoologues'],
  ],
  de: [
    ['Verkehr', 'Transport', 'Bahn', 'Schifffahrt', 'Luftfahrt', 'Häfen', 'Logistik', 'Reifen', 'Automobil', 'Straßen', 'Speditionen', 'Fahrzeuge', 'Tourismus'],
    ['Energie', 'Gas', 'Kohle', 'Windkraft', 'Wasserstoff', 'Solar', 'Strom', 'Elektrizität', 'Kernkraft', 'Wärme', 'Netze', 'Kabel'],
    ['Umwelt', 'Abfall', 'Recycling', 'Wasser', 'Natur', 'Kompost', 'Klima', 'Gewässer', 'Sauberkeit', 'Kreisläufe'],
    ['Landwirtschaft', 'Ernährung', 'Getreide', 'Fleisch', 'Milch', 'Fischerei', 'Wein', 'Saatgut', 'Zucker', 'Brauereien', 'Obst', 'Winzer', 'Weizen'],
    ['Gesundheit', 'Medizin', 'Ärzte', 'Zahnärzte', 'Pharmazie', 'Pflege', 'Krankenhäuser', 'Apotheker', 'Patienten', 'Kliniken', 'Veterinäre'],
    ['Industrie', 'Stahl', 'Zement', 'Glas', 'Papier', 'Textilien', 'Kunststoffe', 'Kautschuk', 'Metall', 'Maschinen', 'Chemie', 'Bergbau', 'Zink', 'Keramik', 'Werften'],
    ['Banken', 'Versicherungen', 'Finanzen', 'Geld', 'Rente', 'Investoren', 'Aktien', 'Buchführung', 'Kredit', 'Handel'],
    ['Technologie', 'Daten', 'Elektronik', 'Software', 'Medien', 'Innovation', 'Erfinder', 'Ingenieure', 'Digitalisierung'],
    ['Bildung', 'Lehrer', 'Ausbildung', 'Universitäten', 'Schüler', 'Wissenschaft', 'Forscher', 'Jugend', 'Wissen'],
    ['Arbeit', 'Arbeitnehmer', 'Beschäftigung', 'Genossenschaften', 'Gewerkschaften', 'Handwerker', 'Juweliere', 'Journalisten', 'Juristen', 'Justiz', 'Zoologen'],
  ],
};
const JOINERS = {
  en: [['and', 0.6], ['of', 0.2], ['for', 0.2]],
  de: [['und', 0.55], ['für', 0.45]],
};
const LANG_WEIGHTS = [['en', 0.38], ['fr', 0.31], ['de', 0.31]];

function acronymLetters(acronym) {
  return acronym.replace(/[^A-Za-z]/g, '').toUpperCase().split('');
}

function wordsForLetter(list, letter) {
  return list.filter((w) => NORM_CHAR(w[0]) === letter);
}

function orgWordsFor(lang, letter) {
  if (lang === 'en') return EN_ORG[letter] ?? [];
  if (lang === 'fr') return (FR_ORG[letter] ?? []).map((w) => (Array.isArray(w) ? w[0] : w));
  return DE_ORG[letter] ?? [];
}

function pickJoiner(lang, rng, nextWord) {
  if (lang === 'fr') {
    const plural = /(s|x)$/i.test(nextWord ?? '');
    if (plural) return rng() < 0.7 ? 'des' : 'et';
    return rng() < 0.55 ? 'pour' : 'et';
  }
  const r = rng();
  let acc = 0;
  for (const [j, w] of JOINERS[lang]) {
    acc += w;
    if (r <= acc) return j;
  }
  return JOINERS[lang][0][0];
}

function letterMatchedFake(acronym, rng) {
  const letters = acronymLetters(acronym);
  if (letters.length < 2 || letters.length > 7) return null;
  const langRoll = rng();
  let lang = 'de';
  let acc = 0;
  for (const [l, w] of LANG_WEIGHTS) {
    acc += w;
    if (langRoll <= acc) {
      lang = l;
      break;
    }
  }
  const families = FAMILIES[lang];
  const family = families[Math.floor(rng() * families.length)];
  const odd = rng() < 0.15 && families.length > 1;
  const family2 = odd ? families.filter((f) => f !== family)[Math.floor(rng() * (families.length - 1))] : null;
  const global = families.flat();
  const short = letters.length === 2;

  for (let tries = 0; tries < 60; tries++) {
    const words = [];
    let headGender = null;
    for (let i = 0; i < letters.length; i++) {
      const letter = letters[i];
      let pool;
      if (i === 0) {
        pool = orgWordsFor(lang, letter);
        if (!pool.length && !short) pool = [];
        if (!pool.length) pool = odd && rng() < 0.5 ? wordsForLetter(family2 ?? family, letter) : wordsForLetter(family, letter);
        if (!pool.length) pool = wordsForLetter(global, letter);
      } else if (i === letters.length - 1 && !short) {
        pool = orgWordsFor(lang, letter);
        if (!pool.length) pool = wordsForLetter(family, letter);
        if (!pool.length) pool = wordsForLetter(global, letter);
      } else {
        const euUsed = (cands) => cands.filter((w) => !words.includes(w));
        if (lang === 'en' && letter === 'E' && i > 0) {
          pool = euUsed(['European']);
          if (!pool.length) pool = wordsForLetter(family, 'E');
          if (!pool.length) pool = wordsForLetter(global, 'E');
        } else if (lang === 'fr' && letter === 'E' && i > 0 && headGender) {
          pool = euUsed([FR_HEAD_GENDER[headGender]]);
          if (!pool.length) pool = wordsForLetter(family, 'E');
          if (!pool.length) pool = wordsForLetter(global, 'E');
        } else if (lang === 'de' && letter === 'E' && i > 0) {
          pool = short ? ['Europa'] : euUsed(['Europäische', 'Europäischer']);
          if (!pool.length) pool = wordsForLetter(family, 'E');
          if (!pool.length) pool = wordsForLetter(global, 'E');
        } else {
          pool = wordsForLetter(family, letter);
          if (!pool.length && family2) pool = wordsForLetter(family2, letter);
          if (!pool.length) pool = wordsForLetter(global, letter);
          if (!pool.length) pool = orgWordsFor(lang, letter);
        }
      }
      const fresh = pool.filter((w) => !words.includes(w));
      const use = fresh.length ? fresh : pool;
      if (!use.length) break;
      const word = use[Math.floor(rng() * use.length)];
      if (i === 0 && lang === 'fr') {
        const entry = (FR_ORG[letter] ?? []).find((e) => Array.isArray(e) && e[0] === word);
        if (entry) headGender = entry[1];
      }
      words.push(word);
    }
    if (words.length !== letters.length) continue;
    if (new Set(words).size !== words.length && letters.some((l) => wordsForLetter(family, l).length > 1)) continue;
    if (words[0] === words[words.length - 1]) continue;

    let name;
    if (short) {
      const j = lang === 'en' ? (rng() < 0.6 ? 'and' : 'for') : pickJoiner(lang, rng, words[1]);
      name = `${words[0]} ${j} ${words[1]}`;
    } else {
      const tailIsEurope = letters[letters.length - 1] === 'E' && (lang !== 'en' || words[words.length - 1] === 'European');
      const core = tailIsEurope ? words.slice(0, -1) : words;
      let joinerAt = 0;
      if (core.length > 3) joinerAt = 2 + Math.floor(rng() * (core.length - 3));
      const joiner = pickJoiner(lang, rng, core[Math.min(joinerAt, core.length - 1)] ?? core[core.length - 1]);
      name = core[0];
      for (let i = 1; i < core.length; i++) {
        name += ' ' + (i === joinerAt ? joiner + ' ' + core[i] : core[i]);
      }
      if (tailIsEurope) {
        name += lang === 'fr' ? " pour l'Europe" : lang === 'de' ? ' für Europa' : ' for Europe';
      }
    }
    return { name: name.replace(/\s+/g, ' ').trim(), lang };
  }
  return null;
}

function makeDistractor(record, realIndex, usedNames, attempt) {
  const rng = rngFor(record.registerId, 'distractor', attempt);
  for (let k = 0; k < 6; k++) {
    const m = letterMatchedFake(record.acronym, rng);
    if (!m) continue;
    const r = checkFake(m.name, record, realIndex, usedNames);
    return { ...r, matched: true };
  }
  const useFr = rng() < 0.25;
  const suffix = ORG_SUFFIXES[Math.floor(rng() * ORG_SUFFIXES.length)];
  let sector;
  let tpl;
  if (useFr) {
    sector = FR_SECTOR_PHRASES[Math.floor(rng() * FR_SECTOR_PHRASES.length)];
    const frTpls = TEMPLATES.filter((t) => t.length === 2 && /Conseil|Comité|Confédération/.test(t.toString()));
    tpl = frTpls[Math.floor(rng() * frTpls.length)];
  } else {
    const sectors = sectorCandidates(record, rng);
    sector = sectors[Math.floor(rng() * sectors.length)];
    const enTpls = TEMPLATES.filter((t) => !/Conseil|Comité|Confédération/.test(t.toString()));
    tpl = enTpls[Math.floor(rng() * enTpls.length)];
  }
  let fake = tpl(sector, suffix, rng);
  fake = fake.replace(/\s+/g, ' ').replace(/ $/, '');
  return { ...checkFake(fake, record, realIndex, usedNames), matched: false };
}

function contentDiff(a, b) {
  const A = contentWords(a);
  const B = contentWords(b);
  let diff = 0;
  for (const w of A) if (!B.has(w)) diff++;
  for (const w of B) if (!A.has(w)) diff++;
  return diff;
}

function checkFake(fake, record, realIndex, usedNames) {
  const problems = [];
  if (similarToReal(fake, realIndex)) problems.push('collides with real registered name');
  if (contentDiff(fake, record.name) < 2) problems.push('differs from correct answer by fewer than two content words');
  if (usedNames.some((u) => normName(u) === normName(fake))) problems.push('duplicate distractor');
  return { fake, problems };
}

function tierOf(cost) {
  if (!cost) return null;
  if (cost.kind === 'absolute') {
    if (cost.value >= 1_000_000) return 1;
    if (cost.value >= 100_000) return 2;
    return 3;
  }
  let hi = cost.max, lo = cost.min;
  if (hi != null && lo != null && hi < lo) { const t = hi; hi = lo; lo = t; }
  const upper = hi ?? lo;
  const lower = lo ?? hi;
  if (upper == null) return null;
  if (upper >= 1_000_000) return 1;
  if (upper >= 100_000) return 2;
  if (lower < 100_000) return 3;
  return 3;
}

function bandOf(cost) {
  if (!cost) return null;
  const fmt = (n) => '€' + n.toLocaleString('en-GB');
  if (cost.kind === 'absolute') return { display: fmt(cost.value), kind: 'absolute' };
  let { min, max } = cost;
  if (max != null && min != null && max < min) { const t = max; max = min; min = t; }
  if (min != null && max != null) return { display: `${fmt(min)} – ${fmt(max)}`, kind: 'range', min, max };
  if (max != null) return { display: `< ${fmt(max + 1)}`, kind: 'range', max };
  if (min != null) return { display: `≥ ${fmt(min)}`, kind: 'range', min };
  return null;
}

function isEligible(r) {
  if (!r.name || !r.registerId) return null;
  if (r.category === 'Self-employed individuals') return null;
  const acro = r.acronym && r.acronym.trim();
  if (!acro || acro.length < 2 || acro.length > 14) return null;
  if (!/[A-Za-z].*[A-Za-z]/.test(acro)) return null;
  const letters = acro.replace(/[^A-Za-z]/g, '');
  if (letters.length < 2 || letters.length > 7) return null;
  const expansion = r.name;
  const nA = normName(acro);
  const nE = normName(expansion);
  if (nE === nA) return null;
  if (nE.includes(' ' + nA + ' ') || nE.startsWith(nA + ' ') || nE.endsWith(' ' + nA) || nE.includes('(' + nA + ')')) return null;
  if (nE.includes(nA) && nE.replace(nA, '').replace(/ /g, '').length < 8) return null;
  const words = nE.split(' ');
  if (words.length < 2) return null;
  if (expansion.length < 12) return null;
  const tier = tierOf(r.cost);
  if (!tier) return null;
  const upper = r.cost.kind === 'absolute' ? r.cost.value : (r.cost.max ?? r.cost.min ?? 0);
  if (upper > MAX_DECLARED_COST) return null;
  return { acronym: acro, expansion, tier };
}

function firstSentence(goals) {
  if (!goals) return null;
  const clean = decodeGoalText(goals);
  const m = clean.match(/^(.{40,220}?[.!?])(\s|$)/);
  const s = (m ? m[1] : clean.slice(0, 200)).replace(/\s+/g, ' ').trim();
  return s.length > 10 ? s : null;
}
function decodeGoalText(s) {
  return s.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/[\r\n\t]+/g, ' ').replace(/\u00a0/g, ' ');
}

const PREFERRED = ['T&E', 'EDF', 'EFPIA', 'ETUC', 'A.I.S.E.', 'ESWET', 'FERMA', 'COCERAL', 'FEDIOL', 'CEPE', 'EIGA', 'A.SPIRE', 'AFEMS', 'CIRFS', 'FEICA', 'FEEM', 'ETUCE', 'EPRA', 'ETRMA', 'CPME', 'EBI', 'FINAT', 'EUWEP', 'CEC', 'ETAD', 'IFRA', 'ISOPA', 'BSEF', 'EFCC', 'PGEU', 'ENPA', 'EuPIA', 'EBB', 'EABA', 'EUROMOT', 'EUMA', 'A.I.S.E.'];

function main() {
  console.log(`Parsing ${RAW_FILE} ...`);
  const odp = parseOdp(RAW_FILE);
  console.log(`Export date: ${odp.exportDate}, records: ${odp.records.length} (declared: ${odp.declaredCount})`);
  const snapshotDate = odp.exportDate ? odp.exportDate.slice(0, 10) : 'unknown';

  const eligible = [];
  for (const r of odp.records) {
    const e = isEligible(r);
    if (e) eligible.push({ ...r, ...e });
  }
  console.log(`Eligible (usable acronym + declared costs): ${eligible.length}`);
  const byTier = { 1: [], 2: [], 3: [] };
  for (const e of eligible) byTier[e.tier].push(e);
  console.log(`Per tier: T1=${byTier[1].length} T2=${byTier[2].length} T3=${byTier[3].length}`);

  const realNames = odp.records.map((r) => r.name).filter(Boolean);
  const realAcronymNames = odp.records.map((r) => r.acronym).filter(Boolean);
  const realIndex = {
    exact: realNames,
    fuzzy: [...realNames, ...realAcronymNames].filter((n) => n && n.length >= 8),
  };

  const selected = { 1: [], 2: [], 3: [] };
  for (const tier of [1, 2, 3]) {
    const pool = byTier[tier];
    const chosen = [];
    const seenAcro = new Set();
    const prefer = pool.filter((p) => PREFERRED.includes(p.acronym));
    prefer.sort((a, b) => PREFERRED.indexOf(a.acronym) - PREFERRED.indexOf(b.acronym));
    const rest = pool
      .filter((p) => !PREFERRED.includes(p.acronym))
      .map((p, i) => ({ p, k: rngFor('select', tier, p.registerId)() }))
      .sort((a, b) => a.k - b.k)
      .map((x) => x.p);
    for (const cand of [...prefer, ...rest]) {
      if (chosen.length >= PER_TIER) break;
      const key = normName(cand.acronym) + '|' + normName(cand.expansion);
      if (seenAcro.has(key)) continue;
      seenAcro.add(key);
      chosen.push(cand);
    }
    selected[tier] = chosen;
    console.log(`Tier ${tier}: selected ${chosen.length} (preferred found: ${prefer.length})`);
  }

  const questions = [];
  const warnings = [];
  const usedAcronyms = new Set();
  for (const tier of [1, 2, 3]) {
    for (const rec of selected[tier]) {
      const akey = normName(rec.acronym);
      if (usedAcronyms.has(akey)) continue;
      usedAcronyms.add(akey);
      const distractors = [];
      const used = [rec.expansion];
      let attempts = 0;
      while (distractors.length < 3 && attempts < 200) {
        const d = makeDistractor(rec, realIndex, used, attempts);
        attempts++;
        if (d.problems.length === 0 && d.matched) {
          distractors.push(d.fake);
          used.push(d.fake);
        }
      }
      if (distractors.length < 3) {
        warnings.push(`could not generate 3 clean distractors for ${rec.acronym} (${rec.registerId}) — skipped`);
        usedAcronyms.delete(normName(rec.acronym));
        continue;
      }
      const band = bandOf(rec.cost);
      questions.push({
        id: `q-${rec.registerId}`,
        tier,
        acronym: rec.acronym,
        correctName: rec.expansion,
        distractors,
        hints: {
          country: rec.country,
          budgetBand: band ? band.display : null,
          budgetKind: band ? band.kind : null,
          financialYear: rec.financialYear && rec.financialYear.start !== rec.financialYear.end ? `${rec.financialYear.start}–${rec.financialYear.end}` : rec.financialYear ? rec.financialYear.start : null,
          category: rec.category,
        },
        description: firstSentence(rec.goals),
        interests: rec.interests.slice(0, 4),
        registerId: rec.registerId,
        registerUrl: REGISTER_URL(rec.registerId),
        snapshotDate,
      });
    }
  }

  console.log(`Questions built: ${questions.length}`);
  for (const w of warnings) console.warn('WARN:', w);

  const provenance = {
    generator: 'lobbly/build-bank',
    source: 'EU Transparency Register open data export (ODP XML)',
    sourceUrl: 'https://ec.europa.eu/transparencyregister/public/files/ODP/download/XML/latest',
    exportDate: odp.exportDate,
    snapshotDate,
    declaredRecordCount: odp.declaredCount,
    parsedRecordCount: odp.records.length,
    eligibleRecordCount: eligible.length,
    tierCounts: { 1: byTier[1].length, 2: byTier[2].length, 3: byTier[3].length },
    seed: SEED,
    tierRules: {
      1: 'declared costs ≥ €1,000,000',
      2: 'declared costs ≥ €100,000 and < €1,000,000',
      3: 'declared costs < €100,000',
    },
    eligibilityRules: [
      'registered acronym with a distinct expansion (2–7 acronym letters)',
      'declared costs present and ≤ €20,000,000',
    ],
    costCapNote:
      'Declared figures above €20,000,000 are implausible as interest-representation costs. Non-commercial registrants (universities, public broadcasters, research institutes, NGOs) declare their whole annual organisation budget in the financial section, so outliers such as a public broadcaster\u2019s €877,000,000 are excluded from the question bank.',
    disclaimer: 'All figures are self-declared by registrants and have not been independently verified. Organisations declare costs in bands below €100,000 or as exact/approximate amounts above.',
    questions: questions.map((q) => ({
      id: q.id,
      acronym: q.acronym,
      correctName: q.correctName,
      registerId: q.registerId,
      registerUrl: q.registerUrl,
      snapshotDate: q.snapshotDate,
      budgetBand: q.hints.budgetBand,
      country: q.hints.country,
      category: q.hints.category,
    })),
  };

  const bank = { snapshotDate, generatedFrom: 'EU Transparency Register ODP export', questions };

  const outBank = path.join(ROOT, 'src/data/question-bank.json');
  const outProv = path.join(ROOT, 'data/provenance.json');
  const outNames = path.join(ROOT, 'data/real-names.json');
  fs.writeFileSync(outNames, JSON.stringify({ snapshotDate, realNames, realAcronyms: realAcronymNames }, null, 0) + '\n');
  fs.mkdirSync(path.dirname(outBank), { recursive: true });
  fs.mkdirSync(path.dirname(outProv), { recursive: true });
  fs.writeFileSync(outBank, JSON.stringify(bank, null, 2) + '\n');
  fs.writeFileSync(outProv, JSON.stringify(provenance, null, 2) + '\n');
  console.log(`Wrote ${outBank} and ${outProv}`);
}

main();
