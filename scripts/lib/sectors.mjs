// Sector taxonomy and record→sector mapping.
//
// The register's "fields of interest" are exported ALPHABETICALLY, so taking
// the first match would classify half the register as agriculture. Mapping
// therefore works in two passes:
//   1. Name signal — the earliest organisation-name word that matches a
//      sector keyword stem decides ("Transport and Environment" → Transport).
//   2. Interest fallback — the most sector-specific declared field of
//      interest wins; ties break alphabetically (deterministic).

export const SECTORS = [
  'Agriculture and food',
  'Health and chemicals',
  'Digital, culture and media',
  'Energy and climate',
  'Transport',
  'Finance',
  'Industry and manufacturing',
  'Environment and water',
  'Trade and consumers',
  'Employment and professions',
  'Education and research',
  'Civil society and regions',
  'General and cross-sector',
];

export const FALLBACK_SECTOR = 'General and cross-sector';

// Register fields of interest → sector, with specificity (higher wins).
// Names as they appear in the current register export ("Transport",
// "Maritime affairs and fisheries", "Economy, finance and the euro", …).
const INTEREST_MAP = {
  'Agriculture and rural development': ['Agriculture and food', 5],
  'Food safety': ['Agriculture and food', 5],
  'Maritime affairs and fisheries': ['Agriculture and food', 4],
  'Public health': ['Health and chemicals', 5],
  'Chemicals': ['Health and chemicals', 5],
  'Digital economy and society': ['Digital, culture and media', 5],
  'Culture and media': ['Digital, culture and media', 4],
  'Culture': ['Digital, culture and media', 4],
  'Communication': ['Digital, culture and media', 3],
  'Sport': ['Digital, culture and media', 3],
  'Energy': ['Energy and climate', 5],
  'Climate action': ['Energy and climate', 4],
  'Transport': ['Transport', 5],
  'Trans-European Networks': ['Transport', 4],
  'Economy, finance and the euro': ['Finance', 4],
  'Banking and financial services': ['Finance', 5],
  'Taxation': ['Finance', 3],
  'Budget': ['Finance', 2],
  'Fraud prevention': ['Finance', 2],
  'Business and industry': ['Industry and manufacturing', 2],
  'Single market': ['Industry and manufacturing', 2],
  'Environment': ['Environment and water', 5],
  'Trade': ['Trade and consumers', 3],
  'Consumers': ['Trade and consumers', 3],
  'Customs': ['Trade and consumers', 3],
  'Competition': ['Trade and consumers', 2],
  'Employment and social affairs': ['Employment and professions', 4],
  'Education and training': ['Education and research', 4],
  'Research and innovation': ['Education and research', 3],
  'Youth': ['Education and research', 3],
  'Justice and fundamental rights': ['Civil society and regions', 3],
  'Migration and asylum': ['Civil society and regions', 3],
  'Humanitarian aid and civil protection': ['Civil society and regions', 3],
  'Regional policy': ['Civil society and regions', 4],
  'External relations': ['Civil society and regions', 2],
  'International co-operation and development': ['Civil society and regions', 2],
  'European neighbourhood policy': ['Civil society and regions', 2],
  'Enlargement': ['Civil society and regions', 2],
  'Institutional affairs': ['Civil society and regions', 2],
  'Foreign affairs and security policy': ['Civil society and regions', 2],
  'Borders and security': ['Civil society and regions', 2],
};

export function sectorOfInterests(interests) {
  let best = null;
  let bestSpec = -1;
  for (const raw of interests ?? []) {
    const entry = INTEREST_MAP[String(raw).trim()];
    if (!entry) continue;
    const [sector, spec] = entry;
    if (spec > bestSpec || (spec === bestSpec && sector < best[0])) {
      best = [sector, spec];
      bestSpec = spec;
    }
  }
  return best ? best[0] : FALLBACK_SECTOR;
}

// Multi-word phrases checked against the normalised name first (word order
// matters: "trade union" is employment, "trade" alone is commerce).
const PHRASE_SIGNALS = [
  ['trade union', 'Employment and professions'],
  ['chamber of commerce', 'Trade and consumers'],
  ['central bank', 'Finance'],
  ['development bank', 'Finance'],
  ['savings bank', 'Finance'],
  ['commercial bank', 'Finance'],
  ['investment bank', 'Finance'],
  ['public health', 'Health and chemicals'],
  ['public transport', 'Transport'],
  ['animal welfare', 'Civil society and regions'],
  ['consumer protection', 'Trade and consumers'],
];

// Keyword stems per sector. Stems of 5+ chars match by prefix
// ("agricultur-" matches "Agricultural"); shorter ones match whole words only.
const NAME_SIGNALS = {
  'Transport': ['transport', 'mobility', 'rail', 'road', 'aviation', 'airline', 'airport', 'maritime', 'shipping', 'shipowner', 'port', 'cycling', 'cyclists', 'automotive', 'vehicle', 'logistics', 'freight', 'taxi', 'ferry', 'navig', 'waterway', 'tram', 'metro', 'coach', 'inland', 'binnenschiff', 'seilbahn', 'bergbahn'],
  'Energy and climate': ['energy', 'electricity', 'power', 'gas', 'oil', 'petroleum', 'renewable', 'solar', 'wind', 'hydrogen', 'nuclear', 'coal', 'heating', 'fuel', 'climate', 'decarbon', 'energie'],
  'Health and chemicals': ['health', 'medical', 'medicine', 'pharmaceutical', 'pharma', 'hospital', 'chemical', 'chemi', 'dental', 'patient', 'nursing', 'physician', 'doctor', 'vaccine', 'cosmetic', 'biotech', 'sante', 'gesundheit', 'arznei', 'hygiene'],
  'Agriculture and food': ['agricultur', 'farming', 'farmer', 'farm', 'food', 'agro', 'crop', 'livestock', 'dairy', 'fisher', 'aquacultur', 'wine', 'viti', 'forestr', 'forest', 'sugar', 'grain', 'seed', 'breeder', 'horticultur', 'beekeep', 'floricultur', 'landwirtschaft', 'ernahr', 'ernahrung', 'aliment', 'agricole', 'agraria', 'agricola'],
  'Finance': ['financ', 'bank', 'insurance', 'insurer', 'pension', 'investor', 'investment', 'saving', 'credit', 'securities', 'accounting', 'accountant', 'audit', 'actuar', 'payment', 'fintech', 'versicher', 'banque', 'banques', 'sparkasse'],
  'Industry and manufacturing': ['industry', 'industri', 'manufactur', 'steel', 'cement', 'glass', 'paper', 'textile', 'machinery', 'maschinen', 'engineer', 'foundr', 'metall', 'plastic', 'rubber', 'construction', 'building', 'packag', 'aerospace', 'defence', 'defense', 'mining', 'quarr', 'ceramic', 'print', 'furniture', 'business', 'entreprise', 'bau', 'handwerk', 'gewerbe'],
  'Digital, culture and media': ['digital', 'software', 'telecom', 'broadband', 'internet', 'online', 'media', 'film', 'cinema', 'radio', 'televis', 'press', 'newspaper', 'publish', 'cultur', 'kultur', 'music', 'musik', 'sport', 'gaming', 'video', 'data', 'ict', 'esports', 'advertis', 'kommunikation'],
  'Environment and water': ['environment', 'umwelt', 'water', 'wasser', 'wastewater', 'nature', 'ecolog', 'recycl', 'waste', 'abfall', 'circular', 'conservation', 'wildlife', 'pollution', 'peatland', 'reservoir'],
  'Trade and consumers': ['trade', 'handel', 'trading', 'consumer', 'verbraucher', 'retail', 'wholesale', 'commerce', 'commercial', 'shop', 'custom', 'fairtrade', 'market', 'marche', 'boutique'],
  'Employment and professions': ['employment', 'labour', 'labor', 'arbeit', 'worker', 'syndic', 'profession', 'lawyer', 'attorney', 'notar', 'architect', 'recruiter', 'recruitment', 'staffing', 'consultant', 'consultanc', 'interpreter', 'translator', 'sommelier', 'beschäftigung', 'beschaftigung', 'gewerkschaft'],
  'Education and research': ['education', 'school', 'universit', 'hochschul', 'student', 'teacher', 'teaching', 'training', 'ausbildung', 'research', 'forschung', 'academic', 'science', 'wissenschaft', 'scientific', 'college', 'vocational', 'learning', 'librar', 'museum', 'bildung', 'erasmus'],
  'Civil society and regions': ['citizen', 'civic', 'human', 'migration', 'refugee', 'asylum', 'humanitarian', 'charit', 'region', 'regional', 'cities', 'stadt', 'towns', 'municipal', 'local', 'village', 'gemeinde', 'social', 'sozial', 'society', 'volunteering', 'volunteer', 'equality', 'gender', 'disabled', 'disabilit', 'senior', 'elderly', 'children', 'grenzregion', 'bergregion'],
};

function normWords(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function sectorOfRecord(record) {
  const words = normWords(record.name);
  const flat = words.join(' ');
  for (const [phrase, sector] of PHRASE_SIGNALS) {
    if (flat.includes(phrase)) return sector;
  }
  // Earliest name word carrying a sector stem wins.
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    for (const [sector, stems] of Object.entries(NAME_SIGNALS)) {
      for (const stem of stems) {
        if (stem.length >= 5 ? w.startsWith(stem) : w === stem) return sector;
      }
    }
  }
  return sectorOfInterests(record.interests);
}
