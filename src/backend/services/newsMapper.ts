import { BIQUOTE_SYMBOLS } from '../../constants/symbols';

export interface NewsSymbolMapping {
  tvSymbol: string;
  fallbackSymbols: string[];
  category: 'crypto' | 'forex' | 'commodities' | 'indices';
  label: string;
  nameId: string;
  keywords: string[];
  baseCurrency?: string;
  quoteCurrency?: string;
  pairKeywords?: string[];
  currencyKeywords?: string[];
}

// Pre-index known symbols by id and clean code for O(1) lookup
const symbolMap = new Map<string, any>();
for (const sym of BIQUOTE_SYMBOLS) {
  symbolMap.set(sym.id.toUpperCase(), sym);
  symbolMap.set(sym.code.toUpperCase(), sym);
  const clean = sym.code.replace(/^bq_/, '').toUpperCase();
  symbolMap.set(clean, sym);
}

// Known coin keywords mapping for enhanced relevancy scoring
const CRYPTO_COIN_KEYWORDS: Record<string, string[]> = {
  LTC: ['ltc', 'litecoin'],
  BTC: ['btc', 'bitcoin', 'satoshi'],
  ETH: ['eth', 'ethereum', 'ether', 'vitalik'],
  SOL: ['sol', 'solana'],
  XRP: ['xrp', 'ripple'],
  DOGE: ['doge', 'dogecoin'],
  ADA: ['ada', 'cardano'],
  BNB: ['bnb', 'binance coin'],
  AVAX: ['avax', 'avalanche'],
  DOT: ['dot', 'polkadot'],
  LINK: ['link', 'chainlink'],
  SHIB: ['shib', 'shiba inu'],
  PEPE: ['pepe'],
  SUI: ['sui'],
  NEAR: ['near'],
  ARB: ['arb', 'arbitrum'],
  OP: ['op', 'optimism'],
  WIF: ['wif', 'dogwifhat'],
  TRX: ['trx', 'tron'],
  TON: ['ton', 'toncoin'],
  MATIC: ['matic', 'polygon'],
  ATOM: ['atom', 'cosmos'],
  XLM: ['xlm', 'stellar'],
  ALGO: ['algo', 'algorand'],
  FIL: ['fil', 'filecoin'],
  UNI: ['uni', 'uniswap'],
  AAVE: ['aave'],
  FTM: ['ftm', 'fantom', 'sonic'],
  INJ: ['inj', 'injective'],
  RENDER: ['render', 'rndr'],
  TIA: ['tia', 'celestia'],
  FET: ['fet', 'fetch.ai', 'asi'],
  EGLD: ['egld', 'multiversx'],
  ENA: ['ena', 'ethena'],
  ENS: ['ens', 'ethereum name service'],
  ETC: ['etc', 'ethereum classic'],
  KAVA: ['kava'],
  KSM: ['ksm', 'kusama'],
  LDO: ['ldo', 'lido'],
  MANA: ['mana', 'decentraland'],
  MINA: ['mina'],
  NEO: ['neo'],
  SAND: ['sand', 'sandbox'],
  SEI: ['sei'],
  STRK: ['strk', 'starknet'],
  TAO: ['tao', 'bittensor'],
  VET: ['vet', 'vechain'],
  WLD: ['wld', 'worldcoin'],
  XTZ: ['xtz', 'tezos'],
  YFI: ['yfi', 'yearn'],
  ZEC: ['zec', 'zcash'],
};

/**
 * Universal Mapper: maps ANY symbol or pair (from MT5 / BiQuote, Binance, Coinbase, Oanda, etc.)
 * to its proper TradingView exchange symbol, fallbacks, category, display names, and search keywords.
 */
export function mapSymbolToTradingViewNews(symbolIdOrCode: string): NewsSymbolMapping {
  const raw = (symbolIdOrCode || 'XAUUSD').trim();
  let clean = raw.replace(/^bq_/, '').toUpperCase();

  // If already prefixed with exchange (e.g. OANDA:XAUUSD, BINANCE:LTCUSDT, COINBASE:BTCUSD)
  let explicitExchange: string | undefined;
  if (clean.includes(':')) {
    const parts = clean.split(':');
    explicitExchange = parts[0];
    clean = parts[1];
  }

  // Look up in catalogue
  const known = symbolMap.get(clean) || symbolMap.get(raw.toUpperCase());

  // 1. COMMODITIES (Gold, Silver, Oil, Gas, Copper, Platinum, Palladium)
  if (clean === 'XAUUSD' || clean === 'GOLD' || clean === 'EMAS' || clean === 'XAUUSDT') {
    return {
      tvSymbol: 'OANDA:XAUUSD',
      fallbackSymbols: ['FOREXCOM:XAUUSD', 'TVC:GOLD', 'CAPITALCOM:GOLD', 'BINANCE:XAUUSDT'],
      category: 'commodities',
      label: 'Emas Spot (XAU/USD)',
      nameId: 'Emas Dunia / Dolar AS',
      keywords: ['gold', 'emas', 'xau', 'bullion', 'precious metal', 'central bank', 'fed', 'inflation'],
    };
  }

  if (clean === 'XAGUSD' || clean === 'SILVER' || clean === 'PERAK' || clean === 'XAGUSDT') {
    return {
      tvSymbol: 'OANDA:XAGUSD',
      fallbackSymbols: ['FOREXCOM:XAGUSD', 'TVC:SILVER', 'CAPITALCOM:SILVER', 'BINANCE:XAGUSDT'],
      category: 'commodities',
      label: 'Perak Spot (XAG/USD)',
      nameId: 'Perak Dunia / Dolar AS',
      keywords: ['silver', 'perak', 'xag', 'precious metal', 'bullion'],
    };
  }

  if (clean === 'USOIL' || clean === 'WTI' || clean === 'CLUSDT') {
    return {
      tvSymbol: 'TVC:USOIL',
      fallbackSymbols: ['CAPITALCOM:USOIL', 'OANDA:WTICOUSD', 'NYMEX:CL1!'],
      category: 'commodities',
      label: 'Minyak Mentah WTI (USOIL)',
      nameId: 'Minyak Mentah WTI A.S.',
      keywords: ['oil', 'crude', 'wti', 'opec', 'petroleum', 'energy'],
    };
  }

  if (clean === 'UKOIL' || clean === 'BRENT' || clean === 'BZUSDT') {
    return {
      tvSymbol: 'TVC:UKOIL',
      fallbackSymbols: ['CAPITALCOM:UKOIL', 'OANDA:BCOUSD'],
      category: 'commodities',
      label: 'Minyak Mentah Brent (UKOIL)',
      nameId: 'Minyak Mentah Brent',
      keywords: ['oil', 'brent', 'crude', 'opec', 'petroleum', 'energy'],
    };
  }

  if (clean === 'NATGASUSDT' || clean === 'NGAS' || clean === 'XNGUSD') {
    return {
      tvSymbol: 'OANDA:NATGASUSD',
      fallbackSymbols: ['PEPPERSTONE:NATGAS', 'NYMEX:NG1!', 'CAPITALCOM:NATGAS'],
      category: 'commodities',
      label: 'Gas Alam (NATGAS)',
      nameId: 'Gas Alam / Tether',
      keywords: ['gas', 'natural gas', 'lng', 'energy'],
    };
  }

  if (clean === 'COPPERUSDT' || clean === 'XCUUSD' || clean === 'COPPER') {
    return {
      tvSymbol: 'CAPITALCOM:COPPER',
      fallbackSymbols: ['COMEX:HG1!', 'OANDA:XCUUSD', 'PEPPERSTONE:COPPER'],
      category: 'commodities',
      label: 'Tembaga (COPPER)',
      nameId: 'Tembaga / Tether',
      keywords: ['copper', 'tembaga', 'metal'],
    };
  }

  if (clean === 'XPTUSD' || clean === 'PLATINUM') {
    return {
      tvSymbol: 'OANDA:XPTUSD',
      fallbackSymbols: ['TVC:PLATINUM', 'NYMEX:PL1!'],
      category: 'commodities',
      label: 'Platinum / USD',
      nameId: 'Platinum / Dolar AS',
      keywords: ['platinum', 'platina', 'metal'],
    };
  }

  if (clean === 'XPDUSD' || clean === 'PALLADIUM') {
    return {
      tvSymbol: 'OANDA:XPDUSD',
      fallbackSymbols: ['TVC:PALLADIUM', 'NYMEX:PA1!'],
      category: 'commodities',
      label: 'Palladium / USD',
      nameId: 'Paladium / Dolar AS',
      keywords: ['palladium', 'paladium', 'metal'],
    };
  }

  if (clean.startsWith('XAU') || clean.startsWith('XAG')) {
    return {
      tvSymbol: `OANDA:${clean}`,
      fallbackSymbols: [`TVC:${clean}`, `FX:${clean}`],
      category: 'commodities',
      label: known?.name || clean,
      nameId: known?.nameId || clean,
      keywords: clean.startsWith('XAU') ? ['gold', 'emas', 'xau'] : ['silver', 'perak', 'xag'],
    };
  }

  if (['XALUSD', 'XNIUSD', 'XPBUSD', 'XZNUSD'].includes(clean)) {
    return {
      tvSymbol: `CAPITALCOM:${clean.replace(/^X/, '').replace(/USD$/, '')}`,
      fallbackSymbols: ['LME:AL1!'],
      category: 'commodities',
      label: known?.name || clean,
      nameId: known?.nameId || clean,
      keywords: ['metals', 'lme', 'industrial metal'],
    };
  }

  // 2. INDICES (S&P 500, Dow Jones, Nasdaq, DAX, FTSE, Nikkei, etc.)
  if (clean === 'SPX500' || clean === 'US500' || clean === 'SPX') {
    return {
      tvSymbol: 'SP:SPX',
      fallbackSymbols: ['OANDA:SPX500USD', 'CAPITALCOM:US500'],
      category: 'indices',
      label: 'S&P 500 (SPX500)',
      nameId: 'Indeks S&P 500 AS',
      keywords: ['s&p', 'spx', 'sp500', 'wall street', 'stocks', 'equities'],
    };
  }

  if (clean === 'US30' || clean === 'US30_X10' || clean === 'DJI') {
    return {
      tvSymbol: 'DJ:DJI',
      fallbackSymbols: ['OANDA:US30USD', 'CAPITALCOM:US30'],
      category: 'indices',
      label: 'Dow Jones 30 (US30)',
      nameId: 'Wall Street 30 / Dow Jones',
      keywords: ['dow', 'dji', 'djia', 'wall street', 'blue chip'],
    };
  }

  if (clean === 'USTEC' || clean === 'USTEC_X100' || clean === 'NAS100' || clean === 'NDX') {
    return {
      tvSymbol: 'NASDAQ:NDX',
      fallbackSymbols: ['OANDA:NAS100USD', 'CAPITALCOM:US100', 'INDEX:NDX'],
      category: 'indices',
      label: 'Nasdaq 100 (NAS100)',
      nameId: 'Nasdaq 100 Tech AS',
      keywords: ['nasdaq', 'tech', 'ustec', 'ndx'],
    };
  }

  if (clean === 'DE30' || clean === 'GER40' || clean === 'DAX') {
    return {
      tvSymbol: 'INDEX:DAX',
      fallbackSymbols: ['OANDA:DE30EUR', 'CAPITALCOM:DE40'],
      category: 'indices',
      label: 'DAX 40 (DE30)',
      nameId: 'Indeks Saham Jerman DAX',
      keywords: ['dax', 'germany', 'ger40', 'european stocks'],
    };
  }

  if (clean === 'UK100' || clean === 'FTSE') {
    return {
      tvSymbol: 'INDEX:FTSE',
      fallbackSymbols: ['OANDA:UK100GBP', 'CAPITALCOM:UK100'],
      category: 'indices',
      label: 'FTSE 100 (UK100)',
      nameId: 'Indeks FTSE 100 Inggris',
      keywords: ['ftse', 'london', 'uk100', 'british stocks'],
    };
  }

  if (clean === 'JP225' || clean === 'JPN225' || clean === 'NKY') {
    return {
      tvSymbol: 'INDEX:NKY',
      fallbackSymbols: ['OANDA:JP225USD', 'CAPITALCOM:JP225'],
      category: 'indices',
      label: 'Nikkei 225 (JP225)',
      nameId: 'Indeks Nikkei 225 Jepang',
      keywords: ['nikkei', 'nky', 'jp225', 'japanese stocks', 'boj'],
    };
  }

  if (clean === 'AUS200') {
    return {
      tvSymbol: 'INDEX:AS51',
      fallbackSymbols: ['OANDA:AU200AUD', 'CAPITALCOM:AU200'],
      category: 'indices',
      label: 'ASX 200 (AUS200)',
      nameId: 'Indeks ASX 200 Australia',
      keywords: ['asx', 'as51', 'aus200', 'australian stocks'],
    };
  }

  if (clean === 'CHINA50' || clean === 'CHINA_H') {
    return {
      tvSymbol: 'INDEX:XIN9I',
      fallbackSymbols: ['CAPITALCOM:CHINA50', 'PEPPERSTONE:CHINA50'],
      category: 'indices',
      label: 'China A50 (CHINA50)',
      nameId: 'Indeks China A50',
      keywords: ['china', 'a50', 'chinese stocks', 'pboc'],
    };
  }

  if (clean === 'ESTX50' || clean === 'STOXX50') {
    return {
      tvSymbol: 'INDEX:SX5E',
      fallbackSymbols: ['OANDA:EU50EUR', 'CAPITALCOM:EU50'],
      category: 'indices',
      label: 'Euro Stoxx 50',
      nameId: 'Indeks Euro Stoxx 50',
      keywords: ['stoxx', 'sx5e', 'european stocks', 'ecb'],
    };
  }

  if (clean === 'FR40' || clean === 'FRA40') {
    return {
      tvSymbol: 'INDEX:CAC40',
      fallbackSymbols: ['OANDA:FR40EUR', 'CAPITALCOM:FR40'],
      category: 'indices',
      label: 'CAC 40 (FR40)',
      nameId: 'Indeks CAC 40 Prancis',
      keywords: ['cac40', 'france', 'french stocks'],
    };
  }

  if (clean === 'HK50' || clean === 'HSTECH') {
    return {
      tvSymbol: 'INDEX:HSI',
      fallbackSymbols: ['OANDA:HK50HKD', 'CAPITALCOM:HK50'],
      category: 'indices',
      label: 'Hang Seng 50 (HK50)',
      nameId: 'Indeks Hang Seng Hong Kong',
      keywords: ['hang seng', 'hsi', 'hk50', 'hong kong'],
    };
  }

  if (clean === 'NETH25') {
    return {
      tvSymbol: 'INDEX:AEX',
      fallbackSymbols: ['OANDA:NL25EUR', 'CAPITALCOM:NL25'],
      category: 'indices',
      label: 'AEX 25 (NETH25)',
      nameId: 'Indeks AEX Belanda',
      keywords: ['aex', 'dutch stocks'],
    };
  }

  if (clean === 'SWI20') {
    return {
      tvSymbol: 'INDEX:SMI',
      fallbackSymbols: ['OANDA:CH20CHF'],
      category: 'indices',
      label: 'SMI 20 (SWI20)',
      nameId: 'Indeks Saham Swiss',
      keywords: ['smi', 'swiss stocks'],
    };
  }

  if (clean === 'US2000') {
    return {
      tvSymbol: 'INDEX:RUT',
      fallbackSymbols: ['OANDA:US2000USD'],
      category: 'indices',
      label: 'Russell 2000 (US2000)',
      nameId: 'Indeks Russell 2000 AS',
      keywords: ['russell', 'rut', 'small cap'],
    };
  }

  if (clean === 'DXY' || clean === 'USDINDEX' || clean === 'USDX') {
    return {
      tvSymbol: 'TVC:DXY',
      fallbackSymbols: ['CAPITALCOM:DXY'],
      category: 'forex',
      label: 'US Dollar Index (DXY)',
      nameId: 'Indeks Dolar AS (DXY)',
      keywords: ['dxy', 'dollar index', 'greenback', 'fed'],
    };
  }

  // 3. CRYPTO PAIRS (BINANCE, COINBASE, OKX, BYBIT, BITSTAMP, KRAKEN)
  const isCryptoKnown = known?.category === 'Crypto';
  const endsWithUsdt = clean.endsWith('USDT') || clean.endsWith('USDC') || clean.endsWith('BUSD');
  const isCryptoPattern =
    isCryptoKnown ||
    endsWithUsdt ||
    clean.startsWith('BTC') ||
    clean.startsWith('ETH') ||
    clean.startsWith('SOL') ||
    clean.endsWith('BTC') ||
    Boolean(CRYPTO_COIN_KEYWORDS[clean.replace(/(USDT|USDC|BUSD|USD)$/, '')]);

  if (isCryptoPattern) {
    let base = clean;
    if (endsWithUsdt) {
      base = clean.replace(/(USDT|USDC|BUSD)$/, '');
    } else if (clean.endsWith('USD')) {
      base = clean.replace(/USD$/, '');
    } else if (clean.endsWith('EUR')) {
      base = clean.replace(/EUR$/, '');
    }

    // Determine primary TradingView symbol: Binance for USDT pairs, Coinbase/Bitstamp for USD pairs
    const primaryTv = explicitExchange
      ? `${explicitExchange}:${clean}`
      : endsWithUsdt
      ? `BINANCE:${clean}`
      : `COINBASE:${clean}`;

    const fallbacks: string[] = [];
    if (endsWithUsdt) {
      fallbacks.push(`COINBASE:${base}USD`, `OKX:${clean}`, `BYBIT:${clean}`, `BITSTAMP:${base}USD`, `KRAKEN:${base}USD`);
    } else {
      fallbacks.push(`BINANCE:${base}USDT`, `BITSTAMP:${clean}`, `KRAKEN:${clean}`, `OKX:${base}USDT`, `OANDA:${clean}`);
    }

    const coinKeywords = CRYPTO_COIN_KEYWORDS[base] || [base.toLowerCase()];
    const keywords = Array.from(new Set([clean.toLowerCase(), base.toLowerCase(), 'crypto', 'token', 'blockchain', ...coinKeywords]));

    return {
      tvSymbol: primaryTv,
      fallbackSymbols: fallbacks.filter((s) => s !== primaryTv),
      category: 'crypto',
      label: known?.name || `${base}/${endsWithUsdt ? 'USDT' : 'USD'}`,
      nameId: known?.nameId || `${base} / ${endsWithUsdt ? 'Tether' : 'Dollar A.S.'}`,
      keywords,
    };
  }

  // 4. FOREX PAIRS (FX, OANDA, FOREXCOM, CAPITALCOM)
  // Covers all Majors, Minors, Crosses, and Exotics with constituent currency resolution
  const primaryTv = explicitExchange ? `${explicitExchange}:${clean}` : `FX:${clean}`;
  
  let c1 = clean.substring(0, 3);
  let c2 = clean.substring(3);
  if (clean.length < 6) {
    c1 = clean;
    c2 = '';
  }

  const FOREX_CURRENCY_METADATA: Record<string, { name: string; altNames: string[]; centralBank: string; bankLeader?: string }> = {
    EUR: { name: 'Euro', altNames: ['euro', 'eurozone', 'zona euro', 'european'], centralBank: 'ECB', bankLeader: 'Lagarde' },
    AUD: { name: 'Australian Dollar', altNames: ['aussie', 'australian dollar', 'dolar australia'], centralBank: 'RBA', bankLeader: 'Bullock' },
    USD: { name: 'US Dollar', altNames: ['greenback', 'us dollar', 'dolar as', 'fed'], centralBank: 'Fed', bankLeader: 'Powell' },
    GBP: { name: 'British Pound', altNames: ['sterling', 'pound sterling', 'pound', 'britain'], centralBank: 'BoE', bankLeader: 'Bailey' },
    JPY: { name: 'Japanese Yen', altNames: ['yen', 'yen jepang'], centralBank: 'BoJ', bankLeader: 'Ueda' },
    CHF: { name: 'Swiss Franc', altNames: ['franc', 'swiss franc', 'franc swiss'], centralBank: 'SNB', bankLeader: 'Jordan' },
    CAD: { name: 'Canadian Dollar', altNames: ['loonie', 'canadian dollar', 'dolar kanada'], centralBank: 'BoC', bankLeader: 'Macklem' },
    NZD: { name: 'New Zealand Dollar', altNames: ['kiwi', 'new zealand dollar', 'dolar selandia baru'], centralBank: 'RBNZ', bankLeader: 'Orr' },
  };

  const fallbacks: string[] = [`OANDA:${clean}`, `FOREXCOM:${clean}`, `FX_IDC:${clean}`, `CAPITALCOM:${clean}`];

  // Include base and quote currency major feeds for cross pairs (e.g. EURAUD includes EURUSD & AUDUSD)
  const getMajorTv = (curr: string) => {
    if (!curr || curr === 'USD') return null;
    if (['EUR', 'GBP', 'AUD', 'NZD'].includes(curr)) return `FX:${curr}USD`;
    return `FX:USD${curr}`;
  };

  const m1 = getMajorTv(c1);
  const m2 = getMajorTv(c2);
  if (m1) fallbacks.push(m1, `OANDA:${m1.replace(/^FX:/, '')}`);
  if (m2) fallbacks.push(m2, `OANDA:${m2.replace(/^FX:/, '')}`);

  const uniqueFallbacks = Array.from(new Set(fallbacks.filter((s) => s !== primaryTv)));

  const pairKeywords = [
    clean.toLowerCase(),
    `${c1.toLowerCase()}${c2.toLowerCase()}`,
    `${c1.toLowerCase()}/${c2.toLowerCase()}`,
    `${c1.toLowerCase()}-${c2.toLowerCase()}`,
    `${c1.toLowerCase()} ${c2.toLowerCase()}`,
  ].filter(Boolean);

  const currencyKeywords: string[] = [];
  const meta1 = FOREX_CURRENCY_METADATA[c1];
  const meta2 = FOREX_CURRENCY_METADATA[c2];

  if (meta1) {
    currencyKeywords.push(meta1.centralBank.toLowerCase(), ...meta1.altNames);
    if (meta1.bankLeader) currencyKeywords.push(meta1.bankLeader.toLowerCase());
  }
  if (meta2) {
    currencyKeywords.push(meta2.centralBank.toLowerCase(), ...meta2.altNames);
    if (meta2.bankLeader) currencyKeywords.push(meta2.bankLeader.toLowerCase());
  }

  const allKeywords = Array.from(new Set([...pairKeywords, ...currencyKeywords]));

  return {
    tvSymbol: primaryTv,
    fallbackSymbols: uniqueFallbacks,
    category: 'forex',
    label: known?.name || (c2 ? `${c1}/${c2}` : clean),
    nameId: known?.nameId || (c2 ? `${c1} / ${c2}` : clean),
    keywords: allKeywords,
    baseCurrency: c1,
    quoteCurrency: c2,
    pairKeywords,
    currencyKeywords,
  };
}

export function detectSentiment(title: string, text = ''): 'bullish' | 'bearish' | 'neutral' {
  const combined = `${title} ${text}`.toLowerCase();
  let bullScore = 0;
  let bearScore = 0;

  const bullWords = [
    'soar', 'surge', 'jump', 'gain', 'rise', 'rally', 'high', 'advance',
    'climb', 'up', 'beat', 'growth', 'rebound', 'boost', 'upgrade', 'bullish', 'strong', 'higher', 'all-time high', 'ath', 'breakout'
  ];
  const bearWords = [
    'plunge', 'drop', 'fall', 'sink', 'slide', 'slip', 'down', 'miss',
    'slump', 'weak', 'decline', 'loss', 'bearish', 'cut', 'downgrade', 'lower', 'tumble', 'crash', 'selloff'
  ];

  for (const w of bullWords) {
    if (combined.includes(w)) bullScore++;
  }
  for (const w of bearWords) {
    if (combined.includes(w)) bearScore++;
  }

  if (bullScore > bearScore + 1) return 'bullish';
  if (bearScore > bullScore + 1) return 'bearish';
  return 'neutral';
}
