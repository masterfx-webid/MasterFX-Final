import { appMemoryStore } from '../services/appMemoryStore';
import { USER_STATE_HYDRATED_EVENT } from '../services/userStateSync';
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import Hls from 'hls.js';
import { SymbolInfo } from '../types';
import {
  ScheduleItem,
  WibTimeState,
  getWibTimeState,
  calculateLiveProgram,
  TvChannelScheduleData,
} from '../data/tvSchedules';
import {
  TvChannelItem,
  INITIAL_FEATURED_CHANNELS,
  subscribeTvChannels,
  isChannelComingSoon,
  isChannelWorking,
  getChannelStreamUrl,
  markChannelStatus,
  findTvChannelById,
} from '../data/tvChannelsData';
import { tvHealthService } from '../services/tvHealthService';
import { TvChannelDrawerModal } from './TvChannelDrawerModal';
import { FloatingScrollButtons } from './FloatingScrollButtons';
import { LiveTvPlayerSkeleton, TvScheduleSkeleton } from './SkeletonLoader';
import { BTN_ACTIVE_FINTECH, BTN_BADGE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  UniversalTvChannelLogo,
} from './TvLogos';
import {
  Tv,
  RefreshCw,
  Maximize2,
  Minimize2,
  Radio,
  Clock,
  ShieldCheck,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Sliders,
  Check,
  Globe,
  AlertCircle,
  PictureInPicture,
  Calendar,
  Timer,
  ChevronRight,
  Search,
} from 'lucide-react';

export interface LiveTvViewProps {
  isActiveTab?: boolean;
  currentSymbol?: SymbolInfo;
  livePrice?: number | null;
  onNavigateToChart?: () => void;
  onNavigateToNews?: () => void;
  onNavigateToCalendar?: () => void;
  hideHeader?: boolean;
  topTabsSlot?: React.ReactNode;
}

export type TvChannelId = string;

// Memory cache for active channels fetched via MasterFX Schedule Engine
const globalScheduleCache: Record<string, TvChannelScheduleData | null> = {};

function formatCountdown(prog: ScheduleItem, minutesOfDay: number): string {
  if (prog.startIso) {
    const diffMs = new Date(prog.startIso).getTime() - Date.now();
    if (diffMs > 0) {
      const totalMins = Math.ceil(diffMs / 60000);
      if (totalMins < 60) return `dlm ${totalMins} mnt`;
      const hours = Math.floor(totalMins / 60);
      const mins = totalMins % 60;
      return mins > 0 ? `dlm ${hours}j ${mins}m` : `dlm ${hours} jam`;
    }
  }

  if (typeof prog.startHour === 'number') {
    const startMin = prog.startHour * 60 + prog.startMinute;
    let diff = startMin - minutesOfDay;
    if (diff < 0) diff += 24 * 60;
    if (diff > 0) {
      if (diff < 60) return `dlm ${diff} mnt`;
      const hours = Math.floor(diff / 60);
      const mins = diff % 60;
      return mins > 0 ? `dlm ${hours}j ${mins}m` : `dlm ${hours} jam`;
    }
  }

  return 'segera';
}

export const LiveTvView: React.FC<LiveTvViewProps> = ({
  isActiveTab = true,
  currentSymbol,
  livePrice,
  onNavigateToChart,
  onNavigateToNews,
  onNavigateToCalendar,
  hideHeader = false,
  topTabsSlot,
}) => {
  const [allChannels, setAllChannels] = useState<TvChannelItem[]>(() => INITIAL_FEATURED_CHANNELS);
  const [currentChannel, setCurrentChannel] = useState<TvChannelItem>(() => {
    if (typeof window !== 'undefined') {
      try {
        const savedId = appMemoryStore.getItem('masterfx_tv_active_channel_id');
        if (savedId) {
          const found = findTvChannelById(savedId);
          if (found) return found;
        }
      } catch {
        // ignore
      }
    }
    return INITIAL_FEATURED_CHANNELS[0];
  });
  const [isChannelModalOpen, setIsChannelModalOpen] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHydrated = () => {
      try {
        const savedId = appMemoryStore.getItem('masterfx_tv_active_channel_id');
        if (savedId) {
          const found = findTvChannelById(savedId);
          if (found) setCurrentChannel(found);
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
    return () => window.removeEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
  }, []);

  const activeChannel = currentChannel.id;

  // Realtime clock & schedule state
  const [timeState, setTimeState] = useState<WibTimeState>(() => getWibTimeState());

  // Update clock every second
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeState(getWibTimeState());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Subscribe to all channels loaded from /tv_channels_all.json
  useEffect(() => {
    const unsub = subscribeTvChannels((list) => {
      if (list && list.length > 0) {
        setAllChannels(list);
      }
    });
    return unsub;
  }, []);

  const [healthTick, setHealthTick] = useState<number>(0);

  // Subscribe to background health status updates
  useEffect(() => {
    return tvHealthService.subscribe(() => {
      setHealthTick((v) => v + 1);
    });
  }, []);

  // Compute list of verified functioning channels
  const workingChannels = useMemo(() => {
    const list = allChannels.filter((c) => isChannelWorking(c));
    return list.length > 0 ? list : INITIAL_FEATURED_CHANNELS;
  }, [allChannels, healthTick]);

  // Active channel reference to avoid race conditions when switching channels rapidly
  const currentChannelRef = useRef<TvChannelItem>(currentChannel);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  currentChannelRef.current = currentChannel;

  // Real-time dynamic TV Schedule state (strictly fetched via MasterFX Schedule Engine)
  const [scheduleData, setScheduleData] = useState<TvChannelScheduleData | null>(
    () => globalScheduleCache[currentChannel.id] || null
  );
  const [isScheduleLoading, setIsScheduleLoading] = useState<boolean>(true);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const fetchSchedule = useCallback(async (channel: TvChannelItem, isManual = false) => {
    if (isManual) {
      setIsRefreshing(true);
    }
    setIsScheduleLoading(true);
    setScheduleError(null);

    try {
      let endpoint = '';
      const refreshQuery = isManual ? '&refresh=true' : '';
      if (channel.id === 'bloomberg') {
        endpoint = `/api/tv-schedule/bloomberg?id=bloomberg${refreshQuery}`;
      } else if (channel.id === 'aljazeera') {
        endpoint = `/api/tv-schedule/aljazeera?id=aljazeera${refreshQuery}`;
      } else if (channel.id === 'cnbc') {
        endpoint = `/api/tv-schedule/cnbc?id=cnbc${refreshQuery}`;
      } else {
        endpoint = `/api/tv-schedule?name=${encodeURIComponent(channel.name)}&id=${encodeURIComponent(channel.id)}&category=${encodeURIComponent(channel.category || 'general')}&country=${encodeURIComponent(channel.country || '')}${refreshQuery}`;
      }

      const res = await fetch(endpoint);
      const data: TvChannelScheduleData | null = await res.json().catch(() => null);

      if (!res.ok || !data || data.status === 'error' || !data.schedule || data.schedule.length === 0) {
        const errorMsg = data?.error || data?.message || 'Sistem Jadwal MasterFX sedang menyinkronkan data siaran.';
        throw new Error(errorMsg);
      }

      if (!data.channelId) {
        data.channelId = channel.id;
      }
      globalScheduleCache[channel.id] = data;

      // Strictly apply only if the user is still tuned to this channel!
      if (currentChannelRef.current.id === channel.id) {
        setScheduleData(data);
        setScheduleError(null);
        const now = new Date();
        setLastRefreshedAt(
          now.toLocaleTimeString('id-ID', {
            timeZone: 'Asia/Jakarta',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
          }) + ' WIB'
        );
      }
    } catch (err: any) {
      console.warn(`Failed to fetch live schedule for ${channel.name}:`, err);
      if (currentChannelRef.current.id === channel.id) {
        setScheduleData(null);
        setScheduleError(err.message || 'Sistem Jadwal MasterFX sedang menyinkronkan data siaran.');
      }
    } finally {
      if (currentChannelRef.current.id === channel.id) {
        setIsScheduleLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  // Synchronize and auto-fetch schedule whenever current channel changes
  useEffect(() => {
    currentChannelRef.current = currentChannel;
    const cached = globalScheduleCache[currentChannel.id];
    if (cached && cached.channelId === currentChannel.id && cached.schedule && cached.schedule.length > 0) {
      setScheduleData(cached);
      setIsScheduleLoading(false);
      setScheduleError(null);
    } else {
      // Clear out previous channel's schedule immediately and show skeleton!
      setScheduleData(null);
      setIsScheduleLoading(true);
      setScheduleError(null);
      fetchSchedule(currentChannel);
    }
  }, [currentChannel, fetchSchedule]);

  // Pre-fetch and process data for flagship channels immediately on app open and periodically refresh current channel
  useEffect(() => {
    const prefetchAll = async () => {
      const channels = INITIAL_FEATURED_CHANNELS.slice(0, 3);
      await Promise.allSettled(
        channels.map(async (ch) => {
          try {
            const endpoint =
              ch.id === 'bloomberg'
                ? '/api/tv-schedule/bloomberg'
                : ch.id === 'aljazeera'
                ? '/api/tv-schedule/aljazeera'
                : '/api/tv-schedule/cnbc';
            const res = await fetch(endpoint);
            if (res.ok) {
              const data: TvChannelScheduleData = await res.json();
              if (data && data.schedule) {
                if (!data.channelId) data.channelId = ch.id;
                globalScheduleCache[ch.id] = data;
                if (ch.id === currentChannelRef.current.id) {
                  setScheduleData(data);
                  setIsScheduleLoading(false);
                  const now = new Date();
                  setLastRefreshedAt(
                    now.toLocaleTimeString('id-ID', {
                      timeZone: 'Asia/Jakarta',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                      hour12: false,
                    }) + ' WIB'
                  );
                }
              }
            }
          } catch (e) {
            console.warn(`Preload schedule failed for ${ch.id}:`, e);
          }
        })
      );

      // Refresh currently selected channel if not in the first 3
      if (currentChannelRef.current && !['bloomberg', 'aljazeera', 'cnbc'].includes(currentChannelRef.current.id)) {
        fetchSchedule(currentChannelRef.current, false);
      }
    };

    prefetchAll();
    const interval = setInterval(prefetchAll, 30000);
    return () => clearInterval(interval);
  }, [fetchSchedule]);

  // Stream verification and health status: 'checking' | 'active' | 'coming_soon'
  const [streamStatus, setStreamStatus] = useState<'checking' | 'active' | 'coming_soon'>(() => {
    return isChannelComingSoon(currentChannel) ? 'coming_soon' : 'checking';
  });

  // Instant channel switcher: immediately loads cached schedule data with zero lag
  const handleSelectChannel = useCallback((ch: TvChannelItem) => {
    setCurrentChannel(ch);
    currentChannelRef.current = ch;
    try {
      appMemoryStore.setItem('masterfx_tv_active_channel_id', ch.id);
    } catch {
      // ignore
    }
    setHlsError(null);

    if (isChannelComingSoon(ch)) {
      setStreamStatus('coming_soon');
      setIsHlsLoading(false);
      setIsIframeLoading(false);
    } else {
      setStreamStatus('checking');
      if ((ch.type || 'hls') === 'embed') {
        setIsIframeLoading(true);
        setIsHlsLoading(false);
      } else {
        setIsHlsLoading(true);
        setIsIframeLoading(false);
      }
    }

    // A channel selection is a direct user gesture: if user hasn't explicitly muted, ensure audio is ready
    if (!userExplicitlyMutedRef.current) {
      setIsMuted(false);
      if (videoRef.current) {
        videoRef.current.muted = false;
        videoRef.current.volume = volumeRef.current || 1.0;
      }
    }

    const cached = globalScheduleCache[ch.id];
    if (cached && cached.channelId === ch.id && cached.schedule && cached.schedule.length > 0) {
      setScheduleData(cached);
      setIsScheduleLoading(false);
      setScheduleError(null);
      fetchSchedule(ch);
    } else {
      // Clear and show loading skeleton while AI searches internet sources!
      setScheduleData(null);
      setIsScheduleLoading(true);
      setScheduleError(null);
      fetchSchedule(ch);
    }
  }, [fetchSchedule]);

  // CNBC & Embed states
  const [iframeKey, setIframeKey] = useState<number>(0);
  const [isIframeLoading, setIsIframeLoading] = useState<boolean>(() => {
    return !isChannelComingSoon(currentChannel) && currentChannel.type === 'embed';
  });

  // HLS Player states & Audio refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const userExplicitlyMutedRef = useRef<boolean>(false);
  const volumeRef = useRef<number>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(true);
  const [volume, setVolume] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isHlsLoading, setIsHlsLoading] = useState<boolean>(() => {
    return !isChannelComingSoon(currentChannel) && (currentChannel.type || 'hls') === 'hls';
  });
  const [hlsError, setHlsError] = useState<string | null>(null);
  const [hlsLevels, setHlsLevels] = useState<{ id: number; height: number; bitrate: number }[]>([]);
  const [currentLevel, setCurrentLevel] = useState<number>(-1); // -1 = auto
  const [showQualityMenu, setShowQualityMenu] = useState<boolean>(false);
  const [streamInfo, setStreamInfo] = useState<string>('Live Stream');

  const currentConfig = useMemo(() => ({
    id: currentChannel.id,
    name: currentChannel.name,
    shortName: currentChannel.shortName || currentChannel.name,
    badge: currentChannel.badge || 'Live HD',
    badgeColor: currentChannel.badgeColor || '#ff4600',
    flag: currentChannel.country || 'ID',
    country: currentChannel.country || 'ID',
    desc: currentChannel.desc,
    type: currentChannel.type || 'hls',
    primaryUrl: currentChannel.streamUrl,
    fallbackUrl: currentChannel.fallbackUrl,
  }), [currentChannel]);

  // Auto pause/resume when switching tabs
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (!isActiveTab) {
      if (!videoEl.paused) {
        videoEl.pause();
        setIsPlaying(false);
      }
      if (hlsRef.current) {
        hlsRef.current.stopLoad();
      }
    } else {
      if (hlsRef.current && currentConfig.type === 'hls') {
        hlsRef.current.startLoad();
      }
      if (videoEl.paused && currentConfig.type === 'hls') {
        videoEl.play().then(() => setIsPlaying(true)).catch(() => {});
      }
    }
  }, [isActiveTab, currentConfig.type]);

  // Initialize HLS for HLS-based channels
  useEffect(() => {
    if (!isActiveTab) {
      if (hlsRef.current) {
        hlsRef.current.stopLoad();
      }
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
        setIsPlaying(false);
      }
      return;
    }

    if (isChannelComingSoon(currentChannel)) {
      setStreamStatus('coming_soon');
      setIsHlsLoading(false);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      return;
    }

    if (currentConfig.type !== 'hls') {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      return;
    }

    const videoEl = videoRef.current;
    if (!videoEl) return;

    setIsHlsLoading(true);
    setHlsError(null);
    setStreamStatus('checking');

    // Start with muted = true on video element so browser autoplay is 100% accepted without any delay
    videoEl.muted = true;
    videoEl.defaultMuted = true;
    videoEl.volume = volumeRef.current || 1.0;
    videoEl.playsInline = true;
    videoEl.setAttribute('playsinline', 'true');
    videoEl.setAttribute('webkit-playsinline', 'true');

    const streamUrl = getChannelStreamUrl(currentChannel) || currentConfig.primaryUrl;
    let fallbackAttempted = false;

    const initHls = (urlToLoad: string) => {
      let stallTimer: NodeJS.Timeout | null = null;

      const clearStallTimer = () => {
        if (stallTimer) {
          clearTimeout(stallTimer);
          stallTimer = null;
        }
      };

      const handleVideoReady = () => {
        setIsHlsLoading(false);
        setHlsError(null);
        setStreamStatus('active');
        markChannelStatus(currentChannel.id, true);
        clearStallTimer();
      };

      const handleVideoError = () => {
        console.warn('[Video] Playback error encountered for channel:', currentChannel.name);
        clearStallTimer();
        if (!fallbackAttempted && currentConfig.fallbackUrl) {
          fallbackAttempted = true;
          console.info('[HLS] Playback error, trying fallback...', currentConfig.fallbackUrl);
          if (hlsRef.current) {
            hlsRef.current.loadSource(currentConfig.fallbackUrl);
            hlsRef.current.startLoad();
          }
          return;
        }
        setIsHlsLoading(false);
        setHlsError('Siaran sedang tidak dapat dimuat atau sedang offline. Silakan coba muat ulang.');
      };

      videoEl.addEventListener('playing', handleVideoReady);
      videoEl.addEventListener('canplay', handleVideoReady);
      videoEl.addEventListener('loadeddata', handleVideoReady);
      videoEl.addEventListener('error', handleVideoError);

      // 10-second safety stall timer: if stream cannot connect or provide frames, try fallback
      stallTimer = setTimeout(() => {
        if (videoEl.paused && !fallbackAttempted && currentConfig.fallbackUrl) {
          fallbackAttempted = true;
          console.info('[HLS] Stream loading stalled, trying fallback...', currentConfig.fallbackUrl);
          if (hlsRef.current) {
            hlsRef.current.loadSource(currentConfig.fallbackUrl);
            hlsRef.current.startLoad();
          }
        } else if (videoEl.paused && videoEl.readyState < 2) {
          setIsHlsLoading(false);
          if (!isPlaying) {
            setHlsError('Memuat siaran memakan waktu lama. Silakan periksa koneksi atau muat ulang.');
          }
        }
      }, 10000);

      if (Hls.isSupported()) {
        if (hlsRef.current) {
          hlsRef.current.destroy();
        }

        const hls = new Hls({
          enableWorker: true,
          autoStartLoad: true,
          lowLatencyMode: true,
          backBufferLength: 60,
          maxBufferLength: 30,
          startLevel: -1, // adaptive start
          capLevelToPlayerSize: true,
          manifestLoadingTimeOut: 6000,
          manifestLoadingMaxRetry: 2,
          levelLoadingTimeOut: 6000,
          levelLoadingMaxRetry: 2,
          fragLoadingTimeOut: 8000,
          fragLoadingMaxRetry: 2,
        });

        hls.attachMedia(videoEl);

        hls.on(Hls.Events.MEDIA_ATTACHED, () => {
          hls.loadSource(urlToLoad);
        });

        // Ensure audio track is active and properly mapped
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_, data) => {
          if (data.audioTracks && data.audioTracks.length > 0) {
            if (hls.audioTrack < 0 || hls.audioTrack >= data.audioTracks.length) {
              hls.audioTrack = 0;
            }
          }
        });

        hls.on(Hls.Events.MANIFEST_PARSED, (_, data) => {
          setHlsError(null);
          clearStallTimer();
          const levels = data.levels.map((lvl, index) => ({
            id: index,
            height: lvl.height,
            bitrate: lvl.bitrate,
          }));
          setHlsLevels(levels);
          setStreamInfo('1080p HD Live');

          // Attempt playback with sound first if user has not explicitly muted
          if (userExplicitlyMutedRef.current) {
            videoEl.muted = true;
            setIsMuted(true);
            const playPromise = videoEl.play();
            if (playPromise !== undefined) {
              playPromise.then(() => {
                setIsPlaying(true);
                setIsHlsLoading(false);
                setStreamStatus('active');
              }).catch(() => {
                setIsPlaying(false);
                setIsHlsLoading(false);
              });
            }
          } else {
            videoEl.muted = false;
            videoEl.volume = volumeRef.current || 1.0;
            const playPromise = videoEl.play();
            if (playPromise !== undefined) {
              playPromise.then(() => {
                setIsPlaying(true);
                setIsMuted(false);
                setIsHlsLoading(false);
                setStreamStatus('active');
              }).catch((err) => {
                // Browser autoplay policy restricted audio; fallback to muted autoplay
                console.info('[Live TV] Autoplay with sound restricted, starting muted:', err);
                videoEl.muted = true;
                setIsMuted(true);
                videoEl.play().then(() => {
                  setIsPlaying(true);
                  setIsHlsLoading(false);
                  setStreamStatus('active');
                }).catch(() => {
                  setIsPlaying(false);
                  setIsHlsLoading(false);
                });
              });
            }
          }
        });

        hls.on(Hls.Events.FRAG_LOADED, () => {
          setIsHlsLoading(false);
          setStreamStatus('active');
          clearStallTimer();
        });

        hls.on(Hls.Events.FRAG_BUFFERED, () => {
          setIsHlsLoading(false);
          setStreamStatus('active');
          clearStallTimer();
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => {
          const level = hls.levels[data.level];
          if (level) {
            setStreamInfo(`${level.height}p Live`);
          }
        });

        hls.on(Hls.Events.ERROR, (_, data) => {
          console.warn('[HLS.js Event]', data.type, data.details, data.fatal);
          if (data.fatal) {
            switch (data.type) {
              case Hls.ErrorTypes.NETWORK_ERROR:
                if (!fallbackAttempted && currentConfig.fallbackUrl) {
                  fallbackAttempted = true;
                  console.info('Switching to manifest fallback...', currentConfig.fallbackUrl);
                  hls.loadSource(currentConfig.fallbackUrl);
                  hls.startLoad();
                } else {
                  console.warn('Hls fatal network error');
                  setHlsError('Gagal memuat sinyal siaran. Silakan coba muat ulang.');
                  setIsHlsLoading(false);
                  clearStallTimer();
                }
                break;
              case Hls.ErrorTypes.MEDIA_ERROR:
                hls.recoverMediaError();
                break;
              default:
                console.warn('Hls fatal error');
                setHlsError('Terjadi kendala pada pemutaran siaran. Silakan coba muat ulang.');
                setIsHlsLoading(false);
                clearStallTimer();
                break;
            }
          }
        });

        hlsRef.current = hls;
      } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
        // Native HLS for Safari (iOS / macOS)
        videoEl.src = streamUrl;
        videoEl.load();
        videoEl.addEventListener('loadedmetadata', () => {
          setIsHlsLoading(false);
          setHlsError(null);
          setStreamStatus('active');
          clearStallTimer();
          if (userExplicitlyMutedRef.current) {
            videoEl.muted = true;
            setIsMuted(true);
            videoEl.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
          } else {
            videoEl.muted = false;
            videoEl.volume = volumeRef.current || 1.0;
            videoEl.play().then(() => {
              setIsPlaying(true);
              setIsMuted(false);
            }).catch(() => {
              videoEl.muted = true;
              setIsMuted(true);
              videoEl.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
            });
          }
        });
        videoEl.addEventListener('error', () => {
          if (!fallbackAttempted && currentConfig.fallbackUrl) {
            fallbackAttempted = true;
            videoEl.src = currentConfig.fallbackUrl;
            videoEl.load();
          } else {
            console.warn('Native HLS error, setting coming_soon status');
            setStreamStatus('coming_soon');
            setIsHlsLoading(false);
            clearStallTimer();
          }
        });
      } else {
        setStreamStatus('coming_soon');
        setIsHlsLoading(false);
        clearStallTimer();
      }

      return () => {
        clearStallTimer();
        videoEl.removeEventListener('playing', handleVideoReady);
        videoEl.removeEventListener('canplay', handleVideoReady);
        videoEl.removeEventListener('loadeddata', handleVideoReady);
        videoEl.removeEventListener('error', handleVideoError);
      };
    };

    const cleanupListeners = initHls(streamUrl);

    return () => {
      if (cleanupListeners) cleanupListeners();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [isActiveTab, currentChannel, iframeKey, currentConfig]);

  // Embed stream handling (CNBC, etc.)
  useEffect(() => {
    if (!isActiveTab || currentConfig.type !== 'embed') return;

    if (isChannelComingSoon(currentChannel)) {
      setStreamStatus('coming_soon');
      setIsIframeLoading(false);
      return;
    }

    setStreamStatus('checking');
    setIsIframeLoading(true);
    const fallbackTimer = setTimeout(() => {
      setIsIframeLoading(false);
      setStreamStatus('active');
    }, 9000);
    return () => clearTimeout(fallbackTimer);
  }, [isActiveTab, currentChannel, currentConfig.type, iframeKey]);

  // Auto unmute audio on first user gesture (click, tap, touch, keypress) if previously muted by browser autoplay policy
  useEffect(() => {
    const handleUserGestureUnlock = () => {
      if (!isActiveTab) return; // Prevent TV activation outside TV menu
      const video = videoRef.current;
      if (video && !userExplicitlyMutedRef.current && (video.muted || isMuted)) {
        video.muted = false;
        video.volume = volumeRef.current || 1.0;
        setIsMuted(false);
        if (video.paused && streamStatus === 'active') {
          video.play().catch(() => {});
        }
      }
    };

    const gestureEvents = ['pointerdown', 'touchstart', 'click', 'keydown'];
    gestureEvents.forEach((evt) => {
      window.addEventListener(evt, handleUserGestureUnlock, { passive: true, capture: true });
    });

    return () => {
      gestureEvents.forEach((evt) => {
        window.removeEventListener(evt, handleUserGestureUnlock, { capture: true });
      });
    };
  }, [isActiveTab, isMuted, streamStatus]);

  // Video event handlers
  const handleTogglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (!userExplicitlyMutedRef.current) {
        video.muted = false;
        video.volume = volumeRef.current || 1.0;
        setIsMuted(false);
      }
      video.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      video.pause();
      setIsPlaying(false);
    }
  }, []);

  // Clicking on video player: if muted, un-mutes immediately with sound; otherwise toggles play/pause
  const handleVideoClick = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.muted || isMuted) {
      video.muted = false;
      video.volume = volumeRef.current || 1.0;
      setIsMuted(false);
      userExplicitlyMutedRef.current = false;
      if (video.paused) {
        video.play().then(() => setIsPlaying(true)).catch(() => {});
      }
      return;
    }
    handleTogglePlay();
  }, [isMuted, handleTogglePlay]);

  const handleToggleMute = useCallback((e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
    userExplicitlyMutedRef.current = nextMuted;
    if (!nextMuted) {
      const targetVol = volumeRef.current > 0 ? volumeRef.current : 1.0;
      video.volume = targetVol;
      setVolume(targetVol);
      volumeRef.current = targetVol;
      if (video.paused) {
        video.play().catch(() => {});
      }
    }
  }, []);

  const handleVolumeChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    volumeRef.current = val;
    const video = videoRef.current;
    if (video) {
      video.volume = val;
      if (val > 0) {
        video.muted = false;
        setIsMuted(false);
        userExplicitlyMutedRef.current = false;
      } else {
        video.muted = true;
        setIsMuted(true);
        userExplicitlyMutedRef.current = true;
      }
    }
  }, []);

  const handleSelectQuality = useCallback((lvlIndex: number) => {
    if (hlsRef.current) {
      hlsRef.current.currentLevel = lvlIndex;
      setCurrentLevel(lvlIndex);
    }
    setShowQualityMenu(false);
  }, []);

  const handleTogglePiP = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await video.requestPictureInPicture();
      }
    } catch (err) {
      console.warn('PiP error:', err);
    }
  }, []);

  const handleReload = useCallback(() => {
    if (isChannelComingSoon(currentChannel)) {
      setStreamStatus('coming_soon');
      return;
    }
    setStreamStatus('checking');
    if (currentConfig.type === 'hls') {
      setIsHlsLoading(true);
      setHlsError(null);
      setIframeKey((prev) => prev + 1);
      fetchSchedule(currentChannel, true);
    } else {
      setIsIframeLoading(true);
      setIframeKey((prev) => prev + 1);
      fetchSchedule(currentChannel, true);
    }
  }, [currentChannel, currentConfig.type, fetchSchedule]);

  const handleToggleFullscreen = useCallback(() => {
    if (!playerContainerRef.current) return;

    if (!document.fullscreenElement) {
      playerContainerRef.current.requestFullscreen?.().then(() => {
        setIsFullscreen(true);
      }).catch((err) => {
        console.warn('Fullscreen error:', err);
      });
    } else {
      document.exitFullscreen?.().then(() => {
        setIsFullscreen(false);
      }).catch((err) => {
        console.warn('Exit fullscreen error:', err);
      });
    }
  }, []);

  return (
    <div className="w-full h-full relative overflow-hidden bg-[#ffffff] dark:bg-[#131722] font-['Plus_Jakarta_Sans',sans-serif]">
    <div
      id="live_tv_page_view"
      ref={scrollContainerRef}
      className="w-full h-full flex flex-col overflow-y-auto overscroll-y-contain relative"
      style={{
        WebkitOverflowScrolling: 'touch',
        touchAction: 'pan-y',
      }}
    >
      {/* Top Floating Split-Capsule Header */}
      {!hideHeader && (
        <header className="pointer-events-none fixed top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-4xl lg:max-w-6xl mx-auto w-full flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0">
              <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                <Tv className="w-[18px] h-[18px]" />
              </div>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                  STREAMING RESMI
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight">
                  SIARAN TV
                </h1>
              </div>
            </div>

            {/* Right Floating Status Pill (Only when visible) */}
            {streamStatus === 'coming_soon' && (
              <span className="pointer-events-auto relative inline-flex items-center gap-1.5 h-[50px] px-4 rounded-full fintech-capsule text-[10px] font-mono-num font-bold text-[#d97706] dark:text-amber-400 uppercase shrink-0">
                <Clock className="w-3.5 h-3.5 text-[#d97706] dark:text-amber-400" />
                <span>Coming Soon</span>
              </span>
            )}
            {streamStatus === 'checking' && (
              <span className="pointer-events-auto relative inline-flex items-center gap-1.5 h-[50px] px-4 rounded-full fintech-capsule text-[10px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] uppercase shrink-0 mfx-btn-skeleton !opacity-95">
                <RefreshCw className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                <span>Cek Sinyal</span>
              </span>
            )}
          </div>
        </header>
      )}

      {/* Main Body */}
      <div className={`flex-1 px-3 sm:px-6 ${hideHeader && topTabsSlot ? 'pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(68px+max(10px,env(safe-area-inset-top,10px)))] pb-28 sm:pb-28 max-w-4xl lg:max-w-6xl' : hideHeader ? 'pt-[calc(108px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(112px+max(10px,env(safe-area-inset-top,10px)))] pb-28 sm:pb-28 max-w-4xl lg:max-w-6xl' : 'pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))] pb-64 sm:pb-72 max-w-4xl lg:max-w-6xl'} w-full mx-auto flex flex-col gap-3.5 sm:gap-4`}>
        {topTabsSlot && (
          <div className="w-full shrink-0">{topTabsSlot}</div>
        )}
        {/* Info Saluran yang Sedang Diputar (Simetris & Rapi) */}
        <div className="w-full fintech-card rounded-2xl px-3 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {/* Logo Frame */}
            <div className="w-11 h-11 sm:w-12 sm:h-12 fintech-subcard rounded-xl flex items-center justify-center p-1.5 shrink-0">
              <UniversalTvChannelLogo channel={currentChannel} className="h-5 sm:h-6 w-auto max-w-full max-h-full" />
            </div>
            {/* Metadata Saluran yang Sedang Diputar */}
            <div className="min-w-0 flex flex-col justify-center text-left">
              <span className="text-[9.5px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-1 truncate">
                {currentChannel.country} • {currentChannel.categoryLabel || currentChannel.category || 'Nasional'}
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-[#131722] dark:text-[#e5e5e5] uppercase tracking-tight break-words leading-tight">
                  {currentChannel.name}
                </h2>
                {streamStatus === 'coming_soon' ? (
                  <span className="inline-flex items-center gap-1 text-[9px] font-mono-num font-black text-[#d97706] dark:text-amber-400 uppercase tracking-wider fintech-badge rounded-md px-1.5 py-0.5 shrink-0 leading-none">
                    <Clock className="w-2.5 h-2.5 text-[#d97706] dark:text-amber-400" />
                    COMING SOON
                  </span>
                ) : streamStatus === 'checking' ? (
                  <span className="inline-flex items-center gap-1 text-[9px] font-mono-num font-black text-[#ea580c] dark:text-[#fb923c] uppercase tracking-wider fintech-badge rounded-md px-1.5 py-0.5 shrink-0 leading-none mfx-btn-skeleton !opacity-95">
                    <RefreshCw className="w-2.5 h-2.5 text-[#ea580c] dark:text-[#fb923c]" />
                    CEK SINYAL
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[9px] font-mono-num font-black uppercase tracking-wider fintech-badge-green rounded-md px-1.5 py-0.5 shrink-0 leading-none">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#059669] dark:bg-[#34d399]" />
                    ONLINE AKTIF
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Tombol Ganti Saluran */}
          <button
            type="button"
            onClick={() => setIsChannelModalOpen(true)}
            className={`flex items-center gap-1.5 px-3 py-2 ${BTN_PRIMARY_FINTECH} rounded-xl text-xs font-bold cursor-pointer transition-colors shrink-0 active:scale-95`}
            title="Buka Daftar Semua Saluran TV"
          >
            <Tv className="w-3.5 h-3.5" />
            <span>Ganti Saluran</span>
          </button>
        </div>

        {/* TV Player Card Container */}
        <div
          ref={playerContainerRef}
          id="tv_player_wrapper"
          className="relative w-full bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-2xl overflow-hidden flex flex-col group"
        >
          {/* Responsive Aspect Stage */}
          <div className={`relative w-full ${streamStatus === 'coming_soon' ? 'min-h-[250px] sm:min-h-[270px]' : 'aspect-video'} bg-[#f0f0f0] dark:bg-[#131722] flex items-center justify-center overflow-hidden`}>
            {/* COMING SOON DISPLAY */}
            {streamStatus === 'coming_soon' && (
              <div className="w-full h-full min-h-[250px] sm:min-h-[270px] bg-[#ffffff] dark:bg-[#1e222d] flex flex-col items-center justify-center p-4 sm:p-6 text-center relative z-20">
                <div className="relative z-10 flex flex-col items-center max-w-md w-full my-auto">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md fintech-badge-amber text-[10.5px] font-mono-num font-black uppercase tracking-wider mb-2">
                    <Clock className="w-3.5 h-3.5" />
                    <span>COMING SOON</span>
                  </div>

                  <h3 className="text-base sm:text-lg font-black font-sans text-[#131722] dark:text-[#e5e5e5] uppercase tracking-tight mb-1 text-center truncate max-w-full">
                    {currentConfig.name}
                  </h3>

                  <p className="text-xs text-[#525252] dark:text-[#8a8a8a] font-medium leading-relaxed mb-3.5 text-center max-w-sm px-2">
                    Saluran siaran ini sedang tidak aktif. Segera hadir kembali. Silakan tonton siaran aktif lainnya.
                  </p>

                  <div className="flex items-center justify-center gap-2 mb-3.5">
                    <button
                      type="button"
                      onClick={() => setIsChannelModalOpen(true)}
                      className={`flex items-center gap-1.5 px-3.5 py-1.5 ${BTN_PRIMARY_FINTECH} rounded-xl text-xs font-bold cursor-pointer transition-all`}
                    >
                      <Tv className="w-3.5 h-3.5" />
                      <span>Pilih Saluran Aktif</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleReload}
                      className="flex items-center gap-1.5 px-3 py-1.5 fintech-pill-inactive rounded-xl text-xs font-bold cursor-pointer transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                      <span>Cek Lagi</span>
                    </button>
                  </div>

                  {/* Rekomendasi Saluran Siaran Aktif */}
                  <div className="w-full pt-2.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] flex flex-col items-center">
                    <span className="text-[9.5px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] tracking-wider uppercase mb-1.5">
                      Saluran Siaran Aktif:
                    </span>
                    <div className="flex items-center justify-center gap-1.5 flex-wrap">
                      {['bloomberg', 'cnbc', 'tvri_nasional', 'metrotv'].map((recId) => {
                        const ch = allChannels.find((c) => c.id === recId) || INITIAL_FEATURED_CHANNELS.find((c) => c.id === recId);
                        if (!ch) return null;
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => handleSelectChannel(ch)}
                            className="px-2.5 py-1 fintech-pill-inactive hover:text-[#ea580c] dark:hover:text-[#fb923c] text-[10px] font-bold rounded-lg cursor-pointer transition-colors"
                          >
                            {ch.shortName || ch.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* HLS STREAM PLAYER (BLOOMBERG & AL JAZEERA) */}
            {streamStatus !== 'coming_soon' && currentConfig.type === 'hls' && (
              <>
                {hlsError && (
                  <div className="absolute inset-0 bg-[#ffffff]/95 dark:bg-[#131722]/95 flex flex-col items-center justify-center gap-3 z-20 text-[#131722] dark:text-[#e5e5e5] p-4 text-center">
                    <AlertCircle className="w-8 h-8 text-[#dc2626]" />
                    <p className="text-xs text-[#525252] dark:text-[#e5e5e5] max-w-md">{hlsError}</p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleReload}
                        className={`px-3.5 py-1.5 ${BTN_PRIMARY_FINTECH} rounded-xl text-xs font-bold cursor-pointer transition-all`}
                      >
                        Muat Ulang Siaran
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsChannelModalOpen(true)}
                        className="px-3.5 py-1.5 fintech-pill-inactive rounded-xl text-xs font-bold cursor-pointer transition-colors"
                      >
                        Pilih Saluran Lain
                      </button>
                    </div>
                  </div>
                )}

                <video
                  ref={videoRef}
                  id="hls_live_video"
                  autoPlay
                  playsInline
                  muted={isMuted}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onPlaying={() => {
                    setIsPlaying(true);
                    setIsHlsLoading(false);
                    setStreamStatus('active');
                  }}
                  onCanPlay={() => {
                    setIsHlsLoading(false);
                    setStreamStatus('active');
                  }}
                  onWaiting={() => {
                    // Seamless non-blocking playback without loading overlay interruption
                  }}
                  onVolumeChange={() => {
                    if (videoRef.current) {
                      setIsMuted(videoRef.current.muted);
                      setVolume(videoRef.current.volume);
                      if (!videoRef.current.muted && videoRef.current.volume > 0) {
                        volumeRef.current = videoRef.current.volume;
                      }
                    }
                  }}
                  className="w-full h-full object-contain cursor-pointer"
                  onClick={handleVideoClick}
                />

                {/* Centered Play Button when paused / waiting to start */}
                {!isPlaying && !hlsError && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const video = videoRef.current;
                      if (!video) return;
                      video.muted = false;
                      video.volume = volumeRef.current || 1.0;
                      setIsMuted(false);
                      userExplicitlyMutedRef.current = false;
                      video.play().then(() => setIsPlaying(true)).catch(() => {
                        video.muted = true;
                        setIsMuted(true);
                        video.play().then(() => setIsPlaying(true)).catch(() => {});
                      });
                    }}
                    className="absolute inset-0 flex items-center justify-center bg-[#f0f0f0]/45 dark:bg-black/30 z-10 cursor-pointer group/playbtn transition-colors hover:bg-[#f0f0f0]/30 dark:hover:bg-black/20"
                    title="Klik untuk Putar Siaran Langsung"
                  >
                    <div className="w-14 h-14 rounded-2xl fintech-capsule text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] flex items-center justify-center transition-all group-hover/playbtn:scale-105">
                      <Play className="w-6 h-6 ml-0.5" />
                    </div>
                  </button>
                )}

                {/* Unmute Prompt Banner if playing muted */}
                {isPlaying && isMuted && (
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    className="absolute top-3 left-3 z-30 px-3 py-1.5 fintech-capsule hover:border-[#ea580c] text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] rounded-xl text-xs font-bold border border-[#ea580c]/60 flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <VolumeX className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                    <span>Klik untuk Bunyikan Suara</span>
                  </button>
                )}

                {/* Custom Overlay Controls on hover/focus */}
                <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent p-2 sm:p-3 flex items-center justify-between gap-2 z-20 opacity-0 group-hover:opacity-100 transition-opacity">
                  <div className="flex items-center gap-2">
                    {/* Play / Pause */}
                    <button
                      type="button"
                      onClick={handleTogglePlay}
                      className="w-7 h-7 bg-transparent text-[#ffffff] hover:text-[#fb923c] flex items-center justify-center rounded-lg transition-colors cursor-pointer"
                      title={isPlaying ? 'Jeda' : 'Putar'}
                    >
                      {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                    </button>

                    {/* Mute / Unmute */}
                    <button
                      type="button"
                      onClick={handleToggleMute}
                      className="w-7 h-7 bg-transparent text-[#ffffff] hover:text-[#fb923c] flex items-center justify-center rounded-lg transition-colors cursor-pointer"
                      title={isMuted ? 'Nyalakan Suara' : 'Bisukan Suara'}
                    >
                      {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>

                    {/* Volume Slider */}
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={isMuted ? 0 : volume}
                      onChange={handleVolumeChange}
                      className="w-16 sm:w-20 accent-[#ea580c] cursor-pointer h-1 bg-[#ffffff]/30 rounded-lg hidden sm:block"
                    />

                    {/* Live Indicator */}
                    <div className="flex items-center gap-1.5 ml-1 px-2 py-0.5 rounded-md bg-[#dc2626] text-[#ffffff] text-[9px] font-mono-num font-black uppercase">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#ffffff]" />
                      LIVE
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Quality Selector (if levels available) */}
                    {hlsLevels.length > 0 && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setShowQualityMenu((prev) => !prev)}
                          className="h-7 px-2 bg-transparent text-[#ffffff] hover:text-[#fb923c] flex items-center gap-1 text-[10px] font-mono-num font-bold rounded-lg transition-colors cursor-pointer"
                          title="Pilih Kualitas Video"
                        >
                          <Sliders className="w-3 h-3" />
                          <span>{currentLevel === -1 ? 'Auto' : `${hlsLevels[currentLevel]?.height}p`}</span>
                        </button>

                        {showQualityMenu && (
                          <div className="absolute bottom-full right-0 mb-1.5 w-32 fintech-popover rounded-xl py-1 z-30 flex flex-col overflow-hidden">
                            <button
                              type="button"
                              onClick={() => handleSelectQuality(-1)}
                              className={`px-2.5 py-1.5 text-[10px] font-mono-num flex items-center justify-between text-left cursor-pointer bg-transparent transition-colors ${
                                currentLevel === -1 ? 'text-[#ea580c] dark:text-[#fb923c] font-bold' : 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                              }`}
                            >
                              <span>Auto (Adaptive)</span>
                              {currentLevel === -1 && <Check className="w-3 h-3" />}
                            </button>
                            {hlsLevels.map((lvl) => (
                              <button
                                key={lvl.id}
                                type="button"
                                onClick={() => handleSelectQuality(lvl.id)}
                                className={`px-2.5 py-1.5 text-[10px] font-mono-num flex items-center justify-between text-left cursor-pointer bg-transparent transition-colors ${
                                  currentLevel === lvl.id ? 'text-[#ea580c] dark:text-[#fb923c] font-bold' : 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                                }`}
                              >
                                <span>{lvl.height}p HD</span>
                                {currentLevel === lvl.id && <Check className="w-3 h-3" />}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Picture-in-Picture */}
                    <button
                      type="button"
                      onClick={handleTogglePiP}
                      className="w-7 h-7 bg-transparent text-[#ffffff] hover:text-[#fb923c] flex items-center justify-center rounded-lg transition-colors cursor-pointer hidden sm:flex"
                      title="Picture-in-Picture"
                    >
                      <PictureInPicture className="w-3.5 h-3.5" />
                    </button>

                    {/* Fullscreen */}
                    <button
                      type="button"
                      onClick={handleToggleFullscreen}
                      className="w-7 h-7 bg-transparent text-[#ffffff] hover:text-[#fb923c] flex items-center justify-center rounded-lg transition-colors cursor-pointer"
                      title={isFullscreen ? 'Keluar Fullscreen' : 'Layar Penuh'}
                    >
                      {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* STREAM PLAYER SKELETON OVERLAY WHILE BUFFERING / CONNECTING */}
            {streamStatus !== 'coming_soon' &&
              !hlsError &&
              (streamStatus === 'checking' ||
                (currentConfig.type === 'hls' && isHlsLoading) ||
                (currentConfig.type === 'embed' && isIframeLoading)) && (
                <div className="absolute inset-0 z-30 pointer-events-none">
                  <LiveTvPlayerSkeleton />
                </div>
              )}

            {/* EMBED STREAM PLAYER (CNBC INDONESIA, ETC.) */}
            {isActiveTab && streamStatus !== 'coming_soon' && currentConfig.type === 'embed' && (
              <iframe
                key={`${currentConfig.id}_${iframeKey}`}
                id={`embed_player_${currentConfig.id}`}
                src={currentConfig.primaryUrl}
                title={`${currentConfig.name} Live Streaming`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; camera; microphone"
                allowFullScreen
                referrerPolicy="no-referrer"
                onLoad={() => {
                  setIsIframeLoading(false);
                  setStreamStatus('active');
                }}
                className="w-full h-full border-0 absolute inset-0 z-20"
              />
            )}
          </div>
        </div>

        {/* Program Schedule & Channel Profile (Real-time Auto-Updating Official Broadcasts) */}
        {(() => {
          // Verify that scheduleData strictly matches the currently selected channel!
          const isChannelMatch = Boolean(
            scheduleData &&
            (!scheduleData.channelId || scheduleData.channelId === currentChannel.id ||
              scheduleData.channelName?.toLowerCase().includes(currentChannel.name.toLowerCase()) ||
              currentChannel.name.toLowerCase().includes(scheduleData.channelName?.toLowerCase() || ''))
          );

          const displayedSchedule = (isChannelMatch && scheduleData) ? scheduleData.schedule || [] : [];

          const liveMatch = calculateLiveProgram(
            displayedSchedule,
            timeState.minutesOfDay,
            timeState.secondsOfDay
          );

          // Authoritative current live show and next show:
          // Prioritize liveMatch.currentProgram as it is calculated against the exact real-time clock.
          // Fallback to scheduleData?.liveShow only if liveMatch did not find a match.
          const currentProgram = liveMatch.currentProgram || (isChannelMatch ? scheduleData?.liveShow : null) || displayedSchedule[0] || null;
          const nextProgram = liveMatch.nextProgram || (isChannelMatch ? scheduleData?.nextShow : null) || (displayedSchedule.length > 1 ? displayedSchedule[1] : null);

          const currentIdx = currentProgram
            ? displayedSchedule.findIndex((p) => p.id === currentProgram.id)
            : -1;

          // Annotate each show with STRICT single-live and completion state
          const annotatedSchedule = displayedSchedule.map((prog, idx) => {
            // Exactly and strictly ONLY the single currentProgram is LIVE!
            const isCurrentlyLive = Boolean(currentProgram && prog.id === currentProgram.id);

            let isCompleted = false;
            if (!isCurrentlyLive) {
              if (prog.endIso) {
                isCompleted = new Date(prog.endIso).getTime() <= Date.now();
              } else if (currentIdx >= 0) {
                isCompleted = idx < currentIdx;
              } else if (typeof prog.isPast === 'boolean') {
                isCompleted = prog.isPast;
              } else if (prog.endHour > 0) {
                isCompleted = timeState.minutesOfDay >= prog.endHour * 60 + prog.endMinute;
              }
            }

            return {
              ...prog,
              isCurrentlyLive,
              isCompleted,
            };
          });

          // Filter agar jadwal HANYA menampilkan program yang akan datang saja:
          // 1. Program yang sudah selesai ditayangkan (isCompleted) difilter sepenuhnya.
          // 2. Program yang sedang tayang (isCurrentlyLive) sudah ditampilkan secara lengkap di kartu "ON AIR SEKARANG" di atas,
          //    sehingga daftar jadwal di bawah ini hanya memuat program-program siaran yang akan datang.
          const upcomingSchedule = annotatedSchedule.filter(
            (p) => !p.isCompleted && (currentProgram ? p.id !== currentProgram.id : true)
          );

          return (
            <div className="fintech-card rounded-2xl p-3 sm:p-4 space-y-3.5">
              {/* Header & Symmetrical Dual Timezone Live Clock */}
              <div className="flex flex-col gap-2.5 border-b border-[#e5e5e5] dark:border-[#2a2e39] pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-8 h-8 flex items-center justify-center rounded-xl border shrink-0 ${BTN_ACTIVE_FINTECH}`}>
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-xs sm:text-sm font-black text-[#131722] dark:text-[#e5e5e5] uppercase tracking-tight break-words">
                        Jadwal Siaran Resmi {currentConfig.name}
                      </h2>
                      <div className="text-[10.5px] text-[#737373] dark:text-[#8a8a8a] font-medium flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-[#131722] dark:text-[#e5e5e5]">{timeState.dateStringWib}</span>
                        {lastRefreshedAt && (
                          <>
                            <span className="text-[#e5e5e5] dark:text-[#363a45]">•</span>
                            <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                              Sync: {lastRefreshedAt}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Refresh Button */}
                  <button
                    type="button"
                    onClick={() => fetchSchedule(currentChannel, true)}
                    disabled={isRefreshing || isScheduleLoading}
                    className={`p-1.5 sm:px-2.5 sm:py-1.5 fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5] rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${(isRefreshing || isScheduleLoading) ? 'mfx-btn-skeleton !opacity-95' : ''}`}
                    title="Perbarui Jadwal Realtime"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                    <span className="hidden sm:inline">Segarkan</span>
                  </button>
                </div>

                {/* Symmetrical Dual Clock Banner (Equal 2 Columns) */}
                <div className="grid grid-cols-2 gap-2 w-full font-mono-num text-xs">
                  <div className="flex items-center justify-center gap-1.5 fintech-subcard rounded-xl px-3 py-1.5">
                    <span className="text-[9.5px] font-bold text-[#737373] dark:text-[#8a8a8a] uppercase">WIB (JKT):</span>
                    <span className="font-black text-[#131722] dark:text-[#e5e5e5] text-xs sm:text-sm">
                      {timeState.timeStringWib}
                    </span>
                  </div>
                  <div className="flex items-center justify-center gap-1.5 fintech-subcard rounded-xl px-3 py-1.5">
                    <span className="text-[9.5px] font-bold text-[#737373] dark:text-[#8a8a8a] uppercase">US ET (NY):</span>
                    <span className="font-bold text-[#ea580c] dark:text-[#fb923c] text-[11px] sm:text-xs">
                      {timeState.timeStringEt}
                    </span>
                  </div>
                </div>
              </div>

              {/* Loading Skeleton */}
              {(isScheduleLoading || !isChannelMatch || !scheduleData || displayedSchedule.length === 0) && !scheduleError && (
                <TvScheduleSkeleton />
              )}

              {/* MasterFX Schedule Synchronization Card */}
              {scheduleError && (!scheduleData || displayedSchedule.length === 0) && (
                <div className="p-4 fintech-subcard rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 fintech-card rounded-xl flex items-center justify-center shrink-0 mt-0.5 text-[#ea580c] dark:text-[#fb923c]">
                      <Radio className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`text-[10px] font-mono-num font-black tracking-wider uppercase px-2 py-0.5 rounded-md ${BTN_BADGE_FINTECH}`}>
                          MASTERFX
                        </span>
                        <span className="text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a] font-bold">
                          Sinkronisasi Siaran Resmi
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-[#131722] dark:text-[#e5e5e5] leading-relaxed">
                        {scheduleError.toLowerCase().includes('prexzy') || scheduleError.toLowerCase().includes('error:')
                          ? `Sistem Jadwal MasterFX sedang menyinkronkan data siaran resmi ${currentChannel.name}.`
                          : scheduleError}
                      </p>
                      <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                        Jadwal siaran resmi diperbarui berkala sesuai timeline pemancar saluran.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchSchedule(currentChannel, true)}
                    disabled={isRefreshing}
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 ${BTN_PRIMARY_FINTECH} rounded-xl text-xs font-mono font-bold uppercase tracking-wider cursor-pointer transition-all shrink-0 active:translate-y-px ${isRefreshing ? 'mfx-btn-skeleton !opacity-95' : ''}`}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Sinkronkan Jadwal MasterFX</span>
                  </button>
                </div>
              )}

              {/* Highlight Card: Program Sedang Tayang Sekarang (ON AIR) */}
              {!isScheduleLoading && isChannelMatch && currentProgram && (
                <div className="p-3.5 sm:p-4 rounded-2xl transition-all fintech-subcard">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#ea580c] dark:text-[#fb923c] text-[10px] font-black uppercase tracking-wider font-mono-num shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                        ON AIR SEKARANG
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#e5e5e5] uppercase shrink-0">
                        {currentProgram.category}
                      </span>
                      {currentProgram.timeEt && (
                        <span className="text-[11px] font-mono-num text-[#ea580c] dark:text-[#fb923c] font-bold shrink-0">
                          {currentProgram.timeEt}
                        </span>
                      )}
                    </div>
                    <div className="text-xs sm:text-sm font-mono-num font-bold px-2 py-0.5 rounded-md border bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] shrink-0">
                      {currentProgram.timeWib}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 mb-1.5">
                    <h3 className="text-sm sm:text-base font-black tracking-tight text-[#131722] dark:text-[#e5e5e5] break-words">
                      {currentProgram.title}
                    </h3>
                    {currentProgram.host && (
                      <span className="text-xs font-semibold text-[#737373] dark:text-[#8a8a8a] break-words">
                        Host: {currentProgram.host}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[#525252] dark:text-[#e5e5e5] leading-relaxed mb-3 max-w-full break-words">
                    {currentProgram.desc}
                  </p>

                  {/* Program Progress Bar */}
                  <div className="fintech-card p-2.5 rounded-xl space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                      <span className="flex items-center gap-1.5 text-[#131722] dark:text-[#e5e5e5]">
                        <Timer className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                        Berjalan: <strong className="text-[#131722] dark:text-[#e5e5e5] font-bold">{liveMatch.elapsedMinutes} menit</strong>
                      </span>
                      <span>
                        Sisa: <strong className="text-[#131722] dark:text-[#e5e5e5] font-bold">{liveMatch.remainingMinutes} menit lagi</strong> ({liveMatch.progressPercent}%)
                      </span>
                    </div>

                    <div className="w-full bg-[#e5e5e5] dark:bg-[#2a2e39] rounded-full h-2.5 overflow-hidden">
                      <div
                        className="h-full transition-all duration-1000 bg-gradient-to-r from-[#ea580c] to-[#ea580c] rounded-full"
                        style={{ width: `${liveMatch.progressPercent}%` }}
                      />
                    </div>

                    {nextProgram && (
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[#737373] dark:text-[#8a8a8a] pt-1.5 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                        <span className="min-w-0">
                          Program Berikutnya: <strong className="text-[#131722] dark:text-[#e5e5e5]">{nextProgram.title}</strong>
                        </span>
                        <span className="font-mono-num font-bold shrink-0 text-[#ea580c] dark:text-[#fb923c]">
                          Mulai dalam {liveMatch.startsInMinutes} mnt
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Jadwal Program Yang Akan Datang */}
              {!isScheduleLoading && isChannelMatch && displayedSchedule.length > 0 && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-b border-[#e5e5e5] dark:border-[#2a2e39] pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#ea580c] inline-block shrink-0" />
                      <span className="text-xs sm:text-sm font-black text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase">
                        Jadwal Program Siaran Yang Akan Datang ({timeState.weekdayName})
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md fintech-subcard text-[11px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#ea580c]" />
                        {upcomingSchedule.length} Program Akan Datang
                      </span>
                    </div>
                  </div>

                  {/* Program List (Hanya yang akan datang) */}
                  {upcomingSchedule.length === 0 ? (
                    <div className="p-4 fintech-subcard rounded-xl text-center text-xs text-[#737373] dark:text-[#8a8a8a]">
                      <p className="font-bold text-[#131722] dark:text-[#e5e5e5] mb-1">
                        Semua program siaran hari ini telah selesai ditayangkan.
                      </p>
                      <p>Jadwal siaran baru untuk hari berikutnya akan diperbarui secara otomatis.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {upcomingSchedule.map((prog, idx) => {
                        const isNext = Boolean(nextProgram && prog.id === nextProgram.id) || idx === 0;
                        const countdownText = formatCountdown(prog, timeState.minutesOfDay);

                        return (
                          <div
                            key={prog.id}
                            className={`p-3 rounded-xl flex flex-col gap-1.5 transition-all ${
                              isNext
                                ? 'fintech-subcard text-[#131722] dark:text-[#e5e5e5]'
                                : 'fintech-subcard hover:border-[#8a8a8a] dark:hover:border-[#525252]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-black tracking-tight text-[#131722] dark:text-[#e5e5e5] break-words">
                                  {prog.title}
                                </span>
                                {activeChannel === 'bloomberg' ? (
                                  <span className="px-1.5 py-0.5 rounded-md bg-[#ffffff] dark:bg-[#1e222d] text-[#525252] dark:text-[#e5e5e5] border border-[#e5e5e5] dark:border-[#2a2e39] text-[9px] font-mono-num font-bold uppercase">
                                    EPG Bloomberg
                                  </span>
                                ) : activeChannel === 'aljazeera' ? (
                                  <span className="px-1.5 py-0.5 rounded-md bg-[#ffffff] dark:bg-[#1e222d] text-[#525252] dark:text-[#e5e5e5] border border-[#e5e5e5] dark:border-[#2a2e39] text-[9px] font-mono-num font-bold uppercase">
                                    Resmi Al Jazeera
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded-md bg-[#ffffff] dark:bg-[#1e222d] text-[#525252] dark:text-[#e5e5e5] border border-[#e5e5e5] dark:border-[#2a2e39] text-[9px] font-mono-num font-bold uppercase">
                                    Resmi Siaran
                                  </span>
                                )}
                                {isNext ? (
                                  <span className="px-1.5 py-0.5 rounded-md bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#ea580c] dark:text-[#fb923c] text-[9.5px] font-mono-num font-black uppercase">
                                    BERIKUTNYA
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded-md bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#737373] dark:text-[#8a8a8a] text-[9.5px] font-mono-num font-bold uppercase">
                                    AKAN DATANG
                                  </span>
                                )}
                              </div>
                              <span
                                className="text-[10.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border shrink-0 bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5]"
                              >
                                {prog.timeWib}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 text-[10.5px] flex-wrap">
                              <span
                                className="px-1.5 py-0.5 rounded-md font-semibold border bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#e5e5e5]"
                              >
                                {prog.category}
                              </span>
                              {prog.timeEt && (
                                <span
                                  className={`font-mono-num font-medium ${
                                    isNext ? 'text-[#ea580c] dark:text-[#fb923c] font-bold' : 'text-[#737373] dark:text-[#8a8a8a]'
                                  }`}
                                >
                                  {prog.timeEt}
                                </span>
                              )}
                              {prog.host && (
                                <span className="text-[#737373] dark:text-[#8a8a8a]">
                                  Host: {prog.host}
                                </span>
                              )}
                              <span className={`font-mono-num font-bold text-[10.5px] ${isNext ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                                • {countdownText}
                              </span>
                            </div>

                            <p
                              className={`text-[11px] leading-relaxed ${
                                isNext ? 'text-[#525252] dark:text-[#e5e5e5]' : 'text-[#737373] dark:text-[#8a8a8a]'
                              }`}
                            >
                              {prog.desc}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* Broadcast info footer note */}
              <div className="mt-3 pt-2.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[10.5px] text-[#737373] dark:text-[#8a8a8a]">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  <span>
                    Data jadwal resmi diverifikasi & disinkronkan secara realtime oleh MasterFX Intelligence.
                  </span>
                </div>
                <div className="flex items-center gap-1.5 font-mono-num">
                  <Globe className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  <span>
                    Siaran Resmi 24 Jam • Terverifikasi MasterFX
                  </span>
                </div>
              </div>
            </div>
          );
        })()}

        <div className="h-6 pointer-events-none shrink-0" />
      </div>
    </div>

      {/* Floating Arrow Up / Down Scroll Controls */}
      <FloatingScrollButtons
        containerRef={scrollContainerRef}
        idPrefix="tv"
        isActive={isActiveTab}
      />

      {/* Full Catalog Channel Drawer Modal */}
      <TvChannelDrawerModal
        isOpen={isChannelModalOpen}
        onClose={() => setIsChannelModalOpen(false)}
        channels={workingChannels}
        selectedChannelId={currentChannel.id}
        onSelectChannel={handleSelectChannel}
      />
    </div>
  );
};
