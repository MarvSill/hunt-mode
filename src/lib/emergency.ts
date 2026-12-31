/**
 * Notrufnummern je nach Land. Das Land kommt aus der Zeitzone des Handys (stellt sich auf Reisen selbst um),
 * sonst aus der Spracheinstellung (z. B. de-CH). Unbekannt: 112, das geht mit dem Handy in den meisten Ländern.
 */
import { getLang, t } from '../i18n';

type Kind = 'police' | 'ambulance' | 'fire' | 'all';
export interface EmergencyNumber { n: string; kind: Kind }

const P = (n: string): EmergencyNumber => ({ n, kind: 'police' });
const A = (n: string): EmergencyNumber => ({ n, kind: 'ambulance' });
const F = (n: string): EmergencyNumber => ({ n, kind: 'fire' });
const G = (n: string): EmergencyNumber => ({ n, kind: 'all' });

/** Reihenfolge: Polizei, Rettung, allgemeiner Notruf, Feuerwehr. Angezeigt werden die ersten drei. */
const NUMBERS: Record<string, EmergencyNumber[]> = {
  CH: [P('117'), A('144'), G('112'), F('118')],
  LI: [P('117'), A('144'), G('112'), F('118')],
  DE: [P('110'), G('112')],
  AT: [P('133'), A('144'), G('112'), F('122')],
  FR: [P('17'), A('15'), G('112'), F('18')],
  MC: [P('17'), A('15'), G('112'), F('18')],
  IT: [G('112'), P('113'), A('118'), F('115')],
  SM: [G('112'), P('113'), A('118')],
  VA: [G('112'), P('113'), A('118')],
  ES: [G('112'), P('091')],
  AD: [G('112'), P('110'), A('118')],
  PT: [G('112')],
  BE: [G('112'), P('101')],
  NL: [G('112')],
  LU: [G('112'), P('113')],
  GB: [G('999'), G('112')],
  IE: [G('112'), G('999')],
  DK: [G('112')],
  SE: [G('112')],
  NO: [P('112'), A('113'), F('110')],
  FI: [G('112')],
  IS: [G('112')],
  EE: [G('112')], LV: [G('112')], LT: [G('112')],
  PL: [G('112'), P('997'), A('999')],
  CZ: [G('112'), P('158'), A('155')],
  SK: [G('112'), P('158'), A('155')],
  HU: [G('112')],
  SI: [G('112'), P('113')],
  HR: [G('112'), P('192')],
  RS: [P('192'), A('194'), G('112')],
  BA: [P('122'), A('124'), G('112')],
  ME: [P('122'), A('124'), G('112')],
  MK: [P('192'), A('194'), G('112')],
  AL: [P('129'), A('127'), G('112')],
  GR: [G('112'), P('100'), A('166')],
  CY: [G('112'), G('199')],
  MT: [G('112')],
  RO: [G('112')], BG: [G('112')], MD: [G('112')],
  TR: [G('112'), P('155')],
  UA: [P('102'), A('103'), G('112')],
  RU: [G('112'), P('102'), A('103')],
  US: [G('911')], CA: [G('911')], MX: [G('911')],
  BR: [P('190'), A('192'), F('193')],
  AR: [G('911'), A('107')],
  CL: [P('133'), A('131'), F('132')],
  CO: [G('123')],
  PE: [P('105'), A('106'), F('116')],
  AU: [G('000'), G('112')],
  NZ: [G('111')],
  JP: [P('110'), A('119')],
  KR: [P('112'), A('119')],
  CN: [P('110'), A('120'), F('119')],
  HK: [G('999'), G('112')],
  TW: [P('110'), A('119')],
  SG: [P('999'), A('995')],
  TH: [P('191'), A('1669')],
  IN: [G('112')],
  ID: [G('112'), P('110'), A('118')],
  PH: [G('911')],
  MY: [G('999'), G('112')],
  VN: [P('113'), A('115'), F('114')],
  AE: [P('999'), A('998'), F('997')],
  IL: [P('100'), A('101'), F('102')],
  EG: [P('122'), A('123'), F('180')],
  MA: [P('19'), A('15'), G('112')],
  TN: [P('197'), A('190'), F('198')],
  ZA: [P('10111'), A('10177'), G('112')],
  KE: [G('999'), G('112')],
};

/** Zeitzone → Land (die häufigsten; Zeitzonen mit nur einem Land). */
const ZONES: Record<string, string> = {
  'Europe/Zurich': 'CH', 'Europe/Vaduz': 'LI', 'Europe/Berlin': 'DE', 'Europe/Busingen': 'DE', 'Europe/Vienna': 'AT',
  'Europe/Paris': 'FR', 'Europe/Monaco': 'MC', 'Europe/Rome': 'IT', 'Europe/San_Marino': 'SM', 'Europe/Vatican': 'VA',
  'Europe/Madrid': 'ES', 'Atlantic/Canary': 'ES', 'Africa/Ceuta': 'ES', 'Europe/Andorra': 'AD', 'Europe/Lisbon': 'PT',
  'Atlantic/Madeira': 'PT', 'Atlantic/Azores': 'PT', 'Europe/Brussels': 'BE', 'Europe/Amsterdam': 'NL', 'Europe/Luxembourg': 'LU',
  'Europe/London': 'GB', 'Europe/Dublin': 'IE', 'Europe/Copenhagen': 'DK', 'Europe/Stockholm': 'SE', 'Europe/Oslo': 'NO',
  'Europe/Helsinki': 'FI', 'Atlantic/Reykjavik': 'IS', 'Europe/Tallinn': 'EE', 'Europe/Riga': 'LV', 'Europe/Vilnius': 'LT',
  'Europe/Warsaw': 'PL', 'Europe/Prague': 'CZ', 'Europe/Bratislava': 'SK', 'Europe/Budapest': 'HU', 'Europe/Ljubljana': 'SI',
  'Europe/Zagreb': 'HR', 'Europe/Belgrade': 'RS', 'Europe/Sarajevo': 'BA', 'Europe/Podgorica': 'ME', 'Europe/Skopje': 'MK',
  'Europe/Tirane': 'AL', 'Europe/Athens': 'GR', 'Asia/Nicosia': 'CY', 'Europe/Nicosia': 'CY', 'Europe/Malta': 'MT',
  'Europe/Bucharest': 'RO', 'Europe/Sofia': 'BG', 'Europe/Chisinau': 'MD', 'Europe/Istanbul': 'TR', 'Europe/Kyiv': 'UA',
  'Europe/Kiev': 'UA', 'Europe/Moscow': 'RU',
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Phoenix': 'US', 'America/Los_Angeles': 'US',
  'America/Anchorage': 'US', 'Pacific/Honolulu': 'US', 'America/Detroit': 'US', 'America/Toronto': 'CA', 'America/Vancouver': 'CA',
  'America/Montreal': 'CA', 'America/Edmonton': 'CA', 'America/Winnipeg': 'CA', 'America/Halifax': 'CA', 'America/Mexico_City': 'MX',
  'America/Cancun': 'MX', 'America/Tijuana': 'MX', 'America/Sao_Paulo': 'BR', 'America/Argentina/Buenos_Aires': 'AR',
  'America/Buenos_Aires': 'AR', 'America/Santiago': 'CL', 'America/Bogota': 'CO', 'America/Lima': 'PE',
  'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU', 'Australia/Brisbane': 'AU', 'Australia/Perth': 'AU', 'Australia/Adelaide': 'AU',
  'Pacific/Auckland': 'NZ', 'Asia/Tokyo': 'JP', 'Asia/Seoul': 'KR', 'Asia/Shanghai': 'CN', 'Asia/Hong_Kong': 'HK', 'Asia/Taipei': 'TW',
  'Asia/Singapore': 'SG', 'Asia/Bangkok': 'TH', 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Jakarta': 'ID', 'Asia/Makassar': 'ID',
  'Asia/Manila': 'PH', 'Asia/Kuala_Lumpur': 'MY', 'Asia/Ho_Chi_Minh': 'VN', 'Asia/Saigon': 'VN', 'Asia/Dubai': 'AE',
  'Asia/Jerusalem': 'IL', 'Asia/Tel_Aviv': 'IL', 'Africa/Cairo': 'EG', 'Africa/Casablanca': 'MA', 'Africa/Tunis': 'TN',
  'Africa/Johannesburg': 'ZA', 'Africa/Nairobi': 'KE',
};

/** UTC-Abstand einer Zeitzone jetzt, z. B. „GMT+1“. */
function offsetOf(zone: string): string | null {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(new Date())
      .find((x) => x.type === 'timeZoneName')?.value ?? null;
  } catch { return null; }
}

/**
 * Land des Handys. Zeitzone zuerst; gibt die Sprache ein Land an (de-CH → CH), das gerade die gleiche Uhrzeit hat,
 * gilt die Sprache (z. B. Schweiz mit Zeitzone Berlin). Auf Reisen in andere Zeitzonen gilt die Zeitzone. null = unbekannt.
 */
export function detectCountry(): string | null {
  let tz: string | null = null;
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { /* egal */ }
  const byZone = tz ? ZONES[tz] ?? null : null;
  const langs = typeof navigator !== 'undefined' ? [...(navigator.languages ?? []), navigator.language] : [];
  let byLang: string | null = null;
  for (const l of langs) {
    const m = /[-_]([A-Z]{2})\b/.exec(l ?? '');
    if (m && NUMBERS[m[1]]) { byLang = m[1]; break; }
  }
  if (byLang && byLang !== byZone && tz) {
    const zone = Object.keys(ZONES).find((z) => ZONES[z] === byLang);
    if (zone && offsetOf(zone) === offsetOf(tz)) return byLang;
  }
  return byZone ?? byLang;
}

/** Die (höchstens drei) Nummern für ein Land; unbekannt: 112. */
export function emergencyNumbers(country = detectCountry()): EmergencyNumber[] {
  const list = (country && NUMBERS[country]) || [G('112')];
  return list.slice(0, 3);
}

export function kindLabel(kind: Kind, country = detectCountry()): string {
  if (kind === 'police') return t('Polizei');
  if (kind === 'ambulance') return country === 'CH' || country === 'LI' ? t('Sanität') : t('Rettung');
  if (kind === 'fire') return t('Feuerwehr');
  return t('Notruf');
}

/** Name des Landes in der App-Sprache, z. B. „Schweiz“. */
export function countryName(country = detectCountry()): string | null {
  if (!country) return null;
  try { return new Intl.DisplayNames([getLang()], { type: 'region' }).of(country) ?? country; } catch { return country; }
}

/** Kurz für Texte: „117 (Polizei), 144 (Sanität) oder 112 (Notruf)“. */
export function emergencyText(country = detectCountry()): string {
  const parts = emergencyNumbers(country).map((x) => `${x.n} (${kindLabel(x.kind, country)})`);
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} ${t('oder')} ${parts[parts.length - 1]}`;
}
