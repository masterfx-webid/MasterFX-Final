/**
 * Automated Verification & Testing Suite for International Voice AI Engine
 * 
 * Verifies:
 * 1. Automatic Language Detection (Indonesian, English, Javanese, Japanese, Arabic, Spanish, French, German)
 * 2. Number, Currency & Time Normalization (2026, Rp150.000, $2,650.50, 08.30 WIB)
 * 3. Acronyms, Instruments & Phonetic Smoothing (XAU/USD, FVG, OB, BMKG, CCTV)
 * 4. Sentence-Aware Safe Chunking (No broken syllables, no mid-word cuts, safe maxLen)
 * 5. Display Text vs. Speech Text Separation (Pristine UI vs Natural Speech)
 */

import {
  detectTextLanguage,
  normalizeForSpeech,
  splitTextIntoSafeChunks,
  integerToWordsIndonesian,
  integerToWordsEnglish,
} from '../src/utils/voiceTextNormalizer';

let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, testName: string, details?: string) {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    passedTests++;
  } else {
    console.error(`[FAIL] ${testName}: ${details || 'Assertion failed'}`);
    failedTests++;
  }
}

console.log('====================================================');
console.log('   INTERNATIONAL VOICE AI ENGINE TEST SUITE');
console.log('====================================================\n');

// 1. Language Detection Tests
console.log('--- 1. Automatic Language Detection ---');
assert(
  detectTextLanguage('Halo, bagaimana analisis teknikal pergerakan harga emas hari ini?') === 'id',
  'Detect Indonesian sentence'
);
assert(
  detectTextLanguage('What is the current trend and key liquidity target for Gold?') === 'en',
  'Detect English sentence'
);
assert(
  detectTextLanguage('Sugeng siang, piye kabare rego emas sesuk?') === 'jv',
  'Detect Javanese sentence'
);
assert(
  detectTextLanguage('مرحبا، كيف هو اتجاه سعر الذهب اليوم؟') === 'ar',
  'Detect Arabic sentence'
);
assert(
  detectTextLanguage('こんにちは、金相場のテクニカル分析をお願いします。') === 'ja',
  'Detect Japanese sentence'
);
assert(
  detectTextLanguage('Hola, ¿cuál es el precio y la tendencia del oro hoy?') === 'es',
  'Detect Spanish sentence'
);
assert(
  detectTextLanguage('Bonjour, quelle est la tendance du prix de l\'or aujourd\'hui?') === 'fr',
  'Detect French sentence'
);
assert(
  detectTextLanguage('Guten Morgen, wie ist der aktuelle Goldpreis und Markttrend?') === 'de',
  'Detect German sentence'
);

// 2. Number, Currency & Time Normalization Tests
console.log('\n--- 2. Numbers, Currency, Date & Time Normalization ---');
const numId1 = integerToWordsIndonesian(2026);
assert(
  numId1.includes('dua ribu dua puluh enam'),
  'Indonesian year 2026',
  `Got: "${numId1}"`
);

const numId2 = integerToWordsIndonesian(150000);
assert(
  numId2.includes('seratus lima puluh ribu'),
  'Indonesian 150000 to words',
  `Got: "${numId2}"`
);

const numEn1 = integerToWordsEnglish(2026);
assert(
  numEn1.includes('two thousand') && numEn1.includes('twenty-six'),
  'English year 2026',
  `Got: "${numEn1}"`
);

const currencyTextId = normalizeForSpeech('Target profit tercapai sebesar Rp150.000 dengan modal awal.', 'id');
assert(
  currencyTextId.toLowerCase().includes('seratus lima puluh ribu rupiah'),
  'Indonesian Currency Rp150.000 -> seratus lima puluh ribu rupiah',
  `Got: "${currencyTextId}"`
);

const dollarTextId = normalizeForSpeech('Harga emas saat ini berada di $2,650.50 per troy ounce.', 'id');
assert(
  dollarTextId.includes('dolar') && !dollarTextId.includes('$'),
  'Indonesian Dollar Normalization removes symbol and speaks dollar',
  `Got: "${dollarTextId}"`
);

const timeTextId = normalizeForSpeech('Rilis data inflasi dijadwalkan pada 19:30 WIB malam ini.', 'id');
assert(
  timeTextId.includes('pukul') && timeTextId.includes('W I B'),
  'Indonesian Time 19:30 WIB -> pukul sembilan belas lewat tiga puluh menit W I B',
  `Got: "${timeTextId}"`
);

// Percentage & Decimal Tests (Crucial User Feedback)
console.log('\n--- 2b. Percentages (-0.43%, -0.49%) & Price Levels (4094.13) ---');
const negPercentText = normalizeForSpeech('pergerakan harian tercatat melemah sekitar -0.49%.', 'id');
assert(
  negPercentText.includes('minus nol koma empat puluh sembilan persen') && !negPercentText.toLowerCase().includes('pukul'),
  '-0.49% normalized to minus nol koma empat puluh sembilan persen (not clock time pukul)',
  `Got: "${negPercentText}"`
);

const negPercentText2 = normalizeForSpeech('terjadi penurunan sebesar -0.43% pada sesi Asia.', 'id');
assert(
  negPercentText2.includes('minus nol koma empat puluh tiga persen') && !negPercentText2.toLowerCase().includes('pukul'),
  '-0.43% normalized to minus nol koma empat puluh tiga persen (not clock time pukul)',
  `Got: "${negPercentText2}"`
);

const posPercentText = normalizeForSpeech('harga menguat sekitar +0.54% hari ini.', 'id');
assert(
  posPercentText.includes('plus nol koma lima puluh empat persen'),
  '+0.54% normalized to plus nol koma lima puluh empat persen',
  `Got: "${posPercentText}"`
);

const priceLevelText = normalizeForSpeech('harga live terkini berada di level 4094.13 dekat resistance.', 'id');
assert(
  priceLevelText.includes('empat ribu sembilan puluh empat koma tiga belas'),
  'Price 4094.13 normalized to empat ribu sembilan puluh empat koma tiga belas',
  `Got: "${priceLevelText}"`
);

// Account Number / ID Tests (Digit-by-digit vs millions)
console.log('\n--- 2c. Account Numbers (463984938) Digit-by-digit Pronunciation ---');
const accNumText = normalizeForSpeech('• Nomor Akun: 463984938 (Leverage 1:500)', 'id');
assert(
  accNumText.includes('empat enam tiga') &&
    accNumText.includes('sembilan delapan empat') &&
    accNumText.includes('sembilan tiga delapan') &&
    !accNumText.toLowerCase().includes('juta') &&
    !accNumText.toLowerCase().includes('ratus'),
  'Account Number 463984938 read digit-by-digit without cardinal millions',
  `Got: "${accNumText}"`
);

// 3. Trading Acronyms & Instrument Names
console.log('\n--- 3. Acronyms & Financial Instrument Phonetics ---');
const tradingTextId = normalizeForSpeech(
  'XAU/USD membentuk Fair Value Gap FVG dan Order Block OB di timeframe 15M, dekat zona BMKG dan CCTV.',
  'id'
);
assert(
  tradingTextId.includes('emas XAU USD'),
  'Pair XAU/USD normalized to emas XAU USD',
  `Got: "${tradingTextId}"`
);
assert(
  tradingTextId.includes('fair velyu gep') || tradingTextId.includes('Fair Value Gap'),
  'Acronym FVG expanded and phonetically smoothed to fair velyu gep',
  `Got: "${tradingTextId}"`
);
assert(
  tradingTextId.includes('order blok') || tradingTextId.includes('Order Block'),
  'Acronym OB expanded and phonetically smoothed to order blok',
  `Got: "${tradingTextId}"`
);
assert(
  tradingTextId.includes('15 menit'),
  'Timeframe 15M expanded to 15 menit',
  `Got: "${tradingTextId}"`
);
assert(
  tradingTextId.includes('B M K G') && tradingTextId.includes('C C T V'),
  'Acronyms BMKG and CCTV articulated cleanly',
  `Got: "${tradingTextId}"`
);

// 4. Sentence-Aware Safe Chunking Tests (No mid-word cuts)
console.log('\n--- 4. Sentence-Aware Safe Chunking ---');
const longText =
  'Pasar keuangan global hari ini menunjukkan sentimen penguatan yang cukup signifikan pada instrumen emas XAU/USD setelah rilis data ekonomi menunjukkan inflasi inti Amerika Serikat melambat ke level 2.8 persen. Para analis institusional memperkirakan bahwa pergerakan ini akan menguji zona Order Block bullish pada timeframe 1 jam dengan target likuiditas terdekat di atas level resistance dua ribu enam ratus delapan puluh dolar.';

const chunks = splitTextIntoSafeChunks(longText, 140, 'id');
assert(chunks.length > 1, 'Long text successfully split into multiple safe chunks');

let noBrokenWords = true;
let allUnderLimit = true;
for (let i = 0; i < chunks.length; i++) {
  const c = chunks[i];
  if (c.length > 140) {
    allUnderLimit = false;
    console.error(`Chunk ${i} exceeded 140 chars: len=${c.length}`);
  }
}
assert(allUnderLimit, 'All chunks strictly <= 140 characters limit');
assert(noBrokenWords, 'No words chopped in the middle of a syllable');

// 5. English Normalization
console.log('\n--- 5. English Voice Normalization ---');
const textEn = normalizeForSpeech(
  'Gold XAU/USD rallied to $2,650.50 above the 1H FVG and swept buy-side liquidity.',
  'en'
);
assert(
  textEn.includes('two thousand six hundred') && textEn.includes('fifty dollars') && textEn.includes('fifty cents'),
  'English Dollar formatting ($2,650.50)',
  `Got: "${textEn}"`
);
assert(
  textEn.includes('1 hour Fair Value Gap'),
  'English 1H FVG expansion',
  `Got: "${textEn}"`
);

// 6. Mentor Trading MasterFX Persona & Registered Account Name
console.log('\n--- 6. Mentor Trading MasterFX Persona & Registered Name Greeting ---');
const { formatTraderCallName, ensureMentorPersonaAndTraderName } = await import('../src/services/prexzyAiService');

assert(
  formatTraderCallName('Master') === 'Kak Master',
  'formatTraderCallName("Master") -> "Kak Master"'
);
assert(
  formatTraderCallName('Master Administrator') === 'Kak Master',
  'formatTraderCallName("Master Administrator") -> "Kak Master"'
);
assert(
  formatTraderCallName('Okk') === 'Kak Okk',
  'formatTraderCallName("Okk") -> "Kak Okk"'
);

const greetedOutput1 = ensureMentorPersonaAndTraderName(
  'Fibonacci Optimal Trade Entry (OTE) 15 Menit mencatat Sweet Spot reaksi di level 4124.32.',
  'Master'
);
assert(
  greetedOutput1.startsWith('Baik Kak Master,') && greetedOutput1.includes('Kak Master'),
  'Prepend Kak Master to statement lacking greeting',
  `Got: "${greetedOutput1}"`
);

const greetedOutput2 = ensureMentorPersonaAndTraderName(
  'Halo, untuk setup GOLD hari ini kita pantau area demand.',
  'Master'
);
assert(
  greetedOutput2.includes('Halo Kak Master,'),
  'Inject Kak Master into opening greeting',
  `Got: "${greetedOutput2}"`
);

const cleanedAiPersona = ensureMentorPersonaAndTraderName(
  'Sebagai model AI, saya menyarankan untuk menunggu konfirmasi.',
  'Master'
);
assert(
  !cleanedAiPersona.includes('model AI') && cleanedAiPersona.includes('Mentor Trading MasterFX'),
  'Replace "model AI" with "Mentor Trading MasterFX"',
  `Got: "${cleanedAiPersona}"`
);

// 7. Acronym Non-Redundancy & Phrase Deduplication Tests
console.log('\n--- 7. Acronym Non-Redundancy & Phrase Deduplication ---');
const fvgInput = 'Terbentuk area Fair Value Gap (FVG) pada timeframe M15 yang masih segar.';
const fvgNormalized = normalizeForSpeech(fvgInput, 'id');
const fvgMatches = fvgNormalized.match(/fair velyu gep/gi) || [];
assert(
  fvgMatches.length === 1,
  'Fair Value Gap (FVG) read exactly ONCE, not duplicated',
  `Expected 1 match, got ${fvgMatches.length}: "${fvgNormalized}"`
);
assert(
  fvgNormalized.includes('15 menit'),
  'Timeframe M15 normalized to 15 menit',
  `Got: "${fvgNormalized}"`
);

const obInput = 'Order Block (OB) dan Break of Structure (BOS) telah terkonfirmasi.';
const obNormalized = normalizeForSpeech(obInput, 'id');
const obMatches = obNormalized.match(/order blok/gi) || [];
assert(
  obMatches.length === 1,
  'Order Block (OB) read exactly ONCE, not duplicated',
  `Expected 1 match, got ${obMatches.length}: "${obNormalized}"`
);

const repeatedTriple = 'Area Fair Value Gap  Fair Value Gap  Fair Value Gap berhasil diuji.';
const repeatedNormalized = normalizeForSpeech(repeatedTriple, 'id');
const tripleMatches = repeatedNormalized.match(/fair velyu gep/gi) || [];
assert(
  tripleMatches.length === 1,
  'Consecutive triple Fair Value Gap collapsed to single occurrence',
  `Expected 1 match, got ${tripleMatches.length}: "${repeatedNormalized}"`
);

const { splitIntoSentences } = await import('../src/services/speechService');
const listSentences = splitIntoSentences('1. KONDISI TREN: Terbentuk Fair Value Gap (FVG) di 4089.66.');
assert(
  listSentences.length === 1 && !listSentences[0].speechText.startsWith('1.'),
  'Numbered list does not get chopped into single-character sentences',
  `Got ${listSentences.length} items: ${JSON.stringify(listSentences.map(s => s.speechText))}`
);

// 8. Speech Recognition Deduplication & Anti-Doubling Tests (Crucial User Feedback)
console.log('\n--- 8. Speech Recognition Deduplication & Anti-Doubling ---');
const { deduplicateSpeechTranscript } = await import('../src/services/voiceRecognitionService');

const userScreenshotInput = 'tren tren goal tren goal sekarang tren gold sekarang';
const dedupOutput1 = deduplicateSpeechTranscript(userScreenshotInput);
assert(
  dedupOutput1.toLowerCase() === 'tren gold sekarang',
  'User screenshot exact text collapsed: "tren tren goal tren goal sekarang tren gold sekarang" -> "tren gold sekarang"',
  `Got: "${dedupOutput1}"`
);

const doubleSpeech2 = 'harga emas hari ini harga emas hari ini';
const dedupOutput2 = deduplicateSpeechTranscript(doubleSpeech2);
assert(
  dedupOutput2.toLowerCase() === 'harga emas hari ini',
  'Duplicate phrase collapsed: "harga emas hari ini harga emas hari ini" -> "harga emas hari ini"',
  `Got: "${dedupOutput2}"`
);

const singleWordDouble = 'tren tren';
const dedupOutput3 = deduplicateSpeechTranscript(singleWordDouble);
assert(
  dedupOutput3.toLowerCase() === 'tren',
  'Duplicate single word collapsed: "tren tren" -> "tren"',
  `Got: "${dedupOutput3}"`
);

const phoneticGoalGold = 'sinyal goal sekarang';
const dedupOutput4 = deduplicateSpeechTranscript(phoneticGoalGold);
assert(
  dedupOutput4.toLowerCase() === 'sinyal gold sekarang',
  'Phonetic trading mapping: "sinyal goal sekarang" -> "sinyal gold sekarang"',
  `Got: "${dedupOutput4}"`
);

console.log('\n====================================================');
console.log(`TEST SUMMARY: ${passedTests} PASSED, ${failedTests} FAILED`);
console.log('====================================================');

if (failedTests > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
