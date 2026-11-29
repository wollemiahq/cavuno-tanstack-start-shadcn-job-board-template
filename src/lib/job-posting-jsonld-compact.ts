/**
 * Deduplicate JobPosting JSON-LD fields that are already serialized elsewhere
 * in loaderData (`job.description`) or are a fixed 249-country ISO list
 * (ADR-0057 worldwide remote `applicantLocationRequirements`).
 *
 * `compactJobPostingJsonLd` runs inside the server function so TanStack
 * Router's `$_TSR` hydration payload does not serialize ~15–25 KiB twice;
 * `hydrateJobPostingJsonLd` runs in the route's `head()` to emit the exact,
 * byte-identical `JobPosting` JSON-LD `<script>` without importing
 * `@cavuno/board/seo` into the client bundle.
 */

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

const JOB_DESCRIPTION_REF = '__cavuno_job_description__';
const WORLDWIDE_COUNTRIES_REF = '__cavuno_worldwide_countries__';

// Exact 249 ISO 3166-1 alpha-2 codes in the exact order emitted by
// `@cavuno/board/seo` `createJobPostingJsonLd` (`ALL_COUNTRY_CODES`).
const ALL_COUNTRY_CODES_CSV =
  'AF,AX,AL,DZ,AS,AD,AO,AI,AQ,AG,AR,AM,AW,AU,AT,AZ,BS,BH,BD,BB,BY,BE,BZ,BJ,BM,BT,BO,BA,BW,BV,BR,IO,VG,BN,BG,BF,BI,KH,CM,CA,CV,BQ,KY,CF,TD,CL,CN,CX,CC,CO,KM,CK,CR,HR,CU,CW,CY,CZ,DK,DJ,DM,DO,CD,EC,EG,SV,GQ,ER,EE,SZ,ET,FK,FO,FJ,FI,FR,GF,PF,TF,GA,GM,GE,DE,GH,GI,GR,GL,GD,GP,GU,GT,GG,GN,GW,GY,HT,HM,HN,HK,HU,IS,IN,ID,IR,IQ,IE,IM,IL,IT,CI,JM,JP,JE,JO,KZ,KE,KI,XK,KW,KG,LA,LV,LB,LS,LR,LY,LI,LT,LU,MO,MG,MW,MY,MV,ML,MT,MH,MQ,MR,MU,YT,MX,FM,MD,MC,MN,ME,MS,MA,MZ,MM,NA,NR,NP,NL,NC,NZ,NI,NE,NG,NU,NF,MK,MP,NO,OM,PK,PW,PS,PA,PG,PY,PE,PH,PN,PL,PT,PR,QA,CG,RE,RO,RU,RW,BL,SH,KN,LC,MF,PM,VC,WS,SM,ST,SA,SN,RS,SC,SL,SG,SX,SK,SI,SB,SO,ZA,GS,KR,SS,ES,LK,SD,SR,SJ,SE,CH,SY,TW,TJ,TZ,TH,TL,TG,TK,TO,TT,TN,TR,TM,TC,TV,UG,UA,AE,GB,US,UM,VI,UY,UZ,VU,VA,VE,VN,WF,EH,YE,ZM,ZW';

const ALL_COUNTRY_CODES = ALL_COUNTRY_CODES_CSV.split(',');

let cachedWorldwideRequirements: JsonObject[] | null = null;

function worldwideCountryRequirements(): JsonObject[] {
  cachedWorldwideRequirements ??= ALL_COUNTRY_CODES.map((code) => ({
    '@type': 'Country',
    name: code,
  }));
  return cachedWorldwideRequirements;
}

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return (
    value !== undefined &&
    value !== null &&
    !Array.isArray(value) &&
    Object(value) === value
  );
}

function isWorldwideCountryRequirements(value: JsonValue | undefined): boolean {
  if (!Array.isArray(value) || value.length !== ALL_COUNTRY_CODES.length) {
    return false;
  }
  for (let i = 0; i < ALL_COUNTRY_CODES.length; i += 1) {
    const item = value[i];
    if (
      !isJsonObject(item) ||
      item['@type'] !== 'Country' ||
      item.name !== ALL_COUNTRY_CODES[i]
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Compact `JobPosting` JSON-LD entries before serializing them across the
 * server-function boundary. Preserves key insertion order via in-place
 * sentinel substitution.
 */
export function compactJobPostingJsonLd(
  entries: JsonObject[],
  jobDescription: string | null | undefined,
): JsonObject[] {
  const expectedDescription = jobDescription ?? '';
  return entries.map((entry) => {
    if (entry['@type'] !== 'JobPosting') return entry;
    const out: JsonObject = {};
    for (const [key, value] of Object.entries(entry)) {
      if (key === 'description' && value === expectedDescription) {
        out[key] = JOB_DESCRIPTION_REF;
      } else if (
        key === 'applicantLocationRequirements' &&
        isWorldwideCountryRequirements(value)
      ) {
        out[key] = WORLDWIDE_COUNTRIES_REF;
      } else {
        out[key] = value;
      }
    }
    return out;
  });
}

/**
 * Reconstruct the exact `JobPosting` JSON-LD entries for `<head>` rendering.
 * Entries without sentinels pass through untouched.
 */
export function hydrateJobPostingJsonLd(
  entries: JsonObject[],
  jobDescription: string | null | undefined,
): JsonObject[] {
  const description = jobDescription ?? '';
  return entries.map((entry) => {
    if (entry['@type'] !== 'JobPosting') return entry;
    if (
      entry.description !== JOB_DESCRIPTION_REF &&
      entry.applicantLocationRequirements !== WORLDWIDE_COUNTRIES_REF
    ) {
      return entry;
    }
    const out: JsonObject = {};
    for (const [key, value] of Object.entries(entry)) {
      if (key === 'description' && value === JOB_DESCRIPTION_REF) {
        out[key] = description;
      } else if (
        key === 'applicantLocationRequirements' &&
        value === WORLDWIDE_COUNTRIES_REF
      ) {
        out[key] = worldwideCountryRequirements();
      } else {
        out[key] = value;
      }
    }
    return out;
  });
}
