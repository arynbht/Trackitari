import { localeOf } from "@/domain/locale";
import { CURRENCIES } from "@/domain/money";
import { saveClient, type ClientInput } from "./clients";
import type { Tx } from "./db";
import { saveSettings } from "./settings";
import { assignFolder } from "./tools";

/** Each currency, then the regions that use it. `Intl` names a computer's region but not its money. */
const REGIONS = `
  AED AE, AFN AF, ALL AL, AMD AM, AOA AO, ARS AR, AUD AU CC CX HM KI NF NR TV, AWG AW, AZN AZ, BAM BA, BBD BB,
  BDT BD, BHD BH, BIF BI, BMD BM, BND BN, BOB BO, BRL BR, BSD BS, BTN BT, BWP BW, BYN BY, BZD BZ, CAD CA, CDF CD,
  CHF CH LI, CLP CL, CNY CN, COP CO, CRC CR, CUP CU, CVE CV, CZK CZ, DJF DJ, DKK DK FO GL, DOP DO, DZD DZ, EGP EG,
  ERN ER, ETB ET,
  EUR AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT,
  FJD FJ, FKP FK, GBP GB GG IM JE, GEL GE, GHS GH, GIP GI, GMD GM, GNF GN, GTQ GT, GYD GY, HKD HK, HNL HN, HTG HT,
  HUF HU, IDR ID, ILS IL PS, INR IN, IQD IQ, IRR IR, ISK IS, JMD JM, JOD JO, JPY JP, KES KE, KGS KG, KHR KH, KMF KM,
  KRW KR, KWD KW, KYD KY, KZT KZ, LAK LA, LBP LB, LKR LK, LRD LR, LSL LS, LYD LY, MAD EH MA, MDL MD, MGA MG,
  MKD MK, MMK MM, MNT MN, MOP MO, MRU MR, MUR MU, MVR MV, MWK MW, MXN MX, MYR MY, MZN MZ, NAD NA, NGN NG, NIO NI,
  NOK BV NO SJ, NPR NP, NZD CK NU NZ PN TK, OMR OM, PEN PE, PGK PG, PHP PH, PKR PK, PLN PL, PYG PY, QAR QA, RON RO,
  RSD RS, RUB RU, RWF RW, SAR SA, SBD SB, SCR SC, SDG SD, SEK SE, SGD SG, SHP SH, SLE SL, SOS SO, SRD SR, SSP SS,
  STN ST, SYP SY, SZL SZ, THB TH, TJS TJ, TMT TM, TND TN, TOP TO, TRY TR, TTD TT, TWD TW, TZS TZ, UAH UA, UGX UG,
  USD AS BQ EC FM GU IO MH MP PA PR PW SV TC TL UM US VG VI ZW, UYU UY, UZS UZ, VES VE, VND VN, VUV VU, WST WS,
  XAF CF CG CM GA GQ TD, XCD AG AI DM GD KN LC MS VC, XCG CW SX, XOF BF BJ CI GW ML NE SN TG, XPF NC PF WF, YER YE,
  ZAR ZA, ZMW ZM
`;

const CURRENCY_OF = new Map(
  REGIONS.split(",").flatMap((entry) => {
    const [currency = "", ...regions] = entry.trim().split(" ");
    return regions.map((region) => [region, currency]);
  }),
);

/** The money of the region in a locale such as "en-GB", or null when it says none the app can keep. */
export function regionCurrency(locale: string): string | null {
  const currency = CURRENCY_OF.get(localeOf(locale)?.region ?? "");
  return currency && CURRENCIES.includes(currency) ? currency : null;
}

export const usualCurrency = (locale: string): string => regionCurrency(locale) ?? "USD";

export type Start = {
  name: string;
  rateCents: number | null;
  currency: string;
  timezone: string;
  /** Null when no first client was named. */
  client: Pick<ClientInput, "name" | "color" | "rateCents"> | null;
  /** The folders, added on the same page, that are for that client. */
  folderIds: string[];
};

/** What the first page settles. The client gets a project, so time can be logged at once. */
export async function startDay(tx: Tx, { client, folderIds, ...business }: Start, now: Date): Promise<void> {
  await saveSettings(tx, { ...business, started: true });
  if (!client) return;
  const usual = { id: null, email: "", address: "", paymentTermsDays: null, firstProject: "" };
  const clientId = await saveClient(tx, { ...usual, ...client });
  for (const id of folderIds) await assignFolder(tx, business, id, { clientId }, now);
}
