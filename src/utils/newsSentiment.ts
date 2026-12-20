export type NewsSentiment = 'bullish' | 'bearish' | 'neutral';

interface SentimentRule {
  pattern: RegExp;
  weight: number;
}

const BULLISH_RULES: SentimentRule[] = [
  // Strong Indonesian & English phrases (weight 3)
  { pattern: /\b(all[- ]time high|record high|multi[- ]year high|breakout|skyrocket\w*|soar\w*|surg\w*)\b/gi, weight: 3 },
  { pattern: /\b(rekor tertinggi|tembus rekor|pecah rekor|tertinggi sepanjang masa|tertinggi baru)\b/gi, weight: 3 },
  { pattern: /\b(melonjak|melesat|meroket|melambung tinggi|terbang tinggi|menguat tajam|naik tajam|lonjakan)\b/gi, weight: 3 },
  { pattern: /\b(penguatan\s+[\w\s]{0,24}\bberlanjut|berlanjut menguat|reli kuat|rally kuat)\b/gi, weight: 3 },
  { pattern: /\b(potensi menguat|berpeluang naik|berpeluang menguat|prospek menguat|prospek cerah)\b/gi, weight: 2.5 },
  { pattern: /\b(arus modal masuk|aliran dana masuk|inflows?|minat beli meningkat|akumulasi institusional)\b/gi, weight: 2.5 },
  { pattern: /\bbullish\b/gi, weight: 3 },

  // Moderate Indonesian & English terms (weight 1.5–2)
  { pattern: /\b(menguat|penguatan|dikuatkan|membaik|pulih|pemulihan|bangkit|rebound)\b/gi, weight: 2 },
  { pattern: /\b(lebih tinggi|tembus|menembus|melampaui|mengungguli|rekor|surplus|ekspansi)\b/gi, weight: 1.5 },
  { pattern: /\b(naik|kenaikan|menanjak|meningkat|peningkatan|tumbuh|pertumbuhan|reli|rally|optimis|positif)\b/gi, weight: 1.5 },
  { pattern: /\b(rall(?:y|ies|ied)|rises?|rose|rising|gains?|gained|climbs?|climbed|jumps?|jumped|advances?|advanced)\b/gi, weight: 2 },
  { pattern: /\b(rebounds?|rebounded|recovers?|recovered|recovery|boost\w*|stronger|strong|higher|beats?|outperform\w*|upgrade\w*)\b/gi, weight: 1.5 },
  { pattern: /\b(growth|expands?|expansion|uptrend|upward|bull\b|ath\b)\b/gi, weight: 1.5 },
  { pattern: /\b(move\w*\s+up|ticks?\s+higher|edges?\s+higher|pushes?\s+higher|heads?\s+higher)\b/gi, weight: 2 },
];

const BEARISH_RULES: SentimentRule[] = [
  // Strong Indonesian & English phrases (weight 3)
  { pattern: /\b(all[- ]time low|record low|crash\w*|plung\w*|tumbl\w*|plummet\w*|collaps\w*|sell[- ]?off|breakdown)\b/gi, weight: 3 },
  { pattern: /\b(rekor terendah|terendah sepanjang masa|anjlok|ambruk|terjun bebas|longsor|ambles|terpuruk|tersungkur)\b/gi, weight: 3 },
  { pattern: /\b(merosot tajam|jatuh tajam|melemah tajam|turun tajam|tekanan jual|aksi jual|panic selling)\b/gi, weight: 3 },
  { pattern: /\b(daya tarik\s+[\w\s]{0,24}\bmemudar|memudar|hilang daya tarik|kehilangan momentum)\b/gi, weight: 3 },
  { pattern: /\b(gagal menguat|gagal menembus|batal menguat|potensi turun|rawan terkoreksi|berpotensi melemah)\b/gi, weight: 2.5 },
  { pattern: /\b(arus modal keluar|aliran dana keluar|outflows?|risiko penurunan|memicu pelemahan)\b/gi, weight: 2.5 },
  { pattern: /\b(kesulitan\s+(?:mendapatkan|menarik|menembus|bertahan|tumbuh|menguat)|struggl\w*)\b/gi, weight: 3 },
  { pattern: /\bbearish\b/gi, weight: 3 },

  // Moderate Indonesian & English terms (weight 1.5–2)
  { pattern: /\b(melemah|pelemahan|merosot\w*|jatuh|tertekan|terkoreksi|tergerus|terpangkas|terpukul|lesu|memburuk)\b/gi, weight: 2 },
  { pattern: /\b(turun|penurunan|koreksi|susut|menyusut|melandai|pangkas|memangkas|dipangkas|pemangkasan)\b/gi, weight: 1.5 },
  { pattern: /\b(defisit|kontraksi|rugi|kerugian|pesimis|negatif|downgrade|underperform)\b/gi, weight: 1.5 },
  { pattern: /\b(slumps?|slumped|sinks?|sank|slides?|slid|slips?|slipped|falls?|fell|drops?|dropped)\b/gi, weight: 2 },
  { pattern: /\b(declines?|declined|weak\w*|lower|losses?|loss|misses?|missed|retreats?|retreated|eases?|eased)\b/gi, weight: 1.5 },
  { pattern: /\b(downturn|downtrend|downward|pressured|headwinds?|fears?)\b/gi, weight: 1.5 },
  { pattern: /\b(ticks?\s+lower|edges?\s+lower|moves?\s+down|pulls?\s+back)\b/gi, weight: 2 },
];

const NEUTRAL_LISTING_PATTERNS: RegExp[] = [
  /\b(update harga|daftar lengkap|rincian harga|tabel harga|cek harga)\b/i,
  /\b(berbalik arah|konsolidasi|mendatar|sideways|stagnan|wait and see)\b/i,
  /\b(consolidates?|range[- ]bound|unchanged|little changed|mixed signals?|steadies|steady)\b/i,
];

function scoreText(text: string, rules: SentimentRule[]): number {
  if (!text) return 0;
  let score = 0;
  for (const rule of rules) {
    const matches = text.match(rule.pattern);
    if (matches && matches.length > 0) {
      // Cap repeats of identical phrase pattern per field at 1 match to avoid skew
      score += rule.weight;
    }
  }
  return score;
}

function normalizeForCompare(str: string): string {
  return (str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isDuplicatePreview(title?: string, preview?: string): boolean {
  const t = normalizeForCompare(title || '');
  const p = normalizeForCompare(preview || '');
  if (!p || p.length < 12) return true;
  if (!t) return false;
  if (p === t) return true;
  // Treat preview as duplicate if it essentially just mirrors the title
  if (p.length <= t.length + 12 && (p.startsWith(t) || t.startsWith(p))) {
    return true;
  }
  return false;
}

export function detectNewsSentiment(title: string, preview = ''): NewsSentiment {
  const cleanTitle = (title || '').trim();
  const cleanPreview = isDuplicatePreview(cleanTitle, preview) ? '' : (preview || '').trim();
  if (!cleanTitle && !cleanPreview) return 'neutral';

  // Routine price update lists with no dramatic crash/surge words stay neutral
  if (/\b(update harga|daftar lengkap|rincian harga|tabel harga)\b/i.test(cleanTitle)) {
    const hasExtremeMove = /\b(anjlok|ambruk|terjun bebas|melonjak|melesat|meroket|rekor tertinggi|rekor terendah|crash|plunge|surge|soar)\b/i.test(cleanTitle);
    if (!hasExtremeMove) return 'neutral';
  }

  // Headline carries 2x weight compared to unique summary body
  const titleBull = scoreText(cleanTitle, BULLISH_RULES) * 2;
  const titleBear = scoreText(cleanTitle, BEARISH_RULES) * 2;
  const bodyBull = scoreText(cleanPreview, BULLISH_RULES);
  const bodyBear = scoreText(cleanPreview, BEARISH_RULES);

  let bullScore = titleBull + bodyBull;
  let bearScore = titleBear + bodyBear;

  // Dampen mixed/consolidation headlines (e.g., "Dolar berbalik arah, prospek Yen menguat")
  for (const np of NEUTRAL_LISTING_PATTERNS) {
    if (np.test(cleanTitle)) {
      if (/\b(berbalik arah)\b/i.test(cleanTitle)) {
        return 'neutral';
      }
      // Slight dampening so modest verbs in consolidation articles remain neutral
      bullScore *= 0.65;
      bearScore *= 0.65;
    }
  }

  const diff = bullScore - bearScore;

  if (bullScore >= 2.5 && bullScore > bearScore && diff >= 2) {
    return 'bullish';
  }
  if (bearScore >= 2.5 && bearScore > bullScore && -diff >= 2) {
    return 'bearish';
  }
  return 'neutral';
}
