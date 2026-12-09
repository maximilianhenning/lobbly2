// The FAKE corpus generator (build-brief §4).
//
// Fakes are assembled from a closed, hand-curated vocabulary of generic
// sector, craft and actor terms — never from mutated real register names.
// Brand names and personal names cannot enter by construction. Every
// candidate is then checked against the full REAL corpus (see lib/text.mjs)
// and discarded if it collides or near-collides with any registered name or
// acronym; the generator regenerates deterministically from the seed.
//
// Texture families mirror the real register: "European … Federation",
// "Union of European …", "Conseil Européen des…", German-Verband textures,
// "The … Initiative", "European Bureau for …". Mundane sectors are mixed with
// deliberately delightful ones (funicular railways, accordion makers) because
// the real register contains both. Subjects gain a deterministic modifier
// layer (Alpine, Baltic, Organic, Artisanal… / French regional suffixes) so
// the corpus reaches ~1800 distinct, non-samey names.

import { coreNorm, contentWords } from './text.mjs';
import { mulberry32, hashSeed, pickWeighted } from './rng.mjs';
import { SECTORS } from './sectors.mjs';

export { SECTORS };

// ── Vocabulary ─────────────────────────────────────────────────────────────
// EN actor subjects: plural actor phrases. [phrase, sector, delightful]

const EN_ACTORS = [
  // Agriculture and food
  ['Dairy Processors', 'Agriculture and food', false],
  ['Poultry Farmers', 'Agriculture and food', false],
  ['Grain Traders', 'Agriculture and food', false],
  ['Seed Breeders', 'Agriculture and food', false],
  ['Wine Growers', 'Agriculture and food', false],
  ['Cereal Millers', 'Agriculture and food', false],
  ['Sugar Refiners', 'Agriculture and food', false],
  ['Cattle Breeders', 'Agriculture and food', false],
  ['Fruit Juice Packers', 'Agriculture and food', false],
  ['Olive Oil Pressers', 'Agriculture and food', false],
  ['Beekeepers', 'Agriculture and food', false],
  ['Farm Machinery Dealers', 'Agriculture and food', false],
  ['Fish Farmers', 'Agriculture and food', false],
  ['Herb Growers', 'Agriculture and food', false],
  ['Hop Farmers', 'Agriculture and food', false],
  ['Fruit Growers', 'Agriculture and food', false],
  ['Vegetable Canners', 'Agriculture and food', false],
  ['Florists', 'Agriculture and food', false],
  ['Fruit Packers', 'Agriculture and food', false],
  ['Vegetable Growers', 'Agriculture and food', false],
  ['Meat Processors', 'Agriculture and food', false],
  ['Poultry Processors', 'Agriculture and food', false],
  ['Fish Processors', 'Agriculture and food', false],
  ['Olive Growers', 'Agriculture and food', false],
  ['Potato Growers', 'Agriculture and food', false],
  ['Berry Growers', 'Agriculture and food', false],
  ['Feed Suppliers', 'Agriculture and food', false],
  ['Agricultural Cooperatives', 'Agriculture and food', false],
  ['Irrigation Equipment Suppliers', 'Agriculture and food', false],
  ['Greenhouse Builders', 'Agriculture and food', false],
  ['Asparagus Growers', 'Agriculture and food', true],
  ['Truffle Hunters', 'Agriculture and food', true],
  ['Snail Farmers', 'Agriculture and food', true],
  ['Oyster Farmers', 'Agriculture and food', true],
  ['Eel Smokers', 'Agriculture and food', true],
  ['Goat Cheese Makers', 'Agriculture and food', true],
  ['Saffron Cultivators', 'Agriculture and food', true],
  ['Chestnut Producers', 'Agriculture and food', true],
  ['Mushroom Foragers', 'Agriculture and food', true],
  ['Cider Makers', 'Agriculture and food', true],
  ['Christmas Tree Growers', 'Agriculture and food', true],
  ['Alpine Shepherds', 'Agriculture and food', true],
  ['Sheep Shearers', 'Agriculture and food', true],
  ['Honey Packers', 'Agriculture and food', true],
  // Health and chemicals
  ['Pharmaceutical Wholesalers', 'Health and chemicals', false],
  ['Community Pharmacists', 'Health and chemicals', false],
  ['Dental Laboratories', 'Health and chemicals', false],
  ['Clinical Chemists', 'Health and chemicals', false],
  ['Vitamin Suppliers', 'Health and chemicals', false],
  ['Disinfectant Producers', 'Health and chemicals', false],
  ['Cosmetics Ingredient Suppliers', 'Health and chemicals', false],
  ['Hearing Aid Fitters', 'Health and chemicals', false],
  ['Opticians', 'Health and chemicals', false],
  ['Medical Equipment Leasing Firms', 'Health and chemicals', false],
  ['Physiotherapists', 'Health and chemicals', false],
  ['Midwives', 'Health and chemicals', false],
  ['Veterinary Clinics', 'Health and chemicals', false],
  ['Aged Care Providers', 'Health and chemicals', false],
  ['Medical Congress Organisers', 'Health and chemicals', false],
  ['Laboratory Technicians', 'Health and chemicals', false],
  ['Care Homes', 'Health and chemicals', false],
  ['Pharmacy Chains', 'Health and chemicals', false],
  ['Soap Boilers', 'Health and chemicals', true],
  ['Perfume Blenders', 'Health and chemicals', true],
  ['Wig Makers', 'Health and chemicals', true],
  ['Leech Breeders', 'Health and chemicals', true],
  // Digital, culture and media
  ['Software Publishers', 'Digital, culture and media', false],
  ['Broadband Providers', 'Digital, culture and media', false],
  ['Data Centre Operators', 'Digital, culture and media', false],
  ['Electronics Retailers', 'Digital, culture and media', false],
  ['Film Distributors', 'Digital, culture and media', false],
  ['Cable Network Operators', 'Digital, culture and media', false],
  ['Independent Radio Stations', 'Digital, culture and media', false],
  ['Regional Newspapers', 'Digital, culture and media', false],
  ['Telecommunications Equipment Manufacturers', 'Digital, culture and media', false],
  ['Market Research Agencies', 'Digital, culture and media', false],
  ['Animation Studios', 'Digital, culture and media', false],
  ['Press Agencies', 'Digital, culture and media', false],
  ['Recording Studios', 'Digital, culture and media', false],
  ['Photography Agencies', 'Digital, culture and media', false],
  ['Publishing Houses', 'Digital, culture and media', false],
  ['Game Studios', 'Digital, culture and media', false],
  ['Punch Card Archivists', 'Digital, culture and media', true],
  ['Morse Code Operators', 'Digital, culture and media', true],
  ['Typewriter Repairers', 'Digital, culture and media', true],
  ['Puppet Theatres', 'Digital, culture and media', true],
  ['Carillon Players', 'Digital, culture and media', true],
  ['Brass Bands', 'Digital, culture and media', true],
  ['Folk Dance Instructors', 'Digital, culture and media', true],
  ['Street Organ Restorers', 'Digital, culture and media', true],
  ['Village Cinemas', 'Digital, culture and media', true],
  ['Choir Associations', 'Digital, culture and media', true],
  // Energy and climate
  ['Offshore Wind Developers', 'Energy and climate', false],
  ['Solar Panel Installers', 'Energy and climate', false],
  ['Heat Pump Manufacturers', 'Energy and climate', false],
  ['District Heating Operators', 'Energy and climate', false],
  ['Hydrogen Suppliers', 'Energy and climate', false],
  ['Geothermal Producers', 'Energy and climate', false],
  ['Wind Turbine Technicians', 'Energy and climate', false],
  ['Carbon Market Traders', 'Energy and climate', false],
  ['Power Traders', 'Energy and climate', false],
  ['Pellet Stove Retailers', 'Energy and climate', false],
  ['Insulation Installers', 'Energy and climate', false],
  ['Boiler Manufacturers', 'Energy and climate', false],
  ['Energy Auditors', 'Energy and climate', false],
  ['Smart Meter Installers', 'Energy and climate', false],
  ['Candle Makers', 'Energy and climate', true],
  ['Charcoal Burners', 'Energy and climate', true],
  ['Windmill Restorers', 'Energy and climate', true],
  ['Oil Lamp Collectors', 'Energy and climate', true],
  // Transport
  ['Rail Freight Operators', 'Transport', false],
  ['Inland Waterway Carriers', 'Transport', false],
  ['Port Terminal Operators', 'Transport', false],
  ['Coach Tour Operators', 'Transport', false],
  ['Driving Schools', 'Transport', false],
  ['Short-Sea Carriers', 'Transport', false],
  ['Airport Ground Handlers', 'Transport', false],
  ['Bicycle Manufacturers', 'Transport', false],
  ['Taxi Cooperatives', 'Transport', false],
  ['Motorway Service Area Operators', 'Transport', false],
  ['Fleet Managers', 'Transport', false],
  ['Courier Services', 'Transport', false],
  ['Car Sharing Operators', 'Transport', false],
  ['Parking Garage Operators', 'Transport', false],
  ['Road Hauliers', 'Transport', false],
  ['Maritime Pilots', 'Transport', false],
  ['Railway Signalling Engineers', 'Transport', false],
  ['Shipping Agents', 'Transport', false],
  ['Vehicle Inspectors', 'Transport', false],
  ['Delivery Cyclists', 'Transport', true],
  ['Ship Chandlers', 'Transport', true],
  ['Towpath Restoration Groups', 'Transport', true],
  ['Barge Operators', 'Transport', true],
  ['Canal Boat Holidays Operators', 'Transport', true],
  ['Funicular Railway Operators', 'Transport', true],
  ['Canal Lock Keepers', 'Transport', true],
  ['Drawbridge Operators', 'Transport', true],
  ['Cable Car Mechanics', 'Transport', true],
  ['Horse-Drawn Carriage Operators', 'Transport', true],
  ['Heritage Railway Volunteers', 'Transport', true],
  ['Vintage Tram Restorers', 'Transport', true],
  ['Alpine Hut Keepers', 'Transport', true],
  ['Mountain Guides', 'Transport', true],
  ['Lighthouse Keepers', 'Transport', true],
  ['Ferry Crew Training Schools', 'Transport', true],
  // Finance
  ['Pension Fund Managers', 'Finance', false],
  ['Insurance Intermediaries', 'Finance', false],
  ['Credit Unions', 'Finance', false],
  ['Payment Institutions', 'Finance', false],
  ['Securities Custodians', 'Finance', false],
  ['Currency Exchange Offices', 'Finance', false],
  ['Microfinance Providers', 'Finance', false],
  ['Occupational Pension Schemes', 'Finance', false],
  ['Actuarial Consultancies', 'Finance', false],
  ['Stockbrokers', 'Finance', false],
  ['Fund Administrators', 'Finance', false],
  ['Tax Advisers', 'Finance', false],
  ['Leasing Companies', 'Finance', false],
  ['Asset Managers', 'Finance', false],
  ['Payment Card Issuers', 'Finance', false],
  ['Pawnbrokers', 'Finance', true],
  ['Coin Dealers', 'Finance', true],
  ['Banknote Collectors', 'Finance', true],
  ['Piggy Bank Manufacturers', 'Finance', true],
  // Industry and manufacturing
  ['Steel Stockholders', 'Industry and manufacturing', false],
  ['Machine Tool Builders', 'Industry and manufacturing', false],
  ['Cement Kiln Operators', 'Industry and manufacturing', false],
  ['Glass Container Manufacturers', 'Industry and manufacturing', false],
  ['Adhesive Manufacturers', 'Industry and manufacturing', false],
  ['Rubber Product Makers', 'Industry and manufacturing', false],
  ['Precision Engineering Workshops', 'Industry and manufacturing', false],
  ['Foundries', 'Industry and manufacturing', false],
  ['Paper Makers', 'Industry and manufacturing', false],
  ['Paint and Coatings Producers', 'Industry and manufacturing', false],
  ['Metal Traders', 'Industry and manufacturing', false],
  ['Timber Merchants', 'Industry and manufacturing', false],
  ['Wood Processors', 'Industry and manufacturing', false],
  ['Furniture Makers', 'Industry and manufacturing', false],
  ['Ceramic Tile Manufacturers', 'Industry and manufacturing', false],
  ['Crane Operators', 'Industry and manufacturing', false],
  ['Ball Bearing Manufacturers', 'Industry and manufacturing', false],
  ['Fastener Producers', 'Industry and manufacturing', false],
  ['Hand Tool Manufacturers', 'Industry and manufacturing', false],
  ['Hydraulic Equipment Makers', 'Industry and manufacturing', false],
  ['Accordion Makers', 'Industry and manufacturing', true],
  ['Bell Founders', 'Industry and manufacturing', true],
  ['Organ Builders', 'Industry and manufacturing', true],
  ['Violin Bow Makers', 'Industry and manufacturing', true],
  ['Coopers', 'Industry and manufacturing', true],
  ['Umbrella Manufacturers', 'Industry and manufacturing', true],
  ['Button Makers', 'Industry and manufacturing', true],
  ['Rope Makers', 'Industry and manufacturing', true],
  ['Sailmakers', 'Industry and manufacturing', true],
  ['Chimney Sweeps', 'Industry and manufacturing', true],
  ['Wicker Weavers', 'Industry and manufacturing', true],
  ['Clog Makers', 'Industry and manufacturing', true],
  ['Peat Cutters', 'Industry and manufacturing', true],
  ['Needle Manufacturers', 'Industry and manufacturing', true],
  ['Sieve Makers', 'Industry and manufacturing', true],
  ['Village Blacksmiths', 'Industry and manufacturing', true],
  ['Watchmakers', 'Industry and manufacturing', true],
  ['Pewter Founders', 'Industry and manufacturing', true],
  ['Brush Makers', 'Industry and manufacturing', true],
  ['Broom Makers', 'Industry and manufacturing', true],
  ['Wood Turners', 'Industry and manufacturing', true],
  // Environment and water
  ['Wastewater Treatment Operators', 'Environment and water', false],
  ['Drinking Water Suppliers', 'Environment and water', false],
  ['Recycling Plant Operators', 'Environment and water', false],
  ['Landfill Gas Operators', 'Environment and water', false],
  ['Flood Risk Consultants', 'Environment and water', false],
  ['Coastal Protection Engineers', 'Environment and water', false],
  ['Sewer Network Operators', 'Environment and water', false],
  ['Reservoir Managers', 'Environment and water', false],
  ['Air Quality Consultants', 'Environment and water', false],
  ['Peatland Restorers', 'Environment and water', true],
  ['Ketchup Packet Recyclers', 'Environment and water', true],
  ['Dry Stone Wall Builders', 'Environment and water', true],
  ['Thatchers', 'Environment and water', true],
  ['Reed Cutters', 'Environment and water', true],
  ['Fountain Keepers', 'Environment and water', true],
  ['Pond Dredgers', 'Environment and water', true],
  ['Hedgerow Restorers', 'Environment and water', true],
  // Trade and consumers
  ['Wholesale Traders', 'Trade and consumers', false],
  ['Consumer Testing Laboratories', 'Trade and consumers', false],
  ['Fair Trade Importers', 'Trade and consumers', false],
  ['Customs Brokers', 'Trade and consumers', false],
  ['Online Marketplaces', 'Trade and consumers', false],
  ['Parcel Locker Operators', 'Trade and consumers', false],
  ['Supermarkets', 'Trade and consumers', false],
  ['Grocery Wholesalers', 'Trade and consumers', false],
  ['Franchise Operators', 'Trade and consumers', false],
  ['Street Food Vendors', 'Trade and consumers', true],
  ['Duty-Free Retailers', 'Trade and consumers', true],
  ['Vending Machine Operators', 'Trade and consumers', true],
  ['Auctioneers', 'Trade and consumers', true],
  ['Holiday Home Renters', 'Trade and consumers', true],
  ['Christmas Market Organisers', 'Trade and consumers', true],
  ['Souvenir Stallholders', 'Trade and consumers', true],
  // Employment and professions
  ['Temporary Staffing Agencies', 'Employment and professions', false],
  ['Executive Search Consultants', 'Employment and professions', false],
  ['Labour Law Practitioners', 'Employment and professions', false],
  ['Freelance Translators', 'Employment and professions', false],
  ['Court Interpreters', 'Employment and professions', false],
  ['Occupational Physicians', 'Employment and professions', false],
  ['Facility Managers', 'Employment and professions', false],
  ['Night Workers', 'Employment and professions', true],
  ['Bell Ringers', 'Employment and professions', true],
  ['Lightning Rod Installers', 'Employment and professions', true],
  ['Sommeliers', 'Employment and professions', true],
  // Education and research
  ['Business Schools', 'Education and research', false],
  ['Student Exchange Providers', 'Education and research', false],
  ['Technology Transfer Offices', 'Education and research', false],
  ['Vocational Trainers', 'Education and research', false],
  ['Research Librarians', 'Education and research', false],
  ['University Administrators', 'Education and research', false],
  ['Science Museums', 'Education and research', false],
  ['Private Language Schools', 'Education and research', false],
  ['Astronomy Clubs', 'Education and research', true],
  ['Fossil Collectors', 'Education and research', true],
  ['Chess Clubs', 'Education and research', true],
  ['School Orchestra Conductors', 'Education and research', true],
  // Civil society and regions
  ['Rural Development Networks', 'Civil society and regions', false],
  ['Volunteer Centres', 'Civil society and regions', false],
  ['Neighbourhood Associations', 'Civil society and regions', false],
  ['Mountain Communities', 'Civil society and regions', false],
  ['Island Communities', 'Civil society and regions', false],
  ['Cross-Border Workers', 'Civil society and regions', false],
  ['Town Twinning Committees', 'Civil society and regions', true],
  ['Volunteer Fire Brigades', 'Civil society and regions', true],
  ['Mountain Village Mayors', 'Civil society and regions', true],
  ['Carnival Associations', 'Civil society and regions', true],
  ['Folklore Societies', 'Civil society and regions', true],
  ['Community Foundations', 'Civil society and regions', false],
  ['Social Enterprises', 'Civil society and regions', false],
  ['Housing Associations', 'Civil society and regions', false],
  ['Seniors Associations', 'Civil society and regions', false],
];

// EN topic subjects: singular themes. [phrase, sector, delightful]
const EN_TOPICS = [
  ['Standardisation', 'Industry and manufacturing', false],
  ['Accreditation', 'Industry and manufacturing', false],
  ['Metrology', 'Industry and manufacturing', false],
  ['Packaging', 'Industry and manufacturing', false],
  ['Craftsmanship', 'Industry and manufacturing', false],
  ['Apprenticeships', 'Industry and manufacturing', false],
  ['Waterways', 'Transport', false],
  ['Winter Maintenance', 'Transport', false],
  ['Small Harbours', 'Transport', false],
  ['Inland Ports', 'Transport', false],
  ['Coastal Shipping', 'Transport', false],
  ['Historic Vehicles', 'Transport', false],
  ['Rural Tourism', 'Transport', false],
  ['Hiking Trails', 'Transport', false],
  ['Flood Protection', 'Environment and water', false],
  ['Landscape Conservation', 'Environment and water', false],
  ['Night Skies', 'Environment and water', true],
  ['Bee Health', 'Agriculture and food', false],
  ['Soil Health', 'Agriculture and food', false],
  ['Mountain Agriculture', 'Agriculture and food', false],
  ['Food Quality', 'Agriculture and food', false],
  ['Vocational Skills', 'Education and research', false],
  ['Heritage Crafts', 'Education and research', false],
  ['Industrial Heritage', 'Education and research', false],
  ['Community Gardening', 'Civil society and regions', false],
  ['Village Renewal', 'Civil society and regions', true],
];

// EN modifier layer — composes with actor subjects for corpus depth while
// staying in the real register's texture ("Baltic Eel Smokers" reads exactly
// like something registered in a Brussels office park).
const EN_GEO_MODS = ['Alpine', 'Baltic', 'Mediterranean', 'Nordic', 'Atlantic', 'Iberian', 'Carpathian', 'Danubian', 'Tyrolean', 'Highland', 'Island', 'Coastal', 'Urban', 'Aegean', 'Adriatic'];
const EN_FOOD_MODS = ['Organic', 'Artisanal', 'Traditional'];
const EN_ANY_MODS = ['Traditional', 'Independent', 'Historic'];

// FR subjects: phrases carrying their article/preposition ("de l'Eau",
// "des Transports"), used directly after the head noun — the same pattern the
// real register shows ("Conseil Européen de l'Industrie…").
// [phrase, sector, delightful]
const FR_SUBJECTS = [
  ["de l'Industrie Chimique", 'Health and chemicals', false],
  ['des Produits Pharmaceutiques', 'Health and chemicals', false],
  ['des Laboratoires Dentaires', 'Health and chemicals', false],
  ['des Parfumeurs', 'Health and chemicals', true],
  ["de l'Agriculture", 'Agriculture and food', false],
  ['des Producteurs Laitiers', 'Agriculture and food', false],
  ['des Céréaliers', 'Agriculture and food', false],
  ['de la Viticulture', 'Agriculture and food', false],
  ['des Apiculteurs', 'Agriculture and food', false],
  ['des Horticulteurs', 'Agriculture and food', false],
  ['des Producteurs d’Asperges', 'Agriculture and food', true],
  ['des Producteurs de Truffes', 'Agriculture and food', true],
  ['des Bergers Alpins', 'Agriculture and food', true],
  ['des Vignerons de Montagne', 'Agriculture and food', true],
  ['des Fabricants de Moutarde', 'Agriculture and food', true],
  ['des Escargotiers', 'Agriculture and food', true],
  ['des Transports', 'Transport', false],
  ['de la Navigation Intérieure', 'Transport', false],
  ['des Ports', 'Transport', false],
  ['de la Logistique', 'Transport', false],
  ['du Tourisme', 'Transport', false],
  ['des Bateliers', 'Transport', true],
  ['des Éclusiers', 'Transport', true],
  ['des Gardiens de Phares', 'Transport', true],
  ['des Mécaniciens de Télécabines', 'Transport', true],
  ["de l'Énergie", 'Energy and climate', false],
  ['des Énergies Renouvelables', 'Energy and climate', false],
  ['des Fabricants de Bougies', 'Energy and climate', true],
  ['des Charbonniers', 'Energy and climate', true],
  ['de la Microfinance', 'Finance', false],
  ["des Courtiers d'Assurance", 'Finance', false],
  ['des Experts-Comptables', 'Finance', false],
  ['des Brokers en Douanes', 'Finance', false],
  ['des Collectionneurs de Billets', 'Finance', true],
  ["de l'Environnement", 'Environment and water', false],
  ["de l'Eau", 'Environment and water', false],
  ['des Déchets', 'Environment and water', false],
  ['du Recyclage', 'Environment and water', false],
  ['des Fontainiers', 'Environment and water', true],
  ['des Roseaux', 'Environment and water', true],
  ['des Normes', 'Industry and manufacturing', false],
  ['de la Métrologie', 'Industry and manufacturing', false],
  ["de l'Emballage", 'Industry and manufacturing', false],
  ['des Fabricants d’Accordéons', 'Industry and manufacturing', true],
  ['des Fabricants de Parapluies', 'Industry and manufacturing', true],
  ['des Facteurs d’Orgues', 'Industry and manufacturing', true],
  ['des Fabricants de Cloches', 'Industry and manufacturing', true],
  ['des Tonneliers', 'Industry and manufacturing', true],
  ['des Vanniers', 'Industry and manufacturing', true],
  ['des Couvreurs en Chaume', 'Industry and manufacturing', true],
  ['des Ramoneurs', 'Industry and manufacturing', true],
  ['des Horlogers', 'Industry and manufacturing', true],
  ['de la Formation Professionnelle', 'Education and research', false],
  ["des Écoles de Commerce", 'Education and research', false],
  ['de la Recherche', 'Education and research', false],
  ['des Bibliothécaires', 'Education and research', false],
  ['des Sonneurs de Carillons', 'Digital, culture and media', true],
  ['des Théâtres de Marionnettes', 'Digital, culture and media', true],
  ['des Orchestres de Rue', 'Digital, culture and media', true],
  ['des Métiers', 'Employment and professions', false],
  ['des Traducteurs Jurés', 'Employment and professions', false],
  ['des Marchés de Noël', 'Trade and consumers', true],
  ['des Comités de Jumelage', 'Civil society and regions', true],
  ['des Sapeurs-Pompiers Volontaires', 'Civil society and regions', true],
  ['des Maires de Villages', 'Civil society and regions', true],
  ['des Associations Carnavalesques', 'Civil society and regions', true],
];

// FR regional suffixes: appended to a share of FR subjects, exactly the way
// French organisations style themselves ("…des Producteurs d'Asperges des Alpes").
const FR_REGIONS = ['des Alpes', 'de Provence', 'de Bretagne', 'de Normandie', 'de Toscane', 'des Pyrénées', 'de Sardaigne', 'de Scandinavie', 'du Jura', "d'Auvergne", 'de Galice', "de l'Arctique"];

// DE subjects. [phrase, sector, delightful]
const DE_SUBJECTS = [
  ['Erneuerbare Energien', 'Energy and climate', false],
  ['Wasserkraft', 'Energy and climate', false],
  ['Wasserstoff', 'Energy and climate', false],
  ['Solarthermie', 'Energy and climate', false],
  ['Kerzenhersteller', 'Energy and climate', true],
  ['Bergbahnen', 'Transport', true],
  ['Seilbahnen', 'Transport', false],
  ['Sessellifte', 'Transport', true],
  ['Binnenschifffahrt', 'Transport', false],
  ['Seehäfen', 'Transport', false],
  ['Fährbetriebe', 'Transport', false],
  ['Fremdenverkehr', 'Transport', false],
  ['Leuchtturmwärter', 'Transport', true],
  ['Hüttenwirte', 'Transport', true],
  ['Bergführer', 'Transport', true],
  ['Berufsbildung', 'Education and research', false],
  ['Forschung', 'Education and research', false],
  ['Bibliotheken', 'Education and research', false],
  ['Volksbildungsarbeit', 'Education and research', false],
  ['Landwirtschaft', 'Agriculture and food', false],
  ['Weinbau', 'Agriculture and food', false],
  ['Molkereien', 'Agriculture and food', false],
  ['Käsereien', 'Agriculture and food', true],
  ['Imker', 'Agriculture and food', true],
  ['Pilzzüchter', 'Agriculture and food', true],
  ['Wanderschäfer', 'Agriculture and food', true],
  ['Hopfenbauern', 'Agriculture and food', true],
  ['Almwirtschaften', 'Agriculture and food', true],
  ['Biotechnologie', 'Health and chemicals', false],
  ['Medizintechnik', 'Health and chemicals', false],
  ['Seifenmacher', 'Health and chemicals', true],
  ['Baustoffe', 'Industry and manufacturing', false],
  ['Verpackung', 'Industry and manufacturing', false],
  ['Normung', 'Industry and manufacturing', false],
  ['Handwerk', 'Industry and manufacturing', false],
  ['Zinngießer', 'Industry and manufacturing', true],
  ['Orgelbauer', 'Industry and manufacturing', true],
  ['Glockengießer', 'Industry and manufacturing', true],
  ['Fassbinder', 'Industry and manufacturing', true],
  ['Korbflechter', 'Industry and manufacturing', true],
  ['Reetdachdecker', 'Industry and manufacturing', true],
  ['Seiler', 'Industry and manufacturing', true],
  ['Besenbinder', 'Industry and manufacturing', true],
  ['Hutmacher', 'Industry and manufacturing', true],
  ['Akkordeonbauer', 'Industry and manufacturing', true],
  ['Schornsteinfeger', 'Industry and manufacturing', true],
  ['Uhrmacher', 'Industry and manufacturing', true],
  ['Umwelttechnik', 'Environment and water', false],
  ['Trinkwasser', 'Environment and water', false],
  ['Abfallwirtschaft', 'Environment and water', false],
  ['Hochwasserschutz', 'Environment and water', false],
  ['Torfstecher', 'Environment and water', true],
  ['Finanzdienstleistungen', 'Finance', false],
  ['Genossenschaften', 'Employment and professions', false],
  ['Zeitungsverlage', 'Digital, culture and media', false],
  ['Buchhandlungen', 'Digital, culture and media', false],
  ['Puppentheater', 'Digital, culture and media', true],
  ['Chöre', 'Digital, culture and media', true],
  ['Karnevalsvereine', 'Digital, culture and media', true],
  ['Grenzregionen', 'Civil society and regions', false],
  ['Bergregionen', 'Civil society and regions', false],
  ['Landgemeinden', 'Civil society and regions', false],
  ['Städtepartnerschaften', 'Civil society and regions', true],
  ['Feuerwehren', 'Civil society and regions', true],
  ['Trachtenvereine', 'Civil society and regions', true],
];

// ── Template families ──────────────────────────────────────────────────────

const EN_ORG_TYPES = {
  assoc: ['Association', 'Federation', 'Confederation', 'Council', 'Union', 'League', 'Alliance'],
  forTopic: ['Bureau', 'Platform', 'Initiative', 'Forum', 'Network', 'Centre', 'Foundation', 'Association'],
};

const EN_FAMILIES = [
  { id: 'en-euro-actor', w: 3.0, build: (rng, actor) => `European ${actor.phrase} ${EN_ORG_TYPES.assoc[Math.floor(rng() * EN_ORG_TYPES.assoc.length)]}` },
  { id: 'en-org-of-actor', w: 3.0, build: (rng, actor) => `European ${['Federation', 'Confederation', 'Association', 'Council', 'Union'][Math.floor(rng() * 5)]} of ${actor.phrase}` },
  { id: 'en-org-for-topic', w: 1.4, build: (rng, topic) => `European ${EN_ORG_TYPES.forTopic[Math.floor(rng() * EN_ORG_TYPES.forTopic.length)]} for ${topic.phrase}` },
  { id: 'en-topic-initiative', w: 0.9, build: (rng, topic) => `The European ${topic.phrase} Initiative` },
  { id: 'en-union-of', w: 1.5, build: (rng, actor) => `Union of European ${actor.phrase}` },
  { id: 'en-council-of', w: 1.1, build: (rng, actor) => `Council of European ${actor.phrase}` },
  { id: 'en-association-of', w: 1.4, build: (rng, actor) => `Association of European ${actor.phrase}` },
  { id: 'en-confed-of-euro-actor', w: 1.1, build: (rng, actor) => `${['Confederation', 'Federation', 'Alliance'][Math.floor(rng() * 3)]} of European ${actor.phrase}` },
  { id: 'en-bureau-of', w: 0.7, build: (rng, topic) => `European Bureau of ${topic.phrase}` },
];

const FR_HEADS = ['Conseil Européen', 'Fédération Européenne', 'Confédération Européenne', 'Association Européenne', 'Comité Européen', 'Bureau Européen', 'Plateforme Européenne', 'Mouvement Européen'];
const FR_FAMILIES = [
  { id: 'fr-euro-head', w: 8.0, build: (rng, s) => `${FR_HEADS[Math.floor(rng() * FR_HEADS.length)]} ${s.phrase}` },
];

const DE_HEADS = ['Europäischer Verband für', 'Europäische Föderation für', 'Europäische Vereinigung für', 'Europäisches Büro für', 'Europäische Plattform für', 'Europäische Allianz für', 'Europäische Initiative für', 'Rat der europäischen'];
const DE_FAMILIES = [
  { id: 'de-euro-head', w: 6.0, build: (rng, s) => `${DE_HEADS[Math.floor(rng() * DE_HEADS.length)]} ${s.phrase}` },
];

const LANG_WEIGHTS = [['en', 0.75], ['fr', 0.18], ['de', 0.07]];

// Which EN families consume actor subjects vs topic subjects.
const EN_ACTOR_FAMILIES = EN_FAMILIES.filter((f) => !f.id.includes('topic') && f.id !== 'en-bureau-of');
const EN_TOPIC_FAMILIES = EN_FAMILIES.filter((f) => f.id.includes('topic') || f.id === 'en-bureau-of');

function poolsBySectorAndLang() {
  const pools = new Map();
  const add = (lang, item) => {
    const key = `${item.sector}|${lang}`;
    if (!pools.has(key)) pools.set(key, []);
    pools.get(key).push({ ...item, lang });
  };
  for (const [phrase, sector, delightful] of EN_ACTORS) add('en', { kind: 'actor', phrase, sector, delightful });
  for (const [phrase, sector, delightful] of EN_TOPICS) add('en', { kind: 'topic', phrase, sector, delightful });
  for (const [phrase, sector, delightful] of FR_SUBJECTS) add('fr', { kind: 'fr', phrase, sector, delightful });
  for (const [phrase, sector, delightful] of DE_SUBJECTS) add('de', { kind: 'de', phrase, sector, delightful });
  return pools;
}

function pickOne(arr, rng) {
  return arr && arr.length ? arr[Math.floor(rng() * arr.length)] : null;
}

// The real register is mostly mundane with delightful outliers; bias the
// English pools the same way (delightful ~1/3 of picks where both exist).
function pickEn(pool, rng) {
  if (!pool || !pool.length) return null;
  const mundane = pool.filter((p) => !p.delightful);
  const delightful = pool.filter((p) => p.delightful);
  if (!mundane.length) return pickOne(delightful, rng);
  if (!delightful.length) return pickOne(mundane, rng);
  return rng() < 0.66 ? pickOne(mundane, rng) : pickOne(delightful, rng);
}

// Compose the final subject phrase with a deterministic modifier layer.
function composeSubject(item, rng) {
  if (item.lang === 'en' && item.kind === 'actor') {
    if (rng() < 0.5) {
      const pool =
        item.sector === 'Agriculture and food'
          ? [...EN_GEO_MODS, ...EN_FOOD_MODS]
          : [...EN_GEO_MODS, ...EN_ANY_MODS];
      const mod = pool[Math.floor(rng() * pool.length)];
      if (!item.phrase.startsWith(mod + ' ')) return `${mod} ${item.phrase}`;
    }
    return item.phrase;
  }
  if (item.lang === 'fr' && rng() < 0.3) {
    const region = FR_REGIONS[Math.floor(rng() * FR_REGIONS.length)];
    if (!item.phrase.includes(region)) return `${item.phrase} ${region}`;
  }
  return item.phrase;
}

/**
 * Generate the deterministic fake corpus.
 *
 * @param {object} opts
 * @param {number} opts.seed — master seed; corpus is reproducible from it
 * @param {number} opts.target — corpus size to aim for (~1500–3000)
 * @param {Record<string, number>} opts.sectorQuotas — sector → share (0–1)
 * @param {string[]} opts.countries — claimed-country pool (drawn like the real corpus)
 * @param {(name: string) => object|null} opts.collides — probe against the REAL corpus
 */
export function generateFakes({ seed, target, sectorQuotas, countries, collides }) {
  const pools = poolsBySectorAndLang();
  const rng = mulberry32(hashSeed(seed, 'fakegen'));
  const sectorList = Object.entries(sectorQuotas).filter(([, w]) => w > 0);
  const fakes = [];
  const usedCores = new Set();
  const usedContentKeys = new Set();
  const stats = { attempts: 0, rejected: { collision: 0, dup: 0, quality: 0 } };

  const slotRng = (i, attempt) => mulberry32(hashSeed(seed, 'fake', i, attempt));

  for (let i = 0; i < target; i++) {
    const sector = pickWeighted(rng, sectorList);
    for (let attempt = 0; attempt < 60; attempt++) {
      const r = slotRng(i, attempt);
      stats.attempts++;
      // Pick a subject: preferred language for this sector, then any language
      // for this sector, then the preferred language in any sector.
      const lang = pickWeighted(r, LANG_WEIGHTS);
      let item = lang === 'en' ? pickEn(pools.get(`${sector}|en`), r) : pickOne(pools.get(`${sector}|${lang}`), r);
      if (!item) {
        const sameSector = LANG_WEIGHTS.flatMap(([l]) => pools.get(`${sector}|${l}`) ?? []);
        item = pickOne(sameSector, r);
      }
      if (!item) {
        const sameLang = [];
        for (const [key, arr] of pools) if (key.endsWith(`|${lang}`)) sameLang.push(...arr);
        item = pickOne(sameLang, r);
      }
      if (!item) break;
      const phrase = composeSubject(item, r);
      const families = item.lang === 'en' ? (item.kind === 'topic' ? EN_TOPIC_FAMILIES : EN_ACTOR_FAMILIES) : item.lang === 'fr' ? FR_FAMILIES : DE_FAMILIES;
      const family = pickWeighted(r, families.map((f) => [f, f.w]));
      let name = family.build(r, { ...item, phrase }).replace(/\s+/g, ' ').trim();
      if (item.lang === 'de' && /Rat der europäischen/i.test(name)) name = name.replace(/der europäischen/i, 'der Europäischen');
      // Quality gates before the collision probe.
      if (name.length < 14 || name.length > 90 || /\{|\}/.test(name) || /\b(\w+) \1\b/i.test(name)) { stats.rejected.quality++; continue; }
      const key = coreNorm(name);
      if (usedCores.has(key)) { stats.rejected.dup++; continue; }
      // Fakes must also not be trivial variations of each other.
      const sig = [...contentWords(name)].sort().join('|');
      if (usedContentKeys.has(sig)) { stats.rejected.dup++; continue; }
      const hit = collides(name);
      if (hit) { stats.rejected.collision++; continue; }
      usedCores.add(key);
      usedContentKeys.add(sig);
      const country = countries[Math.floor(r() * countries.length)] ?? 'BELGIUM';
      fakes.push({
        id: `fake-${String(fakes.length + 1).padStart(4, '0')}`,
        name,
        lang: item.lang,
        family: family.id,
        sector: item.sector,
        subject: phrase,
        delightful: !!item.delightful,
        country,
      });
      break;
    }
  }
  return { fakes, stats };
}

export const GENERATOR_PARAMS = {
  langMix: { en: 0.75, fr: 0.18, de: 0.07 },
  modifierLayer: {
    en: 'EN actor subjects gain one of 15 geographic/texture modifiers (Alpine, Baltic, Organic, Artisanal, …) with p=0.5',
    fr: 'FR subjects gain a regional suffix (des Alpes, de Provence, …) with p=0.3',
    de: 'no modifier layer (German compounds carry their own texture)',
  },
  families: [...EN_FAMILIES, ...FR_FAMILIES, ...DE_FAMILIES].map((f) => f.id),
  collisionCheck: 'every candidate probed against the full REAL corpus (exact/substring/edit/overlap, see lib/text.mjs) plus in-corpus uniqueness (normalised name and content-word signature)',
  brandsAndPeople: 'impossible by construction: names are assembled only from the closed hand-curated vocabulary above',
};
