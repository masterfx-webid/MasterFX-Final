import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Power,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { MetaTraderIcon } from './MetaTraderIcon';
import {
  BrokerHmrStatus,
  JournalAccountSession,
  JournalAccountSummary,
  JournalBrokerSearchResult,
  MetaTraderPlatform,
  SavedJournalAccount,
} from '../types';
import { journalService } from '../services/journalService';
import { evaluateBrokerHmrStatus } from '../services/brokerHmrService';
import { getInitialEconomicEvents } from '../services/economicCalendarService';
import { DEFAULT_SYMBOL, findSymbolById } from '../constants/symbols';
import { getBestServerHost } from './JournalTradingView';
import { BTN_ACTIVE_FINTECH, BTN_BADGE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import { BrokerSearchSkeleton, MetaTraderSummaryGridSkeleton, SkeletonBox, SkeletonLine } from './SkeletonLoader';

interface MetaTraderSettingsPageProps {
  onConnected?: (session: JournalAccountSession) => void;
  brokerHmr?: BrokerHmrStatus | null;
  onOpenHmrModal?: () => void;
}

function formatBalance(val: number, decimals = 2): string {
  return val.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export const MetaTraderSettingsPage: React.FC<MetaTraderSettingsPageProps> = ({
  onConnected,
  brokerHmr: propBrokerHmr,
  onOpenHmrModal,
}) => {
  const [session, setSession] = useState<JournalAccountSession | null>(() =>
    journalService.getSession()
  );
  const [summary, setSummary] = useState<JournalAccountSummary | null>(() =>
    journalService.getLatestSummary()
  );
  const [savedAccounts, setSavedAccounts] = useState<SavedJournalAccount[]>(() =>
    journalService.getSavedAccounts()
  );
  const [isSummaryLoading, setIsSummaryLoading] = useState<boolean>(() => {
    const active = journalService.getSession();
    return Boolean(active && (!journalService.hasVerifiedSummary(active.accountNumber) || !journalService.getLatestSummary()));
  });

  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [selectedPlatform, setSelectedPlatform] = useState<MetaTraderPlatform>('mt5');
  const [brokerSearchQuery, setBrokerSearchQuery] = useState<string>('');
  const [isSearchingBrokers, setIsSearchingBrokers] = useState<boolean>(false);
  const [brokerSearchResults, setBrokerSearchResults] = useState<JournalBrokerSearchResult[]>([]);
  const [selectedBroker, setSelectedBroker] = useState<JournalBrokerSearchResult | null>(null);
  const [selectedBrokerName, setSelectedBrokerName] = useState<string>('');
  const [selectedServerName, setSelectedServerName] = useState<string>('');
  const [selectedServerHost, setSelectedServerHost] = useState<string>('');
  const [selectedServerPort, setSelectedServerPort] = useState<number>(443);
  const [selectedAccessList, setSelectedAccessList] = useState<string[]>([]);
  const [serverSearchQuery, setServerSearchQuery] = useState<string>('');
  const [isManualServerMode, setIsManualServerMode] = useState<boolean>(false);
  const [accountNumber, setAccountNumber] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [connectStepText, setConnectStepText] = useState<string>('');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [reconnectingAccountId, setReconnectingAccountId] = useState<string | null>(null);
  const [passwordPromptAccountId, setPasswordPromptAccountId] = useState<string | null>(null);
  const [passwordPromptValue, setPasswordPromptValue] = useState<string>('');
  const [showPromptPassword, setShowPromptPassword] = useState<boolean>(false);
  const brokerSearchSeqRef = useRef<number>(0);

  useEffect(() => {
    const syncState = () => {
      const nextSess = journalService.getSession();
      const nextSum = journalService.getLatestSummary();
      const loadingState = journalService.getLoadingState(nextSess?.accountNumber);
      setSession(nextSess);
      setSummary(nextSum);
      setSavedAccounts(journalService.getSavedAccounts());
      setIsSummaryLoading(Boolean(nextSess && (!loadingState.hasVerifiedSummary || !nextSum)));
    };
    syncState();
    return journalService.subscribeState(syncState);
  }, []);

  const isConnected = Boolean(session);
  const isInvestor = Boolean(session && (summary?.isInvestor ?? session.isInvestor) === true);

  const resolvedHmr = useMemo<BrokerHmrStatus | null>(() => {
    if (propBrokerHmr) return propBrokerHmr;
    if (!session) return null;
    const defaultSym = findSymbolById(DEFAULT_SYMBOL);
    if (!defaultSym) return null;
    return evaluateBrokerHmrStatus({
      session,
      summary,
      openTrades: journalService.getCachedOpenTrades(session.accountNumber),
      currentSymbol: defaultSym,
      economicEvents: getInitialEconomicEvents(),
    });
  }, [propBrokerHmr, session, summary]);

  const handleSelectPlatform = (platform: MetaTraderPlatform) => {
    setSelectedPlatform(platform);
    setSelectedBroker(null);
    setSelectedBrokerName('');
    setSelectedServerName('');
    setSelectedServerHost('');
    setServerSearchQuery('');
    const seq = ++brokerSearchSeqRef.current;
    const trimmed = brokerSearchQuery.trim();
    if (trimmed.length >= 2) {
      setIsSearchingBrokers(true);
      journalService.searchBrokers(trimmed, platform).then((res) => {
        if (brokerSearchSeqRef.current !== seq) return;
        setIsSearchingBrokers(false);
        setBrokerSearchResults(res.results);
      }).catch(() => {
        if (brokerSearchSeqRef.current !== seq) return;
        setIsSearchingBrokers(false);
      });
    } else {
      setIsSearchingBrokers(false);
      setBrokerSearchResults([]);
    }
  };

  const handleSearchBrokers = async (query: string) => {
    setBrokerSearchQuery(query);
    setSelectedBroker(null);
    setSelectedBrokerName('');
    setSelectedServerName('');
    setSelectedServerHost('');
    setServerSearchQuery('');

    const seq = ++brokerSearchSeqRef.current;
    const trimmed = (query || '').trim();
    if (trimmed.length < 2) {
      setIsSearchingBrokers(false);
      setBrokerSearchResults([]);
      return;
    }

    setIsSearchingBrokers(true);
    try {
      const res = await journalService.searchBrokers(trimmed, selectedPlatform);
      if (brokerSearchSeqRef.current !== seq) return;
      setBrokerSearchResults(res.results);
    } finally {
      if (brokerSearchSeqRef.current === seq) {
        setIsSearchingBrokers(false);
      }
    }
  };

  const handleSelectBroker = (broker: JournalBrokerSearchResult) => {
    setSelectedBroker(broker);
    setSelectedBrokerName(broker.companyName);
    setSelectedServerName('');
    setSelectedServerHost('');
    setServerSearchQuery('');
  };

  const filteredServers = useMemo(() => {
    if (!selectedBroker || !Array.isArray(selectedBroker.results)) return [];
    const q = serverSearchQuery.trim().toLowerCase();
    if (!q) return selectedBroker.results;
    return selectedBroker.results.filter((server) => {
      const matchName = (server.name || '').toLowerCase().includes(q);
      const matchAccess =
        Array.isArray(server.access) &&
        server.access.some((acc) => (acc || '').toLowerCase().includes(q));
      return matchName || matchAccess;
    });
  }, [selectedBroker, serverSearchQuery]);

  const handleSelectServer = (serverName: string, accessArr: string[]) => {
    setSelectedServerName(serverName);
    setSelectedAccessList(accessArr || []);
    const best = getBestServerHost(accessArr);
    if (best.includes(':')) {
      const [h, p] = best.split(':');
      setSelectedServerHost(h);
      setSelectedServerPort(parseInt(p, 10) || 443);
    } else {
      setSelectedServerHost(best);
      setSelectedServerPort(443);
    }
  };

  const handleConnectSubmit = async (e?: React.FormEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    const effectiveServer = (selectedServerName || selectedServerHost).trim();
    const effectiveHost = (selectedServerHost || selectedServerName).trim();
    if (!accountNumber || !password || !effectiveServer) {
      setConnectionError('Mohon lengkapi nomor akun, password, dan server broker.');
      return;
    }

    setIsConnecting(true);
    setConnectionError(null);
    setConnectStepText('Menghubungkan ke server broker...');

    try {
      const res = await journalService.connectAccount({
        platform: selectedPlatform,
        user: accountNumber.trim(),
        password: password.trim(),
        host: effectiveHost,
        port: selectedServerPort,
        brokerName: selectedBrokerName || 'Broker',
        serverName: effectiveServer,
        accessList:
          selectedAccessList.length > 0
            ? selectedAccessList
            : effectiveHost
              ? [effectiveHost]
              : [],
      });

      if (!res.success || !res.session) {
        setIsConnecting(false);
        setConnectionError(res.error || 'Gagal tersambung ke akun MetaTrader.');
        return;
      }

      setConnectStepText('Sinkronisasi pair & data akun...');
      setSavedAccounts(journalService.getSavedAccounts());
      setPassword('');
      setIsConnecting(false);
      setShowAddForm(false);
      onConnected?.(res.session);
    } catch (err: any) {
      setIsConnecting(false);
      setConnectionError(err?.message || 'Terjadi kesalahan sistem saat otentikasi.');
    }
  };

  const handleQuickReconnect = async (acc: SavedJournalAccount, passwordOverride?: string) => {
    const finalPassword = String(passwordOverride ?? acc.password ?? '').trim();
    if (!finalPassword) {
      setConnectionError(null);
      setPasswordPromptAccountId(acc.id);
      setPasswordPromptValue('');
      setShowPromptPassword(false);
      // Pre-fill connection form fields with this saved account so user can also use the form below
      setSelectedPlatform(acc.platform);
      setSelectedBrokerName(acc.brokerName || '');
      setSelectedServerName(acc.serverName || acc.host || '');
      setSelectedServerHost(acc.host || acc.serverName || '');
      setSelectedServerPort(acc.port || 443);
      setSelectedAccessList(
        acc.accessList && acc.accessList.length > 0 ? acc.accessList : acc.host ? [acc.host] : []
      );
      setAccountNumber(acc.accountNumber || '');
      setIsManualServerMode(true);
      return;
    }

    setIsConnecting(true);
    setReconnectingAccountId(acc.id);
    setConnectionError(null);
    setConnectStepText(`Menghubungkan ulang ${acc.platform.toUpperCase()}...`);

    try {
      const res = await journalService.connectAccount({
        platform: acc.platform,
        user: acc.accountNumber,
        password: finalPassword,
        host: acc.host,
        port: acc.port,
        brokerName: acc.brokerName,
        serverName: acc.serverName,
        accessList: acc.accessList && acc.accessList.length > 0 ? acc.accessList : [acc.host],
      });

      if (!res.success || !res.session) {
        setIsConnecting(false);
        setReconnectingAccountId(null);
        setConnectionError(res.error || 'Gagal menghubungkan ulang akun tersimpan.');
        return;
      }

      setSavedAccounts(journalService.getSavedAccounts());
      setPasswordPromptAccountId(null);
      setPasswordPromptValue('');
      setIsConnecting(false);
      setReconnectingAccountId(null);
      setShowAddForm(false);
      onConnected?.(res.session);
    } catch (err: any) {
      setIsConnecting(false);
      setReconnectingAccountId(null);
      setConnectionError(err?.message || 'Terjadi kesalahan saat menghubungkan ulang akun.');
    }
  };

  const handleRemoveSavedAccount = (acc: SavedJournalAccount) => {
    journalService.removeSavedAccount(acc.platform, acc.accountNumber);
    setSavedAccounts(journalService.getSavedAccounts());
  };

  const renderConnectionForm = () => (
    <form id="metatrader_page_connect_form" onSubmit={handleConnectSubmit} className="space-y-4">
      {/* Platform Selection */}
      <div>
        <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] mb-1.5 tracking-wider">
          Pilih Platform Terminal
        </label>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleSelectPlatform('mt4')}
            className={`flex items-center justify-center gap-2 p-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all cursor-pointer border fintech-subcard ${
              selectedPlatform === 'mt4'
                ? 'text-[#ea580c] dark:text-[#fb923c] border-[#ea580c]/55'
                : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
            }`}
          >
            <span
              className={`font-mono-num text-sm sm:text-base font-black ${
                selectedPlatform === 'mt4'
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'text-[#131722] dark:text-[#e5e5e5]'
              }`}
            >
              MT4
            </span>
            <span>MetaTrader 4</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectPlatform('mt5')}
            className={`flex items-center justify-center gap-2 p-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all cursor-pointer border fintech-subcard ${
              selectedPlatform === 'mt5'
                ? 'text-[#ea580c] dark:text-[#fb923c] border-[#ea580c]/55'
                : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
            }`}
          >
            <span
              className={`font-mono-num text-sm sm:text-base font-black ${
                selectedPlatform === 'mt5'
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'text-[#131722] dark:text-[#e5e5e5]'
              }`}
            >
              MT5
            </span>
            <span>MetaTrader 5</span>
          </button>
        </div>
      </div>

      {/* Cari Broker / Manual Server */}
      <div>
        <div className="flex items-center justify-between mb-1.5 gap-2">
          <label className="text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] tracking-wider">
            {isManualServerMode ? 'Nama Server Broker (Manual)' : 'Cari Broker'}
          </label>
          <div className="flex items-center gap-2">
            {isSearchingBrokers && !isManualServerMode && (
              <SkeletonLine className="h-3 w-20" accent />
            )}
            <button
              type="button"
              onClick={() => {
                const next = !isManualServerMode;
                setIsManualServerMode(next);
                setSelectedBroker(null);
                setSelectedAccessList([]);
                if (next) {
                  setSelectedServerHost('');
                } else {
                  setSelectedServerName('');
                  setSelectedServerHost('');
                }
              }}
              className="text-[10.5px] font-bold text-[#ea580c] dark:text-[#fb923c] hover:underline cursor-pointer"
            >
              {isManualServerMode ? 'Cari dari Daftar Broker' : 'Input Server Manual'}
            </button>
          </div>
        </div>

        {isManualServerMode ? (
          <div className="space-y-2">
            <div className="relative">
              <Server className="w-4 h-4 text-[#737373] dark:text-[#8a8a8a] absolute left-3.5 top-3" />
              <input
                type="text"
                value={selectedServerName}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedServerName(val);
                  setSelectedServerHost(val);
                  setSelectedBrokerName(val.split('-')[0] || 'MetaTrader Broker');
                }}
                placeholder="Contoh: Exness-MT5Trial7, ICMarketsSC-MT5-2"
                className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3.5 py-2.5 pl-10 rounded-xl text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] font-mono-num placeholder-[#8a8a8a] outline-none select-text"
              />
            </div>
            <p className="text-[10.5px] text-[#737373] dark:text-[#8a8a8a]">
              Masukkan nama server persis seperti yang tampil di terminal{' '}
              {selectedPlatform.toUpperCase()} Anda.
            </p>
          </div>
        ) : (
          <>
            <div className="relative">
              <input
                type="text"
                value={brokerSearchQuery}
                onChange={(e) => handleSearchBrokers(e.target.value)}
                placeholder="Ketik nama broker (cth: Exness, RoboForex, IC Markets)..."
                className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3.5 py-2.5 pl-10 pr-9 rounded-xl text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
              />
              <Search className="w-4 h-4 text-[#737373] dark:text-[#8a8a8a] absolute left-3.5 top-3" />
              {brokerSearchQuery && (
                <button
                  type="button"
                  onClick={() => handleSearchBrokers('')}
                  className="absolute right-3 top-2.5 p-1 text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer"
                  title="Hapus pencarian"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {!selectedBroker ? (
              brokerSearchQuery.trim().length >= 2 ? (
                <div className="mt-2.5">
                  <div className="text-[11px] font-bold text-[#525252] dark:text-[#8a8a8a] mb-1.5 flex items-center justify-between">
                    {isSearchingBrokers ? (
                      <SkeletonLine className="h-3.5 w-36" />
                    ) : (
                      <span>Daftar Broker ({brokerSearchResults.length} ditemukan):</span>
                    )}
                    <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a]">
                      Klik untuk memilih
                    </span>
                  </div>
                  {isSearchingBrokers ? (
                    <BrokerSearchSkeleton count={4} />
                  ) : brokerSearchResults.length > 0 ? (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto p-1.5 border border-[#e5e5e5] dark:border-[#2a2e39] rounded-xl bg-[#f0f0f0] dark:bg-[#2a2e39]">
                      {brokerSearchResults.map((broker) => (
                        <div
                          key={broker.companyName}
                          onClick={() => handleSelectBroker(broker)}
                          className="p-2.5 rounded-xl flex items-center justify-between cursor-pointer text-xs fintech-card hover:border-[#ea580c]/40 transition-all group"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-lg bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] flex items-center justify-center shrink-0">
                              <Building2 className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5] group-hover:text-[#ea580c]" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-extrabold text-[#131722] dark:text-[#e5e5e5] truncate">
                                {broker.companyName}
                              </p>
                              <p className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
                                {broker.results.length} server {selectedPlatform.toUpperCase()}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 text-[11px] font-bold text-[#ea580c] dark:text-[#fb923c] shrink-0">
                            <span className="hidden sm:inline">Pilih</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 fintech-subcard rounded-xl text-center text-xs text-[#737373] dark:text-[#8a8a8a]">
                      Tidak ada broker yang cocok dengan &quot;{brokerSearchQuery}&quot;.
                    </div>
                  )}
                </div>
              ) : null
            ) : (
              <div className="mt-2.5 p-3 rounded-xl fintech-subcard flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7.5 h-7.5 rounded-lg bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[9.5px] font-mono-num font-bold uppercase text-[#737373] dark:text-[#8a8a8a] block leading-none mb-0.5">
                      Broker Terpilih:
                    </span>
                    <p className="text-xs font-black text-[#131722] dark:text-[#e5e5e5] truncate">
                      {selectedBroker.companyName}
                    </p>
                    <span className="text-[10px] text-[#525252] dark:text-[#8a8a8a] font-mono-num">
                      {selectedBroker.results.length} server tersedia
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBroker(null);
                    setSelectedBrokerName('');
                    setSelectedServerName('');
                    setSelectedServerHost('');
                    setServerSearchQuery('');
                  }}
                  className="px-2.5 py-1.5 text-[10px] font-bold uppercase rounded-lg fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5] cursor-pointer shrink-0"
                >
                  Ganti Broker
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Server Selection */}
      {!isManualServerMode && selectedBroker && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between mb-1">
            <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] tracking-wider">
              Pilih Server {selectedBroker.companyName}
            </label>
            <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
              {filteredServers.length !== selectedBroker.results.length
                ? `${filteredServers.length} / ${selectedBroker.results.length} Server`
                : `${selectedBroker.results.length} Server`}
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#737373] dark:text-[#8a8a8a] pointer-events-none" />
            <input
              type="text"
              value={serverSearchQuery}
              onChange={(e) => setServerSearchQuery(e.target.value)}
              placeholder="Cari server (cth: Trial7, Real43, Demo)..."
              className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-8.5 pr-8 py-2 rounded-xl text-xs text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
            />
            {serverSearchQuery && (
              <button
                type="button"
                onClick={() => setServerSearchQuery('')}
                className="absolute right-2.5 top-2 text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer p-0.5"
                title="Hapus pencarian server"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {selectedBroker.results.length > 0 ? (
            filteredServers.length > 0 ? (
              <div className="space-y-1.5 max-h-44 overflow-y-auto p-1.5 rounded-xl fintech-subcard">
                {filteredServers.map((server) => {
                  const isSelected = selectedServerName === server.name;
                  return (
                    <div
                      key={server.name}
                      onClick={() => handleSelectServer(server.name, server.access)}
                      className={`p-2.5 rounded-xl flex items-center justify-between cursor-pointer text-xs transition-all border ${
                        isSelected
                          ? `${BTN_ACTIVE_FINTECH} font-bold`
                          : 'fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Server
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? 'text-[#ffffff]' : 'text-[#737373] dark:text-[#8a8a8a]'
                          }`}
                        />
                        <div className="min-w-0">
                          <p
                            className={`font-extrabold text-xs truncate ${
                              isSelected ? 'text-[#ffffff]' : 'text-[#131722] dark:text-[#e5e5e5]'
                            }`}
                          >
                            {server.name}
                          </p>
                          <p
                            className={`text-[10px] truncate ${
                              isSelected
                                ? 'text-[#ffffff]/90 font-semibold'
                                : 'text-[#737373] dark:text-[#8a8a8a]'
                            }`}
                          >
                            Server Resmi • Port 443
                          </p>
                        </div>
                      </div>
                      <div className="text-right font-mono-num text-[10px] shrink-0">
                        {isSelected ? (
                          <span
                            className={`px-2 py-0.5 ${BTN_BADGE_FINTECH} rounded-md font-bold flex items-center gap-1`}
                          >
                            <Check className="w-3 h-3" /> Terpilih
                          </span>
                        ) : (
                          <span className="text-[#737373] dark:text-[#8a8a8a]">Pilih</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-3 fintech-subcard rounded-xl text-center text-xs text-[#737373] dark:text-[#8a8a8a]">
                Tidak ada server yang cocok dengan &quot;{serverSearchQuery}&quot;.
              </div>
            )
          ) : (
            <div className="p-3 fintech-subcard rounded-xl text-center text-xs text-[#737373] dark:text-[#8a8a8a]">
              Tidak ada server yang terdaftar untuk broker ini.
            </div>
          )}

          {selectedServerName && (
            <div className="mt-2 text-xs flex items-center justify-between fintech-badge-green px-3 py-1.5 rounded-xl">
              <span className="font-semibold">Server terpilih:</span>
              <span className="font-mono-num font-black">{selectedServerName}</span>
            </div>
          )}
        </div>
      )}

      {/* Login ID & Password */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] mb-1.5 tracking-wider">
            Nomor Akun (Login ID)
          </label>
          <input
            type="text"
            required
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            placeholder="Contoh: 50047695"
            className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3.5 py-2.5 rounded-xl text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] font-mono-num placeholder-[#8a8a8a] outline-none select-text"
          />
        </div>
        <div>
          <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] mb-1.5 tracking-wider">
            Password Akun (Trading / Investor)
          </label>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password Trading / Investor"
              className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3.5 py-2.5 pr-10 rounded-xl text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-2.5 text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer p-0.5"
              aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Keterangan Login Trading vs Investor */}
      <div className="p-3 fintech-subcard rounded-xl space-y-2">
        <span className="text-[10.5px] font-black uppercase tracking-wider text-[#131722] dark:text-[#e5e5e5] block">
          Keterangan Login Akun MetaTrader
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
          <div className="p-2.5 rounded-lg bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39]">
            <div className="flex items-center justify-between gap-1.5 mb-1">
              <span className="font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                Akun Trading
              </span>
              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono-num font-black uppercase fintech-badge-green">
                Untuk Order
              </span>
            </div>
            <p className="text-[10.5px] leading-snug text-[#737373] dark:text-[#8a8a8a]">
              Login pakai Trading Password untuk buka posisi, ubah SL/TP, dan tutup order.
            </p>
          </div>
          <div className="p-2.5 rounded-lg bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39]">
            <div className="flex items-center justify-between gap-1.5 mb-1">
              <span className="font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                Akun Investor
              </span>
              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono-num font-black uppercase fintech-badge-amber">
                Read Only
              </span>
            </div>
            <p className="text-[10.5px] leading-snug text-[#737373] dark:text-[#8a8a8a]">
              Login pakai password Investor untuk melihat saldo, jurnal, dan pair tanpa akses order.
            </p>
          </div>
        </div>
      </div>

      {/* Security Info Card */}
      <div className="p-3.5 fintech-subcard rounded-xl text-[11px] text-[#525252] dark:text-[#8a8a8a] flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mb-0.5">
            Keamanan Koneksi &amp; Privasi Akun
          </span>
          <p className="leading-relaxed text-[#737373] dark:text-[#8a8a8a]">
            Terhubung langsung ke server resmi broker melalui jalur terenkripsi (Port 443). Kredensial hanya digunakan untuk sinkronisasi terminal dan eksekusi sesuai izin akun, serta dapat diputuskan kapan saja.
          </p>
        </div>
      </div>

      {/* Inline Submit Button (Never overlaps form inputs) */}
      <button
        type="submit"
        disabled={
          isConnecting ||
          !(selectedServerName || selectedServerHost) ||
          !accountNumber ||
          !password
        }
        className={`w-full h-11 px-4 rounded-xl ${BTN_PRIMARY_FINTECH} active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed font-mono-num font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-all whitespace-nowrap ${isConnecting ? 'mfx-btn-skeleton !opacity-95' : ''}`}
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>{isConnecting ? (connectStepText || 'Menghubungkan Akun...') : 'Hubungkan Akun'}</span>
      </button>
    </form>
  );

  return (
    <div className="flex flex-col gap-3.5">
      {connectionError && (
        <div className="p-3.5 fintech-badge-red rounded-2xl flex items-start gap-2.5 text-xs">
          <AlertCircle className="w-4 h-4 text-[#dc2626] dark:text-[#f87171] shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-[#dc2626] dark:text-[#f87171]">Status Koneksi Broker</p>
            <p className="mt-0.5 text-[#525252] dark:text-[#e5e5e5] break-words">
              {connectionError}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConnectionError(null)}
            className="text-[#dc2626] dark:text-[#f87171] hover:underline text-[11px] font-bold cursor-pointer px-1.5 py-0.5 rounded-md shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Active Connected MetaTrader Account Dashboard */}
      {isConnected && session && (
        <section
          aria-label="Akun MetaTrader Aktif"
          className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                  !isInvestor
                    ? 'bg-[#089981]/12 border-[#089981]/35 text-[#059669] dark:text-[#34d399]'
                    : 'bg-[#e11d48]/10 border-[#e11d48]/30 text-[#e11d48] dark:text-[#fb7185]'
                }`}
              >
                <MetaTraderIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-mono-num font-extrabold text-[#131722] dark:text-[#e5e5e5] leading-tight">
                  {session.platform.toUpperCase()} #{session.accountNumber}
                </div>
                <div className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5 leading-snug break-words">
                  {session.brokerName}
                  {session.server ? ` · ${session.server}` : ''}
                </div>
              </div>
            </div>

            {isSummaryLoading && !summary && typeof session.isInvestor !== 'boolean' ? (
              <SkeletonBox className="h-5 w-24 rounded-lg shrink-0" />
            ) : (
              <span
                className={`px-2 py-0.5 rounded-lg border text-[9.5px] font-mono-num font-bold uppercase shrink-0 ${
                  !isInvestor ? 'fintech-badge-green' : 'fintech-badge-red'
                }`}
              >
                {isInvestor ? 'Read-Only' : 'Trading Aktif'}
              </span>
            )}
          </div>

          {isSummaryLoading || !summary ? (
            <MetaTraderSummaryGridSkeleton />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px] font-mono-num">
              <div className="fintech-subcard rounded-xl p-2.5 flex flex-col justify-between gap-0.5">
                <span className="text-[#737373] dark:text-[#8a8a8a] block text-[9.5px] uppercase tracking-wider">
                  Saldo
                </span>
                <span className="font-bold text-[11.5px] text-[#131722] dark:text-[#e5e5e5] tabular-nums leading-tight break-words">
                  {formatBalance(summary.balance)} {summary.currency}
                </span>
              </div>
              <div className="fintech-subcard rounded-xl p-2.5 flex flex-col justify-between gap-0.5">
                <span className="text-[#737373] dark:text-[#8a8a8a] block text-[9.5px] uppercase tracking-wider">
                  Ekuitas
                </span>
                <span className="font-bold text-[11.5px] text-[#131722] dark:text-[#e5e5e5] tabular-nums leading-tight break-words">
                  {formatBalance(summary.equity)} {summary.currency}
                </span>
              </div>
              <div className="fintech-subcard rounded-xl p-2.5 flex flex-col justify-between gap-0.5">
                <span className="text-[#737373] dark:text-[#8a8a8a] block text-[9.5px] uppercase tracking-wider">
                  Margin Bebas
                </span>
                <span className="font-bold text-[11.5px] text-[#131722] dark:text-[#e5e5e5] tabular-nums leading-tight break-words">
                  {formatBalance(summary.freeMargin)} {summary.currency}
                </span>
              </div>
              <div className="fintech-subcard rounded-xl p-2.5 flex flex-col justify-between gap-0.5">
                <span className="text-[#737373] dark:text-[#8a8a8a] block text-[9.5px] uppercase tracking-wider">
                  Leverage
                </span>
                <span className="font-bold text-[11.5px] text-[#131722] dark:text-[#e5e5e5] tabular-nums leading-tight">
                  1:{summary.leverage || 100}
                </span>
              </div>
            </div>
          )}

          {resolvedHmr && (
            <div
              onClick={() => onOpenHmrModal?.()}
              role={onOpenHmrModal ? 'button' : undefined}
              tabIndex={onOpenHmrModal ? 0 : undefined}
              onKeyDown={(e) => {
                if (onOpenHmrModal && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onOpenHmrModal();
                }
              }}
              className={`fintech-subcard rounded-xl p-3 flex flex-col gap-1.5 ${
                onOpenHmrModal ? 'cursor-pointer hover:border-[#ea580c]/60 transition-colors' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                  <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] truncate">
                    Deteksi HMR · {resolvedHmr.profile.displayName}
                  </span>
                </div>
                <span
                  className={`px-1.5 py-0.5 rounded-md border text-[9px] font-mono-num font-black uppercase shrink-0 ${
                    resolvedHmr.severity === 'active'
                      ? 'fintech-badge-red'
                      : resolvedHmr.severity === 'imminent' || resolvedHmr.severity === 'upcoming'
                        ? 'fintech-badge-amber'
                        : 'fintech-badge-green'
                  }`}
                >
                  {resolvedHmr.severity === 'active'
                    ? `AKTIF ${resolvedHmr.marginMultiplier}×`
                    : resolvedHmr.severity === 'imminent'
                      ? `SEGERA ${resolvedHmr.countdownLabel}`
                      : resolvedHmr.severity === 'upcoming'
                        ? `JADWAL ${resolvedHmr.countdownLabel}`
                        : resolvedHmr.severity === 'exempt'
                          ? 'KEBAL HMR'
                          : 'NORMAL'}
                </span>
              </div>
              <p className="text-[11px] font-sans font-semibold text-[#131722] dark:text-[#e5e5e5] leading-snug">
                {resolvedHmr.headline}
              </p>
              <p className="text-[10px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
                {resolvedHmr.summaryText}
              </p>
            </div>
          )}

          {isInvestor && (
            <div className="rounded-xl px-3 py-2 border border-[#e11d48]/30 bg-[#e11d48]/8 text-[10.5px] font-sans text-[#be123c] dark:text-[#fda4af] leading-snug">
              Akun ini terhubung dengan Password Investor (Read-Only). Hubungkan ulang menggunakan Trading Password agar Auto-Trade &amp; SL/TP otomatis dapat berjalan.
            </div>
          )}

          <button
            type="button"
            onClick={() => journalService.disconnectAccount()}
            className="h-9 px-3 rounded-xl border border-[#e11d48]/40 bg-[#e11d48]/10 hover:bg-[#e11d48]/16 flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold text-[#be123c] dark:text-[#fda4af] cursor-pointer"
          >
            <Power className="w-3.5 h-3.5" />
            <span>Putuskan Koneksi Akun</span>
          </button>
        </section>
      )}

      {/* Saved Accounts 1-Tap Switch / Reconnect */}
      {savedAccounts.length > 0 && (
        <section
          aria-label="Akun MetaTrader Tersimpan"
          className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
              <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a]">
                AKUN TERSIMPAN ({savedAccounts.length})
              </span>
            </div>
            <span className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
              1-tap sambungkan
            </span>
          </div>

          <div className="space-y-2">
            {savedAccounts.map((acc) => {
              const isCurrent =
                session &&
                session.platform === acc.platform &&
                session.accountNumber === acc.accountNumber;
              return (
                <div
                  key={acc.id}
                  className="p-3 fintech-subcard rounded-xl flex flex-col gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black font-mono-num uppercase fintech-badge">
                          {acc.platform.toUpperCase()}
                        </span>
                        <span className="text-[13px] font-black font-mono-num text-[#131722] dark:text-[#e5e5e5]">
                          {acc.accountNumber}
                        </span>
                      </div>
                      {typeof acc.lastBalance === 'number' && (
                        <div className="text-[11.5px] font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-1 tabular-nums">
                          {formatBalance(acc.lastBalance)} {acc.lastCurrency || 'USD'}
                        </div>
                      )}
                      <p className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5 leading-snug break-words">
                        {acc.brokerName} • {acc.serverName}
                      </p>
                    </div>

                    {isCurrent && (
                      <span className="px-2 py-0.5 rounded-lg border fintech-badge-green text-[9.5px] font-mono-num font-bold uppercase shrink-0">
                        Aktif
                      </span>
                    )}
                  </div>

                  {isCurrent ? (
                    <button
                      type="button"
                      disabled={isConnecting}
                      onClick={() => handleRemoveSavedAccount(acc)}
                      className="w-full h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#737373] hover:text-[#dc2626] dark:text-[#8a8a8a] dark:hover:text-[#f87171] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus dari Daftar Tersimpan</span>
                    </button>
                  ) : (
                    <div className="space-y-2">
                      {passwordPromptAccountId === acc.id && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleQuickReconnect(acc, passwordPromptValue);
                          }}
                          className="flex flex-col gap-2 pt-1.5 border-t border-[#e5e5e5] dark:border-[#2a2e39]"
                        >
                          <div className="relative">
                            <input
                              type={showPromptPassword ? 'text' : 'password'}
                              required
                              autoFocus
                              value={passwordPromptValue}
                              onChange={(e) => setPasswordPromptValue(e.target.value)}
                              placeholder="Password Trading / Investor"
                              autoComplete="current-password"
                              className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3 pr-9 py-2 rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPromptPassword((prev) => !prev)}
                              className="absolute right-2.5 top-2 text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer p-0.5"
                              aria-label={showPromptPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                            >
                              {showPromptPassword ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="submit"
                              disabled={isConnecting || !passwordPromptValue.trim()}
                              className={`h-8 px-3 ${BTN_PRIMARY_FINTECH} text-[10.5px] font-mono-num font-extrabold uppercase tracking-wide rounded-lg transition-all cursor-pointer flex items-center justify-center whitespace-nowrap disabled:opacity-60 ${reconnectingAccountId === acc.id ? 'mfx-btn-skeleton opacity-90' : ''}`}
                            >
                              {reconnectingAccountId === acc.id ? 'Menghubungkan...' : 'Hubungkan'}
                            </button>
                            <button
                              type="button"
                              disabled={isConnecting}
                              onClick={() => {
                                setPasswordPromptAccountId(null);
                                setPasswordPromptValue('');
                              }}
                              className="h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] flex items-center justify-center transition-colors cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        </form>
                      )}
                      {passwordPromptAccountId !== acc.id && (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={isConnecting}
                            onClick={() => void handleQuickReconnect(acc)}
                            className={`h-8 px-3 ${BTN_PRIMARY_FINTECH} text-[10.5px] font-mono-num font-extrabold uppercase tracking-wide rounded-lg transition-all cursor-pointer flex items-center justify-center whitespace-nowrap ${reconnectingAccountId === acc.id ? 'mfx-btn-skeleton opacity-90' : ''}`}
                          >
                            {reconnectingAccountId === acc.id ? 'Menghubungkan...' : 'Hubungkan'}
                          </button>
                          <button
                            type="button"
                            disabled={isConnecting}
                            onClick={() => handleRemoveSavedAccount(acc)}
                            className="h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#737373] hover:text-[#dc2626] dark:text-[#8a8a8a] dark:hover:text-[#f87171] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Connect New Account Form: Expanded immediately if not connected, collapsed by default when managing connected account */}
      {isConnected ? (
        <section
          aria-label="Tambah atau Ganti Akun MetaTrader"
          className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
        >
          <button
            type="button"
            id="btn_toggle_mt_add_form"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2.5 text-left cursor-pointer"
          >
            <div className="min-w-0 flex-1">
              <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a] block">
                HUBUNGKAN AKUN METATRADER BARU
              </span>
              <span className="text-[11px] font-sans text-[#525252] dark:text-[#e5e5e5] block mt-0.5 leading-snug">
                Login dengan akun MT4/MT5 lain atau perbarui ke Trading Password
              </span>
            </div>
            <div className="w-8 h-8 rounded-lg fintech-pill-inactive flex items-center justify-center shrink-0 text-[#525252] dark:text-[#e5e5e5]">
              {showAddForm ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </div>
          </button>

          {showAddForm && (
            <div className="pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
              {renderConnectionForm()}
            </div>
          )}
        </section>
      ) : (
        <section
          aria-label="Hubungkan Akun MetaTrader Baru"
          className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
        >
          <div className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a]">
            HUBUNGKAN AKUN METATRADER
          </div>
          {renderConnectionForm()}
        </section>
      )}
    </div>
  );
};
