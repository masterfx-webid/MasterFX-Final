/**
 * Verified MasterFX application menu & settings knowledge base.
 * Every menu name, tab, toggle, and control matches the actual UI components verbatim
 * so the AI Mentor can accurately guide traders on configuring Robot, VPS, MT4/MT5, Chart, AI, etc.
 */

export const APP_MENU_OVERVIEW = `PETA MENU UTAMA MASTERFX (6 Navigasi Bawah + Kontrol Cepat):
1. Akun — Ringkasan Akun Trading & Simulasi Backtest (Mode Backtest/Demo vs MetaTrader MT4/MT5), Deposit/Withdraw simulasi, Order baru, dan Pengaturan Akun.
2. Chart — Grafik interaktif live (Pilih Pair/Simbol, Timeframe, Indikator/SMC, Alat Gambar/Drawings, Replay, Fullscreen, Share/Snapshot, Pengaturan Chart, dan ikon Asisten Suara MasterFX).
3. Robot — Mesin Robot Trading & Auto Signal (Strategi BBMA Oma Ally, Kontrol Bot Auto-Trade ON/OFF, Pengaturan Pair/Lot/SL/TP/Break Even, 4 Proteksi Institusi, Koneksi VPS 24/7, dan Riwayat Robot).
4. News — Pusat Berita Pasar Global dengan 3 sub-tab: Berita, Kalender Ekonomi, dan TV (Live TV Finansial Bloomberg TV & CNBC TV).
5. Jurnal — MasterFX Jurnal Trading MetaTrader (MT4/MT5): Saldo/Ekuitas/Margin Level, posisi floating, riwayat transaksi tertutup, statistik Winrate/Profit Factor, kalender harian, dan detail order.
6. Community — Ruang diskusi komunitas trader dan feed sinyal real-time.
• Kontrol Cepat & Global: Pengaturan AI (ikon gear di dalam modal Asisten untuk pilih model AI & cek status online), Server 1–4 / Home (panel node server mengambang di kanan layar — sinkron otomatis tema & pengaturan antar server), Pengaturan Push Notifikasi Background (Cloud VPS 24/7), Tema Dark/Light, dan tombol Donasi.`;

const GUIDE_SECTIONS: Array<{
  id: string;
  keywords: RegExp;
  content: string;
}> = [
  {
    id: 'robot',
    keywords: /\b(robot|bot|auto[\s-]*trade|auto[\s-]*signal|bbma|oma\s*ally|break\s*even|\bbe\b|lot\s*size|filter\s*news|filter\s*hmr|filter\s*spread|filter\s*sideways|longgar|seimbang|ketat|power\s*bot|nyalakan\s*bot|matikan\s*bot|auto\s*close|auto\s*sl|close\s*posisi\s*berlawanan|setting\s*robot|atur\s*robot|set\s*robot)\b/i,
    content: `PANDUAN LENGKAP MENU ROBOT (Tab "Robot" di navigasi bawah):
• Strategi Aktif: BBMA Oma Ally (BB 20 · MA 5/10 · EMA 50 — siklus Extreme, MHV, CSAK, Momentum & Reentry MTF).
• Halaman Utama Robot: Menampilkan kartu strategi dengan KPI ("Win Rate", "Profit F.", "TP / SL", "Max DD"), footer "Risiko · Eksekusi · TF · Indikator", tombol "Pengaturan Bot Auto-Trade", tombol "Pengaturan Riwayat & Rekap", dan "Riwayat Robot".
• Di dalam Pengaturan Strategi Robot terdapat 4 bagian/tab:
  1. Tab "Risiko" — bagian "PAIR & TARGET RISIKO":
     - Dropdown "Pair" untuk memilih aset trading target.
     - Grid "SL & TP (Pips)": SL (batas rugi), TP1 (1:1), TP2 (1:2), TP3 (1:3) — tiap kartu punya toggle ON/OFF dan input pips ("Kosong = Auto").
     - "Break Even (BE)": toggle "Aktifkan Break Even Otomatis", mode pemicu ("Auto", "% Target" default 50%, atau "Pips" default 25 pips), kolom "Pemicu", dan "Kunci Profit" (0 = Entry / impas).
  2. Tab "Eksekusi" — bagian "LOT & AUTO-TRADE" & "FILTER PROTEKSI":
     - "Ukuran Lot" (+ tombol cepat: 0.01, 0.05, 0.10, 0.25, 0.50, 1.00).
     - 3 sakelar eksekusi: "Auto Stop Loss (SL)", "Auto Close saat Selesai", dan "Close Posisi Berlawanan".
     - 4 Filter Proteksi Institusi: "Filter News" (High Only / Med & High, jeda Sebelum -menit & Sesudah +menit), "Filter HMR Broker", "Filter Spread" (batas maksimal pips atau Auto), dan "Filter Sideways" ("Longgar", "Seimbang", atau "Ketat").
  3. Tab "Timeframe" — bagian "TIMEFRAME": atur timeframe pembacaan arah tren & pemicu eksekusi sinyal.
  4. Tab "Indikator" — bagian "PARAMETER BBMA": "BB Period", "BB Deviation", "LWMA Cepat (5)", "LWMA Lambat (10)", "EMA Trend (50)", plus toggle setup: "Extreme (EXT)", "MHV", "CSK & CSAK", "Momentum (CSM)", "Reentry (RE)", dan "Filter Zero Loss" (hanya searah EMA 50).
• Portal VPS: Tab "my.vpshosting.id" & pengaturan Cloud VPS 24/7 tersedia langsung dari pengaturan bot.
• Tips rekomendasi setting aman pemula: mulai dari Lot kecil (0.01), aktifkan Auto Stop Loss (SL), Break Even Otomatis (Auto / 50% TP1), Filter News (-15/+15 menit), Filter HMR Broker, Filter Spread (Auto), dan Filter Sideways (Seimbang).`,
  },
  {
    id: 'vps',
    keywords: /\b(vps|cloud\s*vps|systemd|ssh|terminal|ubuntu|linux|24\/7|hosting|vpshosting|server\s*vps|push\s*notifikasi|notifikasi\s*background)\b/i,
    content: `PANDUAN MENU CLOUD VPS & TERMINAL (di dalam Menu "Robot" → Pengaturan Bot → VPS):
• Kelola Server VPS: Lihat status koneksi VPS, daftar "VPS Tersimpan", hubungkan server VPS baru (IP/Host, Username default root, Password SSH dengan tombol tampilkan/sembunyikan).
• Layanan Otomatis: Menjalankan service systemd (masterfx-autotrade) 24/7 di Ubuntu/Linux VPS agar bot tetap berjalan meski aplikasi ditutup.
• Kontrol VPS: Sinkronisasi konfigurasi ke VPS, pantau "Sisa Kapasitas dan Data VPS Terhubung", "Arsitektur Mesin VPS 24/7", "Log Aktivitas VPS", serta tombol Segarkan Status VPS.
• MasterFX VPS Terminal: Terminal SSH interaktif di dalam aplikasi (tombol bantuan perintah, reconnect, fullscreen, zoom font, salin/tempel, Ctrl+C, tombol panah arah, dan jalankan perintah langsung).
• Push Notifikasi Background: Bisa diaktifkan dari menu tambahan di bilah bawah Chart ("Aktifkan Push Notifikasi Background (Cloud VPS 24/7)").`,
  },
  {
    id: 'metatrader',
    keywords: /\b(metatrader|mt4|mt5|broker|konek\s*akun|hubungkan\s*akun|login\s*broker|server\s*broker|read[\s-]*only|investor|jurnal)\b/i,
    content: `PANDUAN KONEKSI METATRADER (MT4 / MT5) & MENU JURNAL:
• Cara Hubungkan Broker: Masuk ke menu "Akun" atau Pengaturan MetaTrader → pilih platform ("MetaTrader 4" atau "MetaTrader 5") → cari nama broker di kolom pencarian broker → pilih "Server" yang sesuai → masukkan nomor akun & password (gunakan password trading agar robot bisa eksekusi; password investor hanya mode Read-Only).
• Menu "Jurnal" (MasterFX Jurnal Trading): Menampilkan saldo (Balance), Equity, Margin Level, Floating Profit/Loss, daftar posisi terbuka (Open Trades), riwayat order tertutup (Closed Trades), statistik performa (Winrate, Profit Factor, Net Profit), dan detail tiap transaksi.`,
  },
  {
    id: 'chart',
    keywords: /\b(chart|grafik|pengaturan\s*chart|warna\s*candle|bullish|bearish|grid|kanvas|skala|desimal|zona\s*waktu|timezone|replay|backtest|alat\s*gambar|drawing|garis|indikator|smc|fullscreen|snapshot|share|screenshot|pair|simbol|timeframe)\b/i,
    content: `PANDUAN MENU CHART & PENGATURAN GRAFIK (Tab "Chart" di navigasi bawah):
• Bilah Atas: Pilih Pair/Simbol, pilih Timeframe, tombol APK & Donasi, pill info Harga Live, Spread, dan status HMR Broker.
• Bilah Bawah Chart: Tombol Pair, Timeframe, ikon Pena ("Drawings — Membuka alat gambar" seperti garis/area dengan bar favorit), tombol Asisten Suara MasterFX, menu titik tiga (Replay Bar, Push Notifikasi Background, dll.), serta tombol Undo/Redo gambar.
• Tombol Tambahan: Fullscreen / Keluar Fullscreen, Share / Snapshot (ambil & bagikan gambar chart), serta tombol Scroll ke Realtime di kanan bawah grafik.
• Pengaturan Chart memiliki 3 tab:
  1. "Simbol" — Warna badan naik/turun (Bullish/Bearish), garis tepi, dan sumbu candle.
  2. "Garis & Skala" — Warna garis Harga Terakhir, Spread Broker, Penutupan Sebelumnya, High/Low Sesi, Zona Waktu (WIB/Jakarta, WITA, WIT, UTC, New York, London, Singapura, Tokyo), dan Presisi Desimal (Bawaan atau 0–5 Desimal).
  3. "Kanvas & Grid" — Tema institusional preset, warna latar belakang kanvas, serta garis grid dan garis vertikal event ekonomi.
• Indikator & SMC: Pengaturan indikator multi-timeframe (SMC, Order Block, FVG, Liquidity, Daily Bias, BBMA, dll.) dapat diatur aktif/nonaktif per timeframe.`,
  },
  {
    id: 'account',
    keywords: /\b(akun|demo|simulasi|deposit|withdraw|saldo|modal|backtest|order\s*baru|reset\s*akun)\b/i,
    content: `PANDUAN MENU AKUN & SIMULASI BACKTEST (Tab "Akun" di navigasi bawah):
• Dual Mode: Mendukung akun Simulasi Backtest/Demo lokal maupun akun real/demo MetaTrader (MT4/MT5) yang terhubung.
• Fitur di Modal Akun: Overview saldo & ekuitas, Deposit simulasi, Withdraw simulasi, Order Baru (Market/Pending), Quick Trade Bar (Buy/Sell cepat + atur lot langsung dari chart), dan Pengaturan Akun.
• Mata uang akun backtest bisa disesuaikan dan riwayat order dapat dipantau langsung pada chart.`,
  },
  {
    id: 'ai_settings',
    keywords: /\b(pengaturan\s*ai|setting\s*ai|model\s*ai|ganti\s*model|suara\s*ai|kecepatan\s*suara|tts|mic|mikrofon|riwayat\s*chat|reset\s*obrolan|sinkron\s*model)\b/i,
    content: `PANDUAN PENGATURAN AI & KONTROL ASISTEN MASTERFX:
• Di dalam layar Asisten MasterFX:
  - Dropdown kecepatan suara (1X, 1.25X, dll.) untuk mengatur laju suara TTS.
  - Tombol Reset (ikon panah melingkar) dengan konfirmasi "Ya, Reset" / "Batal" untuk menghapus riwayat obrolan.
  - Tombol Pengaturan AI (ikon gear) → membuka halaman Pengaturan AI.
  - Pill nama model aktif di kiri atas (ketuk untuk cepat membuka daftar model).
  - Tombol "Riwayat" di kanan atas untuk melihat seluruh percakapan dan tombol panah atas/bawah untuk gulir pesan.
  - Input bawah: kolom ketik pertanyaan, tombol Mute/Aktifkan Suara, ikon Mic (jeda/nyalakan mikrofon), dan tombol Kirim.
• Halaman Pengaturan AI: Filter model berdasarkan status ("Semua", "Utama", "Online", "Baru") maupun provider, tombol "Sinkron" untuk mengecek status online model secara langsung, dan ketuk model untuk langsung berpindah.`,
  },
  {
    id: 'news_tv_community',
    keywords: /\b(news|berita|kalender|tv|live\s*tv|bloomberg|cnbc|community|komunitas|obrolan|chat\s*trader|server\s*1|server\s*2|server\s*3|server\s*4|tema|dark|light|donasi)\b/i,
    content: `PANDUAN MENU NEWS, KALENDER, LIVE TV, COMMUNITY & SERVER:
• Menu "News" (navigasi bawah) punya 3 tab kategori:
  1. "Berita" — Feed artikel berita pasar global lengkap (bisa dibuka halaman detail artikel).
  2. "Kalender" — Jadwal rilis ekonomi makro lengkap dengan filter dampak dan penanda vertikal di chart.
  3. "TV" — Siaran Live TV Finansial (Bloomberg TV US, CNBC TV US, dan daftar saluran TV lainnya via drawer saluran).
• Menu "Community" — Ruang obrolan komunitas trader & feed sinyal diskusi real-time (lengkap dengan badge pesan belum dibaca di navigasi bawah).
• Node Server Mengambang (ikon server di tepi kanan layar): Pilih antara Home, Server 1, Server 2, Server 3, atau Server 4, serta tombol Muat Ulang. Perubahan tema (Dark/Light) dan pengaturan tersinkronisasi otomatis lintas server.
• Tombol "Donasi" di bilah atas chart membuka halaman dukungan MasterFX.`,
  },
];

const GENERAL_APP_HELP_REGEX =
  /\b(menu|fitur|aplikasi|masterfx|navigasi|cara\s*(pakai|setting|atur|set|buka|aktif|nonaktif|konek|hubungkan|pakainya|menggunakan|mengatur)|panduan|bantu\s*(setting|atur|set|konfigurasi)|dimana\s*letak|di\s*mana\s*(menu|setting|pengaturan|tombol)|bagaimana\s*cara\s*(setting|atur|set|konek|buka|pakai))\b/i;

export function isAppMenuHelpQuery(userMessage: string): boolean {
  const text = String(userMessage || '').trim();
  if (!text) return false;
  if (GENERAL_APP_HELP_REGEX.test(text)) return true;
  return GUIDE_SECTIONS.some((section) => section.keywords.test(text) && /\b(cara|bantu|setting|atur|set|buka|dimana|di\s*mana|aktifkan|nonaktifkan|matikan|nyalakan|menu|fitur|panduan|konfigurasi|konek|hubungkan|ganti|ubah|reset)\b/i.test(text));
}

/**
 * Returns a compact, accurate UI knowledge block scoped to what the user asks about,
 * keeping prompt size lean while guaranteeing complete coverage of all MasterFX menus.
 */
export function getRelevantAppMenuGuide(userMessage: string, activeTab?: string): string {
  const text = String(userMessage || '').trim();
  const matched = GUIDE_SECTIONS.filter((sec) => sec.keywords.test(text));

  if (matched.length > 0) {
    // Keep up to 3 most relevant detailed sections so prompt stays compact
    const details = matched.slice(0, 3).map((m) => m.content).join('\n\n');
    return `${APP_MENU_OVERVIEW}\n\n${details}`;
  }

  // If user is currently on Robot / VPS / Account tab or asks generally about app menus
  if (GENERAL_APP_HELP_REGEX.test(text) || activeTab === 'signals' || activeTab === 'account') {
    const robotSection = GUIDE_SECTIONS.find((s) => s.id === 'robot')?.content || '';
    const vpsSection = GUIDE_SECTIONS.find((s) => s.id === 'vps')?.content || '';
    if (activeTab === 'signals') {
      return `${APP_MENU_OVERVIEW}\n\n${robotSection}\n\n${vpsSection}`;
    }
    return APP_MENU_OVERVIEW;
  }

  return APP_MENU_OVERVIEW;
}

/**
 * Compact visual recognition guide included on every image/vision request so the
 * MasterFX AI instantly recognizes screenshots of MasterFX menus, tabs, toggles, and
 * settings screens and explains every visible feature accurately and in detail.
 */
export const APP_VISUAL_SCREEN_GUIDE = `PETA VISUAL LAYAR APLIKASI MASTERFX (ciri khas: aksen oranye #ea580c, logo MFX / MasterFX, navigasi bawah 6 tab: Akun | Chart | Robot | News | Jurnal | Community, tombol Server mengambang di kanan):
1. Menu "Robot" (Pengaturan Bot Auto-Trade BBMA Oma Ally):
   - Halaman Utama Robot: kartu strategi (KPI Win Rate, Profit F., TP / SL, Max DD; baris "Risiko · Eksekusi · TF · Indikator"), tombol "Pengaturan Bot Auto-Trade" (power ON/OFF), "Pengaturan Riwayat & Rekap", dan daftar "Riwayat Robot".
   - Pengaturan Strategi memiliki 4 tab: "Risiko", "Eksekusi", "Timeframe", "Indikator":
     • Tab "Risiko" — kartu "PAIR & TARGET RISIKO": pemilih "Pair", grid "SL & TP (Pips)" (SL=batas rugi, TP1/TP2/TP3=target bertahap 1:1–1:3, tiap level punya switch ON/OFF, "Kosong = Auto"), dan "Break Even (BE)" (switch ON/OFF, mode "Auto" / "% Target" / "Pips", kolom "Pemicu" & "Kunci Profit" 0=Entry).
     • Tab "Eksekusi" — kartu "LOT & AUTO-TRADE" ("Ukuran Lot" + preset 0.01–1.00, switch "Auto Stop Loss (SL)", "Auto Close saat Selesai", "Close Posisi Berlawanan") & kartu "FILTER PROTEKSI" (4 filter: "Filter News" High Only/Med & High + jeda Sebelum/Sesudah menit, "Filter HMR Broker", "Filter Spread", "Filter Sideways" Longgar/Seimbang/Ketat).
     • Tab "Timeframe" — kartu "TIMEFRAME": pilihan timeframe pembacaan arah tren & eksekusi sinyal.
     • Tab "Indikator" — kartu "PARAMETER BBMA": "BB Period", "BB Deviation", "LWMA Cepat (5)", "LWMA Lambat (10)", "EMA Trend (50)", plus switch setup "Extreme (EXT)", "MHV", "CSK & CSAK", "Momentum (CSM)", "Reentry (RE)", "Filter Zero Loss".
   - Cloud VPS & Terminal SSH: "VPS Tersimpan", koneksi SSH Ubuntu/Linux (systemd masterfx-autotrade 24/7), terminal SSH interaktif, log VPS, & Push Notifikasi Background.
2. Menu "Akun": Dual mode (Simulasi Backtest/Demo & MetaTrader MT4/MT5), Deposit/Withdraw simulasi, Order Baru, Quick Trade Bar, login broker (password trading vs investor Read-Only).
3. Menu "Chart": Grafik live, pilih Pair & Timeframe, tombol APK/Donasi, pill Harga/Spread/HMR Broker, indikator SMC/BBMA, Alat Gambar (Drawings), Replay Bar, Fullscreen, Snapshot/Share, dan Pengaturan Chart 3 tab ("Simbol", "Garis & Skala", "Kanvas & Grid").
4. Menu "News": 3 sub-tab ("Berita" artikel global, "Kalender" Ekonomi makro, "TV" Live TV Bloomberg TV & CNBC TV).
5. Menu "Jurnal": MasterFX Jurnal Trading MT4/MT5 (Balance, Equity, Margin Level, Floating P/L, Open/Closed Trades, Winrate, Profit Factor, kalender harian).
6. Menu "Community": Ruang obrolan trader & feed sinyal real-time + badge pesan belum dibaca.
7. Modal Asisten "MasterFX" & "Pengaturan AI": kecepatan suara (1X), Reset obrolan, ikon gear Pengaturan AI (filter "Semua", "Utama", "Online", "Baru", tombol "Sinkron"), "Riwayat", input teks, tombol Suara/Mic/Kirim.
8. Kontrol Global: panel node Server mengambang (Home, Server 1–4), tombol "Donasi", dan tema Dark/Light.`;

