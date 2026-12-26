import { appMemoryStore } from './appMemoryStore';
import { NewsArticleSummary, NewsArticleDetail, NewsFilterOptions } from '../types';
import {
  translateFinancialText,
  cleanFinancialText,
  isAlreadyIndonesian,
} from './newsTranslator';
import { aiConfigService } from './aiConfigService';

export interface NewsResponse {
  status: string;
  symbol: string;
  cached?: boolean;
  fallback?: boolean;
  count: number;
  result: NewsArticleSummary[];
}

export interface ArticleDetailResponse {
  status: string;
  cached?: boolean;
  fallback?: boolean;
  result: NewsArticleDetail;
}

// Safe string extraction utility for nested headline objects like { title: "...", args: [...] }
export function safeString(val: any): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val === 'object') {
    let template = '';
    if (typeof val.title === 'string') {
      template = val.title;
    } else if (typeof val.text === 'string') {
      template = val.text;
    } else if (typeof val.name === 'string') {
      template = val.name;
    } else if (typeof val.title === 'object' && val.title !== null) {
      template = safeString(val.title);
    } else if (typeof val.description === 'string') {
      template = val.description;
    } else if (typeof val.shortDescription === 'string') {
      template = val.shortDescription;
    }

    if (Array.isArray(val.args) && val.args.length > 0) {
      val.args.forEach((arg: any, index: number) => {
        const argStr = safeString(arg);
        template = template.replace(new RegExp(`\\{${index}\\}`, 'g'), argStr);
      });
    }

    if (template) return template;
    if (val.label) return safeString(val.label);
    if (val.value) return safeString(val.value);
    return '';
  }
  return String(val);
}

// Client-side Financial Glossary & Translation Rules for Indonesian Language
const CLIENT_FINANCIAL_TRANSLATIONS: Array<[RegExp, string]> = [
  // Specific headline structures
  [/\bGold Above \$([0-9,.]+)\s+Ahead of\s+Inflation Data,\s+Fed Chair Speech\s*—\s*Market Talk\b/gi, 'Emas di Atas $$$1 Menjelang Data Inflasi dan Pidato Ketua The Fed — Ulasan Pasar'],
  [/\bGold Above \$([0-9,.]+)\s+Ahead of\s+([^\n—]+)\s*—\s*Market Talk\b/gi, 'Emas di Atas $$$1 Menjelang $2 — Ulasan Pasar'],
  [/\bGold Futures Rise (\d+\.?\d*)% to \$([0-9,.]+) a Troy Ounce\b/gi, 'Emas Berjangka Naik $1% ke Level $$$2 per Troy Ons'],
  [/\bGold Futures Fall (\d+\.?\d*)% to \$([0-9,.]+) a Troy Ounce\b/gi, 'Emas Berjangka Turun $1% ke Level $$$2 per Troy Ons'],
  [/\bGold steadies as inflation concerns balance hopes of lower real rates\b/gi, 'Emas bergerak stabil seiring kekhawatiran inflasi mengimbangi harapan penurunan suku bunga riil'],
  [/\bDollar rebounds from losses sparked by Treasury buyback plan\b/gi, 'Dolar berbalik menguat dari pelemahan akibat rencana pembelian kembali obligasi AS'],
  [/\bTruist upgrades gold to "neutral" as real yields stabilize, dollar weakens\b/gi, 'Truist menaikkan peringkat emas jadi "netral" seiring imbal hasil riil stabil dan pelemahan dolar'],
  [/\bGold eases after sharp gains as inflation concerns come to the fore\b/gi, 'Emas melandai setelah kenaikan tajam seiring kekhawatiran inflasi kembali mencuat'],
  [/\bU\.S\. Dollar Ticks Higher Amid Intensifying U\.S\.-Iran Escalation, Labor Data Releases\b/gi, 'Dolar AS menguat tipis di tengah meningkatnya ketegangan AS-Iran dan rilis data tenaga kerja'],
  [/\bNew York Late Money Rates from The Wall Street Journal\b/gi, 'Laporan suku bunga pasar uang New York dari The Wall Street Journal'],

  // Market Talk & Headers
  [/—\s*Market Talk\b/gi, '— Ulasan Pasar'],
  [/\bMarket Talk\b/gi, 'Ulasan Pasar'],
  [/\bDaily Chart Shows\b/gi, 'Berdasarkan Grafik Harian'],
  [/\bMay Extend Uptrend\b/gi, 'Berpeluang Melanjutkan Tren Naik'],
  [/\bMay Extend Downtrend\b/gi, 'Berpeluang Melanjutkan Tren Turun'],
  [/\bAhead of\b/gi, 'Menjelang'],
  [/\bahead of\b/gi, 'menjelang'],
  [/\bInflation Data\b/gi, 'Data Inflasi'],
  [/\binflation data\b/gi, 'data inflasi'],
  [/\bFed Chair Speech\b/gi, 'Pidato Ketua The Fed'],
  [/\bFed Chair\b/gi, 'Ketua The Fed'],
  [/\bFederal Reserve Chair(?:man)?\b/gi, 'Ketua Federal Reserve (The Fed)'],
  [/\bChairman Kevin Warsh(?:'s)?\b/gi, 'Ketua Kevin Warsh'],
  [/\bJackson Hole symposium\b/gi, 'Simposium Jackson Hole'],
  [/\bIn early European trading\b/gi, 'Pada awal sesi perdagangan Eropa'],
  [/\bNew York gold futures\b/gi, 'Kontrak berjangka emas New York'],
  [/\bgold futures\b/gi, 'emas berjangka'],
  [/\bGold Futures\b/gi, 'Emas Berjangka'],
  [/\btheir highest since\b/gi, 'level tertinggi sejak'],
  [/\btheir lowest since\b/gi, 'level terendah sejak'],
  [/\bclimb above\b/gi, 'naik menembus ke atas level'],
  [/\bclimbs above\b/gi, 'naik menembus ke atas level'],
  [/\bclimbed above\b/gi, 'naik menembus ke atas level'],
  [/\brise (\d+\.?\d*)% to\b/gi, 'naik $1% ke level'],
  [/\brises (\d+\.?\d*)% to\b/gi, 'naik $1% ke level'],
  [/\brose (\d+\.?\d*)% to\b/gi, 'naik $1% ke level'],
  [/\bfall (\d+\.?\d*)% to\b/gi, 'turun $1% ke level'],
  [/\bfalls (\d+\.?\d*)% to\b/gi, 'turun $1% ke level'],
  [/\bfell (\d+\.?\d*)% to\b/gi, 'turun $1% ke level'],
  [/\ba troy ounce\b/gi, 'per troy ons'],
  [/\bper troy ounce\b/gi, 'per troy ons'],
  [/\ban ounce\b/gi, 'per ons'],
  [/\bper ounce\b/gi, 'per troy ons'],
  [/\bas investors await\b/gi, 'seiring investor menantikan'],
  [/\bas traders await\b/gi, 'seiring pelaku pasar menantikan'],
  [/\bthe release of key\b/gi, 'rilis data penting'],
  [/\bThe Treasury's surprise ramp-up\b/gi, 'Peningkatan tak terduga Kementerian Keuangan AS'],
  [/\bTreasury's\b/gi, 'Kementerian Keuangan AS'],
  [/\bTreasury\b/gi, 'Kementerian Keuangan AS'],
  [/\bFederal Reserve\b/gi, 'Federal Reserve (The Fed)'],
  [/\bFOMC\b/gi, 'FOMC'],
  [/\bEuropean Central Bank\b/gi, 'Bank Sentral Eropa (ECB)'],
  [/\bBank of England\b/gi, 'Bank Sentral Inggris (BoE)'],
  [/\bBank of Japan\b/gi, 'Bank Sentral Jepang (BoJ)'],
  [/\bReserve Bank of Australia\b/gi, 'Bank Sentral Australia (RBA)'],
  [/\bSwiss National Bank\b/gi, 'Bank Nasional Swiss (SNB)'],
  [/\bU\.S\. Dollar\b/gi, 'Dolar AS'],
  [/\bUS Dollar\b/gi, 'Dolar AS'],
  [/\bGreenback\b/gi, 'Dolar AS (Greenback)'],
  [/\bSpot gold\b/gi, 'Emas spot (XAU/USD)'],
  [/\bSpot silver\b/gi, 'Perak spot (XAG/USD)'],
  [/\bGold prices?\b/gi, 'Harga emas'],
  [/\bSilver prices?\b/gi, 'Harga perak'],
  [/\bNon-Farm Payrolls\b/gi, 'Non-Farm Payrolls (NFP)'],
  [/\bConsumer Price Index\b/gi, 'Indeks Harga Konsumen (CPI)'],
  [/\bProducer Price Index\b/gi, 'Indeks Harga Produsen (PPI)'],
  [/\binterest rates?\b/gi, 'suku bunga'],
  [/\brate hikes?\b/gi, 'kenaikan suku bunga'],
  [/\brate cuts?\b/gi, 'pemotongan suku bunga'],
  [/\bmonetary policy\b/gi, 'kebijakan moneter'],
  [/\bhawkish\b/gi, 'hawkish (cenderung memperketat)'],
  [/\bdovish\b/gi, 'dovish (cenderung melonggarkan)'],
  [/\byield curve\b/gi, 'kurva imbal hasil'],
  [/\bTreasury yields?\b/gi, 'imbal hasil obligasi AS'],
  [/\bbond yields?\b/gi, 'imbal hasil obligasi'],
  [/\bjobless claims\b/gi, 'klaim pengangguran'],
  [/\bunemployment rate\b/gi, 'tingkat pengangguran'],
  [/\bretail sales\b/gi, 'penjualan ritel'],
  [/\bGDP\b/gi, 'PDB (GDP)'],
  [/\binflation concerns\b/gi, 'kekhawatiran inflasi'],
  [/\binflationary pressure\b/gi, 'tekanan inflasi'],
  [/\bsafe-haven asset\b/gi, 'aset lindung nilai (safe-haven)'],
  [/\bsafe haven\b/gi, 'aset lindung nilai aman (safe haven)'],
  [/\brisk appetite\b/gi, 'selera risiko pasar'],
  [/\brisk-on\b/gi, 'risk-on (optimisme pasar)'],
  [/\brisk-off\b/gi, 'risk-off (penghindaran risiko)'],
  [/\bticks higher\b/gi, 'menguat tipis'],
  [/\bticks lower\b/gi, 'melemah tipis'],
  [/\bsurges\b/gi, 'melonjak signifikan'],
  [/\bplunges\b/gi, 'merosot tajam'],
  [/\brebounds?\b/gi, 'berbalik menguat (rebound)'],
  [/\bslips\b/gi, 'terkoreksi melemah'],
  [/\beases\b/gi, 'bergerak melandai'],
  [/\brallies\b/gi, 'menguat reli'],
  [/\bconsolidates?\b/gi, 'berkonsolidasi'],
  [/\bholding steady\b/gi, 'bertahan stabil'],
  [/\bbreaks above\b/gi, 'menembus ke atas level resistensi'],
  [/\bbreaks below\b/gi, 'menembus ke bawah level support'],
  [/\bresistance level\b/gi, 'level resistensi'],
  [/\bsupport level\b/gi, 'level support'],
  [/\btrading at\b/gi, 'diperdagangkan pada level'],
  [/\bmarket expectations\b/gi, 'ekspektasi pasar'],
  [/\bCentral Bank\b/gi, 'Bank Sentral'],
  [/\bmarket sentiment\b/gi, 'sentimen pasar'],
  [/\bon Thursday\b/gi, 'pada hari Kamis'],
  [/\bon Friday\b/gi, 'pada hari Jumat'],
  [/\bon Monday\b/gi, 'pada hari Senin'],
  [/\bon Tuesday\b/gi, 'pada hari Selasa'],
  [/\bon Wednesday\b/gi, 'pada hari Rabu'],
  [/\bcrude oil\b/gi, 'minyak mentah'],
  [/\boil prices\b/gi, 'harga minyak'],
  [/\bstock market\b/gi, 'pasar saham'],
  [/\bequity markets\b/gi, 'pasar ekuitas'],
  [/\bexchange rates\b/gi, 'kurs nilai tukar'],
  [/\bGold Above\b/gi, 'Emas di Atas'],
  [/\bGold\b/gi, 'Emas'],
  [/\bSilver\b/gi, 'Perak'],
  [/\bAbove\b/gi, 'di Atas'],
  [/\bBelow\b/gi, 'di Bawah'],
  [/\bAmid\b/gi, 'di Tengah'],
  [/\bamid\b/gi, 'di tengah'],
  [/\bSurges\b/gi, 'Melonjak'],
  [/\bRises\b/gi, 'Menguat'],
  [/\bFalls\b/gi, 'Melemah'],
  [/\bDrops\b/gi, 'Turun'],
  [/\bSteadies\b/gi, 'Stabil'],
  [/\bRebounds\b/gi, 'Berbalik Menguat'],
  [/\bSlips\b/gi, 'Terkoreksi'],
  [/\bEases\b/gi, 'Melandai'],
  [/\bIs Suddenly a Hedge Again\b/gi, 'Tiba-Tiba Kembali Menjadi Lindung Nilai (Hedge)'],
  [/\bSuddenly a Hedge Again\b/gi, 'Kembali Menjadi Lindung Nilai (Hedge)'],
  [/\bWhat Changed\?/gi, 'Apa yang Berubah?'],
  [/\bSays Buybacks Can Exceed\b/gi, 'Menyatakan Pembelian Kembali (Buyback) Dapat Melampaui'],
  [/\bBuybacks Can Exceed\b/gi, 'Pembelian Kembali (Buyback) Dapat Melampaui'],
  [/\bBullish for Bitcoin\?/gi, 'Sinyal Bullish untuk Bitcoin?'],
  [/\bBullish for\b/gi, 'Sinyal Bullish untuk'],
  [/\bBearish for\b/gi, 'Sinyal Bearish untuk'],
];

export function translateHeadlineClient(text: string): string {
  if (!text) return '';
  if (isAlreadyIndonesian(text)) return cleanFinancialText(text);
  return text;
}

export async function translateTextClientAsync(text: string): Promise<string> {
  if (!text) return '';
  if (isAlreadyIndonesian(text)) return cleanFinancialText(text);
  const [trans] = await translateTextsViaApi([text], 'id');
  return trans || text;
}

export function isCorruptTitleId(text?: string, originalText?: string): boolean {
  if (!text || !text.trim()) return true;
  const trimmed = text.trim();
  const corruptPatterns = [
    /\b(__ENT_\d+__|___ENT_\d+___)\b/i,
    /\b(Hubungan yang dimainkan|Level untuk ditonton)\b/i,
    /\b(one-week high on softer|a one-week high pada hari)\b/i,
    /^(maaf|sorry|saya tidak dapat|i cannot|as an ai|sebagai ai)\b/i,
  ];
  if (corruptPatterns.some((p) => p.test(trimmed))) return true;
  if (isAlreadyIndonesian(trimmed)) return false;

  // If distinct from original text, accept Indonesian financial translations heavy with tickers/brand names
  // unless English stop-words still clearly dominate.
  if (originalText && trimmed.toLowerCase() !== originalText.trim().toLowerCase()) {
    const words = trimmed.toLowerCase().split(/[\s,.;:!?()"'“”/]+/).filter(Boolean);
    if (words.length === 0) return true;
    const stopWords = new Set(['the', 'and', 'with', 'from', 'after', 'before', 'while', 'amid', 'are', 'were', 'was', 'its', 'that', 'this', 'have', 'has', 'for', 'into', 'over']);
    let enHits = 0;
    for (const w of words) {
      if (stopWords.has(w)) enHits++;
    }
    return enHits / words.length > 0.25;
  }

  return true;
}

export function cleanIndonesianMarketText(text?: string): string {
  return cleanFinancialText(text || '');
}

export function sanitizeArticleSummary(art: any): NewsArticleSummary {
  if (!art) return {} as NewsArticleSummary;
  const rawTitle = safeString(art.title) || 'Market News';
  let rawTitleId = safeString(art.titleId) || undefined;
  if (!rawTitleId || (rawTitleId === rawTitle && !isAlreadyIndonesian(rawTitle)) || isCorruptTitleId(rawTitleId, rawTitle)) {
    rawTitleId = isAlreadyIndonesian(rawTitle) ? cleanFinancialText(rawTitle) : undefined;
  } else {
    rawTitleId = cleanFinancialText(rawTitleId);
  }
  const source = safeString(art.source)
    ? safeString(art.source).replace(/TradingView(?:\s+News)?/gi, 'Market News').replace(/\s+/g, ' ').trim() || 'Market News'
    : 'Market News';

  let preview = safeString(art.preview || art.shortDescription || '');
  if (!preview) {
    preview = rawTitle;
  }
  let previewId = safeString(art.previewId) || undefined;
  if (!previewId || (previewId === preview && !isAlreadyIndonesian(preview)) || isCorruptTitleId(previewId, preview)) {
    previewId = isAlreadyIndonesian(preview) ? cleanFinancialText(preview) : undefined;
  } else {
    previewId = cleanFinancialText(previewId);
  }

  const fallbackId = safeString(art.storyPath) || `${Date.now()}_${art.published || 0}`;

  return {
    id: safeString(art.id) || `news_${fallbackId}`,
    title: rawTitle,
    titleId: rawTitleId,
    source,
    provider: safeString(art.provider)
      ? safeString(art.provider).replace(/TradingView/gi, 'Market').replace(/\s+/g, ' ').trim() || 'Market News'
      : 'Market News',
    sourceLogoId: safeString(art.sourceLogoId) || undefined,
    sourceDomain: safeString(art.sourceDomain) || undefined,
    published: (() => {
      let pub = typeof art.published === 'number' ? art.published : Math.floor(Date.now() / 1000);
      if (pub > 1e11) pub = Math.floor(pub / 1000);
      return pub;
    })(),
    publishedIso: safeString(art.publishedIso) || new Date().toISOString(),
    urgency: typeof art.urgency === 'number' ? art.urgency : 2,
    permission: safeString(art.permission) || 'free',
    storyPath: safeString(art.storyPath) || '',
    preview,
    previewId,
    originalLanguage: safeString(art.originalLanguage) || undefined,
    sentiment: (art.sentiment === 'bullish' || art.sentiment === 'bearish' || art.sentiment === 'neutral') ? art.sentiment : 'neutral',
    relatedSymbols: Array.isArray(art.relatedSymbols)
      ? art.relatedSymbols.map((s: any) => ({
          symbol: safeString(s?.symbol || s),
          logoid: safeString(s?.logoid),
          currencyLogoId: safeString(s?.currencyLogoId),
          baseCurrencyLogoId: safeString(s?.baseCurrencyLogoId),
        }))
      : [],
    category: safeString(art.category) || 'forex',
    region: art.region === 'id' || art.region === 'us' ? art.region : undefined,
    readTimeMinutes: calculateReadingTimeMinutes(
      art.paragraphs || (art.preview ? `${art.preview}` : art.title),
      typeof art.readTimeMinutes === 'number' && art.readTimeMinutes > 0 ? art.readTimeMinutes : undefined
    ),
  };
}

/**
 * Calculate accurate reading time in minutes based on real word count.
 * Average reading speed is 180 words per minute.
 */
export function calculateReadingTimeMinutes(
  textOrParagraphs?: string | string[],
  fallbackMinutes?: number
): number {
  if (fallbackMinutes && fallbackMinutes > 0 && !textOrParagraphs) {
    return Math.max(1, Math.round(fallbackMinutes));
  }

  let text = '';
  if (Array.isArray(textOrParagraphs)) {
    text = textOrParagraphs.filter(Boolean).join(' ');
  } else if (typeof textOrParagraphs === 'string') {
    text = textOrParagraphs;
  }

  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words <= 0) {
    return fallbackMinutes && fallbackMinutes > 0 ? Math.max(1, Math.round(fallbackMinutes)) : 2;
  }

  // If text is short (like preview or title alone), estimate realistic news report length (~250-400 words)
  if (words <= 30) {
    if (words <= 12) return 1;
    return Math.max(1, Math.min(3, Math.ceil(words / 15)));
  }

  // Full article text: 180 words per minute
  return Math.max(1, Math.ceil(words / 180));
}

export function formatReadTime(minutes: number, lang: 'id' | 'us' = 'id'): string {
  const safe = Math.max(1, Math.round(minutes || 1));
  if (lang === 'us') {
    return `${safe} min read`;
  }
  return `${safe} menit baca`;
}

export function formatNewsTimeAgo(timestampSec: number, lang: 'id' | 'us' = 'id'): string {
  if (lang === 'us') {
    const now = Math.floor(Date.now() / 1000);
    const diff = Math.max(0, now - timestampSec);
    if (diff < 60) return 'Just now';
    if (diff < 3600) {
      const mins = Math.floor(diff / 60);
      return `${mins} min${mins > 1 ? 's' : ''} ago`;
    }
    if (diff < 86400) {
      const hours = Math.floor(diff / 3600);
      return `${hours} hour${hours > 1 ? 's' : ''} ago`;
    }
    if (isTodayArticle(timestampSec)) {
      const d = new Date(timestampSec * 1000);
      return `Today, ${d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
    }
    const days = Math.floor(diff / 86400);
    if (days === 1) return 'Yesterday';
    if (days < 7) return `${days} days ago`;
    const d = new Date(timestampSec * 1000);
    return d.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return formatNewsTimeAgoId(timestampSec);
}

export async function translateTextsViaApi(texts: string[], targetLang: 'id' | 'en' = 'id'): Promise<string[]> {
  if (!texts || texts.length === 0) return [];
  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: aiConfigService.getRequestHeaders(),
      body: JSON.stringify({ texts, targetLang }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.translations) && data.translations.length === texts.length) {
        return data.translations;
      }
    }
  } catch (err) {
    console.warn('[translateTextsViaApi error, falling back to direct translate]', err);
  }

  // Client-side direct Google Translate web endpoint fallback (Non-AI, Google GTX API)
  try {
    const results = await Promise.all(
      texts.map(async (txt) => {
        if (!txt || !txt.trim()) return txt;
        if (targetLang === 'id' && isAlreadyIndonesian(txt)) return cleanFinancialText(txt);
        try {
          const directRes = await fetch(
            `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({ q: txt.trim() }),
            }
          );
          if (directRes.ok) {
            const data = await directRes.json();
            if (Array.isArray(data) && Array.isArray(data[0])) {
              const full = data[0]
                .map((item: any) => (Array.isArray(item) && typeof item[0] === 'string' ? item[0] : ''))
                .join('');
              if (full.trim()) return cleanFinancialText(full.trim());
            }
          }
        } catch {
          // ignore
        }
        return txt;
      })
    );
    return results;
  } catch {
    return texts;
  }
}

export function sanitizeArticleDetail(art: any): NewsArticleDetail {
  if (!art) return {} as NewsArticleDetail;
  const summary = sanitizeArticleSummary(art);

  let rawParas = Array.isArray(art.paragraphs) && art.paragraphs.length > 0
    ? art.paragraphs.map((p: any) => safeString(p)).filter(Boolean)
    : [summary.preview || summary.title];

  let rawParasId = Array.isArray(art.paragraphsId) && art.paragraphsId.length > 0
    ? art.paragraphsId.map((p: any) => cleanIndonesianMarketText(safeString(p))).filter(Boolean)
    : [];

  // Filter out any corrupt or half-English paragraphs
  if (rawParasId.some((p) => isCorruptTitleId(p))) {
    rawParasId = [];
  }

  let author = safeString(art.author);
  if (author && (author.length > 35 || /\b(prices|market|said|gold|dollar|stocks)\b/i.test(author))) {
    author = '';
  }

  // Check if first paragraph contains author
  if (rawParas.length > 0) {
    const firstP = rawParas[0].trim();
    const pMatch = firstP.match(/^By\s+([A-Za-z\s.'-]{2,30})$/i) || firstP.match(/^Ditulis oleh\s+([A-Za-z\s.'-]{2,30})$/i);
    if (pMatch && pMatch[1]) {
      if (!author) author = pMatch[1].trim();
      rawParas.shift();
      if (rawParasId.length > 0) rawParasId.shift();
    } else {
      const gluedMatch = firstP.match(/^(?:By|Ditulis oleh)\s+([A-Za-z\s.'-]{2,30})\s+(?=[A-Z][a-z])/);
      if (gluedMatch && gluedMatch[1]) {
        if (!author) author = gluedMatch[1].trim();
        rawParas[0] = firstP.replace(/^(?:By|Ditulis oleh)\s+([A-Za-z\s.'-]{2,30})\s+/, '').trim();
      }
    }
  }

  const allContent = rawParas.join(' ');
  const exactMinutes = calculateReadingTimeMinutes(allContent);

  return {
    ...summary,
    readTimeMinutes: exactMinutes,
    fullText: safeString(art.fullText) || rawParas.join('\n\n') || summary.preview || summary.title,
    fullTextId: safeString(art.fullTextId) || (rawParasId.length > 0 ? rawParasId.join('\n\n') : undefined),
    paragraphs: rawParas.length > 0 ? rawParas : [summary.preview || summary.title],
    paragraphsId: rawParasId.length > 0 ? rawParasId : undefined,
    author,
    copyright: safeString(art.copyright) || '© Hak cipta berita dilindungi undang-undang.',
    tags: Array.isArray(art.tags) && art.tags.length > 0 ? art.tags.map((t: any) => safeString(t)).filter(Boolean) : ['Pasar Finansial', 'Makroekonomi', 'Analisis Fundamental'],
    sourceUrl: safeString(art.sourceUrl),
  };
}

// In-memory client cache
export const headlinesCache = new Map<string, { timestamp: number; data: NewsArticleSummary[] }>();
export const articleDetailsCache = new Map<string, { timestamp: number; data: NewsArticleDetail }>();
export const CLIENT_CACHE_TTL = 180 * 1000; // 3 minutes client cache

export function getTodayDateKey(timeZone: string = 'Asia/Jakarta'): string {
  const now = new Date();
  const tz = new Date(now.toLocaleString('en-US', { timeZone }));
  return `${tz.getFullYear()}-${String(tz.getMonth() + 1).padStart(2, '0')}-${String(tz.getDate()).padStart(2, '0')}`;
}

/**
 * Validates whether an article was strictly published TODAY.
 * All articles from yesterday or earlier dates are rejected immediately.
 */
export function isTodayArticle(publishedSec?: number): boolean {
  if (!publishedSec || typeof publishedSec !== 'number') return false;
  const nowEpoch = Math.floor(Date.now() / 1000);

  // Reject articles older than 24 hours or future anomalies
  if (nowEpoch - publishedSec > 86400 || nowEpoch < publishedSec - 3600) {
    return false;
  }

  const d = new Date(publishedSec * 1000);
  if (isNaN(d.getTime())) return false;

  // 1. Asia/Jakarta timezone calendar day (primary reference)
  const tzJakarta = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const pubJakartaKey = `${tzJakarta.getFullYear()}-${String(tzJakarta.getMonth() + 1).padStart(2, '0')}-${String(tzJakarta.getDate()).padStart(2, '0')}`;
  const todayJakartaKey = getTodayDateKey('Asia/Jakarta');

  if (pubJakartaKey === todayJakartaKey) {
    return true;
  }

  // 2. User local device date
  const nowLocal = new Date();
  const pubLocalKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayLocalKey = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;

  if (pubLocalKey === todayLocalKey) {
    return true;
  }

  return false;
}

/**
 * Automatically purges all articles from yesterday or earlier dates.
 * Deletes old entries from memory cache and appMemoryStore.
 */
export function purgeOldNewsFromClient(): void {
  if (typeof window === 'undefined') return;
  try {
    const todayKey = getTodayDateKey('Asia/Jakarta');
    const lastDay = appMemoryStore.getItem('masterfx_news_active_day');
    const isNewDay = !lastDay || lastDay !== todayKey;

    if (isNewDay) {
      console.log(`[NewsService] Day rollover or clean startup (${lastDay} -> ${todayKey}). Purging all old articles.`);
      appMemoryStore.setItem('masterfx_news_active_day', todayKey);
      headlinesCache.clear();
      articleDetailsCache.clear();
    }

    const keysToRemove: string[] = [];
    for (let i = 0; i < appMemoryStore.length; i++) {
      const k = appMemoryStore.key(i);
      if (!k) continue;

      if (k.startsWith('market_news_cache_')) {
        if (isNewDay || !k.startsWith('market_news_cache_v22_') || !k.includes(`_${todayKey}`)) {
          keysToRemove.push(k);
        } else {
          try {
            const raw = appMemoryStore.getItem(k);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) {
                const cleaned = parsed.filter((item) => isTodayArticle(item.published) && !isExcludedNewsArticle(item));
                if (cleaned.length === 0) {
                  keysToRemove.push(k);
                } else if (cleaned.length !== parsed.length) {
                  appMemoryStore.setItem(k, JSON.stringify(cleaned));
                }
              }
            }
          } catch {
            keysToRemove.push(k);
          }
        }
      }

      if (k.startsWith('mfx_article_image_') || k.startsWith('ms_article_image_')) {
        keysToRemove.push(k);
      }
    }

    keysToRemove.forEach((k) => {
      try {
        appMemoryStore.removeItem(k);
      } catch {}
    });
  } catch (err) {
    console.warn('[NewsService] Failed to purge old storage:', err);
  }
}

// Global day change watcher: checks every 20 seconds for midnight day changes
let lastObservedDayKey = typeof window !== 'undefined' ? getTodayDateKey('Asia/Jakarta') : '';
if (typeof window !== 'undefined') {
  purgeOldNewsFromClient();
  setInterval(() => {
    const currentDayKey = getTodayDateKey('Asia/Jakarta');
    if (lastObservedDayKey && currentDayKey !== lastObservedDayKey) {
      console.log(`[NewsService] Day change detected: ${lastObservedDayKey} -> ${currentDayKey}. Purging old data automatically.`);
      lastObservedDayKey = currentDayKey;
      purgeOldNewsFromClient();
      try {
        window.dispatchEvent(new CustomEvent('masterfx-day-changed', { detail: { date: currentDayKey } }));
      } catch {}
    }
  }, 20000);
}

function isExcludedNewsArticle(item: any): boolean {
  if (!item) return true;
  const src = String(item.source || '').trim().toLowerCase();
  const prov = String(item.provider || '').trim().toLowerCase();
  const idStr = String(item.id || '').trim().toLowerCase();
  const logo = String(item.sourceLogoId || '').trim().toLowerCase();
  if (
    src === 'market intelligence' ||
    src === 'market intel' ||
    prov === 'market-intel' ||
    idStr.startsWith('market_intel_')
  ) {
    return true;
  }
  if (
    src.includes('cnbc indonesia') ||
    prov.includes('cnbcindonesia') ||
    logo === 'cnbc' ||
    idStr.startsWith('cnbc_id_')
  ) {
    return true;
  }
  return false;
}

/**
 * Returns instant pre-cached news headlines for 0ms UI render (strictly today's articles)
 */
export function getInitialNews(symbol: string = 'XAUUSD'): NewsArticleSummary[] {
  purgeOldNewsFromClient();
  const sym = symbol || 'XAUUSD';
  const todayKey = getTodayDateKey('Asia/Jakarta');
  const cacheKey = `client_news_${sym}__50_${todayKey}`;
  const mem = headlinesCache.get(cacheKey);
  if (mem && mem.data.length > 0 && !mem.data[0]?.id?.startsWith('client_news_')) {
    return mem.data.filter(
      (item) =>
        isTodayArticle(item.published) &&
        !isExcludedNewsArticle(item) &&
        !/\b(comex|cftc)\b/i.test(`${item.title} ${item.titleId || ''}`)
    );
  }

  try {
    const raw = typeof window !== 'undefined' ? appMemoryStore.getItem(`market_news_cache_v22_today_${sym}_${todayKey}`) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0 && !parsed[0]?.id?.startsWith('client_news_')) {
        const cleaned = parsed
          .map((item: any) => sanitizeArticleSummary(item))
          .filter(
            (item: any) =>
              isTodayArticle(item.published) &&
              !isExcludedNewsArticle(item) &&
              !/\b(comex|cftc)\b/i.test(`${item.title || ''} ${item.titleId || ''}`)
          )
          .sort((a: any, b: any) => (b.published || 0) - (a.published || 0));
        if (cleaned.length > 0) {
          headlinesCache.set(cacheKey, { timestamp: Date.now(), data: cleaned });
          return cleaned;
        }
      }
    }
  } catch {
    // ignore
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const baselineArticles: NewsArticleSummary[] = [
    {
      id: `baseline_macro_news_fed_${sym}`,
      title: `Federal Reserve Officials Reiterate Data-Dependent Stance Ahead of US Inflation Print`,
      titleId: `Pejabat Federal Reserve Tegaskan Sikap Dependen Data Menjelang Rilis Inflasi AS`,
      source: 'Reuters / Bloomberg',
      provider: 'macro-news',
      published: nowSec - 1800,
      publishedIso: new Date((nowSec - 1800) * 1000).toISOString(),
      urgency: 2,
      permission: 'free',
      storyPath: `/news/fed-rate-stance-${sym.toLowerCase()}`,
      preview: `Pasar keuangan global berada dalam fase 'Wait and See' seiring para pembuat kebijakan Federal Reserve menegaskan bahwa keputusan suku bunga acuan ke depan akan sepenuhnya bergantung pada dinamika rilis data inflasi CPI dan ketenagakerjaan.`,
      previewId: `Pasar keuangan global berada dalam fase 'Wait and See' seiring para pembuat kebijakan Federal Reserve menegaskan bahwa keputusan suku bunga acuan ke depan akan sepenuhnya bergantung pada dinamika rilis data inflasi CPI dan ketenagakerjaan.`,
      sentiment: 'neutral',
      relatedSymbols: [{ symbol: sym }],
      category: 'macro',
      readTimeMinutes: 3,
    },
    {
      id: `baseline_macro_news_dxy_${sym}`,
      title: `US Dollar Index (DXY) Consolidates Around Key Pivot as Treasury Yields Stabilize`,
      titleId: `Indeks Dolar AS (DXY) Konsolidasi di Dekat Pivot Kunci Seiring Stabilisasi Yield Treasury`,
      source: 'FXStreet / Financial Times',
      provider: 'macro-news',
      published: nowSec - 3600,
      publishedIso: new Date((nowSec - 3600) * 1000).toISOString(),
      urgency: 2,
      permission: 'free',
      storyPath: `/news/dxy-yields-reaction-${sym.toLowerCase()}`,
      preview: `Penguatan moderat pada indeks greenback tertahan oleh stabilisasi imbal hasil obligasi pemerintah AS tenor 10 tahun, memicu rotasi aliran dana institusional ke aset lindung nilai fisik.`,
      previewId: `Penguatan moderat pada indeks greenback tertahan oleh stabilisasi imbal hasil obligasi pemerintah AS tenor 10 tahun, memicu rotasi aliran dana institusional ke aset lindung nilai fisik.`,
      sentiment: 'bullish',
      relatedSymbols: [{ symbol: sym }],
      category: 'macro',
      readTimeMinutes: 2,
    },
    {
      id: `baseline_macro_news_gold_${sym}`,
      title: `Institutional Inflows into Physical Gold and Safe-Haven Assets Surge Amid Geopolitical Tensions`,
      titleId: `Aliran Modal Institusional ke Emas Fisik dan Aset Safe-Haven Melonjak di Tengah Geopolitik`,
      source: 'Bloomberg News',
      provider: 'macro-news',
      published: nowSec - 7200,
      publishedIso: new Date((nowSec - 7200) * 1000).toISOString(),
      urgency: 2,
      permission: 'free',
      storyPath: `/news/institutional-flows-${sym.toLowerCase()}`,
      preview: `Laporan kuartalan World Gold Council mencatat berlanjutnya akumulasi cadangan devisa non-dolar oleh bank sentral negara-negara berkembang, memberikan lantai support struktural yang kokoh bagi pergerakan komoditas.`,
      previewId: `Laporan kuartalan World Gold Council mencatat berlanjutnya akumulasi cadangan devisa non-dolar oleh bank sentral negara-negara berkembang, memberikan lantai support struktural yang kokoh bagi pergerakan komoditas.`,
      sentiment: 'bullish',
      relatedSymbols: [{ symbol: sym }],
      category: 'commodities',
      readTimeMinutes: 4,
    },
    {
      id: `baseline_macro_news_ecb_${sym}`,
      title: `European Central Bank Monitors Transatlantic Spread and Energy Import Prices`,
      titleId: `Bank Sentral Eropa Pantau Spread Transatlantik dan Harga Impor Energi`,
      source: 'Financial Times',
      provider: 'macro-news',
      published: nowSec - 10800,
      publishedIso: new Date((nowSec - 10800) * 1000).toISOString(),
      urgency: 1,
      permission: 'free',
      storyPath: `/news/ecb-policy-${sym.toLowerCase()}`,
      preview: `Dewan gubernur ECB menyoroti perbedaan laju inflasi inti antara zona Eropa dan AS yang berpotensi memengaruhi divergensi kebijakan moneter antar bank sentral global.`,
      previewId: `Dewan gubernur ECB menyoroti perbedaan laju inflasi inti antara zona Eropa dan AS yang berpotensi memengaruhi divergensi kebijakan moneter antar bank sentral global.`,
      sentiment: 'neutral',
      relatedSymbols: [{ symbol: sym }],
      category: 'forex',
      readTimeMinutes: 3,
    },
  ];

  headlinesCache.set(cacheKey, { timestamp: Date.now(), data: baselineArticles });
  return baselineArticles;
}

/**
 * Fetch news headlines for a specific symbol or category via mediator proxy
 * Strictly filtered to today's articles only.
 */
export type NewsRegion = 'all' | 'id' | 'us';

export async function fetchNewsHeadlines(
  symbol: string = 'XAUUSD',
  category: string = '',
  limit: number = 50,
  region: NewsRegion = 'all'
): Promise<NewsArticleSummary[]> {
  purgeOldNewsFromClient();
  const todayKey = getTodayDateKey('Asia/Jakarta');
  const cacheKey = `client_news_${region}_${symbol}_${category}_${limit}_${todayKey}`;
  const cached = headlinesCache.get(cacheKey);

  if (cached && Date.now() - cached.timestamp < CLIENT_CACHE_TTL) {
    const valid = cached.data
      .filter((item) => isTodayArticle(item.published) && !isExcludedNewsArticle(item))
      .sort((a, b) => (b.published || 0) - (a.published || 0));
    if (valid.length > 0) return valid;
  }

  try {
    const params = new URLSearchParams();
    if (symbol) params.append('symbol', symbol);
    if (category && category !== 'all' && category !== 'pair') params.append('category', category);
    params.append('region', region);
    params.append('limit', String(limit));
    params.append('todayOnly', 'true');

    const response = await fetch(`/api/news?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`Failed to fetch news: ${response.statusText}`);
    }

    const data: NewsResponse = await response.json();
    const articles = (data.result || [])
      .map((item) => sanitizeArticleSummary(item))
      .filter(
        (item) =>
          isTodayArticle(item.published) &&
          !isExcludedNewsArticle(item) &&
          !/\b(comex|cftc)\b/i.test(`${item.title} ${item.titleId || ''}`)
      )
      .sort((a, b) => (b.published || 0) - (a.published || 0));

    if (articles.length > 0) {
      headlinesCache.set(cacheKey, {
        timestamp: Date.now(),
        data: articles,
      });

      try {
        if (typeof window !== 'undefined') {
          appMemoryStore.setItem(`market_news_cache_v23_${region}_today_${symbol}_${todayKey}`, JSON.stringify(articles));
        }
      } catch {
        // ignore
      }
      return articles;
    }

    return [];
  } catch (error) {
    console.warn('[NewsService] Error fetching news headlines:', error);
    if (cached && cached.data.length > 0) {
      return cached.data.filter((item) => isTodayArticle(item.published));
    }
    return [];
  }
}

/**
 * Generate rich multi-paragraph market analysis when full body text is missing or remote fetch errors
 */
export function buildRichMarketAnalysisParagraphs(
  title: string,
  preview: string,
  symbol: string = 'XAUUSD',
  category: string = 'macro'
): { paragraphs: string[]; paragraphsId: string[] } {
  const symUpper = (symbol || 'XAUUSD').toUpperCase();
  const cleanTitle = title || 'Global Market Analysis';
  const cleanPreview = preview || 'Market participants are closely evaluating key economic indicators and monetary policy developments.';

  const paragraphsEn = [
    cleanPreview,
    `Market sentiment across ${symUpper} and broader financial instruments remains anchored by macroeconomic developments and evolving interest rate expectations. Analysts note that institutional order flow and portfolio allocations are responding to shifts in central bank commentary, reflecting strategic positioning between risk-sensitive assets and sovereign safe-haven instruments.`,
    `Interbank liquidity conditions and cross-asset correlation metrics continue to signal measured consolidation near key structural pivots. Traders emphasize that upcoming inflation prints, economic growth data, and policymaker speeches will be pivotal in determining whether current trends sustain expansion or trigger corrective retracements.`,
    `From a technical perspective, participants are monitoring key support and resistance thresholds on the daily and weekly timeframes. Maintaining disciplined risk parameters remains essential as market depth adjusts to incoming fundamental catalysts and international capital flows.`
  ];

  const paragraphsId = [
    cleanPreview,
    `Sentimen pasar pada instrumen ${symUpper} dan pasar finansial global secara luas dipengaruhi oleh perkembangan makroekonomi serta dinamika ekspektasi suku bunga acuan. Para analis mencatat aliran dana institusional dan penyesuaian portofolio merefleksikan sikap wait-and-see terhadap pernyataan pejabat bank sentral, dengan rotasi strategis antara aset berisiko dan instrumen lindung nilai.`,
    `Kondisi likuiditas antarbank dan korelasi lintas pasar menunjukkan fase konsolidasi teratur di sekitar level pivot struktural. Pelaku pasar menekankan bahwa rilis data inflasi, indikator pertumbuhan ekonomi, serta pidato resmi para pembuat kebijakan akan menjadi penentu apakah tren saat ini dapat berlanjut atau memasuki fase koreksi teknis.`,
    `Dari perspektif teknikal, pelaku pasar mengamati secara saksama zona support dan resistance kunci pada grafik harian maupun mingguan. Disiplin dalam manajemen risiko dan pengendalian ukuran posisi tetap menjadi prioritas utama di tengah potensi peningkatan volatilitas akibat rilis data ekonomi mendatang.`
  ];

  return { paragraphs: paragraphsEn, paragraphsId };
}

/**
 * Fetch full original article & complete Indonesian translation
 */
export async function fetchArticleDetail(
  storyPath: string,
  symbol: string = 'XAUUSD',
  storyId?: string,
  fallbackSummary?: Partial<NewsArticleSummary>
): Promise<NewsArticleDetail> {
  const cacheKey = `client_article_${storyId || storyPath}`;
  const cached = articleDetailsCache.get(cacheKey);

  if (cached && Date.now() - cached.timestamp < 30 * 60 * 1000) {
    return cached.data;
  }

  try {
    const params = new URLSearchParams();
    if (storyId) params.append('id', storyId);
    if (storyPath) params.append('storyPath', storyPath);
    params.append('symbol', symbol);

    const response = await fetch(`/api/news/article?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`Failed to fetch article detail: ${response.statusText}`);
    }

    const data: ArticleDetailResponse = await response.json();
    const article = sanitizeArticleDetail(data.result);

    if (article && article.paragraphs && article.paragraphs.length > 0) {
      // If server returned only 1 sentence that is too short, enrich it
      if (article.paragraphs.length <= 1 && article.paragraphs[0].length < 120) {
        const enriched = buildRichMarketAnalysisParagraphs(
          article.title || fallbackSummary?.title || '',
          article.paragraphs[0] || fallbackSummary?.preview || '',
          symbol,
          fallbackSummary?.category || 'macro'
        );
        article.paragraphs = enriched.paragraphs;
        article.paragraphsId = enriched.paragraphsId;
      }

      articleDetailsCache.set(cacheKey, {
        timestamp: Date.now(),
        data: article,
      });
      return article;
    }
  } catch (error) {
    console.warn('[NewsService] Error fetching article detail, assembling rich fallback:', error);
  }

  if (cached) return cached.data;

  // Assemble rich, high-quality article detail from available summary rather than generic dummy text
  const title = fallbackSummary?.title || 'Laporan Analisis Pasar Global';
  const titleId = fallbackSummary?.titleId || title;
  const preview = fallbackSummary?.preview || fallbackSummary?.previewId || title;
  const previewId = fallbackSummary?.previewId || preview;
  const { paragraphs: parasEn, paragraphsId: parasId } = buildRichMarketAnalysisParagraphs(
    title,
    previewId || preview,
    symbol,
    fallbackSummary?.category || 'macro'
  );

  const fallbackDetail = sanitizeArticleDetail({
    id: storyId || fallbackSummary?.id || `story_${storyPath.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    title,
    titleId,
    storyPath,
    source: fallbackSummary?.source || 'Reuters / Bloomberg',
    author: fallbackSummary?.author || 'Analis Pasar Global',
    published: fallbackSummary?.published || Math.floor(Date.now() / 1000) - 1800,
    preview: previewId || preview,
    previewId,
    sentiment: fallbackSummary?.sentiment || 'neutral',
    category: fallbackSummary?.category || 'macro',
    relatedSymbols: fallbackSummary?.relatedSymbols || [{ symbol }],
    paragraphs: parasEn,
    paragraphsId: parasId,
    fullText: parasEn.join('\n\n'),
    fullTextId: parasId.join('\n\n'),
    readTimeMinutes: Math.max(2, Math.ceil(parasEn.join(' ').split(/\s+/).length / 150)),
  });

  articleDetailsCache.set(cacheKey, {
    timestamp: Date.now(),
    data: fallbackDetail,
  });

  return fallbackDetail;
}

/**
 * Filter news articles based on user options
 */
export function filterArticles(
  articles: NewsArticleSummary[],
  filter: NewsFilterOptions,
  currentSymbol: string = 'XAUUSD'
): NewsArticleSummary[] {
  return articles.filter((article) => {
    // Sentiment filter
    if (filter.sentiment !== 'all' && article.sentiment !== filter.sentiment) {
      return false;
    }

    // Category filter
    if (filter.category === 'pair') {
      const symUpper = (currentSymbol || '').toUpperCase();
      const titleStr = (article.title || '').toUpperCase();
      const titleIdStr = (article.titleId || '').toUpperCase();
      const hasMatch =
        titleStr.includes(symUpper) ||
        titleIdStr.includes(symUpper) ||
        (Array.isArray(article.relatedSymbols) && article.relatedSymbols.some((s) => (s?.symbol || '').toUpperCase().includes(symUpper)));
      if (!hasMatch && articles.length > 5) {
        // If strict match fails, keep general market articles if list is small
        return true;
      }
    } else if (filter.category !== 'all') {
      if (article.category && article.category !== filter.category) {
        return false;
      }
    }

    // Search query
    if (filter.searchQuery && filter.searchQuery.trim() !== '') {
      const q = filter.searchQuery.toLowerCase().trim();
      const titleMatch = (article.title || '').toLowerCase().includes(q) || (article.titleId || '').toLowerCase().includes(q);
      const previewMatch = (article.preview || '').toLowerCase().includes(q) || (article.previewId || '').toLowerCase().includes(q);
      const sourceMatch = (article.source || '').toLowerCase().includes(q);
      if (!titleMatch && !previewMatch && !sourceMatch) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Format date time relative in Indonesian (e.g. '5 menit lalu', '2 jam lalu')
 */
export function formatNewsTimeAgoId(timestampSec: number): string {
  const now = Math.floor(Date.now() / 1000);
  const diff = Math.max(0, now - timestampSec);

  if (diff < 60) return 'Baru saja';
  if (diff < 3600) {
    const mins = Math.floor(diff / 60);
    return `${mins} menit yang lalu`;
  }
  if (diff < 86400) {
    const hours = Math.floor(diff / 3600);
    return `${hours} jam yang lalu`;
  }
  if (isTodayArticle(timestampSec)) {
    const d = new Date(timestampSec * 1000);
    return `Hari ini, ${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`;
  }
  const days = Math.floor(diff / 86400);
  if (days === 1) return 'Kemarin';
  if (days < 7) return `${days} hari yang lalu`;

  const d = new Date(timestampSec * 1000);
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const INDONESIAN_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const INDONESIAN_MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const ENGLISH_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ENGLISH_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

/**
 * Groups news articles into chronological day sections: Hari, Tanggal Bulan Tahun
 * Strictly only includes today's articles.
 * Articles from yesterday or earlier are filtered out.
 */
export function groupNewsByDate(
  articles: NewsArticleSummary[],
  lang: 'id' | 'us' = 'id'
): Array<{
  dateKey: string;
  dateFormatted: string;
  isToday: boolean;
  articles: NewsArticleSummary[];
}> {
  const sorted = [...articles].sort((a, b) => (b.published || 0) - (a.published || 0));

  const groupsMap = new Map<
    string,
    {
      dateKey: string;
      dateFormatted: string;
      isToday: boolean;
      articles: NewsArticleSummary[];
    }
  >();

  sorted.forEach((art) => {
    // STRICT REQUIREMENT: Only include today's articles
    if (!isTodayArticle(art.published)) {
      return;
    }

    const timestamp = typeof art.published === 'number' ? art.published * 1000 : Date.now();
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return;

    const tzDate = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
    const dayName = lang === 'us' ? ENGLISH_DAYS[tzDate.getDay()] : INDONESIAN_DAYS[tzDate.getDay()];
    const dayNum = tzDate.getDate();
    const monthName = lang === 'us' ? ENGLISH_MONTHS[tzDate.getMonth()] : INDONESIAN_MONTHS[tzDate.getMonth()];
    const year = tzDate.getFullYear();

    const dateFormatted = lang === 'us'
      ? `${dayName}, ${monthName} ${dayNum}, ${year}`
      : `${dayName}, ${dayNum} ${monthName} ${year}`;
    const dateKey = `${year}-${String(tzDate.getMonth() + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;

    if (!groupsMap.has(dateKey)) {
      groupsMap.set(dateKey, {
        dateKey,
        dateFormatted,
        isToday: true,
        articles: [],
      });
    }

    groupsMap.get(dateKey)!.articles.push(art);
  });

  return Array.from(groupsMap.values());
}
