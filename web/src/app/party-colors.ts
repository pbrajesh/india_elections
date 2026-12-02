/**
 * Party colours follow the colours Indian media conventionally use for each party, so the map
 * reads the way people expect. They are bound to the party (never to its rank), and every map
 * colour is backed by the legend, the tooltip and the seat table, so identity never rests on colour alone.
 */
export const PARTY_COLORS: Record<string, string> = {
  BJP: '#f47216', BJS: '#e8a33a',
  INC: '#1c9fd8', 'INC(U)': '#7fc8ec', 'INC(I)': '#1c9fd8', NCO: '#5b8fb0', 'TMC(M)': '#2f6f9f',
  BLD: '#1f7a3a', JNP: '#2e9446', 'JNP(S)': '#5daa5d', LKD: '#3c8d2f', JD: '#2b8a3e', 'JD(U)': '#0b5f2a',
  'JD(S)': '#76b852', RJD: '#0f766e', SAP: '#84b026', SJP: '#4f9a6a', SWA: '#8d6e63', PSP: '#a35fb8',
  SSP: '#7e57c2', SOC: '#9575cd', KMPP: '#ba68c8', SP: '#e2241b',
  CPM: '#a50f15', CPI: '#d7301f', RSP: '#ef6548', AIFB: '#cb181d',
  DMK: '#3d0c02', ADMK: '#00796b', MDMK: '#8c2d04', PMK: '#fdd835',
  AITC: '#20b04b', BSP: '#22409a', TDP: '#f6c600', YSRCP: '#1565c0', TRS: '#e6007e', BRS: '#e6007e',
  SHS: '#b35900', SHSUBT: '#ff9e40', NCP: '#00a6a6', NCPSP: '#4dd0e1', BJD: '#14532d',
  SAD: '#f2a900', JMM: '#2e7d32', AAP: '#0072bc', IUML: '#2d7d46', JKN: '#c2185b', AGP: '#00acc1',
  LJP: '#6a1b9a', LJPRV: '#6a1b9a', RLD: '#558b2f', AIMIM: '#0d5e3a', AIUDF: '#43a047', VCK: '#1e88e5',
  KEC: '#5c6bc0', 'KC(M)': '#5c6bc0', GP: '#795548', JS: '#a1887f', PWP: '#ec407a', TPS: '#f06292',
  IND: '#8c8c8c',
};
export const OTHER_COLOR = '#c4b5a5';
export const NO_DATA = '#e3e3e3';
/** ECI reused 'SP': the Socialist Party in the 1950s-70s, the Samajwadi Party from 1996. */
export const partyColor = (p: string | null | undefined, year?: number) =>
  !p ? NO_DATA : p === 'SP' && year !== undefined && year < 1992 ? '#9c6ade' : PARTY_COLORS[p] ?? OTHER_COLOR;
export const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

/** Sequential blue ramp, light -> dark (same as the census map). */
export const RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];

export const crore = (v: number | null | undefined) => {
  if (v === null || v === undefined) return '–';
  if (Math.abs(v) >= 1e7) return '₹' + (v / 1e7).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' Cr';
  if (Math.abs(v) >= 1e5) return '₹' + (v / 1e5).toLocaleString('en-IN', { maximumFractionDigits: 1 }) + ' L';
  return '₹' + v.toLocaleString('en-IN');
};
export const num = (v: number | null | undefined, d = 0) =>
  v === null || v === undefined ? '–' : v.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
