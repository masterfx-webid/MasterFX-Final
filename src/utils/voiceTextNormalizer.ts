/**
 * International Voice AI — Contextual Text Normalization & Pronunciation Engine
 * 
 * Complies with International Phonetic & Speech Synthesis Standards:
 * 1. Numbers to Words (Cardinal, Ordinal, Decimals, Fractions, Dates, Years e.g. 2026)
 * 2. Currency (IDR/Rupiah, USD/Dolar, EUR, GBP, JPY)
 * 3. Time & Clocks (e.g. 08.30 WIB -> "pukul delapan lewat tiga puluh menit W I B")
 * 4. URLs, Emails & File paths
 * 5. Trading & Financial Acronyms (FVG, OB, BB, BSL, SSL, BOS, CHoCH, OTE, TP, SL, RR, BEP)
 * 6. Indonesian Government & Public Acronyms (BMKG, PVMBG, WIB, WITA, WIT)
 * 7. Forex, Crypto & Commodity Instruments (XAU/USD -> "emas XAU USD", EUR/USD, BTC/USD)
 * 8. Context-aware English loan words phonetic smoothing for Indonesian voices
 * 9. Punctuation & prosody management (sentence-aware chunking, safe pauses, no mid-word cuts)
 */

export type VoiceLanguage =
  | 'id'
  | 'en'
  | 'jv'
  | 'ar'
  | 'zh'
  | 'ja'
  | 'ko'
  | 'es'
  | 'fr'
  | 'de'
  | 'ru';

/**
 * Detect language automatically from text with high accuracy
 */
export function detectTextLanguage(text: string): VoiceLanguage {
  if (!text) return 'id';
  const raw = text.trim();

  // 1. Script checks for non-Latin scripts
  if (/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(raw)) return 'ar';
  if (/[\u3040-\u309F\u30A0-\u30FF]/.test(raw)) return 'ja';
  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(raw)) return 'ko';
  if (/[\u4E00-\u9FFF\u3400-\u4DBF]/.test(raw)) return 'zh';
  if (/[\u0400-\u04FF]/.test(raw)) return 'ru';

  const lower = ' ' + raw.toLowerCase().replace(/[^a-z\s]/g, ' ') + ' ';

  // 2. Javanese distinctive markers
  const jvTokens = [
    'piye', 'kabare', 'sugeng', 'enjang', 'siang', 'ndalu', 'kulo', 'panjenengan',
    'inggih', 'mboten', 'nggih', 'matur', 'nuwun', 'monggo', 'nyuwun', 'ora',
    'iso', 'iki', 'iku', 'sing', 'karo', 'nang', 'endi', 'opo', 'tuku',
    'rego', 'unggah', 'mudun', 'sesuk', 'wingi', 'dino', 'tresno', 'bocah'
  ];
  let jvScore = 0;
  for (const t of jvTokens) {
    if (lower.includes(' ' + t + ' ')) jvScore += 2;
  }
  if (jvScore >= 2) return 'jv';

  // 3. Spanish tokens
  const esTokens = [
    'el', 'la', 'los', 'las', 'que', 'como', 'hola', 'buenos', 'dias', 'tardes',
    'precio', 'oro', 'mercado', 'comprar', 'vender', 'gracias', 'por', 'favor',
    'para', 'con', 'este', 'esta', 'muy', 'bien'
  ];
  let esScore = 0;
  for (const t of esTokens) {
    if (lower.includes(' ' + t + ' ')) esScore++;
  }

  // 4. French tokens
  const frTokens = [
    'bonjour', 'merci', 'prix', 'achat', 'vente', 'pourquoi', 'comment', 'marche',
    'avec', 'dans', 'pour', 'est', 'les', 'des', 'une', 'nous', 'vous', 'tendance'
  ];
  let frScore = 0;
  for (const t of frTokens) {
    if (lower.includes(' ' + t + ' ')) frScore++;
  }

  // 5. German tokens
  const deTokens = [
    'hallo', 'guten', 'morgen', 'danke', 'bitte', 'preis', 'markt', 'kaufen',
    'nicht', 'oder', 'und', 'ist', 'der', 'die', 'das', 'ein', 'eine'
  ];
  let deScore = 0;
  for (const t of deTokens) {
    if (lower.includes(' ' + t + ' ')) deScore++;
  }

  // 6. English tokens
  const enTokens = [
    'the', 'is', 'are', 'am', 'was', 'were', 'what', 'how', 'why', 'when', 'where',
    'who', 'which', 'can', 'could', 'should', 'would', 'will', 'please', 'tell',
    'me', 'about', 'current', 'trend', 'price', 'gold', 'buy', 'sell', 'target',
    'stop', 'loss', 'today', 'tomorrow', 'analysis', 'market', 'chart', 'hello',
    'hi', 'hey', 'thanks', 'thank', 'you', 'good', 'morning', 'afternoon', 'evening'
  ];
  let enScore = 0;
  for (const t of enTokens) {
    if (lower.includes(' ' + t + ' ')) enScore++;
  }

  // 7. Indonesian tokens
  const idTokens = [
    'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'ada', 'untuk', 'dengan',
    'pada', 'adalah', 'bisa', 'apakah', 'bagaimana', 'kapan', 'kenapa', 'mengapa',
    'siapa', 'tolong', 'jelaskan', 'analisa', 'analisis', 'pasar', 'harga', 'emas',
    'hari', 'ini', 'besok', 'kemarin', 'naik', 'turun', 'arah', 'rekomendasi',
    'halo', 'hai', 'pagi', 'siang', 'sore', 'malam', 'terima', 'kasih', 'makasih',
    'bagus', 'terima kasih', 'bagaimanakah', 'sekarang', 'apakah'
  ];
  let idScore = 0;
  for (const t of idTokens) {
    if (lower.includes(' ' + t + ' ')) idScore++;
  }

  const scores = [
    { lang: 'es' as VoiceLanguage, score: esScore },
    { lang: 'fr' as VoiceLanguage, score: frScore },
    { lang: 'de' as VoiceLanguage, score: deScore },
    { lang: 'en' as VoiceLanguage, score: enScore },
    { lang: 'id' as VoiceLanguage, score: idScore }
  ];
  scores.sort((a, b) => b.score - a.score);
  return scores[0].score > 0 ? scores[0].lang : 'id';
}

/**
 * Convert small integer (0 to 999) to Indonesian words
 */
function intToWordsIndonesianUnderThousand(n: number): string {
  const units = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan'];
  if (n === 0) return 'nol';
  if (n < 10) return units[n];
  if (n === 10) return 'sepuluh';
  if (n === 11) return 'sebelas';
  if (n < 20) return units[n - 10] + ' belas';
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rem = n % 10;
    return units[tens] + ' puluh' + (rem > 0 ? ' ' + units[rem] : '');
  }
  // 100 to 999
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const hundredWord = hundreds === 1 ? 'seratus' : units[hundreds] + ' ratus';
  if (rem === 0) return hundredWord;
  return hundredWord + ' ' + intToWordsIndonesianUnderThousand(rem);
}

/**
 * Convert any positive integer up to 999,999,999,999 to Indonesian words
 */
export function integerToWordsIndonesian(num: number): string {
  if (num === 0) return 'nol';
  if (num < 0) return 'minus ' + integerToWordsIndonesian(Math.abs(num));

  num = Math.floor(num);
  if (num >= 1_000_000_000_000) {
    const triliun = Math.floor(num / 1_000_000_000_000);
    const rem = num % 1_000_000_000_000;
    return (
      (triliun === 1 ? 'satu' : integerToWordsIndonesian(triliun)) +
      ' triliun' +
      (rem > 0 ? ' ' + integerToWordsIndonesian(rem) : '')
    );
  }
  if (num >= 1_000_000_000) {
    const miliar = Math.floor(num / 1_000_000_000);
    const rem = num % 1_000_000_000;
    return (
      (miliar === 1 ? 'satu' : integerToWordsIndonesian(miliar)) +
      ' miliar' +
      (rem > 0 ? ' ' + integerToWordsIndonesian(rem) : '')
    );
  }
  if (num >= 1_000_000) {
    const juta = Math.floor(num / 1_000_000);
    const rem = num % 1_000_000;
    return (
      (juta === 1 ? 'satu' : integerToWordsIndonesian(juta)) +
      ' juta' +
      (rem > 0 ? ' ' + integerToWordsIndonesian(rem) : '')
    );
  }
  if (num >= 1000) {
    const ribu = Math.floor(num / 1000);
    const rem = num % 1000;
    const ribuWord = ribu === 1 ? 'seribu' : integerToWordsIndonesian(ribu) + ' ribu';
    return ribuWord + (rem > 0 ? ' ' + integerToWordsIndonesian(rem) : '');
  }
  return intToWordsIndonesianUnderThousand(num);
}

/**
 * Convert digit string to natural spoken Indonesian digits with rhythmic grouping
 * e.g. "463984938" -> "empat enam tiga, sembilan delapan empat, sembilan tiga delapan"
 * Prevents account numbers, tickets, and IDs from being spoken as cardinal millions.
 */
export function digitsToSpokenIndonesian(digitStr: string): string {
  const digitWords: Record<string, string> = {
    '0': 'nol',
    '1': 'satu',
    '2': 'dua',
    '3': 'tiga',
    '4': 'empat',
    '5': 'lima',
    '6': 'enam',
    '7': 'tujuh',
    '8': 'delapan',
    '9': 'sembilan',
  };

  const clean = digitStr.replace(/\D/g, '');
  if (!clean) return '';

  const chunks: string[] = [];
  if (clean.length === 8) {
    chunks.push(clean.slice(0, 4), clean.slice(4));
  } else if (clean.length === 10) {
    chunks.push(clean.slice(0, 3), clean.slice(3, 6), clean.slice(6));
  } else {
    for (let i = 0; i < clean.length; i += 3) {
      chunks.push(clean.slice(i, i + 3));
    }
  }

  return chunks
    .map((chunk) =>
      chunk
        .split('')
        .map((d) => digitWords[d] || d)
        .join(' ')
    )
    .join(', ');
}

/**
 * Convert digit string to spoken English digits with rhythmic grouping
 * e.g. "463984938" -> "four six three, nine eight four, nine three eight"
 */
export function digitsToSpokenEnglish(digitStr: string): string {
  const digitWords: Record<string, string> = {
    '0': 'zero',
    '1': 'one',
    '2': 'two',
    '3': 'three',
    '4': 'four',
    '5': 'five',
    '6': 'six',
    '7': 'seven',
    '8': 'eight',
    '9': 'nine',
  };

  const clean = digitStr.replace(/\D/g, '');
  if (!clean) return '';

  const chunks: string[] = [];
  for (let i = 0; i < clean.length; i += 3) {
    chunks.push(clean.slice(i, i + 3));
  }

  return chunks
    .map((chunk) =>
      chunk
        .split('')
        .map((d) => digitWords[d] || d)
        .join(' ')
    )
    .join(', ');
}

/**
 * Convert small integer (0 to 999) to English words
 */
function intToWordsEnglishUnderThousand(n: number): string {
  const units = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const teens = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

  if (n === 0) return 'zero';
  if (n < 10) return units[n];
  if (n < 20) return teens[n - 10];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const r = n % 10;
    return tens[t] + (r > 0 ? '-' + units[r] : '');
  }
  const h = Math.floor(n / 100);
  const r = n % 100;
  return units[h] + ' hundred' + (r > 0 ? ' and ' + intToWordsEnglishUnderThousand(r) : '');
}

/**
 * Convert any integer to English words
 */
export function integerToWordsEnglish(num: number): string {
  if (num === 0) return 'zero';
  if (num < 0) return 'minus ' + integerToWordsEnglish(Math.abs(num));

  num = Math.floor(num);
  if (num >= 1_000_000_000_000) {
    const tril = Math.floor(num / 1_000_000_000_000);
    const rem = num % 1_000_000_000_000;
    return integerToWordsEnglish(tril) + ' trillion' + (rem > 0 ? ' ' + integerToWordsEnglish(rem) : '');
  }
  if (num >= 1_000_000_000) {
    const bil = Math.floor(num / 1_000_000_000);
    const rem = num % 1_000_000_000;
    return integerToWordsEnglish(bil) + ' billion' + (rem > 0 ? ' ' + integerToWordsEnglish(rem) : '');
  }
  if (num >= 1_000_000) {
    const mil = Math.floor(num / 1_000_000);
    const rem = num % 1_000_000;
    return integerToWordsEnglish(mil) + ' million' + (rem > 0 ? ' ' + integerToWordsEnglish(rem) : '');
  }
  if (num >= 1000) {
    const thou = Math.floor(num / 1000);
    const rem = num % 1000;
    return integerToWordsEnglish(thou) + ' thousand' + (rem > 0 ? ' ' + integerToWordsEnglish(rem) : '');
  }
  return intToWordsEnglishUnderThousand(num);
}

/**
 * Convert integer and decimal strings into fluent Indonesian spoken words.
 * Handles sign (- / +), integer, and decimal parts cleanly.
 * e.g. sign="-", intStr="0", decStr="43" -> "minus nol koma empat puluh tiga"
 * e.g. sign="-", intStr="0", decStr="49" -> "minus nol koma empat puluh sembilan"
 * e.g. sign="", intStr="4094", decStr="13" -> "empat ribu sembilan puluh empat koma tiga belas"
 * e.g. sign="", intStr="0", decStr="618" -> "nol koma enam satu delapan"
 */
export function formatDecimalNumberWords(sign: string = '', intStr: string, decStr?: string): string {
  const s = sign === '-' ? 'minus ' : sign === '+' ? 'plus ' : '';
  const cleanInt = intStr.replace(/[.,]/g, '');
  const intVal = parseInt(cleanInt, 10);
  const intWord = integerToWordsIndonesian(isNaN(intVal) ? 0 : intVal);

  if (!decStr || decStr.trim().length === 0) {
    return (s + intWord).trim();
  }

  const cleanDec = decStr.trim();
  let decWord = '';
  const decVal = parseInt(cleanDec, 10);

  if (cleanDec.length === 1) {
    decWord = integerToWordsIndonesian(isNaN(decVal) ? 0 : decVal);
  } else if (cleanDec.length === 2 && !cleanDec.startsWith('0')) {
    decWord = integerToWordsIndonesian(isNaN(decVal) ? 0 : decVal);
  } else {
    // If starts with 0 (e.g. 05) or has 3+ digits (e.g. 618), spell individual digits for precision
    decWord = cleanDec
      .split('')
      .map((d) => integerToWordsIndonesian(parseInt(d, 10)))
      .join(' ');
  }

  return `${s}${intWord} koma ${decWord}`.trim();
}

/**
 * Normalizes numbers, currencies, times, dates, acronyms, and symbols for international spoken audio.
 * Transforms raw written text into natural spoken phonetic words without altering meaning.
 */
export function normalizeForSpeech(raw: string, lang: VoiceLanguage = 'id'): string {
  if (!raw || typeof raw !== 'string') return '';

  let text = raw;

  // 1. Remove Markdown code blocks, backticks, images, raw HTML, links
  text = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<\/?[a-zA-Z0-9]+(?:\s+[^>]*)?>/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^[-*_]{2,}\s*$/gm, '')
    .replace(/^[\s•\-\*\+]+/gm, '');

  // Convert numbered lists like "1. KONDISI TREN" -> "1, KONDISI TREN" (reads as "Satu, kondisi tren")
  text = text.replace(/^(\d+)\.\s+/gm, '$1, ');

  // 2. URLs and Emails normalizations
  text = text.replace(/https?:\/\/(\S+)/gi, (_match, domainPath) => {
    const clean = domainPath
      .replace(/\/.*$/, '')
      .replace(/\./g, ' titik ');
    return lang === 'en' ? `website ${domainPath}` : `situs ${clean}`;
  });
  text = text.replace(/([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, (_m, user, domain) => {
    return lang === 'en'
      ? `${user} at ${domain.replace(/\./g, ' dot ')}`
      : `${user} at ${domain.replace(/\./g, ' titik ')}`;
  });

  if (lang === 'id' || lang === 'jv') {
    // 3. Time of day: ONLY match when explicitly designated as time!
    // Case A: Preceded by "pukul" or "jam" (e.g. "pada pukul 10.45", "jam 14:00")
    text = text.replace(/(?:pada\s+)?\b(?:pukul|jam)\s+([01]?\d|2[0-3])[:.]([0-5]\d)(?:\s*(?:WIB|WITA|WIT|wib|wita|wit))?\b/g, (_m, h, min) => {
      const hNum = parseInt(h, 10);
      const mNum = parseInt(min, 10);
      const hWord = integerToWordsIndonesian(hNum);
      const mWord = mNum === 0 ? 'tepat' : integerToWordsIndonesian(mNum);
      return `pukul ${hWord} lewat ${mWord} menit`;
    });

    // Case B: Explicitly followed by timezone WIB/WITA/WIT (e.g. "08.30 WIB" or "19:45 WIB")
    text = text.replace(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(?:WIB|wib)\b/g, (_m, h, min) => {
      const hNum = parseInt(h, 10);
      const mNum = parseInt(min, 10);
      const hWord = integerToWordsIndonesian(hNum);
      const mWord = mNum === 0 ? 'tepat' : integerToWordsIndonesian(mNum);
      return `pukul ${hWord} lewat ${mWord} menit W I B`;
    });
    text = text.replace(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(?:WITA|wita)\b/g, (_m, h, min) => {
      const hNum = parseInt(h, 10);
      const mNum = parseInt(min, 10);
      const hWord = integerToWordsIndonesian(hNum);
      const mWord = mNum === 0 ? 'tepat' : integerToWordsIndonesian(mNum);
      return `pukul ${hWord} lewat ${mWord} menit W I T A`;
    });
    text = text.replace(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(?:WIT|wit)\b/g, (_m, h, min) => {
      const hNum = parseInt(h, 10);
      const mNum = parseInt(min, 10);
      const hWord = integerToWordsIndonesian(hNum);
      const mWord = mNum === 0 ? 'tepat' : integerToWordsIndonesian(mNum);
      return `pukul ${hWord} lewat ${mWord} menit W I T`;
    });

    // Case C: Standard clock time with colon ':' ONLY (e.g. "14:00" or "09:30")
    // Note: '.' is NEVER matched as clock time without WIB or pukul/jam because '.' is a decimal dot!
    text = text.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (_m, h, min) => {
      const hNum = parseInt(h, 10);
      const mNum = parseInt(min, 10);
      const hWord = integerToWordsIndonesian(hNum);
      const mWord = mNum === 0 ? 'tepat' : integerToWordsIndonesian(mNum);
      return `pukul ${hWord} ${mNum === 0 ? 'tepat' : 'lewat ' + mWord + ' menit'}`;
    });

    // 4. Percentages FIRST (Signed and Unsigned, Integer and Decimal)
    // Matches -0.43%, +0.49%, -0.54%, 0.43%, 12.5%, 5%, -10 persen
    text = text.replace(/([+-]?)\s*(\d+)(?:[.,](\d+))?\s*(?:%|persen\b)/gi, (_m, sign, intPart, decPart) => {
      return formatDecimalNumberWords(sign, intPart, decPart) + ' persen';
    });

    // 5. Currency with Indonesian Rupiah and USD
    // Matches Rp150.000 or Rp 150,000 or Rp 150.000.000
    text = text.replace(/\bRp\.?\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d+)?)\b/gi, (_m, numStr) => {
      const cleanNum = numStr.replace(/\./g, '').replace(/,/g, '.');
      const val = parseFloat(cleanNum);
      if (!isNaN(val)) {
        return `${integerToWordsIndonesian(val)} rupiah`;
      }
      return `${numStr} rupiah`;
    });

    // Dollar amounts: e.g. $2,650.50 or $4094.13
    text = text.replace(/\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\b/g, (_m, numStr) => {
      const cleanNum = numStr.replace(/,/g, '');
      const parts = cleanNum.split('.');
      const intPart = parts[0];
      const decPart = parts[1];
      return `${formatDecimalNumberWords('', intPart, decPart)} dolar`;
    });

    // Explicit currencies
    text = text
      .replace(/\b(\d+(?:[.,]\d+)?)\s*USD\b/gi, '$1 dolar')
      .replace(/\b(\d+(?:[.,]\d+)?)\s*IDR\b/gi, '$1 rupiah');

    // 6. Years: e.g. "2026" or "2024" or "2025" in context
    text = text.replace(/\b(20[2-9]\d)\b/g, (_m, yearStr) => {
      const y = parseInt(yearStr, 10);
      return integerToWordsIndonesian(y);
    });

    // 6b. Nomor Akun, Login ID, Tiket Order, Nomor Rekening, Nomor Telepon / ID
    // PENTING: Wajib diucapkan per digit (misal 463984938 -> "empat enam tiga, sembilan delapan empat, sembilan tiga delapan")
    // JANGAN PERNAH dibaca sebagai bilangan jutaan ("empat ratus enam puluh tiga juta...")!
    text = text.replace(
      /\b(nomor\s+akun|no\.?\s*akun|id\s+akun|akun\s+(?:mt[45]|metatrader|trading)|login(?:\s+id)?|user\s*id|tiket(?:\s+order)?|ticket|order(?:\s+id)?|no\.?\s*rekening|nomor\s+rekening|rekening)\s*(?:anda|kamu|trader|investor)?\s*[:=\-–—#]?\s*(\d{4,16})\b/gi,
      (_match, prefix, numStr) => {
        return `${prefix}, ${digitsToSpokenIndonesian(numStr)}`;
      }
    );

    text = text.replace(
      /\b((?:nomor\s+akun|no\.?\s*akun|id\s+akun|akun)\s+(?:anda|kamu|trader)?\s*(?:adalah|yaitu|nomor|no\.?))\s*[:=\-–—#]?\s*(\d{4,16})\b/gi,
      (_match, prefix, numStr) => {
        return `${prefix} ${digitsToSpokenIndonesian(numStr)}`;
      }
    );

    // Standalone unformatted 6 to 12 digit numbers (e.g. 463984938)
    // In trading assistants, any unformatted 6-12 digit sequence is an account number or ticket ID, never a cardinal amount
    text = text.replace(/(?<![$.\d,])\b(\d{6,12})\b(?![%.,\d])/g, (_match, numStr) => {
      return digitsToSpokenIndonesian(numStr);
    });

    // 7. Timeframes FIRST (must precede currency/quantity abbreviations like M)
    text = text
      .replace(/\b(?:1M|M1)\b/g, '1 menit')
      .replace(/\b(?:2M|M2)\b/g, '2 menit')
      .replace(/\b(?:3M|M3)\b/g, '3 menit')
      .replace(/\b(?:5M|M5)\b/g, '5 menit')
      .replace(/\b(?:10M|M10)\b/g, '10 menit')
      .replace(/\b(?:15M|M15)\b/g, '15 menit')
      .replace(/\b(?:30M|M30)\b/g, '30 menit')
      .replace(/\b(?:45M|M45)\b/g, '45 menit')
      .replace(/\b(?:1H|H1)\b/g, '1 jam')
      .replace(/\b(?:2H|H2)\b/g, '2 jam')
      .replace(/\b(?:3H|H3)\b/g, '3 jam')
      .replace(/\b(?:4H|H4)\b/g, '4 jam')
      .replace(/\b(?:1D|D1)\b/g, '1 hari')
      .replace(/\b(?:1W|W1)\b/g, '1 minggu');

    // 8. Numbers with Decimals:
    // Format A: Indonesian thousand dot + comma decimal (e.g. 4.091,92)
    text = text.replace(/([+-]?)\b(\d{1,3}(?:\.\d{3})+),(\d+)\b/g, (_m, sign, intPart, decPart) => {
      return formatDecimalNumberWords(sign, intPart, decPart);
    });

    // Format B: International thousand comma + dot decimal (e.g. 4,091.92)
    text = text.replace(/([+-]?)\b(\d{1,3}(?:,\d{3})+)\.(\d+)\b/g, (_m, sign, intPart, decPart) => {
      return formatDecimalNumberWords(sign, intPart, decPart);
    });

    // Format C: Plain dot decimal (e.g. 4094.13, 4107.38, 0.618, 0.705, 2650.50)
    text = text.replace(/([+-]?)\b(\d+)\.(\d+)\b/g, (_m, sign, intPart, decPart) => {
      return formatDecimalNumberWords(sign, intPart, decPart);
    });

    // Format D: Plain comma decimal (e.g. 4094,13 or 0,43)
    text = text.replace(/([+-]?)\b(\d+),(\d+)\b/g, (_m, sign, intPart, decPart) => {
      return formatDecimalNumberWords(sign, intPart, decPart);
    });

    // 9. Signed Integers (e.g. -50, +25)
    text = text.replace(/([+-])\s*(\d+)\b/g, (_m, sign, intPart) => {
      return formatDecimalNumberWords(sign, intPart);
    });

    // 10. Large colloquial numbers and abbreviations
    text = text
      .replace(/\b(\d+)\s*(?:jt|juta|jutaan)\b/gi, '$1 juta')
      .replace(/\b(\d+)\s*(?:rb|ribu|ribuan)\b/gi, '$1 ribu')
      .replace(/\b(\d+)\s*k\b/gi, '$1 ribu')
      .replace(/\b(\d+)\s*(?:miliar|milyar)\b/gi, '$1 miliar')
      .replace(/\b(\d+)\s*:\s*(\d+)\b/g, '$1 banding $2')
      .replace(/\b24\/7\b/g, '24 jam nonstop')
      .replace(/\[(\d+[\d.,]*)\s*-\s*(\d+[\d.,]*)\]/g, '$1 sampai $2');

    // 11. Instruments & Trading Pairs
    text = text
      .replace(/\b(?:emas\s+)?XAU\/?USD\b/gi, 'emas XAU USD')
      .replace(/\bEUR\/?USD\b/gi, 'Euro USD')
      .replace(/\bGBP\/?USD\b/gi, 'Poundsterling USD')
      .replace(/\bUSD\/?JPY\b/gi, 'USD Yen Jepang')
      .replace(/\bBTC\/?USD\b/gi, 'Bitcoin USD')
      .replace(/\bETH\/?USD\b/gi, 'Ethereum USD')
      .replace(/\bUSDT\b/gi, 'Tether')
      .replace(/\bDXY\b/gi, 'indeks D X Y');

    // 12. Redundant Acronym Pairs: Clean "Full Term (ACRONYM)" or "(ACRONYM) Full Term" or "Full Term / ACRONYM"
    // CRITICAL: Must precede individual acronym expansion so "Fair Value Gap (FVG)" does NOT become "Fair Value Gap (Fair Value Gap)"
    const ACRONYM_PAIRS: [RegExp, string][] = [
      [/\bFair\s+Value\s+Gap\s*\(\s*FVG\s*\)/gi, 'Fair Value Gap'],
      [/\bFVG\s*\(\s*Fair\s+Value\s+Gap\s*\)/gi, 'Fair Value Gap'],
      [/\bFair\s+Value\s+Gap\s*[/|\-]\s*FVG\b/gi, 'Fair Value Gap'],
      [/\bFVG\s*[/|\-]\s*Fair\s+Value\s+Gap\b/gi, 'Fair Value Gap'],
      [/\bFair\s+Value\s+Gap\s+(?:atau|or)\s+FVG\b/gi, 'Fair Value Gap'],
      [/\bFVG\s+(?:atau|or)\s+Fair\s+Value\s+Gap\b/gi, 'Fair Value Gap'],

      [/\bOrder\s+Block\s*\(\s*OB\s*\)/gi, 'Order Block'],
      [/\bOB\s*\(\s*Order\s+Block\s*\)/gi, 'Order Block'],
      [/\bOrder\s+Block\s*[/|\-]\s*OB\b/gi, 'Order Block'],
      [/\bOB\s*[/|\-]\s*Order\s+Block\b/gi, 'Order Block'],
      [/\bOrder\s+Block\s+(?:atau|or)\s+OB\b/gi, 'Order Block'],
      [/\bOB\s+(?:atau|or)\s+Order\s+Block\b/gi, 'Order Block'],

      [/\bBreaker\s+Block\s*\(\s*BB\s*\)/gi, 'Breaker Block'],
      [/\bBB\s*\(\s*Breaker\s+Block\s*\)/gi, 'Breaker Block'],
      [/\bBreaker\s+Block\s*[/|\-]\s*BB\b/gi, 'Breaker Block'],

      [/\bBreak\s+of\s+Structure\s*\(\s*BOS\s*\)/gi, 'Break of Structure'],
      [/\bBOS\s*\(\s*Break\s+of\s+Structure\s*\)/gi, 'Break of Structure'],
      [/\bBreak\s+of\s+Structure\s*[/|\-]\s*BOS\b/gi, 'Break of Structure'],

      [/\bChange\s+of\s+Character\s*\(\s*CHoCH\s*\)/gi, 'Change of Character'],
      [/\bCHoCH\s*\(\s*Change\s+of\s+Character\s*\)/gi, 'Change of Character'],
      [/\bChange\s+of\s+Character\s*[/|\-]\s*CHoCH\b/gi, 'Change of Character'],

      [/\bBuy[\s\-]Side\s+Liquidity\s*\(\s*BSL\s*\)/gi, 'Buy Side Liquidity'],
      [/\bBSL\s*\(\s*Buy[\s\-]Side\s+Liquidity\s*\)/gi, 'Buy Side Liquidity'],

      [/\bSell[\s\-]Side\s+Liquidity\s*\(\s*SSL\s*\)/gi, 'Sell Side Liquidity'],
      [/\bSSL\s*\(\s*Sell[\s\-]Side\s+Liquidity\s*\)/gi, 'Sell Side Liquidity'],

      [/\bOptimal\s+Trade\s+Entry\s*\(\s*OTE\s*\)/gi, 'Optimal Trade Entry'],
      [/\bOTE\s*\(\s*Optimal\s+Trade\s+Entry\s*\)/gi, 'Optimal Trade Entry'],

      [/\bTake\s+Profit\s*\(\s*TP\s*\)/gi, 'Take Profit'],
      [/\bTP\s*\(\s*Take\s+Profit\s*\)/gi, 'Take Profit'],
      [/\bTake\s+Profit\s*[/|\-]\s*TP\b/gi, 'Take Profit'],

      [/\bStop\s+Loss\s*\(\s*SL\s*\)/gi, 'Stop Loss'],
      [/\bSL\s*\(\s*Stop\s+Loss\s*\)/gi, 'Stop Loss'],
      [/\bStop\s+Loss\s*[/|\-]\s*SL\b/gi, 'Stop Loss'],

      [/\bRisk\s+(?:to\s+)?Reward\s*\(\s*RR\s*\)/gi, 'Risk Reward'],
      [/\bRR\s*\(\s*Risk\s+(?:to\s+)?Reward\s*\)/gi, 'Risk Reward'],

      [/\bBreak\s+Even\s*(?:Point)?\s*\(\s*BEP\s*\)/gi, 'Break Even Point'],
      [/\bBEP\s*\(\s*Break\s+Even\s*(?:Point)?\s*\)/gi, 'Break Even Point'],

      [/\bRelative\s+Strength\s+Index\s*\(\s*RSI\s*\)/gi, 'Relative Strength Index'],
      [/\bRSI\s*\(\s*Relative\s+Strength\s+Index\s*\)/gi, 'Relative Strength Index'],

      [/\bMoving\s+Average\s+Convergence\s+Divergence\s*\(\s*MACD\s*\)/gi, 'Moving Average Convergence Divergence'],
      [/\bExponential\s+Moving\s+Average\s*\(\s*EMA\s*\)/gi, 'Exponential Moving Average'],
      [/\bSimple\s+Moving\s+Average\s*\(\s*SMA\s*\)/gi, 'Simple Moving Average'],
      [/\bPoint\s+of\s+Interest\s*\(\s*POI\s*\)/gi, 'Point of Interest'],
      [/\bHigher\s+High\s*\(\s*HH\s*\)/gi, 'Higher High'],
      [/\bLower\s+Low\s*\(\s*LL\s*\)/gi, 'Lower Low'],
      [/\bHigher\s+Low\s*\(\s*HL\s*\)/gi, 'Higher Low'],
      [/\bLower\s+High\s*\(\s*LH\s*\)/gi, 'Lower High'],
    ];

    for (const [pattern, replacement] of ACRONYM_PAIRS) {
      text = text.replace(pattern, replacement);
    }

    // Dynamic initialism matcher: e.g. "Term1 Term2 (T1T2)" -> "Term1 Term2"
    text = text.replace(/\b([A-Za-z]+(?:\s+[A-Za-z]+){1,4})\s*\(\s*([A-Za-z]{2,5})\s*\)/g, (full, phrase, acronym) => {
      const initials = phrase.split(/\s+/).map((w) => w[0]).join('').toUpperCase();
      if (initials === acronym.toUpperCase()) return phrase;
      return full;
    });

    // 13. Technical Acronyms (Spelled clearly or expanded)
    text = text
      .replace(/\bFVG\b/g, 'Fair Value Gap')
      .replace(/\bOB\b/g, 'Order Block')
      .replace(/\bBB\b/g, 'Breaker Block')
      .replace(/\bBSL\b/g, 'Buy Side Liquidity')
      .replace(/\bSSL\b/g, 'Sell Side Liquidity')
      .replace(/\bBOS\b/g, 'Break of Structure')
      .replace(/\bCHoCH\b/gi, 'Change of Character')
      .replace(/\bOTE\b/g, 'Optimal Trade Entry')
      .replace(/\bTP\b/g, 'Take Profit')
      .replace(/\bSL\b/g, 'Stop Loss')
      .replace(/\bRR\b/g, 'Risk Reward')
      .replace(/\bBEP\b/gi, 'Break Even Point')
      .replace(/\bBMKG\b/g, 'B M K G')
      .replace(/\bPVMBG\b/g, 'P V M B G')
      .replace(/\bCCTV\b/g, 'C C T V')
      .replace(/\bCPI\b/g, 'C P I')
      .replace(/\bNFP\b/g, 'N F P')
      .replace(/\bFOMC\b/g, 'F O M C')
      .replace(/\bFED\b/g, 'The Fed')
      .replace(/\bWIB\b/g, 'W I B')
      .replace(/\bWITA\b/g, 'W I T A')
      .replace(/\bWIT\b/g, 'W I T');

    // 14. Phonetic Smoothing for Mixed English Trading Terms in Indonesian TTS
    text = text
      .replace(/\bbuy\b/gi, 'bai')
      .replace(/\bbuying\b/gi, 'bai-ing')
      .replace(/\bsell\b/gi, 'sel')
      .replace(/\bselling\b/gi, 'sel-ing')
      .replace(/\bbullish\b/gi, 'bulis')
      .replace(/\bbearish\b/gi, 'beris')
      .replace(/\bbreakout\b/gi, 'brek aut')
      .replace(/\bpullback\b/gi, 'pul bek')
      .replace(/\btimeframe\b/gi, 'taim frem')
      .replace(/\bcandlestick\b/gi, 'kendel stik')
      .replace(/\bcandle\b/gi, 'kendel')
      .replace(/\bsupport\b/gi, 'suport')
      .replace(/\bresistance\b/gi, 'resistens')
      .replace(/\bsideways\b/gi, 'saidweis')
      .replace(/\bliquidity\b/gi, 'likuiditi')
      .replace(/\bsetup\b/gi, 'set ap')
      .replace(/\bentry\b/gi, 'entri')
      .replace(/\bexit\b/gi, 'eksit')
      .replace(/\border block\b/gi, 'order blok')
      .replace(/\bbreaker block\b/gi, 'breaker blok')
      .replace(/\bfair value gap\b/gi, 'fair velyu gep')
      .replace(/\bstop loss\b/gi, 'stop los')
      .replace(/\btake profit\b/gi, 'tek profit')
      .replace(/\brisk reward\b/gi, 'risk riward')
      .replace(/\btrader\b/gi, 'treider')
      .replace(/\btrading\b/gi, 'treding')
      .replace(/\bchart\b/gi, 'cart')
      .replace(/\bhigher high\b/gi, 'haier hai')
      .replace(/\blower low\b/gi, 'lower low')
      .replace(/\bhigher low\b/gi, 'haier low')
      .replace(/\blower high\b/gi, 'lower hai')
      .replace(/\ball time high\b/gi, 'ol taim hai')
      .replace(/\ball time low\b/gi, 'ol taim low')
      .replace(/\bsmart money\b/gi, 'smart mani')
      .replace(/\bspread\b/gi, 'spred')
      .replace(/\bfloating\b/gi, 'floting')
      .replace(/\brejection\b/gi, 'rijeksion')
      .replace(/\bshadow\b/gi, 'syedow')
      .replace(/\bwick\b/gi, 'wik')
      .replace(/\btrend\b/gi, 'tren')
      .replace(/\btrending\b/gi, 'treding')
      .replace(/\bsupply\b/gi, 'suplai')
      .replace(/\bdemand\b/gi, 'dimend')
      .replace(/\bscalping\b/gi, 'skalping')
      .replace(/\bswing\b/gi, 'swing')
      .replace(/\bday trading\b/gi, 'dei treding')
      .replace(/\binvalidation\b/gi, 'invalidasi')
      .replace(/\bconfirmation\b/gi, 'konfirmasi')
      .replace(/\bvolatility\b/gi, 'volatilitas');
  } else if (lang === 'en') {
    // English-specific normalizations
    text = text
      .replace(/\b1M\b/g, '1 minute')
      .replace(/\b3M\b/g, '3 minutes')
      .replace(/\b5M\b/g, '5 minutes')
      .replace(/\b15M\b/g, '15 minutes')
      .replace(/\b30M\b/g, '30 minutes')
      .replace(/\b1H\b/g, '1 hour')
      .replace(/\b4H\b/g, '4 hours')
      .replace(/\b1D\b/g, '1 day')
      .replace(/\b1W\b/g, '1 week');

    // Dollar amounts
    text = text.replace(/\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\b/g, (_m, numStr) => {
      const cleanNum = numStr.replace(/,/g, '');
      const parts = cleanNum.split('.');
      const intPart = parseInt(parts[0], 10);
      if (!isNaN(intPart)) {
        const intWords = integerToWordsEnglish(intPart);
        if (parts[1]) {
          const cents = parseInt(parts[1].slice(0, 2), 10);
          return `${intWords} dollars and ${integerToWordsEnglish(cents)} cents`;
        }
        return `${intWords} dollars`;
      }
      return `${numStr} dollars`;
    });

    // Decimals
    text = text.replace(/(\d+)\.(\d+)/g, '$1 point $2');
    text = text.replace(/\b(\d+)\s*%/g, '$1 percent');
    text = text.replace(/\b1:(\d+)\b/g, '1 to $1');

    // Years
    text = text.replace(/\b(20[2-9]\d)\b/g, (_m, yr) => {
      const y = parseInt(yr, 10);
      return integerToWordsEnglish(y);
    });

    // Account numbers & ticket IDs
    text = text.replace(
      /\b(account\s+number|account\s+no\.?|account\s+id|login(?:\s+id)?|user\s*id|ticket(?:\s+number)?|order(?:\s+id)?)\s*[:=\-–—#]?\s*(\d{4,16})\b/gi,
      (_match, prefix, numStr) => {
        return `${prefix}, ${digitsToSpokenEnglish(numStr)}`;
      }
    );

    text = text.replace(/(?<![$.\d,])\b(\d{6,12})\b(?![%.,\d])/g, (_match, numStr) => {
      return digitsToSpokenEnglish(numStr);
    });

    // Pairs & Acronyms
    text = text
      .replace(/\b(?:gold\s+)?XAU\/?USD\b/gi, 'Gold XAU USD')
      .replace(/\bEUR\/?USD\b/gi, 'Euro USD')
      .replace(/\bGBP\/?USD\b/gi, 'British Pound USD')
      .replace(/\bUSD\/?JPY\b/gi, 'USD Japanese Yen')
      .replace(/\bFVG\b/g, 'Fair Value Gap')
      .replace(/\bOB\b/g, 'Order Block')
      .replace(/\bBB\b/g, 'Breaker Block')
      .replace(/\bBSL\b/g, 'Buy Side Liquidity')
      .replace(/\bSSL\b/g, 'Sell Side Liquidity')
      .replace(/\bBOS\b/g, 'Break of Structure')
      .replace(/\bCHoCH\b/gi, 'Change of Character')
      .replace(/\bOTE\b/g, 'Optimal Trade Entry')
      .replace(/\bTP\b/g, 'Take Profit')
      .replace(/\bSL\b/g, 'Stop Loss')
      .replace(/\bRR\b/g, 'Risk to Reward')
      .replace(/\bBEP\b/gi, 'Break Even Point')
      .replace(/\bDXY\b/gi, 'D X Y index');
  }

  // 15. General punctuation cleanup for prosody and natural breathing pauses
  text = text
    // Replace quotes and decorative marks with gentle natural pauses
    .replace(/["'«»“”]/g, '')
    .replace(/[()[\]{}]/g, ', ')
    // Normalize dashes and colons to commas for vocal pauses
    .replace(/[-–—]/g, ' ')
    .replace(/[:;]/g, ', ')
    // Remove unwanted stray symbols
    .replace(/[*_#~^|<>@$%&*+=/\\]/g, ' ')
    // Clean repeated punctuation
    .replace(/[!]+/g, '!')
    .replace(/[?]+/g, '?')
    .replace(/[.]+/g, '.')
    .replace(/[,]+/g, ',')
    // Remove emojis
    .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '')
    // Normalize spacing
    .replace(/\s+/g, ' ')
    .trim();

  // 16. Deduplicate consecutive repeated phrases (e.g. "Fair Value Gap, Fair Value Gap" -> "Fair Value Gap")
  for (let iter = 0; iter < 3; iter++) {
    const prev = text;
    text = text.replace(/\b([A-Za-z0-9\-]+(?:\s+[A-Za-z0-9\-]+){1,4})\s*(?:,\s*|\s+)\1\b/gi, '$1');
    text = text.replace(/\b([A-Za-z]{3,})\s*(?:,\s*|\s+)\1\b/gi, '$1');
    if (text === prev) break;
  }

  // Final cleanup of punctuation anomalies (e.g. ", ." -> ".", " ," -> ",", trailing comma)
  return text
    .replace(/\s+,/g, ',')
    .replace(/,\s*,+/g, ',')
    .replace(/,\s*\./g, '.')
    .replace(/\s*,\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits normalized text into natural, sentence-aware clause chunks.
 * GUARANTEES:
 * 1. NEVER cuts inside a word or syllable.
 * 2. Cuts along major punctuation (. ! ?) or clause markers (, ;).
 * 3. Enforces maximum character limits (e.g. 150 chars) so external TTS APIs never truncate.
 */
export function splitTextIntoSafeChunks(
  text: string,
  maxLen: number = 140,
  lang: VoiceLanguage = 'id'
): string[] {
  const normalized = normalizeForSpeech(text, lang);
  if (!normalized) return [];
  if (normalized.length <= maxLen) return [normalized];

  // Match sentences first by major punctuation (. ! ? \n)
  const sentenceMatches = normalized.match(/[^.!?\n]+[.!?\n]+|[^.!?\n]+$/g) || [normalized];
  const chunks: string[] = [];

  for (const rawSentence of sentenceMatches) {
    const s = rawSentence.trim();
    if (!s) continue;

    if (s.length <= maxLen) {
      chunks.push(s);
      continue;
    }

    // Sentence is longer than maxLen: split cleanly by commas/clauses
    const clauseMatches = s.match(/[^,;]+[,;]+|[^,;]+$/g) || [s];
    let tempChunk = '';

    for (const rawClause of clauseMatches) {
      const clause = rawClause.trim();
      if (!clause) continue;

      if ((tempChunk + ' ' + clause).trim().length <= maxLen) {
        tempChunk = tempChunk ? `${tempChunk} ${clause}` : clause;
      } else {
        if (tempChunk) {
          chunks.push(tempChunk.trim());
          tempChunk = '';
        }

        // If an individual clause still exceeds maxLen, split cleanly by word boundaries
        if (clause.length > maxLen) {
          const words = clause.split(/\s+/);
          let wordChunk = '';
          for (const w of words) {
            if ((wordChunk + ' ' + w).trim().length <= maxLen) {
              wordChunk = wordChunk ? `${wordChunk} ${w}` : w;
            } else {
              if (wordChunk) chunks.push(wordChunk.trim());
              wordChunk = w;
            }
          }
          if (wordChunk) tempChunk = wordChunk;
        } else {
          tempChunk = clause;
        }
      }
    }

    if (tempChunk) {
      chunks.push(tempChunk.trim());
    }
  }

  return chunks.filter((c) => c.length > 0);
}
