import { IndicatorPreviewId } from '../components/IndicatorAnimatedChart';

export interface StrategyStep {
  phase: string;
  title: string;
  detail: string;
  badge: string;
}

export interface IndicatorVariantItem {
  code: string;
  name: string;
  creator: string;
  year: string;
  role: string;
}

export interface StrategyProTip {
  tag: string;
  title: string;
  detail: string;
  warning: string;
}

export interface IndicatorOriginMeta {
  creator: string;
  year: string;
  methodology: string;
  bestConditions: string;
}

export interface IndicatorStrategyGuide {
  id: IndicatorPreviewId;
  ictTerm: string;
  conceptHeadline: string;
  conceptSummary: string;
  origin: IndicatorOriginMeta;
  variantCatalogTitle: string;
  variantCatalog: IndicatorVariantItem[];
  searchAliases: string[];
  steps: StrategyStep[];
  proTips: StrategyProTip[];
  confluenceCombo: string;
  invalidationRule: string;
  entryRule: string;
  slRule: string;
  tpRule: string;
  rrEstimate: string;
}

export const INDICATOR_STRATEGY_GUIDES: Record<IndicatorPreviewId, IndicatorStrategyGuide> = {
  ob: {
    id: 'ob',
    ictTerm: 'ORDER BLOCK & BREAKER',
    conceptHeadline: 'Jejak Akumulasi & Mitigasi Bank Sentral',
    conceptSummary:
      'Order Block (OB) adalah candle berlawanan terakhir sebelum pergerakan impulsif kuat (displacement) yang meninggalkan Fair Value Gap dan menembus struktur pasar. Institusi sering meninggalkan posisi tertahan di zona ini dan mengembalikan harga untuk memitigasi order sebelum melanjutkan tren.',
    origin: {
      creator: 'Richard D. Wyckoff (Akumulasi/Distribusi) · Sam Seiden (Supply/Demand) · Michael J. Huddleston (ICT Order Block)',
      year: '1930-an (Wyckoff) · 2000-an (Supply/Demand) · 2010–2016 (ICT OB & Breaker)',
      methodology: 'Smart Money Concepts (SMC) — Jejak Order Institusional & Mitigasi',
      bestConditions: 'Tren terarah di sesi London/NY AM · POI H1/H4 dengan eksekusi M5/M15',
    },
    variantCatalogTitle: 'Klasifikasi Zona Order Block & Turunannya',
    variantCatalog: [
      { code: 'BULL OB', name: 'Bullish Order Block', creator: 'Michael J. Huddleston (ICT)', year: '2016', role: 'Candle bearish terakhir sebelum reli impulsif penembus struktur (BOS).' },
      { code: 'BEAR OB', name: 'Bearish Order Block', creator: 'Michael J. Huddleston (ICT)', year: '2016', role: 'Candle bullish terakhir sebelum penurunan impulsif penembus struktur.' },
      { code: 'BB', name: 'Breaker Block', creator: 'Michael J. Huddleston (ICT)', year: '2017', role: 'Order Block gagal setelah sweep likuiditas yang berbalik menjadi pijakan arah baru.' },
      { code: 'MB', name: 'Mitigation Block', creator: 'Kurikulum SMC Modern', year: '2018', role: 'Zona kegagalan swing yang dimitigasi tanpa sweep ekstrem sebelumnya.' },
      { code: 'PB', name: 'Propulsion Block', creator: 'Michael J. Huddleston (ICT)', year: '2017', role: 'Candle yang menguji dan mendorong lanjutan cepat dari OB utama.' },
      { code: '50% MT', name: 'Mean Threshold (50% Body)', creator: 'Michael J. Huddleston (ICT)', year: '2016', role: 'Titik tengah presisi OB sebagai batas kesehatan reaksi & invalidasi cepat.' },
    ],
    searchAliases: [
      'ob', 'bb', 'order block', 'orderblock', 'breaker block', 'breaker', 'mitigasi',
      'mitigation', 'poi', 'institusi', 'supply demand', 'suplai permintaan', 'pantulan',
      'mean threshold', '50% mt',
    ],
    steps: [
      {
        phase: '01',
        title: 'Identifikasi Displacement',
        detail: 'Cari candle impulsif besar yang meninggalkan OB disertai FVG dan penembusan BOS/MSS yang bersih.',
        badge: 'IMPULS',
      },
      {
        phase: '02',
        title: 'Tandai Zona Valid',
        detail: 'Gunakan High–Low candle berlawanan terakhir dan perhatikan garis 50% (Mean Threshold) sebagai titik keseimbangan.',
        badge: 'ZONA POI',
      },
      {
        phase: '03',
        title: 'Tunggu Retracement',
        detail: 'Biarkan harga kembali ke zona OB secara perlahan (bukan impulsif keras) saat sesi Killzone aktif.',
        badge: 'MITIGASI',
      },
      {
        phase: '04',
        title: 'Konfirmasi & Eksekusi',
        detail: 'Masuk saat LTF membentuk penolakan/MSS di dalam OB, atau manfaatkan Breaker Block jika OB tertembus penuh.',
        badge: 'EKSEKUSI',
      },
    ],
    proTips: [
      {
        tag: 'DISKON & PREMIUM',
        title: 'Filter Lokasi OB dengan Dealing Range 50%',
        detail: 'Order Block berprobabilitas tertinggi hanya berada di area Discount (<50% Fib) untuk skenario Buy dan area Premium (>50% Fib) untuk Sell.',
        warning: 'Membeli Bullish OB di area mahal/Premium yang sangat rawan ditembus ke bawah.',
      },
      {
        tag: 'VALIDASI IMPULS',
        title: 'Wajibkan Fair Value Gap + Sapuan Likuiditas',
        detail: 'Prioritaskan OB Fresh yang langsung memicu celah Fair Value Gap besar setelah menyapu swing likuiditas sebelumnya.',
        warning: 'Menandai setiap candle berlawanan di tengah sideways sebagai Order Block valid.',
      },
      {
        tag: 'PRESISI 50% MT',
        title: 'Gunakan Mean Threshold untuk R:R Maksimal',
        detail: 'Pasang entri rata-rata di 50% body OB (Mean Threshold) untuk memperketat jarak Stop Loss bila struktur LTF sudah mengonfirmasi MSS.',
        warning: 'Mengabaikan penutupan body penuh yang melewati garis 50% MT sebagai tanda melemahnya OB.',
      },
      {
        tag: 'TRANSISI BREAKER',
        title: 'Manfaatkan Perubahan Peran Menjadi Breaker Block',
        detail: 'Ketika OB ditembus body candle secara tegas setelah gagal mempertahankan harga, pantau retest sisi berlawanan sebagai Breaker Block.',
        warning: 'Terus menahan posisi rugi saat zona OB telah jebol penuh dengan momentum tinggi.',
      },
    ],
    confluenceCombo: 'Liquidity Sweep + Order Block HTF + Fair Value Gap + Sesi Killzone',
    invalidationRule: 'Body candle timeframe acuan menutup (close) penuh menembus ujung terjauh OB.',
    entryRule: 'Limit di tepi OB / 50% Mean Threshold atau setelah konfirmasi MSS LTF.',
    slRule: 'Beberapa poin di luar ekor terjauh OB (atau di balik swing sweep).',
    tpRule: 'Likuiditas eksternal (BSL/SSL) atau High/Low terdekat.',
    rrEstimate: '1 : 3.0+',
  },
  liq: {
    id: 'liq',
    ictTerm: 'LIQUIDITY SWEEP & DOL',
    conceptHeadline: 'Mesin Bahan Bakar Pasar (Buyside & Sellside)',
    conceptSummary:
      'Pasar bergerak dari likuiditas ke likuiditas (Draw on Liquidity). Area Equal Highs (EQH / Buyside) dan Equal Lows (EQL / Sellside) menyimpan kumpulan stop-loss ritel yang dimanfaatkan Smart Money melalui sapuan cepat (Stop Hunt / Turtle Soup) untuk mengisi order besar.',
    origin: {
      creator: 'Richard D. Wyckoff (Spring/Upthrust) · Linda B. Raschke (Turtle Soup) · Michael J. Huddleston (ICT DOL)',
      year: '1931 (Wyckoff) · 1995 (Turtle Soup) · 2010–2020 (ICT Liquidity Pools)',
      methodology: 'Likuiditas Eksternal/Internal & Stop-Hunt Reclaim (BSL / SSL Pools)',
      bestConditions: 'Pembukaan sesi London & NY AM saat menyapu Equal Highs/Lows atau PDH/PDL',
    },
    variantCatalogTitle: 'Peta Jenis Kolam Likuiditas & Mekanisme Sapuan',
    variantCatalog: [
      { code: 'BSL', name: 'Buyside Liquidity (EQH)', creator: 'ICT / Wyckoff', year: '1931 / 2016', role: 'Kumpulan Buy-Stop di atas puncak sejajar atau Swing High mayor.' },
      { code: 'SSL', name: 'Sellside Liquidity (EQL)', creator: 'ICT / Wyckoff', year: '1931 / 2016', role: 'Kumpulan Sell-Stop di bawah lembah sejajar atau Swing Low mayor.' },
      { code: 'SWEEP', name: 'Stop Hunt / Turtle Soup', creator: 'Linda Bradford Raschke', year: '1995', role: 'Tusukan wick menembus ekstrem lalu segera ditutup kembali ke dalam range.' },
      { code: 'PDH/PDL', name: 'Previous Day High & Low', creator: 'Sistem Institusional Harian', year: '2012', role: 'Target likuiditas antar-sesi utama sebelum menentukan ekspansi harian.' },
      { code: 'ASIA H/L', name: 'Asian Session Range Extremes', creator: 'ICT Killzones', year: '2015', role: 'Kolam likuiditas yang paling sering disapu pada pembukaan London Open.' },
      { code: 'IDM', name: 'Inducement (Internal Liquidity)', creator: 'Kurikulum SMC Modern', year: '2020', role: 'Swing minor pemicu entry awal retail sebelum harga menjemput POI utama.' },
    ],
    searchAliases: [
      'liq', 'liquidity', 'likuiditas', 'buy', 'sell', 'beli', 'jual', 'buyside',
      'sellside', 'bsl', 'ssl', 'eqh', 'eql', 'equal high', 'equal low', 'sweep',
      'stop hunt', 'turtle soup', 'dol', 'draw on liquidity', 'sapuan',
    ],
    steps: [
      {
        phase: '01',
        title: 'Petakan Kolam Likuiditas',
        detail: 'Tandai garis horizontal pada puncak sejajar (Buyside) dan lembah sejajar (Sellside) di timeframe MTF.',
        badge: 'EQH / EQL',
      },
      {
        phase: '02',
        title: 'Amati Sweep Wick',
        detail: 'Tunggu harga menusuk ke atas BSL atau ke bawah SSL dengan sumbu panjang untuk memicu stop-loss massal.',
        badge: 'STOP HUNT',
      },
      {
        phase: '03',
        title: 'Penolakan Kembali ke Range',
        detail: 'Pastikan candle gagal close di luar level likuiditas dan segera berbalik mematahkan struktur internal (MSS).',
        badge: 'RECLAIM',
      },
      {
        phase: '04',
        title: 'Target Sisi Berlawanan',
        detail: 'Setelah BSL tersapu, targetkan SSL (atau FVG/OB berlawanan) sebagai Draw on Liquidity berikutnya.',
        badge: 'TARGET DOL',
      },
    ],
    proTips: [
      {
        tag: 'KONFIRMASI RECLAIM',
        title: 'Tunggu Penutupan Candle Kembali ke Range',
        detail: 'Jangan langsung melawan arah hanya karena level tersentuh—tunggu penutupan wick sweep dan pemicu MSS di LTF.',
        warning: 'Menangkap pisau jatuh saat candle justru close penuh menembus breakout asli.',
      },
      {
        tag: 'WAKTU KILLZONE',
        title: 'Fokuskan Deteksi Sweep di London & NY AM',
        detail: 'Sapuan likuiditas paling bersih terjadi pada London Open (02:00–05:00 NY) dan NY AM (08:30–11:00 NY) ketika volume antarbank masuk.',
        warning: 'Menganggap tusukan tipis di jam sepi Asia akhir sebagai sinyal pembalikan besar.',
      },
      {
        tag: 'JEBAKAN EQUAL HIGHS',
        title: 'Level Rapi Adalah Target, Bukan Tembok Keras',
        detail: 'Double Top atau Double Bottom yang tampak terlalu rapi di mata ritel hampir selalu menjadi magnet stop-hunt sebelum tren sejati jalan.',
        warning: 'Meletakkan Stop Loss persis di atas Equal Highs atau tepat di bawah Equal Lows.',
      },
      {
        tag: 'DRAW ON LIQUIDITY',
        title: 'Selalu Punya Tujuan Target Likuiditas Jelas',
        detail: 'Setelah likuiditas eksternal satu sisi tersapu tuntas, arahkan target Take Profit ke kolam likuiditas internal atau sisi berlawanan.',
        warning: 'Menutup posisi terlalu cepat sebelum harga mencapai target DOL berikutnya.',
      },
    ],
    confluenceCombo: 'Daily Bias (PDH/PDL) + Liquidity Sweep + Order Block / FVG',
    invalidationRule: 'Candle menutup penuh dan bertahan di atas/bawah kolam likuiditas disertai kelanjutan BOS searah.',
    entryRule: 'Setelah sweep diikuti MSS + retest FVG/OB asal reversal.',
    slRule: 'Di atas puncak wick sweep (Sell) atau di bawah dasar wick sweep (Buy).',
    tpRule: 'Equal Lows/Highs sisi berlawanan atau zona FVG HTF.',
    rrEstimate: '1 : 3.5+',
  },
  fvg: {
    id: 'fvg',
    ictTerm: 'FAIR VALUE GAP (BISI / SIBI)',
    conceptHeadline: 'Ketidakseimbangan Harga & Magnet 50% CE',
    conceptSummary:
      'Fair Value Gap terbentuk dari pola 3 candle ketika dorongan institusional sangat cepat sehingga terjadi celah antara wick candle ke-1 dan ke-3. Pasar cenderung kembali menyeimbangkan celah ini sebelum melanjutkan arah utama, dengan titik presisi di 50% Consequent Encroachment (CE).',
    origin: {
      creator: 'J. Peter Steidlmayer (Single Prints) · Michael J. Huddleston (ICT FVG, BISI/SIBI & Silver Bullet)',
      year: '1984 (Single Prints) · 2016–2022 (ICT FVG & IFVG)',
      methodology: 'Ketidakseimbangan Harga 3-Candle & Rebalancing Algoritmik (BISI / SIBI)',
      bestConditions: 'Pasar impulsif pasca sweep likuiditas atau rilis berita berdampak tinggi (M1–H1)',
    },
    variantCatalogTitle: 'Jenis Imbalance & Struktur Fair Value Gap',
    variantCatalog: [
      { code: 'BISI', name: 'Buyside Imbalance Sellside Inefficiency', creator: 'Michael J. Huddleston', year: '2016', role: 'FVG Bullish (celah antara High C1 dan Low C3) sebagai support mitigasi Buy.' },
      { code: 'SIBI', name: 'Sellside Imbalance Buyside Inefficiency', creator: 'Michael J. Huddleston', year: '2016', role: 'FVG Bearish (celah antara Low C1 dan High C3) sebagai resistance mitigasi Sell.' },
      { code: '50% CE', name: 'Consequent Encroachment', creator: 'Michael J. Huddleston', year: '2017', role: 'Garis ekuilibrium 50% FVG untuk sniper entry atau batas validasi wick.' },
      { code: 'IFVG', name: 'Inversion Fair Value Gap', creator: 'Michael J. Huddleston', year: '2022', role: 'FVG gagal yang ditembus body close dan berbalik menjadi pijakan arah lawan.' },
      { code: 'VI', name: 'Volume Imbalance', creator: 'Michael J. Huddleston', year: '2021', role: 'Celah antar Open–Close dua candle berturut-turut tanpa penutupan body.' },
      { code: 'BPR', name: 'Balanced Price Range', creator: 'Kurikulum ICT', year: '2020', role: 'Tumpukan BISI dan SIBI berlawanan yang menciptakan magnet stabilisasi kuat.' },
    ],
    searchAliases: [
      'fvg', 'ifvg', 'fair value gap', 'bisi', 'sibi', 'imbalance', 'ketidakseimbangan',
      'celah', 'gap', 'ce', 'consequent encroachment', 'silver bullet', 'displacement', 'inversion',
    ],
    steps: [
      {
        phase: '01',
        title: 'Validasi 3 Candle Impulsif',
        detail: 'Pastikan candle tengah memiliki body besar (displacement) yang meninggalkan ruang kosong di antara candle 1 dan 3.',
        badge: 'IMPULS',
      },
      {
        phase: '02',
        title: 'Tarik Garis 50% CE',
        detail: 'Fokus pada titik tengah (50%) kotak BISI/SIBI sebagai area reaksi institusional paling sensitif.',
        badge: '50% CE',
      },
      {
        phase: '03',
        title: 'Pantau Jenis Mitigasi',
        detail: 'Reaksi terbaik adalah saat harga hanya menusuk hingga 50% CE lalu langsung memantul cepat meninggalkan wick.',
        badge: 'RETEST',
      },
      {
        phase: '04',
        title: 'Antisipasi Inversion FVG',
        detail: 'Jika harga menutup penuh melewati FVG tanpa penolakan, FVG berubah menjadi Inversion FVG (IFVG) sebagai sinyal pembalikan.',
        badge: 'IFVG FLIP',
      },
    ],
    proTips: [
      {
        tag: 'SILVER BULLET',
        title: 'Gabungkan Sweep + MSS + FVG pada Jam NY',
        detail: 'FVG yang terbentuk tepat setelah Liquidity Sweep dan memicu MSS di jendela waktu 10:00–11:00 NY merupakan setup berprobabilitas sangat tinggi.',
        warning: 'Masuk di sembarang FVG kecil di tengah konsolidasi tanpa dorongan MSS.',
      },
      {
        tag: 'KLUSTER KONFLUENSI',
        title: 'Pilih FVG yang Bersanding dengan OB / OTE',
        detail: 'Jika terdapat beberapa celah bertingkat dalam satu kaki impuls, utamakan FVG yang berada di zona 0.618–0.786 OTE atau menempel dengan Order Block.',
        warning: 'Masuk agresif di FVG teratas pada area Premium ketika ada FVG lebih dalam di area Discount.',
      },
      {
        tag: 'ATURAN 50% CE',
        title: 'Pantau Reaksi Body di Garis Tengah CE',
        detail: 'Pada tren kuat, wick boleh menyentuh 50% CE namun body candle harus ditutup sehat di sisi arah tren; penembusan >75% menandakan potensi IFVG.',
        warning: 'Membiarkan SL terlalu lebar jika harga sudah ditutup penuh menembus batas terjauh FVG.',
      },
      {
        tag: 'REVERSAL IFVG',
        title: 'Manfaatkan Kegagalan FVG Menjadi Inversion',
        detail: 'Ketika FVG ditembus penuh oleh candle lawan yang impulsif, segera balikkan bias untuk retest ke kotak Inversion FVG tersebut.',
        warning: 'Melawan arah IFVG baru hanya karena menganggap FVG lama masih aktif.',
      },
    ],
    confluenceCombo: 'Sesi Killzone + MSS + FVG (50% CE) + Fibonacci OTE',
    invalidationRule: 'Body candle close penuh melewati batas terjauh celah FVG (berubah menjadi IFVG).',
    entryRule: 'Limit di tepi awal FVG atau rata-rata masuk di level 50% CE.',
    slRule: 'Di balik candle ke-1 pembentuk FVG atau di balik swing terdekat.',
    tpRule: 'Swing High/Low terbaru atau FVG/Likuiditas HTF berikutnya.',
    rrEstimate: '1 : 2.5+',
  },
  fib: {
    id: 'fib',
    ictTerm: 'OPTIMAL TRADE ENTRY (OTE)',
    conceptHeadline: 'Aturan Emas Diskon, Premium & Zona 0.618–0.786',
    conceptSummary:
      'Dalam filosofi ICT, institusi membeli di zona Diskon (di bawah 0.5 Equilibrium) dan menjual di zona Premium (di atas 0.5 Equilibrium). Zona emas 0.618 – 0.705 – 0.786 disebut Optimal Trade Entry (OTE) untuk masuk mengikuti tren dengan stop-loss tersempit.',
    origin: {
      creator: 'Leonardo Pisano / Fibonacci · Ralph Nelson Elliott · Carolyn Boroden · Michael J. Huddleston (ICT OTE)',
      year: '1202 (Deret Fibonacci) · 1938 (Elliott Wave) · 2008 (Boroden) · 2010+ (ICT 0.705 OTE)',
      methodology: 'Rasio Proporsi Emas (φ = 0.618) & Diskon/Premium Dealing Range',
      bestConditions: 'Koreksi sehat pada tren yang baru mengonfirmasi BOS/MSS di M15–H4',
    },
    variantCatalogTitle: 'Penjelasan Setiap Level & Rasio Fibonacci ICT OTE',
    variantCatalog: [
      { code: '0.000', name: 'Swing Anchor 0 (Target Struktur)', creator: 'R.N. Elliott / ICT', year: '1938 / 2014', role: 'Ujung impuls terbaru tempat mengukur retracement sekaligus target Take Profit awal (TP1).' },
      { code: '0.382', name: 'Shallow Pullback Ratio', creator: 'R.N. Elliott', year: '1938', role: 'Koreksi dangkal pada tren ekstrem kuat; sering diabaikan bila belum menyentuh zona Diskon.' },
      { code: '0.500', name: 'Equilibrium (Fair Value 50%)', creator: 'W.D. Gann / ICT', year: '1930s / 2012', role: 'Batas mutlak pemisah zona Diskon (murah untuk Buy) dan zona Premium (mahal untuk Sell).' },
      { code: '0.618', name: 'Golden Ratio (φ)', creator: 'Fibonacci / Elliott', year: '1202 / 1938', role: 'Batas awal Golden Pocket tempat minat order institusi mulai masuk secara agresif.' },
      { code: '0.705', name: 'Optimal Trade Entry (OTE)', creator: 'Michael J. Huddleston (ICT)', year: '2014', role: 'Titik tengah presisi zona OTE antara 0.618 dan 0.786 untuk R:R maksimal dengan SL ketat.' },
      { code: '0.786', name: 'Deep Retracement (√0.618)', creator: 'Larry Pesavento / Scott Carney', year: '1997', role: 'Batas koreksi terdalam yang masih sehat sebelum harga mengancam titik awal swing.' },
      { code: '1.000', name: 'Anchor Origin (Batas Invalidasi)', creator: 'Sistem ICT Dealing Range', year: '2014', role: 'Titik awal ayunan impulsif; penutupan penuh melewati 1.0 membatalkan skenario OTE.' },
      { code: '-0.272 / -0.618', name: 'Institutional Extension Targets', creator: 'Carolyn Boroden / ICT', year: '2008', role: 'Proyeksi Take Profit eksternal saat harga melampaui Swing High/Low 0.0.' },
    ],
    searchAliases: [
      'fib', 'fibo', 'fibonacci', 'ote', 'optimal trade entry', 'retracement', 'diskon',
      'discount', 'premium', 'equilibrium', 'eq', '0.5', '0.618', '0.705', '0.786',
      'golden pocket', 'dealing range',
    ],
    steps: [
      {
        phase: '01',
        title: 'Tentukan Dealing Range Valid',
        detail: 'Tarik Fibonacci dari Swing Low ke Swing High (atau sebaliknya) hanya pada kaki impuls yang baru menghasilkan BOS/MSS.',
        badge: 'SWING RANGE',
      },
      {
        phase: '02',
        title: 'Filter Harga di 0.5 EQ',
        detail: 'Jangan kejar harga di area yang salah; tunggu koreksi melewati garis tengah 0.5 EQ menuju zona Diskon/Premium.',
        badge: '0.5 EQ',
      },
      {
        phase: '03',
        title: 'Bidik Sweet Spot 0.705',
        detail: 'Zona antara 0.618 hingga 0.786 (titik tengah 0.705 OTE) adalah area terbaik bila bertumpuk dengan OB atau FVG.',
        badge: 'ZONA OTE',
      },
      {
        phase: '04',
        title: 'Ekspansi ke Target Eksternal',
        detail: 'Ambil profit bertahap di level 0 (Swing tujuan) dan sisakan untuk ekstensi -0.27 atau kolam likuiditas di atasnya.',
        badge: 'EKSPANSI',
      },
    ],
    proTips: [
      {
        tag: 'SWEET SPOT 0.705',
        title: 'Cari Tumpukan 0.705 OTE di Dalam FVG/OB',
        detail: 'Level 0.705 OTE bekerja paling tajam ketika berimpit tepat di dalam Fair Value Gap atau Order Block pada timeframe yang sama.',
        warning: 'Memasang order di 0.618/0.705 saat tidak ada zona struktur pendukung di level tersebut.',
      },
      {
        tag: 'ANCHOR DISPLACEMENT',
        title: 'Tarik Fib Hanya pada Kaki Penembus Struktur',
        detail: 'Pastikan titik 1.0 ke 0.0 berasal dari impuls displacement yang memecah BOS atau MSS yang bersih, bukan gelombang sideways.',
        warning: 'Menarik Fibonacci di dalam konsolidasi datar yang menghasilkan sinyal palsu beruntun.',
      },
      {
        tag: 'DISIPLIN DISKON',
        title: 'Jangan Kejar Harga Sebelum Lewati 0.5 EQ',
        detail: 'Jika koreksi hanya menyentuh 0.382 lalu melesat, biarkan saja; disiplin menunggu area Diskon/Premium menjaga ekspektasi jangka panjang.',
        warning: 'FOMO masuk di tengah reli dan harus menanggung Stop Loss dua kali lebih lebar.',
      },
      {
        tag: 'MANAJEMEN EKSTENSI',
        title: 'Ambil Parsial di 0.0 & Sisakan ke -0.272',
        detail: 'Gunakan level 0.0 untuk mengamankan sebagian profit atau menggeser SL ke Break Even, lalu biarkan sisa posisi mengejar -0.272 / -0.618.',
        warning: 'Menahan seluruh lot terlalu lama saat harga sudah menyentuh likuiditas eksternal mayor.',
      },
    ],
    confluenceCombo: 'Order Block / FVG HTF + Fibonacci 0.705 OTE + Liquidity Sweep',
    invalidationRule: 'Harga menembus penuh level 1.0 (titik asal swing) dengan penutupan body candle.',
    entryRule: 'Limit order di zona 0.618–0.705 OTE dengan konfirmasi reaksi candle.',
    slRule: 'Sedikit di luar level 1.0 (titik asal swing pembentuk Fib).',
    tpRule: 'TP1 di level 0.0 (Swing High/Low) dan TP2 di ekstensi -0.272 / likuiditas lanjutan.',
    rrEstimate: '1 : 3.0+',
  },
  tl: {
    id: 'tl',
    ictTerm: 'TRENDLINE LIQUIDITY & BREAK',
    conceptHeadline: 'Garis Tren Momentum & Jebakan Likuiditas Ritel',
    conceptSummary:
      'Garis tren (Trendline) menampilkan sudut kemiringan momentum harga secara real-time. Dalam perspektif SMC, garis tren dengan banyak pantulan juga menimbun likuiditas tepat di luar garis—baik untuk dilanjutkan selama sudut terjaga maupun menjadi pemicu akselerasi saat ditembus.',
    origin: {
      creator: 'Charles H. Dow · Richard W. Schabacker · Robert D. Edwards & John Magee · Victor Sperandeo (1-2-3 Trend Change)',
      year: '1932 (Schabacker) · 1948 (Edwards & Magee) · 1991 (Sperandeo)',
      methodology: 'Vektor Kemiringan Tren & Akumulasi Likuiditas di Sepanjang Garis',
      bestConditions: 'Tren bertahap berirama (kemiringan 20°–40°) pada H1–D1',
    },
    variantCatalogTitle: 'Variasi Struktur Garis Tren & Kanal Momentum',
    variantCatalog: [
      { code: 'ASC TL', name: 'Ascending Support Trendline', creator: 'Edwards & Magee', year: '1948', role: 'Menghubungkan minimal 2–3 Higher Low sebagai penyangga momentum naik.' },
      { code: 'DESC TL', name: 'Descending Resistance Trendline', creator: 'Edwards & Magee', year: '1948', role: 'Menghubungkan minimal 2–3 Lower High sebagai batas tekanan turun.' },
      { code: 'CHANNEL', name: 'Parallel Price Channel', creator: 'Richard W. Schabacker', year: '1932', role: 'Garis utama ditambah garis balik sejajar untuk memproyeksikan target ayunan.' },
      { code: 'FAN', name: 'Trendline Fan Principle', creator: 'John J. Murphy / Klasik', year: '1999', role: 'Tiga garis tren berturut-turut; tembusnya garis ketiga menandakan pembalikan tren.' },
      { code: '1-2-3 BRK', name: 'Sperandeo 1-2-3 Break', creator: 'Victor Sperandeo', year: '1991', role: 'Tembus trendline + gagal cetak ekstrem baru + tembus swing sebelumnya.' },
      { code: 'TL LIQ', name: 'Trendline Liquidity Pool', creator: 'Kurikulum SMC Modern', year: '2019', role: 'Kumpulan stop-loss sepanjang garis miring yang menjadi sasaran sapuan institusi.' },
    ],
    searchAliases: [
      'tl', 'trendline', 'trend line', 'garis tren', 'channel', 'kanal', 'sudut',
      'angle', 'momentum', 'breakout', 'breakdown', 'retest',
    ],
    steps: [
      {
        phase: '01',
        title: 'Hubungkan 2 Titik Anchor Sah',
        detail: 'Garis tren terbentuk dari dua titik swing valid beserta kanal sejajar untuk melihat batas dinamika harga.',
        badge: '2 ANCHOR',
      },
      {
        phase: '02',
        title: 'Uji Sentuhan Momentum',
        detail: 'Pantulan ketiga yang disertai penolakan candle dan struktur searah mengonfirmasi kekuatan arus tren berjalan.',
        badge: 'SENTUHAN 3',
      },
      {
        phase: '03',
        title: 'Amati Sudut Kemiringan',
        detail: 'Sudut moderat (20°–40°) cenderung lebih tahan lama dibanding sudut curam (>55°) yang rawan patah tajam.',
        badge: 'SUDUT TREN',
      },
      {
        phase: '04',
        title: 'Eksekusi Breakdown / Retest',
        detail: 'Ketika garis ditembus dengan body penuh dan memicu MSS, manfaatkan retest sisi luar garis + POI terdekat.',
        badge: 'BREAKOUT',
      },
    ],
    proTips: [
      {
        tag: 'TRENDLINE LIQUIDITY',
        title: 'Waspadai Garis Tren dengan 4+ Sentuhan Terlalu Rapi',
        detail: 'Semakin banyak pantulan rapi di garis miring, semakin besar kumpulan stop-loss ritel di baliknya—Smart Money sering menyapu sisi luar sebelum lanjut.',
        warning: 'Masuk agresif pada sentuhan ke-4 atau ke-5 tanpa menunggu candle konfirmasi penolakan.',
      },
      {
        tag: 'SUDUT KEMIRINGAN',
        title: 'Prioritaskan Kemiringan 20°–40° yang Berkelanjutan',
        detail: 'Sudut garis tren terlalu curam (>55°) menandakan reli parabolik sementara yang mudah patah keras; garis 20°–40° mencerminkan akumulasi sehat.',
        warning: 'Mengandalkan garis tren sangat curam di timeframe kecil untuk target jangka panjang.',
      },
      {
        tag: 'KRITERIA 1-2-3',
        title: 'Validasi Breakout dengan Retest + FVG/OCL',
        detail: 'Penembusan garis tren terbaik disertai pergantian struktur (MSS) dan retest ke luar garis yang bertumpuk dengan FVG atau OCL terdekat.',
        warning: 'Langsung mengejar candle breakout tanpa menunggu konfirmasi penutupan body penuh.',
      },
      {
        tag: 'BOBOT MULTI-TF',
        title: 'Hormati Garis Tren H1/H4 di Atas Noise LTF',
        detail: 'Garis tren yang dibentuk di timeframe H1/H4 memiliki bobot validasi institusional jauh lebih kuat dibanding garis di M1–M5.',
        warning: 'Mengabaikan tembok garis tren H4 yang tepat berada di jalur target entri scalping.',
      },
    ],
    confluenceCombo: 'Garis Tren MTF + Support & Resistance + Volume / OCL',
    invalidationRule: 'Harga kembali masuk dan menutup di sisi berlawanan garis tren setelah breakout.',
    entryRule: 'Pantulan ke-3 searah tren atau retest setelah breakout garis tren terkonfirmasi.',
    slRule: 'Di balik swing pantulan terakhir atau di atas/bawah candle pemicu breakout.',
    tpRule: 'Equal Highs/Lows di ujung awal pembentukan garis tren.',
    rrEstimate: '1 : 2.5+',
  },
  sr: {
    id: 'sr',
    ictTerm: 'MALAYSIAN SNR (MSNR) · A/V & RBS/SBR',
    conceptHeadline: 'Struktur Body Open–Close, Level Fresh & Role Flip Institusional',
    conceptSummary:
      'Support & Resistance menggunakan metodologi Malaysian SNR (MSNR) Profesional Institusi: memetakan titik balik body candle murni (A-Shape untuk Resistance dan V-Shape untuk Support) lengkap dengan zona Wick-to-Body, OC Gap, pelacakan status FRESH vs TESTED, serta Role Reversal RBS/SBR saat ditembus oleh body close.',
    origin: {
      creator: 'Komunitas MSNR Institusi Malaysia · Charles H. Dow · John J. Murphy (Polaritas)',
      year: '1900–Modern (Evolusi Line-Chart Open–Close MSNR)',
      methodology: 'Turning Point Body A/V, Wick-to-Body Zone, Fresh/Unfresh & Break-Close RBS/SBR',
      bestConditions: 'Retest pertama pada level Fresh (A/V atau RBS/SBR) yang searah storyline HTF',
    },
    variantCatalogTitle: 'Anatomi Level Malaysian SNR (MSNR) & Siklus Validitasnya',
    variantCatalog: [
      { code: 'RES A', name: 'A-Shape Resistance (Puncak Body)', creator: 'MSNR Institusi', year: 'Modern', role: 'Titik balik Bullish ke Bearish pada body candle; garis ditarik di seam Close/Open.' },
      { code: 'SUP V', name: 'V-Shape Support (Lembah Body)', creator: 'MSNR Institusi', year: 'Modern', role: 'Titik balik Bearish ke Bullish pada body candle; lantai demand utama MSNR.' },
      { code: 'GAP A/V', name: 'Open–Close Gap MSNR', creator: 'MSNR Institusi', year: 'Modern', role: 'Celah harga antara Close dan Open pada titik balik A/V sebagai zona likuiditas tajam.' },
      { code: 'RBS', name: 'Resistance Become Support', creator: 'MSNR / Polaritas', year: 'Modern', role: 'Level RES A yang ditembus body close ke atas dan me-refresh menjadi Support baru.' },
      { code: 'SBR', name: 'Support Become Resistance', creator: 'MSNR / Polaritas', year: 'Modern', role: 'Level SUP V yang ditembus body close ke bawah dan berubah menjadi Resistance baru.' },
      { code: 'FRESH', name: 'Level Belum Tersentuh (Untested)', creator: 'MSNR Institusi', year: 'Modern', role: 'Garis solid dengan probabilitas pantulan tertinggi sebelum berubah menjadi TESTED.' },
    ],
    searchAliases: [
      'sr', 'snr', 'msnr', 'malaysian snr', 's/r', 'support', 'resistance',
      'a shape', 'v shape', 'rbs', 'sbr', 'fresh', 'unfresh', 'oc gap', 'wick to body',
    ],
    steps: [
      {
        phase: '01',
        title: 'Identifikasi A-Shape & V-Shape',
        detail: 'Fokus pada titik balik body Open–Close (RES A di puncak dan SUP V di lembah) dengan zona batas hingga ujung wick.',
        badge: 'A / V BODY',
      },
      {
        phase: '02',
        title: 'Prioritaskan Status FRESH',
        detail: 'Level bergaris solid bertanda FRESH belum pernah disentuh ulang harga, menandakan order institusi masih utuh.',
        badge: 'FRESH LEVEL',
      },
      {
        phase: '03',
        title: 'Konfirmasi Break oleh Body Close',
        detail: 'Jika breakout hanya berupa sumbu (wick), level masih valid menahan harga. Flip RBS/SBR hanya sah jika body candle close menembus zona.',
        badge: 'BREAK CLOSE',
      },
      {
        phase: '04',
        title: 'Eksekusi Retest RBS / SBR',
        detail: 'Setelah muncul node flip RBS atau SBR berstatus FRESH, tunggu harga kembali ke garis seam dengan konfirmasi penolakan wick.',
        badge: 'RBS / SBR',
      },
    ],
    proTips: [
      {
        tag: 'FRESH VS TESTED',
        title: 'Sentuhan Pertama (FRESH) Selalu Paling Responsif',
        detail: 'Begitu wick menyentuh zona untuk pertama kalinya, status berubah menjadi TESTED (garis putus-putus). Hindari entry berulang di level yang sudah beberapa kali diuji.',
        warning: 'Masuk agresif di level TESTED yang sudah menahan harga berkali-kali.',
      },
      {
        tag: 'STORYLINE MTF',
        title: 'Selaraskan HTF (H1/H4) dengan Eksekusi LTF (M5/M15)',
        detail: 'Gunakan TF #2 (mis. H1) untuk memetakan RES A / SUP V mayor yang masih FRESH, lalu tunggu konfirmasi A/V atau RBS/SBR searah pada TF #1.',
        warning: 'Melawan arah breakout close HTF hanya karena melihat micro A/V di M1/M5.',
      },
      {
        tag: 'FILTER HTF',
        title: 'Periksa Tembok S/R TF #2 Sebelum Eksekusi',
        detail: 'Selalu cek zona S/R di H1/H4 (TF #2) sebelum masuk di M5/M15 agar posisi Buy tidak menabrak Resistance mayor tepat di atas kepala.',
        warning: 'Membuka transaksi dengan ruang gerak kurang dari 1:1.5 menuju tembok HTF terdekat.',
      },
      {
        tag: 'ALPHA DECAY',
        title: 'Utamakan Zona Pekat Dibanding Zona Memudar',
        detail: 'Zona yang warnanya mulai memudar (Alpha Decay tinggi) menandakan level tua; jadikan acuan sekunder saja di bawah zona yang baru tercetak.',
        warning: 'Mengisi chart dengan puluhan garis S/R historis dari beberapa bulan lalu.',
      },
    ],
    confluenceCombo: 'Support & Resistance Flip + Fair Value Gap + Arus Trend',
    invalidationRule: 'Harga menembus kembali masuk ke dalam zona berlawanan dan menutup di luar batas zona.',
    entryRule: 'Buy/Sell pada retest pertama setelah zona resmi mengalami S/R Flip.',
    slRule: 'Beberapa poin di luar batas terjauh kotak zona S/R.',
    tpRule: 'Zona Support atau Resistance berlawanan berikutnya.',
    rrEstimate: '1 : 2.5+',
  },
  ocl: {
    id: 'ocl',
    ictTerm: 'MSNR OPEN CLOSE LEVEL',
    conceptHeadline: 'Garis Pertemuan Body Bersih (Fresh vs Used)',
    conceptSummary:
      'OCL (Open Close Level) berfokus pada titik temu presisi antara harga penutupan dan pembukaan dua candle berlawanan (pola V atau A) yang menghilangkan gangguan noise ekor candle. Dalam metodologi MSNR, level berstatus FRESH jauh lebih sakral untuk ditradingkan dibanding level USED.',
    origin: {
      creator: 'Komunitas Malaysian Support & Resistance (MSNR) · berbasis Open-Close Price Purity & Line Chart',
      year: '2017–2021 (Sistematisasi MSNR Fresh/Used OCL & Storyline MTF)',
      methodology: 'Titik Temu Body Open–Close Bebas Noise Wick (Pola V/A)',
      bestConditions: 'Level OCL H1/H4/D1 berstatus FRESH untuk presisi sniper entry di M5/M15',
    },
    variantCatalogTitle: 'Klasifikasi Seam OCL & Status Mitigasi MSNR',
    variantCatalog: [
      { code: 'V-OCL', name: 'Bullish Seam (V-Shape)', creator: 'MSNR Framework', year: '2018', role: 'Pertemuan close candle merah dan open candle hijau di dasar ayunan.' },
      { code: 'A-OCL', name: 'Bearish Seam (A-Shape)', creator: 'MSNR Framework', year: '2018', role: 'Pertemuan close candle hijau dan open candle merah di puncak ayunan.' },
      { code: 'FRESH', name: 'OCL Status FRESH', creator: 'MSNR Framework', year: '2018', role: 'Garis OCL yang belum pernah tersentuh sama sekali—probabilitas pantul tertinggi.' },
      { code: 'USED', name: 'OCL Status USED / Mitigated', creator: 'MSNR Framework', year: '2018', role: 'Garis OCL yang sudah diuji minimal 1 kali—segera BEP atau hindari entry ulang.' },
      { code: 'GAP OCL', name: 'Hidden OCL / Break Gap', creator: 'MSNR MTF Advance', year: '2020', role: 'Seam tersembunyi di antara perubahan struktur yang menjadi target retrace presisi.' },
      { code: 'STORY', name: 'MSNR Storyline H4/D1', creator: 'MSNR Framework', year: '2019', role: 'Peta perjalanan harga dari satu OCL Fresh HTF menuju OCL Fresh berlawanan.' },
    ],
    searchAliases: [
      'ocl', 'open close', 'open close level', 'msnr', 'malaysian snr', 'fresh',
      'used', 'seam', 'v shape', 'a shape', 'pembukaan penutupan',
    ],
    steps: [
      {
        phase: '01',
        title: 'Cari Seam Open–Close Bersih',
        detail: 'Identifikasi garis pertemuan body naik dan turun yang membentuk sudut tajam V (Buy) atau A (Sell).',
        badge: 'SEAM OCL',
      },
      {
        phase: '02',
        title: 'Filter Status FRESH',
        detail: 'Prioritaskan garis dengan label OCL · FRESH karena order tertinggal di level tersebut belum pernah terjemput.',
        badge: 'FRESH ONLY',
      },
      {
        phase: '03',
        title: 'Tunggu Sentuhan Presisi',
        detail: 'Biarkan harga turun atau naik tepat ke garis OCL; sering kali harga memantul persis hanya menyentuh pip garis tersebut.',
        badge: 'TOUCH',
      },
      {
        phase: '04',
        title: 'Kelola Setelah Jadi USED',
        detail: 'Begitu garis tersentuh dan memantul, status berubah menjadi USED—segera amankan SL ke BEP karena peluang uji ulang melemah.',
        badge: 'USED / BEP',
      },
    ],
    proTips: [
      {
        tag: 'SNIPER KONFLUENSI',
        title: 'OCL HTF FRESH di Dalam FVG / OB LTF',
        detail: 'Garis OCL dari H1/H4 (TF #2) yang berada tepat di dalam FVG M15 menghasilkan titik masuk paling presisi dengan Stop Loss sangat tipis.',
        warning: 'Menggunakan OCL M1/M5 yang mudah ditembus saat news atau sesi buka London.',
      },
      {
        tag: 'ATURAN FRESH ONLY',
        title: 'Disiplin Hindari Garis Berlabel USED',
        detail: 'Order institusi yang tertahan di garis OCL sebagian besar terisi pada sentuhan pertama; sentuhan ke-2/3 jauh lebih berisiko tembus.',
        warning: 'Memaksa re-entry di garis USED yang sudah dipantulkan berulang kali.',
      },
      {
        tag: 'RUANG NAPAS WICK',
        title: 'Letakkan SL di Luar Ekor Pembentuk Seam',
        detail: 'Meski entry di garis body Open–Close, wajib tempatkan batas Stop Loss di luar ujung ekor candle pembentuk V/A untuk menahan sapuan wick.',
        warning: 'Meletakkan Stop Loss terlalu rapat tepat di garis OCL yang langsung terkena slip spread.',
      },
      {
        tag: 'PETA STORYLINE',
        title: 'Baca Pergerakan Antar-OCL D1/H4',
        detail: 'Tentukan arah Storyline: setelah harga memantul bersih dari OCL Support H4, bidik OCL Resistance H4 terdekat yang masih FRESH.',
        warning: 'Menahan posisi melawan arah Storyline harian tanpa target keluar yang jelas.',
      },
    ],
    confluenceCombo: 'OCL HTF (FRESH) + Order Block / FVG + Daily Bias',
    invalidationRule: 'Body candle menutup menembus garis OCL beserta ekor terluar candle pembentuknya.',
    entryRule: 'Limit order tepat di garis OCL FRESH atau konfirmasi LTF saat menyentuh pita.',
    slRule: 'Tepat di luar ekor tertinggi/terendah candle pembentuk OCL.',
    tpRule: 'Garis OCL FRESH berlawanan atau level High/Low terdekat.',
    rrEstimate: '1 : 4.0+',
  },
  daily_bias: {
    id: 'daily_bias',
    ictTerm: 'POWER OF THREE (AMD · CRT)',
    conceptHeadline: 'CRT & AMD Boxes: Akumulasi, Manipulasi & Distribusi',
    conceptSummary:
      'Konsep inti ICT Power of Three & Candle Range Theory (CRT) membagi siklus harga menjadi 3 box institusional: Accumulation (konsolidasi awal), Manipulation (Judas Swing menyapu CRT High/Low atau PDH/PDL), dan Distribution (ekspansi arah sebenarnya). Daily Bias memberi konteks fase pasar serta arah fokus Buy atau Sell.',
    origin: {
      creator: 'Michael J. Huddleston (ICT Power of Three / AMD / Midnight Open) & Komunitas Candle Range Theory (CRT)',
      year: '2016 (ICT PO3 / AMD) · 2022–2024 (CRT Framework & HTF Candle Projections)',
      methodology: 'Siklus Harian Akumulasi → Manipulasi (Judas Swing) → Distribusi Ekspansi',
      bestConditions: 'Persiapan pra-sesi London & NY AM berpatokan PDH, PDL, dan Midnight/Daily Open',
    },
    variantCatalogTitle: 'Komponen Siklus Power of Three (AMD) & CRT',
    variantCatalog: [
      { code: 'ACC BOX', name: 'Accumulation Box', creator: 'ICT PO3 / Wyckoff', year: '2016', role: 'Konsolidasi awal (umumnya sesi Asia) di sekitar harga Midnight/Daily Open.' },
      { code: 'MANIP', name: 'Manipulation (Judas Swing)', creator: 'Michael J. Huddleston', year: '2016', role: 'Gerakan palsu berlawanan arah bias untuk menyapu PDL/PDH dan menjebak ritel.' },
      { code: 'DIST', name: 'Distribution / Expansion', creator: 'Michael J. Huddleston', year: '2016', role: 'Fase ekspansi utama searah bias harian setelah likuiditas lawan tersapu.' },
      { code: 'D.OPEN', name: 'Midnight / Daily Open Line', creator: 'ICT PO3', year: '2016', role: 'Patokan emas: Buy di bawah D.Open saat Bullish, Sell di atas D.Open saat Bearish.' },
      { code: 'CRT H/L', name: 'Candle Range High & Low', creator: 'CRT Framework', year: '2023', role: 'Batas sweep HTF candle sebelumnya (D1/H4) untuk konfirmasi model Turtle Soup.' },
      { code: 'HTF BAR', name: 'Live HTF Candle Margin', creator: 'MasterFX Visualization', year: 'Modern', role: 'Proyeksi real-time bentuk wick & body D1/H4 di margin kanan chart eksekusi.' },
    ],
    searchAliases: [
      'db', 'daily bias', 'bias', 'harian', 'daily open', 'd.open', 'midnight open',
      'pdh', 'pdl', 'previous day', 'po3', 'power of three', 'amd', 'crt',
      'candle range theory', 'akumulasi', 'manipulasi', 'distribusi', 'judas swing',
      'htf candle', 'buy', 'sell',
    ],
    steps: [
      {
        phase: '01',
        title: 'Tandai Level Kunci Harian',
        detail: 'Perhatikan PDH (Previous Day High), PDL (Previous Day Low), 50% EQ harian, dan garis D.OPEN (Midnight Open).',
        badge: 'PDH / PDL',
      },
      {
        phase: '02',
        title: 'Amati Judas Swing',
        detail: 'Jika bias harian Bullish, harapkan harga turun dulu di bawah D.OPEN atau menyapu PDL untuk menjebak seller.',
        badge: 'MANIPULASI',
      },
      {
        phase: '03',
        title: 'Reclaim & Konfirmasi Bias',
        detail: 'Ketika harga memantul kuat dari PDL/50% EQ dan merebut kembali D.OPEN, fase Distribution ke atas dimulai.',
        badge: 'RECLAIM',
      },
      {
        phase: '04',
        title: 'Bidik PDH / OCL HTF',
        detail: 'Pegang posisi mengikuti arus candle D1 yang terbentuk di margin kanan hingga menyapu likuiditas harian berikutnya.',
        badge: 'DISTRIBUSI',
      },
    ],
    proTips: [
      {
        tag: 'HUKUM DAILY OPEN',
        title: 'Patuhi Posisi Harga terhadap Midnight/Daily Open',
        detail: 'Saat bias D1 Bullish, fokus cari peluang Buy di bawah atau mendekati D.Open (membentuk ekor bawah candle harian); saat Bearish fokus Sell di atas D.Open.',
        warning: 'Membeli jauh di atas D.Open saat candle harian belum membentuk shadow bawah sama sekali.',
      },
      {
        tag: 'REVERSAL PDH/PDL',
        title: 'Amati Reaksi Sweep & Turtle Soup di PDH/PDL',
        detail: 'Jika harga menyapu PDH lalu gagal close bertahan di atasnya, bersiaplah membidik garis 50% EQ atau PDL sebagai target balik CRT.',
        warning: 'Berharap tren terus lanjut tanpa koreksi ketika PDH/PDL sudah tersapu di pertengahan sesi NY.',
      },
      {
        tag: 'BACA LIVE HTF BAR',
        title: 'Gunakan Candle HTF Margin Kanan sebagai Kompas',
        detail: 'Perhatikan ukuran wick dan posisi body candle H4/D1 di sisi kanan untuk melihat apakah hari berjalan sedang membentuk penolakan atau ekspansi penuh.',
        warning: 'Trading buta di M1/M5 tanpa mengetahui apakah candle H4 sedang berbalik menjadi Doji atau Pin Bar.',
      },
      {
        tag: 'HINDARI AKUMULASI',
        title: 'Jangan Masuk di Tengah Box Asia yang Sempit',
        detail: 'Fase Accumulation dirancang untuk mengundang trader ritel masuk terlalu awal; tunggu fase Manipulation menyapu ekstrem box terlebih dahulu.',
        warning: 'Overtrading bolak-balik di dalam rentang konsolidasi awal sesi.',
      },
    ],
    confluenceCombo: 'Daily Bias (PDH/PDL) + Sesi Killzone (London/NY) + Order Block / FVG',
    invalidationRule: 'Candle harian/H4 menutup menembus level invalidasi bias dan membatalkan reclaim Daily Open.',
    entryRule: 'Buy di bawah D.OPEN setelah sweep PDL/EQ (atau Sell di atas D.OPEN setelah sweep PDH).',
    slRule: 'Di luar wick ekstrem Judas Swing / di balik level sweep PDH-PDL.',
    tpRule: '50% EQ harian sebagai TP1 dan PDH/PDL berlawanan sebagai TP2.',
    rrEstimate: '1 : 3.0+',
  },
  kramat: {
    id: 'kramat',
    ictTerm: 'ALIRAN ORDER FLOW MTF',
    conceptHeadline: 'Filter Tren Dinamis & Konfirmasi Pergeseran Arus',
    conceptSummary:
      'Arus Trend memvisualisasikan batas trailing-stop ATR beserta pita aliran harga (ohlc4) untuk menunjukkan dominasi momentum secara bersih tanpa keraguan. Dalam kerangka SMC, Arus Trend mencegah trader melawan kereta cepat dan berfungsi sebagai pemicu konfirmasi pergantian arus.',
    origin: {
      creator: 'J. Welles Wilder Jr. (ATR) · Olivier Seban (Supertrend) · Adaptasi Pita OHLC4 MasterFX',
      year: '1978 (ATR Wilder) · 2009 (Supertrend Seban)',
      methodology: 'Trailing-Stop Volatilitas ATR Dinamis & Pita Aliran Momentum',
      bestConditions: 'Pasar trending searah momentum HTF; saring dengan Killzone saat sideways',
    },
    variantCatalogTitle: 'Penjelasan Setiap Komponen Arus Trend (ATR MTF)',
    variantCatalog: [
      { code: 'ATR', name: 'Average True Range Basis', creator: 'J. Welles Wilder Jr.', year: '1978', role: 'Mengukur rentang volatilitas sejati agar pita otomatis melebar saat berita/volatil.' },
      { code: 'UP BAND', name: 'Bullish Trailing Support', creator: 'Olivier Seban', year: '2009', role: 'Garis lantai dinamis hijau yang hanya naik/datar selama tren naik bertahan.' },
      { code: 'DN BAND', name: 'Bearish Trailing Resistance', creator: 'Olivier Seban', year: '2009', role: 'Garis atap dinamis merah yang hanya turun/datar selama tren turun aktif.' },
      { code: 'OHLC4', name: 'Pita Aliran Harga Tengah', creator: 'MasterFX Engine', year: 'Modern', role: 'Memfilter noise wick menggunakan rata-rata (O+H+L+C)/4 agar pita visual tetap rapi.' },
      { code: 'FLIP', name: 'Pergantian Arus Bullish ↔ Bearish', creator: 'Olivier Seban / MasterFX', year: '2009', role: 'Terjadi saat penutupan candle menembus pita trailing—menandai peralihan kendali momentum.' },
      { code: 'MTF ARUS', name: 'Multi-Timeframe Trend Alignment', creator: 'MasterFX MTF System', year: 'Modern', role: 'Memadukan pita HTF (H1/H4) sebagai bias dan LTF (M5/M15) sebagai pelatuk flip.' },
    ],
    searchAliases: [
      'kramat', 'arus trend', 'arus tren', 'supertrend', 'super trend', 'atr',
      'trailing stop', 'bullish', 'bearish', 'aliran', 'flow', 'tren', 'trend',
    ],
    steps: [
      {
        phase: '01',
        title: 'Selaraskan Arus HTF',
        detail: 'Pastikan Arus Trend TF #2 (misal H1) menunjukkan arah dominan sebelum mencari setup di timeframe lebih kecil.',
        badge: 'BIAS HTF',
      },
      {
        phase: '02',
        title: 'Tunggu Pullback ke Pita',
        detail: 'Saat harga mendekati garis trailing stop atau zona POI SMC (OB/FVG), perhatikan apakah garis mulai mendatar.',
        badge: 'ZONA PITA',
      },
      {
        phase: '03',
        title: 'Konfirmasi Flip Warna',
        detail: 'Perubahan warna aliran dari Bearish ke Bullish di dalam zona POI memberi konfirmasi objektif bahwa buyer telah masuk.',
        badge: 'FLIP ARUS',
      },
      {
        phase: '04',
        title: 'Trailing Hingga Patah',
        detail: 'Gunakan garis luar Arus Trend sebagai panduan trailing stop dinamis untuk memaksimalkan pergerakan tren panjang.',
        badge: 'TRAILING',
      },
    ],
    proTips: [
      {
        tag: 'FLIP SEARAH HTF',
        title: 'Entry Saat LTF Kembali Flip Mengikuti Pita HTF',
        detail: 'Sinyal paling berkualitas muncul ketika Arus Trend TF #1 sempat merah karena koreksi, lalu berubah hijau kembali tepat di zona POI searah TF #2.',
        warning: 'Mengambil setiap pergantian warna di LTF ketika Arus Trend HTF mengarah berlawanan.',
      },
      {
        tag: 'DETEKSI SIDEWAYS',
        title: 'Berhenti Saat Pita Atas & Bawah Mendatar Sempit',
        detail: 'Ketika garis Arus Trend menjadi datar horizontal dalam rentang sempit tanpa kemiringan, pasar berada dalam fase kompresi/ranging.',
        warning: 'Masuk agresif saat pita datar karena sinyal flip bolak-balik akan menggerus modal (whipsaw).',
      },
      {
        tag: 'ANTI CHASING',
        title: 'Jangan Kejar Harga yang Sudah Jauh dari Garis ATR',
        detail: 'Jika jarak body candle sudah melar terlalu jauh dari garis trailing stop, tunggu koreksi mendekati pita atau zona FVG terdekat.',
        warning: 'Membuka posisi di pucuk ekstensi dengan Stop Loss yang terpaksa sangat lebar.',
      },
      {
        tag: 'OBJECTIVE TRAILING',
        title: 'Geser SL Mengikuti Langkah Garis ATR',
        detail: 'Manfaatkan garis trailing stop Arus Trend TF #1/#2 sebagai batas objektif mengunci profit bertahap tanpa menebak puncak/lembah.',
        warning: 'Menutup posisi terlalu panik sebelum harga benar-benar menembus garis proteksi ATR.',
      },
    ],
    confluenceCombo: 'Arus Trend MTF + Order Block / S/R Flip + Volume Profile POC',
    invalidationRule: 'Harga menembus dan menutup melewati garis trailing stop Arus Trend hingga memicu flip warna berlawanan.',
    entryRule: 'Masuk saat flip Arus Trend LTF terjadi di dalam zona POI HTF searah arus utama.',
    slRule: 'Beberapa poin di luar garis trailing stop Arus Trend atau swing terakhir.',
    tpRule: 'Biarkan berjalan mengikuti arus hingga muncul flip berlawanan atau menyentuh target likuiditas.',
    rrEstimate: '1 : 3.0+',
  },
  vp: {
    id: 'vp',
    ictTerm: 'VOLUME PROFILE & POC',
    conceptHeadline: 'Peta Konsentrasi Order Institusi & Dominasi Buyer/Seller',
    conceptSummary:
      'Volume Profile memetakan distribusi volume transaksi pada setiap ayunan Zig-Zag Swing High ↔ Swing Low secara presisi. Point of Control (POC) menandai level harga dengan transaksi tertinggi sebagai magnet sekaligus benteng institusional, diperkuat rasio dominasi Buyer % vs Seller %.',
    origin: {
      creator: 'J. Peter Steidlmayer (CBOT Market Profile) · James F. Dalton · Donald L. Jones (Volume-at-Price)',
      year: '1984 (Market Profile) · 1990 (Mind Over Markets) · 1990-an (Volume Profile Modern)',
      methodology: 'Auction Market Theory — Konsentrasi Volume per Harga & Point of Control',
      bestConditions: 'Identifikasi area nilai adil (HVN / Value Area), retest POC, dan lonjakan cepat LVN',
    },
    variantCatalogTitle: 'Penjelasan Setiap Komponen Volume Transaksi',
    variantCatalog: [
      { code: 'ZIG-ZAG', name: 'Gelombang Swing High ↔ Swing Low', creator: 'Zig-Zag Swing / MasterFX', year: 'Modern', role: 'Setiap kotak profil otomatis diukur dari satu ayunan Zig-Zag Swing High ke Swing Low (dan gelombang aktif).' },
      { code: 'POC', name: 'Point of Control', creator: 'J. Peter Steidlmayer', year: '1984', role: 'Level harga dengan volume transaksi paling padat—berfungsi sebagai magnet sekaligus pantulan institusi.' },
      { code: 'HVN', name: 'High Volume Node', creator: 'James F. Dalton', year: '1990', role: 'Batang histogram tebal tempat order banyak terisi sehingga harga cenderung tertahan.' },
      { code: 'LVN', name: 'Low Volume Node', creator: 'James F. Dalton', year: '1990', role: 'Celah histogram tipis tempat harga ditolak tajam atau meluncur cepat ke simpul berikutnya.' },
      { code: 'DELTA %', name: 'Dominasi Buyer vs Seller', creator: 'Order Flow Analytics', year: '2000s', role: 'Rasio agresivitas pembeli dibanding penjual pada kotak ayunan Zig-Zag berjalan.' },
      { code: 'NPOC', name: 'Naked / Unmitigated POC', creator: 'James F. Dalton', year: '1990', role: 'Garis POC yang memanjang solid karena belum pernah tersentuh ulang oleh harga berikutnya.' },
    ],
    searchAliases: [
      'vp', 'volume', 'volume profile', 'volume transaksi', 'poc', 'point of control',
      'buy', 'sell', 'buyer', 'seller', 'beli', 'jual', 'hvn', 'lvn', 'value area', 'delta',
    ],
    steps: [
      {
        phase: '01',
        title: 'Temukan Garis POC',
        detail: 'Garis POC menunjukkan harga paling adil tempat institusi menumpuk posisi terbanyak dalam satu rentang.',
        badge: 'LEVEL POC',
      },
      {
        phase: '02',
        title: 'Baca Rasio Buyer vs Seller',
        detail: 'Periksa persentase di pojok atas kotak profil untuk melihat pihak mana yang lebih agresif mendominasi order.',
        badge: 'DELTA %',
      },
      {
        phase: '03',
        title: 'Tunggu Retest ke POC',
        detail: 'Setelah harga menjauh dari area nilai lalu koreksi kembali ke POC, cari reaksi pantulan searah dominasi volume.',
        badge: 'RETEST POC',
      },
      {
        phase: '04',
        title: 'Lewati Low Volume Node',
        detail: 'Area dengan batang histogram sangat tipis (LVN) biasanya dilewati harga dengan sangat cepat menuju simpul volume berikutnya.',
        badge: 'ZONA LVN',
      },
    ],
    proTips: [
      {
        tag: 'KONFLUENSI GANDA',
        title: 'Cari POC yang Berimpit dengan Order Block / 0.705 OTE',
        detail: 'Ketika garis POC tepat membelah Order Block atau zona OTE, terdapat persetujuan kuantitatif antara jejak harga (price action) dan akumulasi volume.',
        warning: 'Melawan garis POC yang bersanding dengan Order Block HTF segar.',
      },
      {
        tag: 'ATURAN 80% VALUE',
        title: 'Waspadai Pergerakan Bolak-Balik di Sekitar POC',
        detail: 'Harga yang memotong garis POC berulang kali dalam rentang sempit menandakan keseimbangan (rotational market); tunggu penolakan VAH/VAL atau ekspansi keluar.',
        warning: 'Memasang target tren besar saat harga masih terperangkap di tengah Value Area seimbang.',
      },
      {
        tag: 'AKSELERASI LVN',
        title: 'Manfaatkan Low Volume Node sebagai Jalur Cepat TP',
        detail: 'Celah tipis di histogram (LVN) menandakan ketidaktertarikan transaksi—harga cenderung menembus area ini dengan cepat menuju HVN atau POC berikutnya.',
        warning: 'Menaruh Take Profit tepat di tengah area LVN sebelum harga mencapai simpul volume tebal.',
      },
      {
        tag: 'ABSORPSI DELTA',
        title: 'Pantau Perubahan Persentase Buyer vs Seller di POC',
        detail: 'Amati apakah Buyer % meningkat saat harga menyentuh ulang POC bawah sebagai tanda institusi aktif menyerap tekanan jual.',
        warning: 'Membeli retest POC ketika persentase Seller justru menguat di atas 60% dengan candle berat.',
      },
    ],
    confluenceCombo: 'Volume Profile (POC) + Order Block + Support & Resistance',
    invalidationRule: 'Harga menutup penuh di luar Value Area / menembus POC disertai pergeseran dominasi persentase berlawanan.',
    entryRule: 'Pantulan saat retest garis POC searah tren dan dominasi Buyer/Seller.',
    slRule: 'Di balik batang histogram tebal berikutnya atau di luar area Value.',
    tpRule: 'High Volume Node atau batas High/Low kotak profil berikutnya.',
    rrEstimate: '1 : 2.5+',
  },
  obos: {
    id: 'obos',
    ictTerm: 'EXTREME EXHAUSTION ENGINE',
    conceptHeadline: 'Timing Presisi Jenuh Beli/Jual di Dalam POI SMC',
    conceptSummary:
      'Overbought / Oversold Engine membentuk kanal amplop dinamis untuk mendeteksi saat harga melaju terlalu jauh dari titik keseimbangan (Equilibrium / EQ). Dalam praktik SMC profesional, titik sinyal OB·SELL dan OS·BUY digunakan sebagai pelatuk timing tepat saat harga berada di dalam zona HTF.',
    origin: {
      creator: 'George C. Lane (Stochastic) · Larry Williams (%R) · J. Welles Wilder (RSI) · Donald Lambert (CCI) · Chester Keltner & John Bollinger (Bands)',
      year: '1957 (Lane) · 1960 (Keltner) · 1973 (%R) · 1978 (RSI) · 1980 (CCI) · 1983 (Bollinger)',
      methodology: 'Mean Reversion & Kelelahan Momentum pada Amplop Deviasi Dinamis',
      bestConditions: 'Hanya sebagai konfirmasi timing di dalam zona POI HTF atau pasar ranging sehat',
    },
    variantCatalogTitle: 'Penjelasan Setiap Elemen Overbought / Oversold & Osilator',
    variantCatalog: [
      { code: 'OB · SELL', name: 'Upper Gaussian Envelope (Jenuh Beli)', creator: 'Keltner / Gaussian Kernel', year: '1960–2024', role: 'Batas atas amplop volatilitas tempat harga mulai terlalu mahal dan rawan koreksi turun.' },
      { code: 'EQ LINE', name: 'Middle Equilibrium Baseline', creator: 'Gaussian Kernel Mean', year: 'Modern', role: 'Garis tengah keseimbangan harga yang menjadi magnet target TP1 atau area retest netral.' },
      { code: 'OS · BUY', name: 'Lower Gaussian Envelope (Jenuh Jual)', creator: 'Keltner / Gaussian Kernel', year: '1960–2024', role: 'Batas bawah amplop volatilitas tempat harga terlalu murah dan siap memantul naik.' },
      { code: 'DOT SIGNAL', name: 'Crossover / Crossunder Trigger Dot', creator: 'MasterFX OB/OS Engine', year: 'Modern', role: 'Titik merah di puncak OB atau hijau di dasar OS yang muncul saat momentum mulai berbalik.' },
      { code: 'NO-REPAINT', name: 'Mode Kausal Non-Repaint vs Repaint', creator: 'MasterFX OB/OS Engine', year: 'Modern', role: 'Mode kausal mengunci sinyal saat candle ditutup agar hasil historis dan live tetap konsisten.' },
      { code: 'RSI / STOCH', name: 'Osilator Klasik (Wilder / Lane)', creator: 'J.W. Wilder / G. Lane', year: '1957 / 1978', role: 'Dasar konsep ambang jenuh 70/30 & 80/20 serta divergensi momentum sebelum harga berbalik.' },
    ],
    searchAliases: [
      'obos', 'ob/os', 'ob os', 'overbought', 'oversold', 'jenuh beli', 'jenuh jual',
      'buy', 'sell', 'beli', 'jual', 'ekstrem', 'extreme', 'eq', 'sinyal', 'signal', 'reversal',
    ],
    steps: [
      {
        phase: '01',
        title: 'Wajib Ada POI / Likuiditas',
        detail: 'Jangan gunakan OB/OS di ruang hampa; pastikan harga sedang menyentuh OB, FVG, OCL, atau menyapu BSL/SSL.',
        badge: 'KONTEKS',
      },
      {
        phase: '02',
        title: 'Masuk Wilayah Ekstrem',
        detail: 'Biarkan harga mendorong kurva menembus batas atas OB · SELL atau batas bawah OS · BUY.',
        badge: 'EKSTREM',
      },
      {
        phase: '03',
        title: 'Tunggu Titik Sinyal Reversal',
        detail: 'Titik crossunder (merah) di zona OB atau crossover (hijau) di zona OS menandakan momentum ekstrem mulai melemah.',
        badge: 'TRIGGER',
      },
      {
        phase: '04',
        title: 'Target Awal Garis EQ',
        detail: 'Garis tengah EQ berfungsi sebagai target magnet alami pertama sebelum menentukan kelanjutan ke batas berlawanan.',
        badge: 'MAGNET EQ',
      },
    ],
    proTips: [
      {
        tag: 'ANTI COUNTER-TREND',
        title: 'Wajibkan Konteks POI HTF atau Sweep Likuiditas',
        detail: 'Di dalam tren kuat, harga bisa bertahan di area Overbought/Oversold sangat lama; gunakan titik OB·SELL / OS·BUY hanya di dalam zona POI atau pasca sweep.',
        warning: 'Melawan tren parabolik di ruang hampa semata-mata karena indikator menyentuh batas jenuh.',
      },
      {
        tag: 'TIMING KILLZONE',
        title: 'Titik OS·BUY Pasca Sweep SSL di Sesi Aktif',
        detail: 'Kombinasi Sellside Liquidity Sweep di sesi London/NY yang langsung memunculkan titik OS·BUY merupakan sinyal pergantian momentum sangat tajam.',
        warning: 'Mengambil setiap dot sinyal yang muncul di tengah jam sepi Asia tanpa dukungan struktur.',
      },
      {
        tag: 'TARGET GARIS EQ',
        title: 'Gunakan Garis Tengah EQ untuk TP1 & BEP',
        detail: 'Garis ekuilibrium (EQ) tengah merupakan magnet alami mean reversion—amankan parsial atau pindahkan SL ke titik impas saat garis EQ tercapai.',
        warning: 'Mengharapkan setiap sinyal OB/OS langsung berbalik menjadi tren balik 500 pip.',
      },
      {
        tag: 'DIVERGENSI KONFIRMASI',
        title: 'Perkuat Trigger dengan Pin Bar / Engulfing',
        detail: 'Sinyal paling bersih terjadi saat titik OB/OS dibarengi penutupan candle penolakan wick panjang (Hammer/Shooting Star) di batas amplop.',
        warning: 'Masuk di tengah candle aktif sebelum candle penentu titik sinyal resmi ditutup.',
      },
    ],
    confluenceCombo: 'Liquidity Sweep / Order Block + OB/OS Trigger Dot + Sesi Killzone',
    invalidationRule: 'Harga kembali mencetak penutupan baru melampaui puncak/dasar candle sinyal ekstrem.',
    entryRule: 'Close candle konfirmasi saat titik sinyal OB·SELL / OS·BUY muncul di dalam zona POI.',
    slRule: 'Di atas/bawah ekor candle ekstrem pembentuk titik sinyal.',
    tpRule: 'TP1 di garis tengah EQ dan TP2 di batas pita sisi berlawanan.',
    rrEstimate: '1 : 2.5+',
  },
  butterfly: {
    id: 'butterfly',
    ictTerm: 'HARMONIC PRZ & STRUCTURE',
    conceptHeadline: '38 Motif Harmonik & Zona Pembalikan Presisi (PRZ)',
    conceptSummary:
      'Patterns memetakan rasio geometri pergerakan harga (X-A-B-C-D) termasuk Butterfly, Gartley, Bat, Crab, dan pola kelanjutan. Titik D membentuk Potential Reversal Zone (PRZ) yang kerap sejajar dengan Liquidity Sweep atau Order Block sebelum harga berbalik tajam ke target TP1 (0.382) dan TP2 (0.618).',
    origin: {
      creator: 'H.M. Gartley (Gartley 222) · Bryce Gilmore · Larry Pesavento · Scott M. Carney (Harmonic Trading)',
      year: '1935 (Gartley) · 1989 (Gilmore) · 1997 (Pesavento) · 1999–2010 (Carney Bat/Crab/Shark)',
      methodology: 'Geometri Harga X-A-B-C-D Berbasis Rasio Fibonacci & Potential Reversal Zone (PRZ)',
      bestConditions: 'Penyelesaian Titik D di kotak PRZ yang bertumpuk dengan S/R, OCL, atau Likuiditas H1/H4',
    },
    variantCatalogTitle: 'Penjelasan Setiap Pola Harmonik & Zona PRZ',
    variantCatalog: [
      { code: 'GARTLEY', name: 'Gartley 222 Pattern', creator: 'H.M. Gartley / Carney', year: '1935 / 1999', role: 'Titik B di 0.618 XA dan titik D berakhir presisi di 0.786 XA dengan risiko terukur di luar X.' },
      { code: 'BUTTERFLY', name: 'Butterfly Extension Pattern', creator: 'Bryce Gilmore / Scott Carney', year: '1989 / 1999', role: 'Titik B di 0.786 XA dengan ekstensi PRZ titik D di 1.272–1.618 XA.' },
      { code: 'BAT', name: 'Bat & Alternate Bat', creator: 'Scott M. Carney', year: '2001', role: 'Titik B di 0.382–0.50 XA dan PRZ titik D presisi di 0.886 XA (sering dekat Double Top/Bottom).' },
      { code: 'CRAB', name: 'Crab & Deep Crab Pattern', creator: 'Scott M. Carney', year: '2000', role: 'Pola ekstensi tajam menuju 1.618 XA—kerap berimpit dengan Liquidity Sweep ekstrem.' },
      { code: 'CYPHER', name: 'Cypher Pattern', creator: 'Darren Oglesbee', year: '2008', role: 'Titik C melampaui A (1.272–1.414 XA) dan selesai dengan PRZ akurat di 0.786 XC.' },
      { code: 'SHARK / 5-0', name: 'Shark & 5-0 Pattern', creator: 'Scott M. Carney', year: '2011', role: 'Struktur 0-X-A-B-C agresif di 0.886–1.13 OX sebelum retracement balik ke 0.50 BC.' },
      { code: 'AB=CD', name: 'Simetri AB = CD & PRZ (D)', creator: 'H.M. Gartley / Carney', year: '1935 / 1999', role: 'Keseimbangan panjang waktu/harga kaki AB dan CD yang bertemu di kotak Potential Reversal Zone.' },
    ],
    searchAliases: [
      'pattern', 'patterns', 'pola', 'motif', 'harmonik', 'harmonic', 'butterfly',
      'gartley', 'bat', 'crab', 'cypher', 'shark', 'xabcd', 'prz', 'tp1', 'tp2',
      'continuation', 'reversal',
    ],
    steps: [
      {
        phase: '01',
        title: 'Bentuk Struktur X-A-B-C',
        detail: 'Sistem melacak kaki harmonik yang valid secara otomatis dan menampilkan proyeksi titik akhir D.',
        badge: 'X-A-B-C',
      },
      {
        phase: '02',
        title: 'Harga Mencapai Kotak PRZ',
        detail: 'Tunggu harga masuk penuh ke kotak PRZ (Titik D) yang menjadi batas maksimum ekstensi rasio harmonik.',
        badge: 'ZONA PRZ',
      },
      {
        phase: '03',
        title: 'Cek Garis SL / Invalid',
        detail: 'Perhatikan garis merah SL / Invalid tepat di balik kotak PRZ untuk menjaga batas risiko terukur secara matematis.',
        badge: 'SL KETAT',
      },
      {
        phase: '04',
        title: 'Ikuti Panah ke TP1 & TP2',
        detail: 'Setelah muncul candle penolakan atau MSS di PRZ, bidik rasio retracement TP1 0.382 dan TP2 0.618 dari kaki A–D.',
        badge: 'TP1 / TP2',
      },
    ],
    proTips: [
      {
        tag: 'KEANDALAN HTF',
        title: 'Utamakan Pola Harmonik di M30, H1, dan H4',
        detail: 'Struktur X-A-B-C-D di H1/H4 merepresentasikan ketidakseimbangan order berskala besar dengan respons pantulan jauh lebih bersih.',
        warning: 'Memasang order penuh pada pola harmonik mini di timeframe M1 yang mudah rusak oleh spread.',
      },
      {
        tag: 'PRZ + LIKUIDITAS',
        title: 'Cari Titik D yang Menyapu High/Low atau Menyentuh OB',
        detail: 'Ketika kotak PRZ (seperti 0.886 Bat atau 1.272 Butterfly) tepat menyapu PDH/PDL atau masuk ke Order Block HTF, probabilitas pembalikan melonjak.',
        warning: 'Masuk di PRZ saat kotak PRZ masih jauh di depan kolam likuiditas besar yang belum tersapu.',
      },
      {
        tag: 'REAKSI KONFIRMASI',
        title: 'Tunggu Candle Penolakan / Type-II Return di PRZ',
        detail: 'Jangan langsung pasang limit buta saat kaki C–D melaju seperti kereta cepat—tunggu penolakan wick, Pin Bar, atau MSS LTF di dalam kotak PRZ.',
        warning: 'Melawan momentum ekstrem tanpa konfirmasi penutupan candle pembalikan.',
      },
      {
        tag: 'MANAJEMEN TP1/TP2',
        title: 'Kunci Sebagian Profit & BEP di TP1 (0.382 AD)',
        detail: 'Sesuai aturan Carney, ambil 50% profit di retracement 0.382 AD lalu geser Stop Loss ke titik masuk sambil menahan sisa posisi menuju 0.618 AD.',
        warning: 'Mengubah transaksi profit dari TP1 menjadi kerugian hanya karena gagal mengamankan SL.',
      },
    ],
    confluenceCombo: 'Patterns (PRZ Titik D) + Likuiditas Sweep + FVG / OB HTF',
    invalidationRule: 'Body candle menutup melewati garis SL / Invalid di luar kotak PRZ.',
    entryRule: 'Reaksi penolakan / MSS LTF di dalam kotak PRZ Titik D.',
    slRule: 'Tepat di garis SL / Invalid yang sudah dipetakan otomatis.',
    tpRule: 'TP1 di 0.382 AD dan TP2 di 0.618 AD sesuai proyeksi grafik.',
    rrEstimate: '1 : 3.5+',
  },
  session: {
    id: 'session',
    ictTerm: 'IPDA TIME & KILLZONES',
    conceptHeadline: 'Waktu Institusi: Siklus Asia, London & New York',
    conceptSummary:
      'Dalam ICT, waktu selalu lebih penting daripada harga (Time & Price Theory). Algoritma perbankan menyuntikkan volatilitas terarah pada jendela Killzone waktu New York: Asia membangun range likuiditas, London Open memicu manipulasi/ekspansi awal, dan NY AM menghadirkan pergerakan inti harian.',
    origin: {
      creator: 'Michael J. Huddleston (ICT Killzones & Macro Windows) · jadwal antarbank Tokyo, London & New York',
      year: '2012–2020 (ICT Time & Price Theory · Sinkronisasi EST/EDT Otomatis)',
      methodology: 'Sinkronisasi Siklus Volatilitas Institusional & Penyapuan Range Sesi',
      bestConditions: 'Eksekusi terfokus pada jendela Killzone London (02:00–05:00 NY) dan NY AM (08:30–11:00 NY)',
    },
    variantCatalogTitle: 'Jadwal Jendela Killzone & Peran Sesi Waktu New York (EST/EDT)',
    variantCatalog: [
      { code: 'ASIA', name: 'Asian Session (20:00–00:00 NY)', creator: 'Tokyo / Sydney Desk', year: 'Global FX', role: 'Membangun kotak range awal (Asia High/Low) sebagai sasaran sapuan London.' },
      { code: 'LDN OPEN', name: 'London Killzone (02:00–05:00 NY)', creator: 'Michael J. Huddleston', year: '2014', role: 'Umumnya mencetak Judas Swing (High/Low harian palsu) sebelum ekspansi.' },
      { code: 'NY AM', name: 'New York AM Killzone (08:30–11:00 NY)', creator: 'Michael J. Huddleston', year: '2014', role: 'Puncak likuiditas overlap London–NY + rilis berita makro USD (CPI/NFP).' },
      { code: 'SB HOUR', name: 'ICT Silver Bullet (10:00–11:00 NY)', creator: 'Michael J. Huddleston', year: '2022', role: 'Jendela 60 menit pembentukan FVG berprobabilitas tinggi untuk target likuiditas.' },
      { code: 'LDN CLS', name: 'London Close / NY PM (10:30–16:00 NY)', creator: 'ICT Session Model', year: '2016', role: 'Fase profit-taking bank Eropa & kelanjutan tren atau retracement sore hari.' },
      { code: 'MACRO', name: '20-Minute Algorithmic Macros', creator: 'Michael J. Huddleston', year: '2023', role: 'Jendela xx:50–xx:10 setiap pergantian jam tempat algoritma melakukan repricing.' },
    ],
    searchAliases: [
      'sesi', 'session', 'sessions', 'kz', 'killzone', 'kill zone', 'asia', 'tokyo',
      'london', 'ny', 'ny am', 'ny pm', 'new york', 'waktu', 'jam', 'ipda', 'time',
    ],
    steps: [
      {
        phase: '01',
        title: 'Petakan Kotak Asia Range',
        detail: 'Tandai High & Low sesi Asia sebagai kolam likuiditas terdekat yang hampir selalu diincar pada sesi berikutnya.',
        badge: 'ASIA',
      },
      {
        phase: '02',
        title: 'Amati London Judas Swing',
        detail: 'Pada Killzone London (02:00–05:00 NY), harga sering menyapu satu sisi High/Low Asia lalu berbalik arah tajam.',
        badge: 'LONDON',
      },
      {
        phase: '03',
        title: 'Validasi Ekspansi NY AM',
        detail: 'Killzone NY AM (08:30–11:00 NY) bertumpuk dengan rilis berita makro—tempat lanjutan tren atau reversal harian paling eksplosif.',
        badge: 'NY AM',
      },
      {
        phase: '04',
        title: 'Hindari Jam Mati (Dead Zone)',
        detail: 'Setelah NY PM berakhir, kurangi agresivitas karena spread melebar dan pergerakan cenderung sideways membuang waktu.',
        badge: 'DISIPLIN',
      },
    ],
    proTips: [
      {
        tag: 'SINKRONISASI LONDON–NY',
        title: 'Tunggu Pullback NY AM Jika London Sudah Lari Jauh',
        detail: 'Jika London sudah mencetak ekspansi lebar tanpa koreksi berarti, jangan kejar harga—tunggu retracement ke zona OTE/FVG saat pembukaan NY AM.',
        warning: 'Masuk telat di puncak reli London tepat sebelum retracement NY Lunch.',
      },
      {
        tag: 'ATURAN ASIA RANGE',
        title: 'Jadikan High/Low Asia sebagai Magnet Likuiditas',
        detail: 'Untuk pasangan mayor dan XAUUSD, gunakan batas atas/bawah kotak Asia sebagai titik sapuan target pembukaan sesi London, bukan untuk breakout awal.',
        warning: 'Mentradingkan breakout tipis di tengah sesi Asia dengan spread yang tidak sebanding.',
      },
      {
        tag: 'DISIPLIN KILLZONE',
        title: 'Batasi Eksekusi Hanya 2–3 Jam di Killzone Aktif',
        detail: 'Berfokus hanya pada jendela likuiditas puncak menghindarkan akun dari kelelahan mental, jebakan sideways jam makan siang NY, dan overtrading.',
        warning: 'Memantau chart 16 jam nonstop sehingga memaksakan setup berkualitas rendah.',
      },
      {
        tag: 'KALENDER & DST',
        title: 'Perhatikan Pergeseran DST Otomatis & Rilis News 08:30 NY',
        detail: 'Peralihan Daylight Saving Time AS mengubah konversi WIB sebesar 1 jam—selalu gunakan jam referensi NY agar tidak tertinggal pergerakan pembukaan.',
        warning: 'Memasang limit sempit beberapa detik sebelum rilis NFP/CPI pada 08:30 NY tanpa memperhitungkan pelebaran spread.',
      },
    ],
    confluenceCombo: 'Sesi Killzone + Daily Bias + Liquidity Sweep (High/Low Asia) + FVG',
    invalidationRule: 'Setup muncul di luar jam Killzone aktif dengan volume tipis dan struktur tidak jelas.',
    entryRule: 'Eksekusi MSS + FVG/OB yang terbentuk di dalam kotak waktu London atau NY AM.',
    slRule: 'Di balik High/Low ekstrem manipulasi Killzone berjalan.',
    tpRule: 'High/Low sesi sebelumnya atau target likuiditas harian (PDH/PDL).',
    rrEstimate: '1 : 3.0+',
  },
  candle_patterns: {
    id: 'candle_patterns',
    ictTerm: 'SMC / ICT INSTITUTIONAL CANDLE PATTERNS',
    conceptHeadline: '10 Pola Candlestick Institusi dengan Scoring Konfluensi SMC/ICT',
    conceptSummary:
      'Mendeteksi otomatis 10 pola utama (Bullish/Bearish Engulfing, Hammer, Shooting Star, Pin Bar, Morning/Evening Star, Inside Bar, Doji, dan Marubozu) berbasis normalisasi ATR serta penilaian Grade A+/A/B/C dari konfluensi Liquidity Sweep, Order Block, FVG, zona Premium/Discount, dan ICT Killzone.',
    origin: {
      creator: 'Munehisa Homma (Sakata Rules) · Steve Nison · Martin Pring (Pin Bar) · Thomas N. Bulkowski · Al Brooks',
      year: '~1755 (Sakata) · 1991 (Steve Nison) · 2008 (Bulkowski Encyclopedia) · Adaptasi SMC Grading',
      methodology: 'Psikologi Tarik-Menarik Supply–Demand per Bar dengan Scoring Konfluensi SMC',
      bestConditions: 'Pola berperingkat Grade A/A+ di zona Discount/Premium atau tepat di dalam Order Block/FVG',
    },
    variantCatalogTitle: 'Katalog Lengkap 10 Pola Candlestick & Standar Konfluensi SMC',
    variantCatalog: [
      { code: 'BE+', name: 'Bullish Engulfing', creator: 'Munehisa Homma / Steve Nison', year: '1755 / 1991', role: 'Body bullish menelan penuh body bearish sebelumnya—konfirmasi reversal/BOS kuat.' },
      { code: 'BE-', name: 'Bearish Engulfing', creator: 'Munehisa Homma / Steve Nison', year: '1755 / 1991', role: 'Body bearish menelan penuh body bullish sebelumnya di zona Premium/BSL.' },
      { code: 'HMR', name: 'Hammer', creator: 'Munehisa Homma / Steve Nison', year: '1755 / 1991', role: 'Sumbu bawah ≥2x body di dasar penurunan; tanda penyerapan order beli kuat.' },
      { code: 'SST', name: 'Shooting Star', creator: 'Munehisa Homma / Steve Nison', year: '1755 / 1991', role: 'Sumbu atas ≥2x body di puncak kenaikan; penolakan keras pasca sapuan atas.' },
      { code: 'PIN', name: 'Pin Bar (Pinocchio Bar)', creator: 'Martin J. Pring', year: '1991', role: 'Ekor panjang menusuk likuiditas lalu ditutup kembali tajam di ujung berlawanan.' },
      { code: 'MST', name: 'Morning Star (3-Bar Reversal)', creator: 'Munehisa Homma / Steve Nison', year: '1755 / 1991', role: 'Transisi 3 candle dari bearish → jeda keraguan → ekspansi bullish tegas.' },
      { code: 'EST', name: 'Evening Star (3-Bar Reversal)', creator: 'Munehisa Homma / Steve Nison', year: '1755 / 1991', role: 'Transisi 3 candle dari bullish → puncak bimbang → dorongan jual kuat.' },
      { code: 'IB', name: 'Inside Bar (Mother Bar Box)', creator: 'Al Brooks / Toby Crabel', year: '1990 / 2009', role: 'Kompresi rentang di dalam High–Low candle induk untuk pemicu breakout arah BOS.' },
      { code: 'DOJI', name: 'Doji (Dragonfly / Gravestone)', creator: 'Munehisa Homma / Steve Nison', year: '1755 / 1991', role: 'Harga Open ≈ Close tanda keseimbangan sementara di level POI kunci.' },
      { code: 'MRB', name: 'Marubozu (ICT Displacement)', creator: 'Steve Nison / ICT', year: '1991 / 2016', role: 'Body penuh nyaris tanpa ekor—pemicu utama lahirnya FVG & Order Block baru.' },
    ],
    searchAliases: [
      'candle', 'candles', 'candlestick', 'candle pattern', 'candle patterns', 'pola candle',
      'engulfing', 'bullish engulfing', 'bearish engulfing', 'hammer', 'shooting star',
      'pin bar', 'pinbar', 'morning star', 'evening star', 'inside bar', 'mother bar',
      'doji', 'dragonfly', 'gravestone', 'marubozu', 'displacement', 'ce',
      'consequent encroachment', 'price action',
    ],
    steps: [
      {
        phase: '01',
        title: 'Filter Zona POI (Discount / Premium)',
        detail: 'Fokus pada sinyal Bullish (BE+, HMR, PIN, MST) di zona Discount (<50% range) dan Bearish (BE-, SST, PIN, EST) di zona Premium (>50% range).',
        badge: 'ZONA POI',
      },
      {
        phase: '02',
        title: 'Cari Tag Konfluensi SWP · OB · FVG',
        detail: 'Pola yang disertai tag SWP (Liquidity Sweep), OB (Order Block tap), atau FVG menandakan jejak eksekusi Smart Money, bukan noise retail.',
        badge: 'KONFLUENSI',
      },
      {
        phase: '03',
        title: 'Prioritaskan Grade A+ / A & Garis CE 50%',
        detail: 'Untuk Pin Bar, Hammer, Shooting Star, dan Marubozu, gunakan garis putus-putus 50% Consequent Encroachment (CE) untuk entry lebih presisi.',
        badge: 'GRADE A+',
      },
      {
        phase: '04',
        title: 'Manfaatkan Kotak Inside Bar (Mother Bar)',
        detail: 'Kotak kompresi Inside Bar memetakan energi akumulasi sebelum breakout searah struktur BOS pada jendela Killzone London atau NY.',
        badge: 'BREAKOUT',
      },
    ],
    proTips: [
      {
        tag: 'DISIPLIN GRADE A/A+',
        title: 'Aktifkan Filter Hanya Zona SMC/ICT & Grade Tinggi',
        detail: 'Di timeframe M1–M15, aktifkan penyaring "Hanya Zona SMC/ICT" atau "Grade A / A+ Saja" agar chart hanya menampilkan pola yang berimpit dengan OB/FVG/Sweep.',
        warning: 'Mengambil setiap Hammer atau Engulfing berperingkat Grade C di tengah area kosong.',
      },
      {
        tag: 'DISPLACEMENT MARUBOZU',
        title: 'Ikuti Retest FVG Setelah Marubozu Berlabel DISP',
        detail: 'Marubozu bertubuh besar (DISP) menandakan injeksi likuiditas institusional—tunggu koreksi ke FVG atau 50% body Marubozu daripada mengejar pucuknya.',
        warning: 'Masuk tepat di ujung penutupan Marubozu saat rasio risiko terhadap imbal hasil sudah tidak ideal.',
      },
      {
        tag: 'PRESISI 50% WICK CE',
        title: 'Gunakan Garis Tengah Sumbu (CE 50%) untuk Pin Bar',
        detail: 'Untuk Pin Bar, Hammer, atau Shooting Star berekor panjang, pasang order limit di titik tengah 50% sumbu (CE) guna memangkas ukuran Stop Loss hingga separuh.',
        warning: 'Memasang posisi penuh saat ekor terlalu panjang dan Stop Loss menjadi terlalu lebar.',
      },
      {
        tag: 'DOJI BUTUH KONFIRMASI',
        title: 'Jangan Entry Sendirian Hanya dari Pola Doji',
        detail: 'Doji menandakan keraguan dua arah; selalu tunggu candle penegasan berikutnya (Engulfing atau Marubozu) sebelum eksekusi atau gabungkan dengan Sweep.',
        warning: 'Menganggap setiap Doji di tengah tren kuat sebagai sinyal pembalikan langsung.',
      },
    ],
    confluenceCombo: 'Candle Patterns (Grade A+) + Order Block + Fair Value Gap + Liquidity Sweep + Sesi Killzone',
    invalidationRule: 'Candle ditutup menembus ekstrem High/Low pola atau Mother Bar berlawanan arah setup.',
    entryRule: 'Masuk saat penutupan candle pola (atau limit order di 50% CE untuk Pin Bar / Hammer / Marubozu) dengan tag OB/FVG/SWP.',
    slRule: 'Sedikit di luar ekor sweep ekstrem pola atau sisi berlawanan kotak Mother Bar.',
    tpRule: 'Likuiditas BSL/SSL terdekat, zona FVG/OB berlawanan, atau RR minimal 1:2.5.',
    rrEstimate: '1 : 2.5 – 1 : 4.0',
  },
  bbma: {
    id: 'bbma',
    ictTerm: 'BBMA OMA ALLY · MTF',
    conceptHeadline: 'Siklus Bollinger Band, LWMA 5/10 & EMA 50 Multi-Timeframe',
    conceptSummary:
      'Sistem BBMA Oma Ally memetakan fase pasar secara berurutan: Extreme (MA 5 keluar BB) → TP Wajib / MHV (Market Hilang Volume) → CSA/CSAK (Candlestick Arah Kukuh tembus Mid BB & MA5/10) → Reentry di MA 5/10 → Momentum (CSM). EMA 50 menjadi filter tren Zero Loss, disinkronkan dengan kode Multi-Timeframe REM / REE / RRE / RME.',
    origin: {
      creator: 'Oma Ally (Mohamad Azhar, Malaysia) · berlandaskan Bollinger Bands (John Bollinger)',
      year: '1983 (Bollinger Bands) · 2009–2014 (SOP BBMA Oma Ally & Kode MTF)',
      methodology: 'Siklus Berurutan Extreme → MHV → CSAK → Reentry MA 5/10 → Momentum CSM',
      bestConditions: 'Setup Reentry MA 5/10 searah EMA 50 (Zero Loss) terkonfirmasi 3 timeframe (REM / REE)',
    },
    variantCatalogTitle: 'Siklus Lengkap Komponen & Kode Multi-Timeframe BBMA',
    variantCatalog: [
      { code: 'EXT', name: 'Extreme (MA 5 Keluar BB)', creator: 'Oma Ally', year: '2012', role: 'Peringatan awal kelelahan tren saat LWMA 5 High/Low menembus batas Top/Low BB (bukan entry langsung; wajib reverse candle).' },
      { code: 'TP WAJIB', name: 'Take Profit Wajib Extreme', creator: 'Oma Ally', year: '2012', role: 'Target minimal wajib di MA 5/10 berlawanan atau Mid BB setelah Extreme sebelum MHV dinyatakan valid.' },
      { code: 'MHV', name: 'Market Hilang Volume', creator: 'Oma Ally', year: '2012', role: 'Gagalnya body candle close di luar Top/Low BB saat retest pasca Extreme + TP Wajib.' },
      { code: 'CSA / CSK', name: 'Candlestick Arah Awal', creator: 'Oma Ally', year: '2012', role: 'Candle ditutup menembus MA 5 & MA 10 sebelum Mid BB sebagai tanda awal perubahan arah.' },
      { code: 'CSAK', name: 'Candlestick Arah Kukuh', creator: 'Oma Ally', year: '2012', role: 'Candle ditutup menembus sekaligus MA 5/10 dan Mid BB (masih di dalam Top/Low BB) sebagai konfirmasi arah.' },
      { code: 'CSM', name: 'Candlestick Momentum', creator: 'Oma Ally', year: '2012', role: 'Candle ditutup penuh di luar Top/Low BB — membatalkan Extreme berlawanan & menandakan tren masih kuat.' },
      { code: 'RE / ZL', name: 'Reentry MA 5/10 & Zero Loss EMA 50', creator: 'Oma Ally', year: '2013', role: 'Entry utama pasca CSAK/CSM saat pullback menyentuh MA 5/10 tanpa close menembus MA, searah EMA 50.' },
      { code: 'REM / REE', name: 'Kode MTF (Reentry–Extreme–MHV)', creator: 'Oma Ally', year: '2014', role: 'Sinkronisasi 3 timeframe (mis. H4–H1–M15): HTF Reentry + Mid-TF Extreme + Entry-TF MHV/Extreme.' },
    ],
    searchAliases: [
      'bbma', 'oma ally', 'bbma oma ally', 'bollinger bands', 'ma5 ma10', 'lwma',
      'ema 50', 'extreme', 'mhv', 'market hilang volume', 'csak', 'csk', 'csm',
      'momentum', 'reentry', 'zero loss', 'rem', 'ree', 'rre', 'rme',
    ],
    steps: [
      {
        phase: '01',
        title: 'Identifikasi Extreme & MHV (Awal Pembalikan)',
        detail: 'Extreme terjadi saat MA 5 High keluar Top BB atau MA 5 Low keluar Low BB. Tunggu retest tanpa body close di luar BB (MHV) sebagai konfirmasi kelelahan tren.',
        badge: 'EXT → MHV',
      },
      {
        phase: '02',
        title: 'Konfirmasi Arah lewat CSAK & Momentum (CSM)',
        detail: 'CSAK ditandai candle yang ditutup menembus Mid BB dan MA 5/10 secara kukuh. Jika body candle menutup di luar Top/Low BB, lahir Momentum (CSM) tanda tren baru siap berjalan.',
        badge: 'CSAK/CSM',
      },
      {
        phase: '03',
        title: 'Entry Utama pada Zona Reentry MA 5/10',
        detail: 'Setelah CSAK atau CSM, jangan kejar harga. Tunggu pullback menyentuh area MA 5 & MA 10 Low (Buy) atau MA 5 & MA 10 High (Sell), idealnya searah EMA 50 untuk setup Zero Loss.',
        badge: 'REENTRY',
      },
      {
        phase: '04',
        title: 'Validasi Kode Multi-Timeframe (REM · REE · RRE)',
        detail: 'Gunakan aturan MTF Oma Ally: HTF sedang Reentry (R), Timeframe Tengah membentuk Extreme/Reentry, dan Timeframe Entry memicu MHV/Extreme (REM/REE/RRE) untuk probabilitas tertinggi.',
        badge: 'MTF SOP',
      },
    ],
    proTips: [
      {
        tag: 'HUKUM ASAS BBMA',
        title: 'Patuhi Aturan Posisi MA 5/10 terhadap Mid BB',
        detail: 'Dilarang membuka posisi Buy saat MA 5/10 High berada di bawah Mid BB atau melawan candle Momentum (CSM) yang masih aktif mendorong BB mengembang.',
        warning: 'Melawan arus candle Momentum (CSM) sebelum muncul tanda Extreme + MHV.',
      },
      {
        tag: 'FILTER ZERO LOSS',
        title: 'Aktifkan Penyelarasan EMA 50 untuk Setup Utama',
        detail: 'Reentry Buy terbaik terjadi ketika harga memantul di MA 5/10 Low dan berada di atas EMA 50 (atau tepat ditolak ke atas oleh EMA 50 + Mid BB).',
        warning: 'Memaksa posisi Reentry searah tren kecil yang bertabrakan langsung dengan tembok EMA 50.',
      },
      {
        tag: 'SOP KODE MTF',
        title: 'Terapkan Kombinasi 3 Timeframe REM / REE / RRE',
        detail: 'Contoh akurasi tinggi: H4 Reentry + H1 Extreme + M15 MHV (kode REM) atau H4 Reentry + H1 Extreme + M15 Extreme (kode REE) agar entri presisi tanpa floating panjang.',
        warning: 'Masuk di sinyal Extreme M15 tanpa memeriksa apakah H4/H1 sedang dalam fase Reentry.',
      },
      {
        tag: 'DISIPLIN TP WAJIB',
        title: 'Amankan TP Wajib Jika Entri Masih Counter-Trend',
        detail: 'Apabila Anda masuk lebih awal di sinyal Extreme atau MHV sebelum terbentuk CSAK, selalu tutup atau amankan profit di MA 5/10 berlawanan atau Mid BB.',
        warning: 'Menganggap setiap sinyal Extreme pasti langsung berubah menjadi tren besar jangka panjang.',
      },
    ],
    confluenceCombo: 'BBMA Reentry (MA 5/10 + EMA 50) + Kode MTF (REM/REE) + Order Block / Support Resistance',
    invalidationRule: 'Candle ditutup menembus kembali Mid BB dan berbalik menjadi CSAK/CSM di sisi berlawanan.',
    entryRule: 'Entry saat harga retest ke MA 5/10 pada setup MHV atau Reentry setelah CSAK/CSM dikonfirmasi MTF.',
    slRule: 'Di luar shadow Extreme/MHV terakhir atau beberapa pip di seberang Top/Low BB.',
    tpRule: 'TP Wajib di MA 5/10 berlawanan / Mid BB untuk counter-trend, atau Top/Low BB & swing berikutnya untuk Reentry searah tren.',
    rrEstimate: '1 : 2.5 – 1 : 5.0',
  },
  ma: {
    id: 'ma',
    ictTerm: 'MOVING AVERAGE · MTF',
    conceptHeadline: 'Moving Average Dinamis & Multi-Timeframe Lintas Periode',
    conceptSummary:
      'Moving Average (MA) menyaring fluktuasi acak harga untuk membaca arah tren, support/resistance dinamis, serta akselerasi momentum lintas timeframe. Mendukung 17 metode perhitungan lengkap (SMA, EMA, SMMA, RMA, WMA, LWMA, VWMA, HMA, DEMA, TEMA, KAMA, ALMA, LSMA, ZLEMA, T3, TRIMA, McGinley) dengan pengaturan multi-timeframe dan tampilan label terpisah pada setiap periode.',
    origin: {
      creator:
        'R.H. Hooker (SMA) · P.N. Haurlan (EMA) · J.W. Wilder (SMMA/RMA) · J. McGinley · P. Mulloy (DEMA/TEMA) · P. Kaufman (KAMA) · G. Raff (LSMA) · T. Tillson (T3) · A. Hull (HMA) · A. Legoux (ALMA) · J. Ehlers (ZLEMA)',
      year: '1901 (SMA) · 1960s (EMA/WMA/LWMA/TRIMA) · 1978–1998 (SMMA, RMA, VWMA, McGinley, DEMA, TEMA, KAMA, LSMA, T3) · 2005–2010 (HMA, ALMA, ZLEMA)',
      methodology: 'Pemulusan Deret Harga, Kompensasi Lag & Filter Tren Adaptif Multi-Timeframe',
      bestConditions: 'Pasar trending (EMA/HMA/TEMA/ZLEMA untuk respons cepat · SMA/KAMA/ALMA/McGinley untuk filter tren makro)',
    },
    variantCatalogTitle: 'Katalog Lengkap 17 Jenis Moving Average (Pencipta, Tahun & Fungsi)',
    variantCatalog: [
      { code: 'SMA', name: 'Simple Moving Average', creator: 'R.H. Hooker (Royal Stat. Soc.)', year: '1901', role: 'Rata-rata aritmetika murni—standar institusi untuk SMA 50/100/200.' },
      { code: 'EMA', name: 'Exponential Moving Average', creator: 'P.N. Haurlan (Trade Levels)', year: '1960s', role: 'Bobot eksponensial pada bar terbaru agar lebih responsif terhadap perubahan tren.' },
      { code: 'SMMA', name: 'Smoothed Moving Average', creator: 'J. Welles Wilder Jr.', year: '1978', role: 'Pemulusan jangka panjang ekstra halus untuk menyaring fluktuasi acak intraday.' },
      { code: 'RMA', name: 'Wilder Running Moving Average', creator: 'J. Welles Wilder Jr.', year: '1978', role: 'Exponential alpha 1/N yang menjadi mesin inti perhitungan RSI dan ATR.' },
      { code: 'WMA', name: 'Weighted Moving Average', creator: 'Analis Kuantitatif Klasik', year: '1960s', role: 'Memberikan bobot linier bertingkat tertinggi pada penutupan bar paling mutakhir.' },
      { code: 'LWMA', name: 'Linear Weighted Moving Average', creator: 'Pengembangan Bobot Linier', year: '1970s', role: 'Variasi bobot linier presisi (dipakai pada MA 5/10 sistem BBMA).' },
      { code: 'VWMA', name: 'Volume Weighted Moving Average', creator: 'Analisis Teknikal Berbasis Volume', year: '1980s', role: 'Mengalikan harga dengan volume—lebih dipercaya saat dorongan volume besar.' },
      { code: 'HMA', name: 'Hull Moving Average', creator: 'Alan Hull', year: '2005', role: 'Menggunakan WMA(N/2) & WMA(√N) untuk kurva super halus hampir bebas lag.' },
      { code: 'DEMA', name: 'Double Exponential MA', creator: 'Patrick G. Mulloy', year: '1994', role: '2·EMA − EMA(EMA) untuk memangkas keterlambatan sinyal tren jangka menengah.' },
      { code: 'TEMA', name: 'Triple Exponential MA', creator: 'Patrick G. Mulloy', year: '1994', role: 'Kombinasi tiga lapis EMA guna menangkap pembalikan momentum tercepat.' },
      { code: 'KAMA', name: 'Kaufman Adaptive MA', creator: 'Perry J. Kaufman', year: '1995', role: 'Otomatis mendatar saat pasar sideways dan mempercepat respons saat tren kuat.' },
      { code: 'ALMA', name: 'Arnaud Legoux MA', creator: 'Arnaud Legoux & Dimitrios Kouzis-Loukas', year: '2009', role: 'Filter kurva lonceng Gaussian dengan kontrol offset & sigma untuk minim overshoot.' },
      { code: 'LSMA', name: 'Least Squares MA (LinReg)', creator: 'Gilbert Raff / Regresi Linier', year: '1990s', role: 'Menghitung proyeksi akhir garis regresi linier untuk deteksi akselerasi dini.' },
      { code: 'ZLEMA', name: 'Zero-Lag Exponential MA', creator: 'John Ehlers & Ric Way', year: '2010', role: 'Menghilangkan pergeseran fase sinyal EMA dengan kompensasi momentum lag.' },
      { code: 'T3', name: 'Tillson T3 Moving Average', creator: 'Tim Tillson', year: '1998', role: 'Kaskade enam kali EMA dengan volume factor untuk hasil paling mulus tanpa patah.' },
      { code: 'TRIMA', name: 'Triangular Moving Average', creator: 'Statistik Pemulusan Ganda', year: '1970s', role: 'SMA dari SMA yang memberi bobot terbesar pada bagian tengah periode data.' },
      { code: 'MCGINLEY', name: 'McGinley Dynamic', creator: 'John R. McGinley Jr.', year: '1990 / 1997', role: 'Menyesuaikan kecepatan secara otomatis terhadap rasio harga/MA agar bebas whipsaw.' },
    ],
    searchAliases: [
      'ma', 'moving average', 'moving', 'average', 'sma', 'ema', 'smma', 'rma',
      'wma', 'lwma', 'vwma', 'hma', 'hull', 'dema', 'tema', 'kama', 'alma',
      'lsma', 'zlema', 't3', 'trima', 'mcginley', 'golden cross', 'death cross', 'mtf',
    ],
    steps: [
      {
        phase: '01',
        title: 'Pilih Jenis Moving Average Sesuai Karakter Pasar',
        detail: 'Gunakan EMA, HMA, DEMA, TEMA, atau ZLEMA untuk respons cepat di intraday; gunakan SMA, SMMA, KAMA, atau McGinley untuk filter tren makro yang halus dan minim whipsaw.',
        badge: '17 TIPE MA',
      },
      {
        phase: '02',
        title: 'Atur Multi-Timeframe & Label per Periode',
        detail: 'Setiap periode Moving Average dapat diatur timeframe tampilannya sendiri (M1 hingga W1), sumber harga, warna, ketebalan garis, serta ukuran label ujung garis.',
        badge: 'MTF SET',
      },
      {
        phase: '03',
        title: 'Baca Struktur Tren & Dynamic Support/Resistance',
        detail: 'Susunan rapi MA cepat di atas MA lambat menandakan tren naik terstruktur, sedangkan pullback ke MA kunci HTF sering menjadi pijakan pantulan institusional.',
        badge: 'S/R DINAMIS',
      },
      {
        phase: '04',
        title: 'Validasi Konfluensi Crossover & MTF',
        detail: 'Gabungkan persilangan MA periode cepat/lambat di chart utama dengan arah MA HTF agar entry hanya mengikuti arus momentum dominan.',
        badge: 'MTF ALIGN',
      },
    ],
    proTips: [
      {
        tag: 'KOMBINASI MTF',
        title: 'Padukan MA Cepat Eksekusi + MA Lambat HTF',
        detail: 'Pasangkan HMA 21 atau EMA 20 pada timeframe eksekusi (M5/M15) bersama EMA 50 atau SMA 200 dari timeframe H1/H4 untuk menyelaraskan bias makro dengan timing presisi.',
        warning: 'Hanya melihat satu garis MA cepat di M1/M5 tanpa acuan arah tren H1/H4.',
      },
      {
        tag: 'ADAPTIF ANTI-WHIPSAW',
        title: 'Gunakan KAMA, ALMA, atau McGinley Saat Volatilitas Berubah',
        detail: 'Saat pasar sering berganti fase antara sideways dan impuls cepat, KAMA dan McGinley otomatis melambat agar tidak memicu sinyal persilangan palsu berulang.',
        warning: 'Mengandalkan TEMA atau ZLEMA berperiode kecil di tengah pasar Asia yang datar sempit.',
      },
      {
        tag: 'HIERARKI VISUAL',
        title: 'Bedakan Gaya Garis & Label per Periode',
        detail: 'Atur garis Solid tipis untuk MA jangka pendek, Dashed untuk acuan H1/H4, serta aktifkan label TF khusus pada garis HTF agar pembacaan chart tetap instan.',
        warning: 'Memasang 6+ garis tebal berwarna mirip tanpa label hingga menutupi struktur candlestick.',
      },
      {
        tag: 'KONFLUENSI RETEST',
        title: 'Gunakan Dynamic S/R MA di Dalam Zona OB/FVG',
        detail: 'Pantulan terkuat terjadi ketika pullback harga menyentuh EMA 20/50 atau SMA 200 tepat di dalam area Order Block, FVG, atau garis OCL FRESH.',
        warning: 'Mengejar sinyal Golden Cross/Death Cross yang terlambat muncul di ujung gelombang kelelahan.',
      },
    ],
    confluenceCombo: 'Moving Average MTF Alignment + Order Block / Fair Value Gap + Support & Resistance',
    invalidationRule: 'Harga ditutup menembus MA struktur utama disertai perubahan susunan kemiringan MA berlawanan arah.',
    entryRule: 'Masuk saat pullback memantul di MA kunci searah susunan MA Multi-Timeframe, atau saat crossover terkonfirmasi.',
    slRule: 'Di balik swing terakhir atau di seberang pita Moving Average lambat yang menjadi invalidasi tren.',
    tpRule: 'Target likuiditas swing berikutnya, zona Order Block berlawanan, atau saat harga mematahkan MA cepat.',
    rrEstimate: '1 : 2.0 – 1 : 4.5',
  },
  rally_smc: {
    id: 'rally_smc',
    ictTerm: 'RALLY MODE · CLEAN OB · AUTO OTE · STOCH',
    conceptHeadline: 'Sistem All-in-One: Target Likuiditas, Clean OB Split POI, Auto Fibo OTE & Dashboard Plan',
    conceptSummary:
      'Rally SMC Pro menggabungkan empat pilar eksekusi dalam satu tampilan bersih: Magnet Target Likuiditas Scalp & Intraday (maksimal 4 terdekat), Order Block Clean Mode hasil FVG Displacement dengan garis belah 50% POI, Auto Fibonacci OTE dinamis lengkap dengan status aktif/mitigasi, serta sinyal Stochastic pada area ekstrem dan Panel Dashboard Trading Plan otomatis.',
    origin: {
      creator: 'MasterFX Research (Adaptasi ICT OTE, FVG Order Block & Stochastic Momentum)',
      year: '2025–2026 (Rally Mode Edition)',
      methodology: 'Confluence Market Structure + FVG Clean Order Block + 0.618–0.786 OTE + EMA 50/200 & Stochastic',
      bestConditions: 'Semua timeframe eksekusi (M5–H1) dengan struktur impuls jelas menuju target BSL/SSL',
    },
    variantCatalogTitle: 'Komponen Utama Modul Rally SMC Pro',
    variantCatalog: [
      { code: 'TARGET', name: 'Magnet Target Likuiditas (Max 4)', creator: 'Pivot Scalp & Intraday', year: 'BSL / SSL', role: 'Menampilkan maksimal 4 garis target likuiditas terdekat yang otomatis terhapus saat tersentuh harga.' },
      { code: 'CLEAN OB', name: 'Order Block Clean Mode (50% POI)', creator: 'FVG Displacement', year: 'Max 2+2', role: 'Kotak Order Block terbelah dua sisi Buy/Sell untuk menandai area POI presisi tanpa noise.' },
      { code: 'AUTO OTE', name: 'Auto Fibonacci OTE & Reversal Zone', creator: 'Dynamic 50-Bar Range', year: '0.618–0.786', role: 'Status real-time (Aktif / Mantul / Menunggu / Invalid) beserta kotak zona reversal 0.0–0.236.' },
      { code: 'STOCH', name: 'Sinyal BUY / SELL Jenuh + Filter EMA', creator: 'Stoch (5-3-3) + EMA 50/200', year: 'Entry Trigger', role: 'Menandai persilangan Stochastic di zona jenuh beli/jual lengkap dengan opsi filter arah EMA.' },
      { code: 'DASHBOARD', name: 'Panel Trading Plan Otomatis', creator: 'MasterFX SMC', year: 'Top-Right', role: 'Membaca tren EMA, persentase Stochastic, serta rekomendasi setup instan (Eksekusi / Cari / Wait).' },
    ],
    searchAliases: [
      'rally', 'rally smc', 'rally mode', 'ote', 'clean ob', 'buy poi', 'sell poi',
      'stoch', 'stochastic', 'jenuh', 'dashboard', 'plan setup', 'bsl', 'ssl', 'target intraday',
    ],
    steps: [
      {
        phase: '01',
        title: 'Baca Bias EMA & Panel Dashboard',
        detail: 'Periksa arah Trend TF pada Dashboard (EMA 1 vs EMA 2) serta status Plan Setup sebelum mencari posisi.',
        badge: 'TREN EMA',
      },
      {
        phase: '02',
        title: 'Pantau Status Box Auto Fibo OTE',
        detail: 'Tunggu harga masuk ke kotak OTE 0.618–0.786 hingga status berubah menjadi OTE AKTIF atau bertumpuk dengan Clean OB.',
        badge: 'OTE AKTIF',
      },
      {
        phase: '03',
        title: 'Konfirmasi Sinyal Stochastic Jenuh',
        detail: 'Masuk saat sinyal ▲ BUY (Jenuh) atau ▼ SELL (Jenuh) muncul tepat di zona diskon/premium atau POI Order Block.',
        badge: 'STOCH TRIGGER',
      },
      {
        phase: '04',
        title: 'Bidik Magnet Target BSL / SSL',
        detail: 'Gunakan garis 🎯 Scalp (BSL/SSL) untuk TP parsial pertama dan 🚀 Target Intraday untuk target ekspansi.',
        badge: 'TARGET TP',
      },
    ],
    proTips: [
      {
        tag: 'KONFLUENSI TERKUAT',
        title: 'OB POI Bertumpuk dengan Zona OTE 0.618–0.786',
        detail: 'Setup berprobabilitas tertinggi muncul ketika kotak BUY/SELL POI berada tepat di dalam area OTE 0.618–0.786.',
        warning: 'Melawan sinyal saat status OTE sudah OTE · INVALID.',
      },
      {
        tag: 'FILTER ANTI-CHOP',
        title: 'Aktifkan Filter Sinyal Sesuai Trend (EMA)',
        detail: 'Saat pasar trending kuat, centang Filter Sinyal Sesuai Trend agar sinyal kontra-tren tersaring otomatis.',
        warning: 'Membuka posisi berlawanan arah EMA 50/200 tanpa konfirmasi reversal struktur.',
      },
    ],
    confluenceCombo: 'Trend EMA 50/200 + Clean OB POI + Auto Fibo OTE + Sinyal Stochastic',
    invalidationRule: 'Status OTE berubah menjadi OTE · INVALID (close menembus level 1.0) atau Clean OB tertembus penuh.',
    entryRule: 'Eksekusi saat status Dashboard EKSEKUSI BUY/SELL (OTE) atau sinyal Stochastic muncul di zona POI.',
    slRule: 'Di balik level 1.0 Auto Fibonacci (SL) atau di luar batas luar Clean Order Block.',
    tpRule: 'Target BSL/SSL Scalp sebagai TP1 dan Target Intraday atau level ekstensi TP -0.272 / -0.618 sebagai TP2.',
    rrEstimate: '1 : 2.5 – 1 : 4.0',
  },
  market_structure: {
    id: 'market_structure',
    ictTerm: 'BOS · CHoCH / MSS · HH/HL/LH/LL · IDM · EQH/EQL',
    conceptHeadline: 'Struktur Pasar Kausal (Non-Repaint): BOS/CHoCH Pivot Tunggal, Inducement (IDM), Strong/Weak Levels & Equal High/Low',
    conceptSummary:
      'Indikator Market Structure membaca alur pergerakan harga secara objektif tanpa repainting menggunakan satu pivot terpadu. Menampilkan konfirmasi titik struktur (HH, HL, LH, LL), pematahan struktur (BOS, CHoCH, atau MSS), Inducement (IDM), level batas Strong/Weak High & Low yang aktif, serta area likuiditas Equal Highs/Lows (EQH/EQL).',
    origin: {
      creator: 'Dow Theory & Modern Smart Money Concepts (SMC / ICT)',
      year: 'Classic – Modern SMC',
      methodology: 'Causal Pivot Confirmation + Break of Structure (BOS) + Change of Character (CHoCH/MSS) + Inducement (IDM)',
      bestConditions: 'Semua timeframe (M1–D1), ideal untuk memetakan bias tren utama dan titik pembalikan dini',
    },
    variantCatalogTitle: 'Komponen Utama Market Structure',
    variantCatalog: [
      { code: 'BOS', name: 'Break of Structure', creator: 'Trend Continuation', year: 'Non-Repaint', role: 'Konfirmasi kelanjutan tren saat harga menembus High (bullish) atau Low (bearish) sebelumnya.' },
      { code: 'CHoCH', name: 'Change of Character / MSS', creator: 'Reversal Signal', year: 'Non-Repaint', role: 'Sinyal dini perubahan arah tren ketika struktur penting berlawanan berhasil ditembus.' },
      { code: 'HH/HL', name: 'Label Pivot (HH, HL, LH, LL)', creator: 'Dow Theory', year: 'Alternating', role: 'Menandai puncak dan lembah terkonfirmasi secara bergantian untuk memetakan tren secara visual.' },
      { code: 'IDM', name: 'Inducement', creator: 'ICT / SMC', year: 'Liquidity Trap', role: 'Menandai pullback pertama sebelum puncak/dasar leg aktif yang sering menjadi area sweep likuiditas.' },
      { code: 'S/W', name: 'Strong & Weak High / Low', creator: 'SMC Range', year: 'Protected / Target', role: 'Menunjukkan level terlindungi (Strong) sebagai batas invalidasi dan level lemah (Weak) sebagai target.' },
      { code: 'EQH/L', name: 'Equal Highs & Equal Lows', creator: 'Liquidity Pool', year: 'ATR Filtered', role: 'Mengidentifikasi area double top/bottom sejajar yang sering menjadi target likuiditas.' },
    ],
    searchAliases: [
      'market structure', 'struktur pasar', 'bos', 'choch', 'mss', 'hh', 'hl', 'lh', 'll',
      'idm', 'inducement', 'eqh', 'eql', 'equal high', 'equal low', 'strong low', 'weak high', 'smc',
    ],
    steps: [
      {
        phase: '01',
        title: 'Identifikasi Tren (HH/HL atau LH/LL)',
        detail: 'Lihat urutan label pivot yang bergantian dan arah BOS/CHoCH terbaru untuk menentukan bias utama.',
        badge: 'TREND BIAS',
      },
      {
        phase: '02',
        title: 'Pantau CHoCH / MSS & Inducement (IDM)',
        detail: 'Perhatikan sweep pada level IDM dan pematahan struktur CHoCH / MSS sebagai konfirmasi awal perubahan momentum.',
        badge: 'CHOCH / IDM',
      },
      {
        phase: '03',
        title: 'Gunakan Strong Low/High Sebagai Batas Invalidasi',
        detail: 'Selama Strong Low (saat bullish) atau Strong High (saat bearish) bertahan, struktur utama tetap valid.',
        badge: 'STRONG LEVEL',
      },
      {
        phase: '04',
        title: 'Bidik Weak High/Low & Area EQH/EQL',
        detail: 'Manfaatkan garis Weak High/Low dan EQH/EQL sebagai target ambil untung atau kewaspadaan sweep likuiditas.',
        badge: 'TARGET LIQ',
      },
    ],
    proTips: [
      {
        tag: 'MODE KONFIRMASI',
        title: 'Gunakan Close untuk Sinyal Lebih Bersih',
        detail: 'Mode Break Close menyaring false breakout akibat sumbu panjang (wick sweep), sedangkan mode Wick lebih responsif.',
        warning: 'Menganggap wick sweep di mode Close sebagai pembalikan arah tren sebelum candle ditutup.',
      },
      {
        tag: 'MULTI-TIMEFRAME',
        title: 'Selaraskan HTF & LTF',
        detail: 'Setup paling konsisten terjadi ketika BOS atau CHoCH pada timeframe eksekusi searah dengan struktur timeframe lebih tinggi.',
        warning: 'Melawan tren timeframe besar hanya karena satu sinyal breakout kecil di timeframe rendah.',
      },
    ],
    confluenceCombo: 'Market Structure + Order Block / FVG + Likuiditas IDM / EQH / EQL',
    invalidationRule: 'Penutupan candle menembus level Strong Low (untuk bias bullish) atau Strong High (untuk bias bearish).',
    entryRule: 'Masuk saat pullback setelah sweep IDM menuju area diskon/premium pasca BOS atau CHoCH/MSS yang terkonfirmasi.',
    slRule: 'Sedikit di luar level Strong Low/High atau pivot terakhir penyebab terjadinya breakout.',
    tpRule: 'Weak High/Low terdekat, level EQH/EQL, atau ekspansi struktur berikutnya.',
    rrEstimate: '1 : 2.0 – 1 : 4.0',
  },
};

const SHORTHAND_EXPANSIONS: Record<string, string[]> = {
  ob: ['ob', 'order block'],
  bb: ['bb', 'breaker'],
  liq: ['liq', 'likuiditas', 'liquidity'],
  bsl: ['bsl', 'buyside'],
  ssl: ['ssl', 'sellside'],
  fvg: ['fvg', 'fair value gap'],
  ifvg: ['ifvg', 'inversion'],
  fib: ['fib', 'fibonacci'],
  fibo: ['fibo', 'fibonacci'],
  ote: ['ote', 'optimal trade entry'],
  ms: ['ms', 'struktur pasar', 'market structure'],
  bos: ['bos', 'break of structure'],
  mss: ['mss', 'market structure shift'],
  choch: ['choch', 'change of character'],
  tl: ['tl', 'garis tren', 'trendline'],
  sr: ['sr', 'support resistance'],
  snr: ['snr', 'support resistance'],
  ocl: ['ocl', 'open close'],
  msnr: ['msnr', 'open close'],
  db: ['db', 'daily bias'],
  pdh: ['pdh', 'daily bias'],
  pdl: ['pdl', 'daily bias'],
  po3: ['po3', 'power of three'],
  amd: ['amd', 'power of three'],
  vp: ['vp', 'volume profile', 'volume transaksi'],
  poc: ['poc', 'volume profile'],
  obos: ['obos', 'overbought oversold'],
  kz: ['kz', 'killzone', 'sesi'],
  ny: ['ny', 'new york', 'killzone'],
  buy: ['buy', 'beli', 'buyside', 'buyer', 'bullish'],
  beli: ['beli', 'buy', 'buyside', 'buyer', 'bullish'],
  sell: ['sell', 'jual', 'sellside', 'seller', 'bearish'],
  jual: ['jual', 'sell', 'sellside', 'seller', 'bearish'],
  tren: ['tren', 'trend', 'garis tren', 'arus trend'],
  trend: ['trend', 'tren', 'garis tren', 'arus trend'],
  gap: ['gap', 'celah', 'fvg'],
  celah: ['celah', 'gap', 'fvg'],
  pola: ['pola', 'pattern', 'patterns', 'harmonik'],
  jenuh: ['jenuh', 'overbought', 'oversold', 'obos'],
  jam: ['jam', 'sesi', 'session', 'killzone'],
  waktu: ['waktu', 'sesi', 'session', 'killzone'],
  harian: ['harian', 'daily', 'daily bias'],
  bbma: ['bbma', 'oma ally', 'reentry', 'mhv', 'csak'],
  oma: ['oma', 'bbma', 'oma ally'],
  mhv: ['mhv', 'bbma', 'market hilang volume'],
  csak: ['csak', 'bbma', 'csk'],
  csm: ['csm', 'bbma', 'momentum'],
  reentry: ['reentry', 'bbma', 're'],
  rem: ['rem', 'bbma', 'mtf'],
  ree: ['ree', 'bbma', 'mtf'],
  ema50: ['ema50', 'ema 50', 'bbma', 'zero loss'],
  ma: ['ma', 'moving average', 'sma', 'ema', 'hma'],
  moving: ['moving', 'moving average', 'ma'],
  average: ['average', 'moving average', 'ma'],
  sma: ['sma', 'moving average', 'ma'],
  ema: ['ema', 'moving average', 'ma'],
  wma: ['wma', 'moving average', 'ma'],
  lwma: ['lwma', 'moving average', 'ma'],
  smma: ['smma', 'moving average', 'ma'],
  rma: ['rma', 'moving average', 'ma'],
  vwma: ['vwma', 'moving average', 'ma'],
  hma: ['hma', 'hull', 'moving average', 'ma'],
  dema: ['dema', 'moving average', 'ma'],
  tema: ['tema', 'moving average', 'ma'],
  kama: ['kama', 'moving average', 'ma'],
  alma: ['alma', 'moving average', 'ma'],
  lsma: ['lsma', 'moving average', 'ma'],
  zlema: ['zlema', 'moving average', 'ma'],
  t3: ['t3', 'moving average', 'ma'],
  trima: ['trima', 'moving average', 'ma'],
  mcginley: ['mcginley', 'moving average', 'ma'],
  rally: ['rally', 'rally smc', 'rally mode', 'ote', 'stoch'],
  stochastic: ['stoch', 'stochastic', 'rally smc'],
};

export function filterAndRankIndicators<T extends { id: IndicatorPreviewId; title: string; subtitle: string }>(
  items: T[],
  rawQuery: string
): T[] {
  const normalized = rawQuery.trim().toLowerCase().replace(/[/&]+/g, ' ');
  if (!normalized) return items;

  const tokens = normalized.split(/[\s,]+/).filter(Boolean);
  if (tokens.length === 0) return items;

  const scored: Array<{ item: T; score: number }> = [];

  for (const item of items) {
    const guide = INDICATOR_STRATEGY_GUIDES[item.id];
    const titleLower = item.title.toLowerCase();
    const subtitleLower = item.subtitle.toLowerCase();
    const ictLower = guide.ictTerm.toLowerCase();
    const headlineLower = guide.conceptHeadline.toLowerCase();
    const summaryLower = guide.conceptSummary.toLowerCase();
    const aliasSet = guide.searchAliases.map((a) => a.toLowerCase());
    const aliasWords = new Set(aliasSet.flatMap((a) => a.split(/\s+/)));

    let totalScore = 0;
    let allTokensMatch = true;

    for (const tok of tokens) {
      const candidates = SHORTHAND_EXPANSIONS[tok] || [tok];
      let bestTokenScore = 0;

      for (const cand of candidates) {
        if (aliasSet.includes(cand) || item.id === cand) {
          bestTokenScore = Math.max(bestTokenScore, 100);
        } else if (titleLower === cand || titleLower.startsWith(cand)) {
          bestTokenScore = Math.max(bestTokenScore, 90);
        } else if (aliasWords.has(cand)) {
          bestTokenScore = Math.max(bestTokenScore, 80);
        } else if (titleLower.includes(cand)) {
          bestTokenScore = Math.max(bestTokenScore, 70);
        } else if (ictLower.includes(cand) || aliasSet.some((a) => a.includes(cand))) {
          bestTokenScore = Math.max(bestTokenScore, 55);
        } else if (subtitleLower.includes(cand) || headlineLower.includes(cand)) {
          bestTokenScore = Math.max(bestTokenScore, 40);
        } else if (cand.length >= 3 && summaryLower.includes(cand)) {
          bestTokenScore = Math.max(bestTokenScore, 20);
        }
      }

      if (bestTokenScore === 0) {
        allTokensMatch = false;
        break;
      }
      totalScore += bestTokenScore;
    }

    if (allTokensMatch && totalScore > 0) {
      scored.push({ item, score: totalScore });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.item);
}
