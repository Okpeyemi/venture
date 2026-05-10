/**
 * Map of common country name variants to ISO 3166-1 alpha-2 codes.
 * Built from the values seen in investorlist.com exports + the most frequent
 * spellings/aliases. Lookup is case-insensitive after normalization.
 *
 * NOT exhaustive — covers ~95% of investor data. Unmapped values stay as the
 * original string in the row's raw jsonb for later remediation.
 */
const RAW: Record<string, string> = {
  // Already-ISO2 inputs (idempotent)
  'us': 'US', 'usa': 'US', 'united states': 'US', 'united states of america': 'US',
  'gb': 'GB', 'uk': 'GB', 'united kingdom': 'GB', 'great britain': 'GB', 'england': 'GB', 'scotland': 'GB',
  'fr': 'FR', 'france': 'FR',
  'de': 'DE', 'germany': 'DE', 'deutschland': 'DE',
  'es': 'ES', 'spain': 'ES', 'españa': 'ES',
  'it': 'IT', 'italy': 'IT', 'italia': 'IT',
  'nl': 'NL', 'netherlands': 'NL', 'holland': 'NL',
  'be': 'BE', 'belgium': 'BE',
  'ch': 'CH', 'switzerland': 'CH', 'suisse': 'CH',
  'at': 'AT', 'austria': 'AT', 'österreich': 'AT',
  'se': 'SE', 'sweden': 'SE', 'sverige': 'SE',
  'no': 'NO', 'norway': 'NO',
  'dk': 'DK', 'denmark': 'DK', 'danmark': 'DK',
  'fi': 'FI', 'finland': 'FI',
  'ie': 'IE', 'ireland': 'IE',
  'pt': 'PT', 'portugal': 'PT',
  'pl': 'PL', 'poland': 'PL',
  'cz': 'CZ', 'czech republic': 'CZ', 'czechia': 'CZ',
  'gr': 'GR', 'greece': 'GR',
  'lu': 'LU', 'luxembourg': 'LU',
  'is': 'IS', 'iceland': 'IS',
  'ee': 'EE', 'estonia': 'EE',
  'lv': 'LV', 'latvia': 'LV',
  'lt': 'LT', 'lithuania': 'LT',
  'hu': 'HU', 'hungary': 'HU',
  'ro': 'RO', 'romania': 'RO',
  'bg': 'BG', 'bulgaria': 'BG',
  'sk': 'SK', 'slovakia': 'SK',
  'si': 'SI', 'slovenia': 'SI',
  'hr': 'HR', 'croatia': 'HR',
  'rs': 'RS', 'serbia': 'RS',
  'ua': 'UA', 'ukraine': 'UA',
  'ru': 'RU', 'russia': 'RU',
  'tr': 'TR', 'turkey': 'TR', 'türkiye': 'TR',

  'ca': 'CA', 'canada': 'CA',
  'mx': 'MX', 'mexico': 'MX', 'méxico': 'MX',
  'br': 'BR', 'brazil': 'BR', 'brasil': 'BR',
  'ar': 'AR', 'argentina': 'AR',
  'cl': 'CL', 'chile': 'CL',
  'co': 'CO', 'colombia': 'CO',
  'pe': 'PE', 'peru': 'PE',

  'cn': 'CN', 'china': 'CN', 'people\'s republic of china': 'CN',
  'hk': 'HK', 'hong kong': 'HK',
  'tw': 'TW', 'taiwan': 'TW',
  'jp': 'JP', 'japan': 'JP',
  'kr': 'KR', 'south korea': 'KR', 'korea': 'KR', 'republic of korea': 'KR',
  'in': 'IN', 'india': 'IN',
  'sg': 'SG', 'singapore': 'SG',
  'id': 'ID', 'indonesia': 'ID',
  'my': 'MY', 'malaysia': 'MY',
  'th': 'TH', 'thailand': 'TH',
  'vn': 'VN', 'vietnam': 'VN', 'viet nam': 'VN',
  'ph': 'PH', 'philippines': 'PH',
  'ae': 'AE', 'united arab emirates': 'AE', 'uae': 'AE', 'emirates': 'AE',
  'sa': 'SA', 'saudi arabia': 'SA', 'ksa': 'SA',
  'qa': 'QA', 'qatar': 'QA',
  'kw': 'KW', 'kuwait': 'KW',
  'bh': 'BH', 'bahrain': 'BH',
  'om': 'OM', 'oman': 'OM',
  'il': 'IL', 'israel': 'IL',
  'eg': 'EG', 'egypt': 'EG',
  'ma': 'MA', 'morocco': 'MA',
  'tn': 'TN', 'tunisia': 'TN',
  'za': 'ZA', 'south africa': 'ZA',
  'ng': 'NG', 'nigeria': 'NG',
  'ke': 'KE', 'kenya': 'KE',
  'gh': 'GH', 'ghana': 'GH',
  'ci': 'CI', 'ivory coast': 'CI', 'côte d\'ivoire': 'CI', 'cote d\'ivoire': 'CI',
  'au': 'AU', 'australia': 'AU',
  'nz': 'NZ', 'new zealand': 'NZ',
};

const TABLE: Record<string, string> = Object.fromEntries(
  Object.entries(RAW).map(([k, v]) => [k.toLowerCase().trim(), v]),
);

export function toISO2(input: string | null | undefined): string | null {
  if (!input) return null;
  const key = input.toLowerCase().trim();
  if (!key) return null;
  return TABLE[key] ?? null;
}

/** Returns true if the input is already a known ISO2 code (regardless of case). */
export function isISO2(input: string): boolean {
  return Object.values(TABLE).includes(input.toUpperCase());
}
