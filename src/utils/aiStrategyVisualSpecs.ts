/**
 * Institutional Strategy Visual Reference Engine
 *
 * Encodes canonical multi-source charting conventions (Dow/Market Structure,
 * ICT/Smart Money Concepts, LuxAlgo-style structure mapping, Supply & Demand,
 * Wyckoff Method, Elliott Wave, Scott Carney Harmonics, Fibonacci/OTE,
 * Classic Chart Patterns, Liquidity Engineering, VWAP/VP, BBMA, Sessions,
 * and Divergence) so AI-generated chart drawings look genuinely institutional
 * and strategy-accurate instead of generic built-in rectangle+RR defaults.
 */

export type StrategyVisualId =
  | 'market_structure'
  | 'smc_ict'
  | 'ifvg_fvg'
  | 'order_block'
  | 'liquidity'
  | 'supply_demand'
  | 'wyckoff'
  | 'elliott_wave'
  | 'harmonic'
  | 'fibonacci_ote'
  | 'trendline_channel'
  | 'chart_pattern'
  | 'sr_levels'
  | 'vwap_vp'
  | 'bbma'
  | 'session_killzone'
  | 'divergence'
  | 'trade_setup';

interface StrategyVisualSpec {
  id: StrategyVisualId;
  title: string;
  match: RegExp;
  rules: string[];
  /** True when this strategy normally should NOT emit unsolicited RR position boxes. */
  suppressAutoRrBox?: boolean;
}

const STRATEGY_SPECS: StrategyVisualSpec[] = [
  {
    id: 'market_structure',
    title: 'Market Structure (Institutional / TradingView–LuxAlgo Standard)',
    match: /\b(market\s*structure|struktur\s*pasar|structure|bos\b|choch\b|mss\b|hh\b|hl\b|lh\b|ll\b|swing\s+structure|internal\s+structure|dow\s+theory)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'WAJIB gambar di dalam 1 objek `"tool":"ai_sandbox"` (`"extendRight":false`) — JANGAN pakai `rectangle` besar, JANGAN pakai `horizontal_ray` full-layar, JANGAN pakai `long_position`/`short_position` kecuali trader eksplisit minta entry/setup/RR!',
      '1) SWING ZIG-ZAG: Hubungkan titik swing kronologis (`HL→HH→HL→HH` atau `LH→LL→LH→LL`) dari data "Urutan Swing Pivot" memakai 1 `polyline` tipis (`"width":1`, `"style":"solid"` untuk external swing atau `"dashed"` untuk internal, warna `"tone":"neutral"`/`#64748b`).',
      '2) LABEL SWING PIVOT (`HH`,`HL`,`LH`,`LL`,`EH`,`EL`): Pakai `kind:"text"` polos TANPA bingkai/box. WAJIB taruh di ATAS candle high (`"labelVAlign":"top"`) untuk `HH`/`LH`/`EH` dan di BAWAH candle low (`"labelVAlign":"bottom"`) untuk `HL`/`LL`/`EL`. Pakai `"fontSize":8.5`, `"bold":true`, warna bull (`#089981`/`#10b981`) untuk `HH`/`HL` dan bear (`#f23645`/`#f43f5e`) untuk `LH`/`LL`.',
      '3) GARIS BREAK (`BOS`/`CHoCH`/`MSS`): Pakai `kind:"level"` DENGAN 2 TITIK PERSIS (`"bar1"`/`"time1"` = candle swing yang ditembus, `"bar2"`/`"time2"` = candle body-close yang menembus, `"extendRight":false`, `"labelAlign":"center"`). Gunakan `"style":"solid"` untuk Swing Break (`BOS`/`CHoCH`) dan `"style":"dashed"` untuk Internal Break (`iBOS`/`iCHoCH`). Taruh `"label":"BOS"`/`"CHoCH"`/`"MSS"` di `"labelVAlign":"top"` untuk break bullish dan `"labelVAlign":"bottom"` untuk break bearish (gunakan 1-2 kata saja, tanpa angka panjang bila menumpuk!).',
      '4) HIERARKI BERSIH: Fokus pada 3-6 swing pivot terakhir & 2-4 break paling valid (body close, BUKAN wick sweep). Jika ada liquidity sweep (wick tembus tapi close balik), tandai `kind:"level"` dotted pendek berlabel `"Sweep"`.',
      '5) TANPA BOX R:R & TANPA TABEL MENUTUPI HEADER: Jangan tambahkan tabel besar di `top-left` pada mapping market structure murni; jika benar-benar perlu ringkasan bias 2-3 baris, letakkan di `"position":"bottom-left"` dengan maks 3 baris ringkas.',
    ],
  },
  {
    id: 'smc_ict',
    title: 'Smart Money Concepts / ICT (Dealing Range, OB, FVG, Liquidity)',
    match: /\b(smc\b|smart\s*money|ict\b|dealing\s*range|premium|discount|pdh\b|pdl\b|inducement|idm\b|displacement|amd\b|po3\b|power\s+of\s+3|breaker)\b/i,
    rules: [
      'Gunakan `"ai_sandbox"` untuk struktur presisi + `rectangle` / `level` ringkas yang rapi:',
      '1) EXTERNAL STRUCTURE: `polyline` swing leg + bounded `level` (`"extendRight":false`) untuk `BOS`/`CHoCH`/`MSS` dari swing asal ke candle body-close.',
      '2) ACTIVE DEALING RANGE: Tandai 3 garis tipis dotted (`"width":1`, `"style":"dotted"`) untuk Range High (`PDH`/`High`), `EQ 50%` (`midline`), dan Range Low (`PDL`/`Low`) — BUKAN blok kotak besar menutupi chart.',
      '3) ORDER BLOCK / BREAKER: `kind:"zone"` tipis (`"showBorder":false`, `"fillOpacity":0.12`, `"midline":true` untuk Mean Threshold 50%). Anchor persis di candle OB asal (`bar1`/`time1`). Jangan biarkan zona historis ter-mitigasi memanjang melewati candle.',
      '4) FVG / IMBALANCE: `kind:"zone"` ringkas (`"fillOpacity":0.10`, `"midline":true` untuk CE 50%), label pendek `"H1 FVG"` / `"Bear FVG"`.',
      '5) LIKUIDITAS: Garis dashed pendek (`"extendRight":false`) pada Equal Highs/Lows dengan label `"BSL"` / `"SSL"` / `"EQH"` / `"EQL"` di atas high / bawah low.',
      '6) BOX R:R HANYA jika trader meminta setup/entry/buy/sell/RR (jika diminta, pakai `"posCompactStats":true`, `"posShowPriceOffset":false`, `"posShowTickOffset":false`, `"posShowRr":true`, `"posFontSize":8`).',
    ],
  },
  {
    id: 'ifvg_fvg',
    title: 'Fair Value Gap & Inversion FVG (ICT CE 50%)',
    match: /\b(fvg\b|ifvg\b|fair\s*value\s*gap|inversion\s+fvg|imbalance|bisi\b|sibi\b|consequent\s+encroachment|ce\s*50)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Gambar FVG/IFVG dengan `kind:"zone"` di `"ai_sandbox"`: `"showBorder":false`, `"fillOpacity":0.11`, `"midline":true` (garis putus-putus CE 50% wajib terlihat!).',
      'Bedakan warna: Bullish FVG = tone bull, Bearish FVG = tone bear, IFVG (flip S/R) = violet/gold tipis dengan label tegas `"H1 Bull IFVG"` / `"H1 Bear IFVG"` dan sublabel singkat `"CE 50%"` bila ruang cukup.',
      'Anchor `"bar1"`/`"time1"` tepat pada candle tengah gap (atau candle 1 pembentuk gap). Jika sudah pernah termitigasi penuh, set `"extendRight":false` sampai candle mitigasi.',
    ],
  },
  {
    id: 'order_block',
    title: 'Order Block, Breaker Block & Mitigation Block',
    match: /\b(order\s*block|\bob\b|breaker\s*block|mitigation\s*block|refined\s*ob|poi\b|point\s+of\s+interest)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Anchor zona tepat dari high-low (atau body open-high/low) candle berlawanan arah terakhir sebelum displacement kuat (`"bar1"`/`"time1"` wajib dari hasil pindai Full-History).',
      'Gunakan `kind:"zone"` dengan `"showBorder":false`, `"fillOpacity":0.12`, `"midline":true` (Mean Threshold 50%), label singkat menyertakan TF & status: `"H1 Bull OB"` / `"H1 Bear OB"` / `"BB"` (Breaker).',
      'Tambahkan panah tipis kecil (`kind:"arrow"`, `"width":1`) atau garis `BOS` pendek hanya jika displacement-nya benar-benar memicu break struktur.',
    ],
  },
  {
    id: 'liquidity',
    title: 'Liquidity Engineering (BSL / SSL / EQH / EQL / Sweep / IDM)',
    match: /\b(liquidity|likuiditas|bsl\b|ssl\b|eqh\b|eql\b|equal\s+high|equal\s+low|sweep|stop\s*hunt|grab|raid|inducement|idm\b|erl\b|irl\b)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Gunakan garis horizontal pendek `"kind":"level"` (`"style":"dashed"`, `"width":1`, `"extendRight":false` di antara 2 pivot yang sama tinggi/rendah!) untuk `EQH`/`BSL` dan `EQL`/`SSL`.',
      'Label polos tanpa bingkai: `"BSL"`/`"EQH"` di `"labelVAlign":"top"` tepat di atas high, `"SSL"`/`"EQL"` di `"labelVAlign":"bottom"` tepat di bawah low.',
      'Jika terjadi Liquidity Sweep (wick menembus lalu body close kembali di dalam range), beri titik/label ringkas `"Sweep"` tepat pada ujung wick tersebut (`"kind":"text"`, `"fontSize":8`) — JANGAN menggambar garis diagonal panjang acak!',
    ],
  },
  {
    id: 'supply_demand',
    title: 'Supply & Demand Zones (RBR / DBR / RBD / DBD)',
    match: /\b(supply\s*(?:and|&|dan)?\s*demand|snd\b|s&d\b|demand\s*zone|supply\s*zone|rbr\b|dbr\b|rbd\b|dbd\b|proximal|distal|base\s*candle|imbalance\s*base)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Gambar zona base candle memakai `kind:"zone"` (`"showBorder":false`, `"fillOpacity":0.11`) PLUS 2 garis tipis proximal (sisi dekat harga) & distal (sisi terjauh SL) — `"width":1`, `"style":"solid"` untuk proximal dan `"dashed"` untuk distal.',
      'Beri label jenis formasi & status: `"H1 Demand (DBR)"` / `"H1 Demand (RBR)"` / `"H1 Supply (RBD)"` / `"H1 Supply (DBD)"` dengan `"fresh"` atau `"tested"`.',
      'Tandai zona yang sudah tertembus/mitigasi dengan `"extendRight":false` dan opacity lebih redup (`0.06`).',
    ],
  },
  {
    id: 'wyckoff',
    title: 'Wyckoff Method (Accumulation / Distribution Schematic)',
    match: /\b(wyckoff|accumulation|akumulasi|distribution|distribusi|spring\b|utad\b|upthrust|selling\s+climax|buying\s+climax|\bsc\b|\bbc\b|\bar\b|\bst\b|\bsos\b|\bsow\b|lps\b|lpsy\b|phase\s+[a-e])\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Gambar di `"ai_sandbox"` (`"extendRight":false`) mengikuti skematik Wyckoff klasik:',
      '1) BATAS TRADING RANGE: 2 garis horizontal bounded (`"kind":"level"`, `"style":"dashed"`, `"width":1`) menghubungkan `AR` (Resistance/Creek) dan `SC`/`ST` (Support/Ice).',
      '2) ANOTASI EVENT: Pakai `"kind":"text"` polos dengan `"labelVAlign":"top"` di atas high (`BC`, `AR`, `UT`, `UTAD`, `SOS`, `LPSY`) dan `"labelVAlign":"bottom"` di bawah low (`PSY`, `SC`, `ST`, `Spring`, `LPS`, `SOW`).',
      '3) FASE: Garis vertikal tipis dotted (atau label atas `"Ph A"`, `"Ph B"`, `"Ph C"`, `"Ph D"`, `"Ph E"`).',
      '4) `polyline` tipis menyambungkan aksi harga utama dalam range, plus panah proyeksi markup/markdown bila fase C/D sudah terkonfirmasi.',
    ],
  },
  {
    id: 'elliott_wave',
    title: 'Elliott Wave Theory (Impulse 1–5 & Corrective A–B–C)',
    match: /\b(elliott|wave\s*[1-5a-c]|gelombang\s*elliott|impulse\s*wave|corrective\s*wave|abc\s*correction|wxy)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Gunakan alat resmi `"elliott_impulse"` (6 pts: 0..5) / `"elliott_correction"` (4 pts: 0,A,B,C) atau `"ai_sandbox"` dengan 1 `"polyline"` solid tipis menghubungkan titik pivot 0→1→2→3→4→5 (atau A→B→C).',
      'WAJIB taruh label gelombang `(1),(3),(5)` / `(A),(C)` di `"labelVAlign":"top"` (atau `"bottom"` pada downtrend) dan `(2),(4)` / `(B)` berlawanan sisi agar tidak menumpuk candle!',
      'Tambahkan garis horizontal dotted tipis berlabel `"Invalid W1"` pada level origin/overlap Wave 1 bila impulse sedang berjalan.',
    ],
  },
  {
    id: 'harmonic',
    title: 'Harmonic Patterns (XABCD / Gartley / Bat / Butterfly / Crab / Cypher)',
    match: /\b(harmonic|harmonik|gartley|bat\s*pattern|butterfly|crab\b|shark\b|cypher|xabcd|abcd\b|prz\b|three\s*drives)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Gunakan alat resmi `"xabcd"` (5 pts), `"cypher"` (5 pts), `"abcd"` (4 pts), atau `"three_drives"` (7 pts) dengan pivot asli dari data swing.',
      'Tambahkan `"ai_sandbox"` segitiga fill transparan halus (`"fillOpacity":0.09`, `"showBorder":false`) untuk X-A-B dan B-C-D agar terlihat seperti pola Harmonic institusional TradingView.',
      'Tambahkan tag rasio Fib kecil (`0.618`, `0.786`, `1.272`, `1.618`) di dekat kaki/vertex dan 1 zona kecil `"PRZ"` (Potential Reversal Zone) di sekitar titik `D`.',
    ],
  },
  {
    id: 'fibonacci_ote',
    title: 'Fibonacci Retracement / Extension & ICT OTE Zone',
    match: /\b(fib\w*|fibonacci|ote\b|optimal\s*trade\s*entry|golden\s*(?:ratio|pocket|zone)|retracement|extension|0\.618|0\.705|0\.786)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Gunakan `"fib_retracement"` (anchor persis dari swing low ke swing high untuk bull leg, atau swing high ke swing low untuk bear leg — JANGAN kebalik!).',
      'Soroti Golden Pocket / OTE Zone (`0.618 – 0.786`, midline `0.705`) memakai 1 `kind:"zone"` tipis (`"fillOpacity":0.10`, `"midline":true`, `"showBorder":false`, label `"OTE 62-79%"`) agar jelas di mana area konfluensi.',
      'Untuk target proyeksi TP, gunakan level `1.272` dan `1.618` (dashed tipis, `"labelAlign":"right"`).',
    ],
  },
  {
    id: 'trendline_channel',
    title: 'Trendline, Channel & Dynamic Structure',
    match: /\b(trend\s*line|garis\s*tren|channel|kanal|parallel\s*channel|wedge|pitchfork|schiff|ascending|descending|flag\s*pattern|pennant)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Tarik `"trendline"` atau `"parallel_channel"` (3 pts) presisi menyentuh minimal 2–3 wick swing high atau swing low asli — `"width":1`, `"style":"solid"`.',
      'Jangan menaruh label panjang di tengah channel; gunakan label singkat `"Trendline H1"` / `"Asc Channel"` rata kanan/kiri dengan `"fontSize":8.5`.',
    ],
  },
  {
    id: 'chart_pattern',
    title: 'Classic Chart Patterns (H&S, Double Top/Bottom, Triangle, Cup & Handle)',
    match: /\b(chart\s*pattern|pola\s*(?:harga|chart)|head\s*(?:and|&|dan)?\s*shoulders|hns\b|double\s*top|double\s*bottom|triple\s*top|triple\s*bottom|triangle|segitiga|symmetrical|cup\s*(?:and|&)\s*handle|neckline|qm\b|quasimodo)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Gunakan `"head_shoulders"` (7 pts), `"triangle_pattern"` (4 pts), atau `"ai_sandbox"` (`polyline` garis pola + `level` `"Neckline"` dashed `"extendRight":false` sampai titik breakout).',
      'Tandai label titik struktur polos (`LS`, `Head`, `RS`, `DT`, `DB`, `QML`) di sisi luar wick (`"top"` untuk puncak, `"bottom"` untuk lembah).',
      'Jika neckline sudah ditembus, tambahkan 1 panah target measured move tipis (`"kind":"arrow"`, `"style":"dashed"`) sejajar tinggi pola.',
    ],
  },
  {
    id: 'sr_levels',
    title: 'Support & Resistance / Key Levels / Flip Zone (SBR / RBS)',
    match: /\b(support|resistance|snr\b|s\/r\b|sbr\b|rbs\b|key\s*level|level\s*kunci|pivot\s*point|role\s*reversal|flip\s*zone)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Pilih maksimal 3–5 level mayor yang paling banyak disentuh / memiliki reaksi kuat (hindari menggambar garis di setiap candle).',
      'Gunakan `kind:"zone"` tipis (zona toleransi wick–body, `"fillOpacity":0.09`, `"showBorder":false`) atau `horizontal` / `level` tipis `"width":1` dengan label singkat `"H1 Res"`, `"H1 Sup"`, `"RBS"`, atau `"SBR"`.',
    ],
  },
  {
    id: 'vwap_vp',
    title: 'Volume Profile / Anchored VWAP (POC, VAH, VAL)',
    match: /\b(vwap|volume\s*profile|\bvp\b|\bpoc\b|\bvah\b|\bval\b|hvn\b|lvn\b|value\s*area)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Gunakan `"anchored_vwap"` atau `"fixed_range_vp"` dari swing origin / awal sesi, ditambah garis `"level"` tipis untuk `POC` (solid), `VAH`/`VAL` (dashed).',
    ],
  },
  {
    id: 'bbma',
    title: 'BBMA Oma Ally (Extreme, MHV, CSAK, Re-entry, Momentum)',
    match: /\b(bbma|oma\s*ally|mhv\b|csak\b|csa\b|re[\s-]*entry|extreme\s*(?:buy|sell)|ma5|ma10|mid\s*bb|top\s*bb|low\s*bb)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Tandai tahapan sinyal BBMA secara kronologis memakai `kind:"text"` polos di luar candle (`"Extreme"`, `"MHV"`, `"CSAK"`, `"Re-entry"`, `"Momentum"`) dan `kind:"zone"` tipis pada area MA5/MA10 re-entry.',
      'Jangan menutupi candle dengan blok R:R besar kecuali trader meminta setup/entry.',
    ],
  },
  {
    id: 'session_killzone',
    title: 'Trading Sessions & ICT Killzones (Asia / London / NY)',
    match: /\b(session|sesi|kill\s*zone|asia\s*range|london\s*open|ny\s*open|new\s*york|judas\s*swing|silver\s*bullet)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Tandai kotak sesi memakai `kind:"zone"` vertikal tipis (`"extendRight":false`, `"fillOpacity":0.07`, `"showBorder":true`, `"style":"dotted"`) berlabel `"Asia"`, `"LDN"`, atau `"NY"` di bagian atas kotak.',
      'Beri garis dashed tipis untuk `Asia High` / `Asia Low` bila relevan terhadap London sweep.',
    ],
  },
  {
    id: 'divergence',
    title: 'RSI / MACD / Momentum Divergence',
    match: /\b(divergen\w*|hidden\s*bullish|hidden\s*bearish|regular\s*bullish|regular\s*bearish|rsi\s*div|macd\s*div)\b/i,
    suppressAutoRrBox: true,
    rules: [
      'Hubungkan 2 swing harga dengan `kind:"line"` tipis (`"width":1.5`, `"extendRight":false`) tepat di ujung wick low (bullish div) atau wick high (bearish div) dengan label ringkas `"Reg Bull Div"` / `"Hid Bear Div"`.',
    ],
  },
  {
    id: 'trade_setup',
    title: 'Actionable Trade Setup / Entry–SL–TP / Risk-Reward',
    match: /\b(setup\s*(?:buy|sell|long|short|entry|trading)|sinyal|signal|entry\s*(?:buy|sell|sekarang|terbaik|ideal)|long_position|short_position|risk\s*reward|\brr\b|\br\s*:\s*r\b|tp\s*(?:dan|&|\/)?\s*sl|stop\s*loss|take\s*profit|peluang\s*entry|skenario\s*(?:buy|sell))\b/i,
    rules: [
      'Untuk setup entry: gambar **1 box R:R utama** (`long_position` atau `short_position`) yang rapi dan compact (`"posCompactStats":true`, `"posShowPriceOffset":false`, `"posShowTickOffset":false`, `"posShowRr":true`, `"posFontSize":8`), dengan `"bar1"` sedikit di kanan candle live / titik entry (bukan menindih candle & FVG!).',
      'Sertakan 1 zona alasan entry (OB/FVG/Demand/Supply asal) + 1 level invalidasi/SL dan 1–2 target likuiditas (BSL/SSL/TP) tanpa label menumpuk.',
    ],
  },
];

export interface DetectedStrategyVisualBundle {
  ids: StrategyVisualId[];
  titles: string[];
  suppressAutoRrBox: boolean;
  promptSection: string;
}

/**
 * Matches the user prompt against canonical multi-source institutional charting specs.
 * Returns focused visual guidance so the AI draws accurate strategy-native anatomy
 * instead of generic app defaults.
 */
export function buildStrategyVisualReference(
  userMessage: string,
  _hasExistingDrawings: boolean = false
): DetectedStrategyVisualBundle {
  const msg = String(userMessage || '').trim();
  if (!msg) {
    return { ids: [], titles: [], suppressAutoRrBox: false, promptSection: '' };
  }

  const matched = STRATEGY_SPECS.filter((spec) => spec.match.test(msg));
  // If user asks general "mapping" with no specific methodology, apply clean Market Structure + SMC discipline
  const effectiveSpecs =
    matched.length > 0
      ? matched.slice(0, 3)
      : /\b(mapping|petakan|analisa\s+chart|gambar\s+chart|tandai\s+chart|chart\s*draw)\b/i.test(msg)
        ? STRATEGY_SPECS.filter((s) => s.id === 'market_structure' || s.id === 'smc_ict')
        : [];

  if (effectiveSpecs.length === 0) {
    return { ids: [], titles: [], suppressAutoRrBox: false, promptSection: '' };
  }

  const hasExplicitSetupRequest = matched.some((s) => s.id === 'trade_setup');
  const suppressAutoRrBox =
    !hasExplicitSetupRequest && effectiveSpecs.some((s) => s.suppressAutoRrBox);

  const lines: string[] = [
    `KONTRAK RENDER KANVAS & REFERENSI VISUAL (PRIORITASKAN REFERENSI WEB LIVE di blok <live_web_references> sebagai sumber utama metodologi, definisi, dan aturan strategi — gunakan panduan di bawah hanya sebagai format koordinat & primitif kanvas agar hasil gambar tajam dan profesional!):`,
    ...effectiveSpecs.map((spec) =>
      [`▸ ${spec.title}:`, ...spec.rules.map((r) => `  - ${r}`)].join('\n')
    ),
  ];

  if (suppressAutoRrBox) {
    lines.push(
      `▸ LARANGAN SETUP DEFAULT: Trader TIDAK meminta sinyal/entry/RR box pada perintah ini — DILARANG memunculkan "long_position"/"short_position" otomatis atau kotak/tabel besar yang menutupi candle dan header!`
    );
  }

  // Provide concrete JSON blueprint when Market Structure is requested so models nail the exact schema
  if (effectiveSpecs.some((s) => s.id === 'market_structure')) {
    lines.push(
      `▸ CONTOH ANATOMI JSON MARKET STRUCTURE YANG BENAR (GANTI angka/bar/t dengan data "Urutan Swing Pivot" & "Break Struktur" real di atas!):`,
      `\`\`\`chart-draw`,
      `[{"tool":"ai_sandbox","label":"Market Structure","extendRight":false,"shapes":[`,
      `  {"kind":"polyline","color":"#64748b","width":1,"style":"solid","pts":[{"bar":-55,"price":3520.0},{"bar":-42,"price":3548.5},{"bar":-30,"price":3531.0},{"bar":-18,"price":3569.2},{"bar":-8,"price":3545.0}]},`,
      `  {"kind":"text","label":"HH","labelVAlign":"top","color":"#089981","fontSize":8.5,"bar":-42,"price":3548.5},`,
      `  {"kind":"text","label":"HL","labelVAlign":"bottom","color":"#089981","fontSize":8.5,"bar":-30,"price":3531.0},`,
      `  {"kind":"text","label":"HH","labelVAlign":"top","color":"#089981","fontSize":8.5,"bar":-18,"price":3569.2},`,
      `  {"kind":"level","label":"BOS","labelAlign":"center","labelVAlign":"top","color":"#089981","width":1,"style":"solid","extendRight":false,"pts":[{"bar":-42,"price":3548.5},{"bar":-22,"price":3548.5}]}`,
      `]}]`,
      `\`\`\``
    );
  }

  return {
    ids: effectiveSpecs.map((s) => s.id),
    titles: effectiveSpecs.map((s) => s.title),
    suppressAutoRrBox,
    promptSection: lines.join('\n'),
  };
}
