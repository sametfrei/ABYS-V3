/**
 * Ülke kodu yardımcıları. ISO-3166 alpha-2 esas alınır; alpha-3 eşlemesi aşağıdaki tablodadır. Ülke adı → kod
 * çözümlemesi Intl.DisplayNames (İngilizce) + yaygın takma adlarla yapılır. Eşleşme yoksa ülke BİLİNMİYOR sayılır.
 */

const ISO3_TO_2_RAW =
  "AFG:AF ALB:AL DZA:DZ AND:AD AGO:AO ARG:AR ARM:AM AUS:AU AUT:AT AZE:AZ BHS:BS BHR:BH BGD:BD BLR:BY BEL:BE BLZ:BZ BEN:BJ BTN:BT " +
  "BOL:BO BIH:BA BWA:BW BRA:BR BRN:BN BGR:BG BFA:BF BDI:BI KHM:KH CMR:CM CAN:CA CPV:CV CAF:CF TCD:TD CHL:CL CHN:CN COL:CO COM:KM " +
  "COG:CG COD:CD CRI:CR CIV:CI HRV:HR CUB:CU CYP:CY CZE:CZ DNK:DK DJI:DJ DOM:DO ECU:EC EGY:EG SLV:SV GNQ:GQ ERI:ER EST:EE SWZ:SZ " +
  "ETH:ET FJI:FJ FIN:FI FRA:FR GAB:GA GMB:GM GEO:GE DEU:DE GHA:GH GRC:GR GTM:GT GIN:GN GNB:GW GUY:GY HTI:HT HND:HN HKG:HK HUN:HU " +
  "ISL:IS IND:IN IDN:ID IRN:IR IRQ:IQ IRL:IE ISR:IL ITA:IT JAM:JM JPN:JP JOR:JO KAZ:KZ KEN:KE PRK:KP KOR:KR KWT:KW KGZ:KG LAO:LA " +
  "LVA:LV LBN:LB LSO:LS LBR:LR LBY:LY LIE:LI LTU:LT LUX:LU MDG:MG MWI:MW MYS:MY MDV:MV MLI:ML MLT:MT MRT:MR MUS:MU MEX:MX MDA:MD " +
  "MCO:MC MNG:MN MNE:ME MAR:MA MOZ:MZ MMR:MM NAM:NA NPL:NP NLD:NL NZL:NZ NIC:NI NER:NE NGA:NG MKD:MK NOR:NO OMN:OM PAK:PK PAN:PA " +
  "PNG:PG PRY:PY PER:PE PHL:PH POL:PL PRT:PT QAT:QA ROU:RO RUS:RU RWA:RW SAU:SA SEN:SN SRB:RS SLE:SL SGP:SG SVK:SK SVN:SI SOM:SO " +
  "ZAF:ZA SSD:SS ESP:ES LKA:LK SDN:SD SUR:SR SWE:SE CHE:CH SYR:SY TWN:TW TJK:TJ TZA:TZ THA:TH TLS:TL TGO:TG TTO:TT TUN:TN TUR:TR " +
  "TKM:TM UGA:UG UKR:UA ARE:AE GBR:GB USA:US URY:UY UZB:UZ VEN:VE VNM:VN YEM:YE ZMB:ZM ZWE:ZW PSE:PS XKX:XK VUT:VU SLB:SB TON:TO " +
  "WSM:WS KIR:KI FSM:FM MHL:MH PLW:PW NRU:NR TUV:TV PRI:PR GRL:GL";

export const ISO3_TO_ISO2 = new Map(ISO3_TO_2_RAW.split(/\s+/).filter(Boolean).map((p) => p.split(":") as [string, string]));
export const ISO2_TO_ISO3 = new Map([...ISO3_TO_ISO2].map(([a, b]) => [b, a]));

/** Kod (ISO-2 veya ISO-3) → ISO-2. Tanınmayan kod null. */
export function toIso2(code: string): string | null {
  const c = code.trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(c)) return c === "UK" ? "GB" : ISO2_TO_ISO3.has(c) ? c : null;
  if (/^[A-Z]{3}$/.test(c)) return ISO3_TO_ISO2.get(c) ?? null;
  return null;
}

const ALIASES: Record<string, string> = {
  turkey: "TR", "türkiye": "TR", turkiye: "TR", usa: "US", "united states": "US", "u.s.": "US", america: "US", uk: "GB", britain: "GB",
  "united kingdom": "GB", england: "GB", russia: "RU", "south korea": "KR", "north korea": "KP", iran: "IR", syria: "SY", vietnam: "VN",
  laos: "LA", taiwan: "TW", "czech republic": "CZ", czechia: "CZ", "democratic republic of the congo": "CD", "dr congo": "CD", "republic of the congo": "CG",
  "ivory coast": "CI", "cote d'ivoire": "CI", bolivia: "BO", venezuela: "VE", tanzania: "TZ", moldova: "MD", palestine: "PS", "west bank": "PS", gaza: "PS",
  "papua new guinea": "PG", "new zealand": "NZ", "puerto rico": "PR", alaska: "US", hawaii: "US", california: "US", "fiji islands": "FJ", "solomon islands": "SB",
  "kermadec islands": "NZ", "kuril islands": "RU", "mid-atlantic ridge": "", "east timor": "TL", myanmar: "MM", burma: "MM",
};

let NAME_TO_ISO2: Map<string, string> | null = null;
function nameMap(): Map<string, string> {
  if (NAME_TO_ISO2) return NAME_TO_ISO2;
  const m = new Map<string, string>();
  try {
    const dn = new Intl.DisplayNames(["en"], { type: "region" });
    for (const iso2 of ISO2_TO_ISO3.keys()) {
      const name = dn.of(iso2);
      if (name && name !== iso2) m.set(name.toLowerCase(), iso2);
    }
  } catch {
    // Intl yoksa yalnızca takma adlar kullanılır.
  }
  for (const [k, v] of Object.entries(ALIASES)) if (v) m.set(k, v);
  NAME_TO_ISO2 = m;
  return m;
}

/** Ülke adı → ISO-2 (tam eşleşme). */
export function countryFromName(name: string): string | null {
  const n = name.trim().toLowerCase().replace(/^the\s+/, "");
  if (!n) return null;
  if (n in ALIASES) return ALIASES[n] || null;
  return nameMap().get(n) ?? null;
}

/** Metinde geçen ülke adları → ISO-2 listesi (kelime sınırlı arama). */
export function countriesInText(text: string, max = 4): string[] {
  const hay = ` ${text.toLowerCase()} `;
  const out: string[] = [];
  for (const [name, iso2] of nameMap()) {
    if (name.length < 4 || out.includes(iso2)) continue;
    const re = new RegExp(`(^|[^a-z])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`, "i");
    if (re.test(hay)) out.push(iso2);
    if (out.length >= max) break;
  }
  return out;
}

/** AB + EFTA + aday/katılım ülkeleri (Eurostat ticari yeniden kullanım kapsamı). Eurostat "EL" (Yunanistan) kodunu kullanır. */
export const EUROSTAT_COMMERCIAL_GEOS = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "EL", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  "IS", "LI", "NO", "CH",
  "AL", "BA", "GE", "MD", "ME", "MK", "RS", "TR", "UA", "XK",
  "EU27_2020", "EA20",
]);
