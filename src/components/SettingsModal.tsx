import React, { useState, useEffect, useRef } from 'react';
import { Icon } from './Icons';
import type { Settings, ModeKey, Task, Session, LanguageCode, TimerState } from '../types';
import { SCENES, SOLIDS, CATEGORIES, renderScene } from '../lib/scenes';
import { DEFAULTS } from '../lib/constants';
import { fmtDur, fmtClock, dayKey, startOfDay, addDays, uid, clone, normalizeHex } from '../lib/utils';
import { imageDB, type CustomImage } from '../lib/imageDB';
import { audioX } from '../lib/audio';
import { sync } from '../lib/sync';
import { Store } from '../lib/store';
import { t } from '../lib/i18n';
import {
  getClockFontInlineStyle,
  isEffectiveNowMode,
  NOW_DISPLAY_TEXT,
} from '../lib/clockDisplay';
import { getActiveQuoteList } from '../lib/toxicQuotes';
import { GOD_MODE_QUOTE_TAG } from '../lib/todoEngine';
import {
  GUI_SCALE_OPTIONS,
  cycleGuiScale,
  formatGuiScaleLabel,
  normalizeGuiScale,
} from '../lib/guiScale';
import {
  COLOR_THEME_TEMPLATES,
  DEFAULT_COLOR_THEME,
  applyColorThemeToAppearance,
  deriveAccentText,
  resolveAppearancePalette,
  type ColorThemeId,
} from '../lib/colorThemes';
import {
  YOUTUBE_BG_PRESETS,
  YOUTUBE_MUSIC_PRESETS,
  DIRECT_VIDEO_PRESETS,
  extractYouTubeId,
  isDirectVideoUrl,
  buildYouTubeWatchUrl,
  type YouTubePreset,
} from '../lib/youtube';
import { saveLink, type SavedLinkItem } from '../lib/savedLinks';
import { SavedLinksList } from './SavedLinksList';
import { FocusAnalyticsGraph } from './FocusAnalyticsGraph';
import { type PomodoroPreset, saveCustomPreset, applyPresetToSettings } from '../lib/presets';
import { PeakusMountainLogo } from './PeakusMountainLogo';
import { CloudAccountSection } from './CloudAccountSection';
import { PWAInstallButton } from './PWAInstallButton';
import { StudyRoomPanel } from './StudyRoomModal';
import type { StudyRoom, RoomMember, RoomMessage, RoomMemberProfileSnapshot, RoomSpace } from '../lib/studyRooms';
import { auth } from '../lib/firebase';
import { computeStats } from '../lib/statsEngine';
import {
  BOUNTY_HARDCORE_BONUS,
  BOUNTY_STREAK_BONUS_MAX_DAYS,
  BOUNTY_STREAK_BONUS_PER_DAY,
} from '../lib/bountyConfig';
import {
  clampBountyValue,
  computeSeedBounty,
  formatCompactBountyNumber,
  formatPosterBounty,
  getBountyTier,
  getIsoWeekKey,
  getNextBountyTierProgress,
  loadLocalBountyRecord,
  type BountyRecord,
} from '../lib/bountyEngine';
import { toLocalDateKey } from '../lib/pomodoroEngine';
import { BountyTierBadge } from './BountyTierBadge';
import {
  TALLY_THEMES,
  getTallyTheme,
  resolveTallyEmojis,
  DEFAULT_TALLY_THEME,
  DEFAULT_CUSTOM_EMOJIS,
  type TallyTheme,
} from '../lib/tallyThemes';
import {
  CLI_CONFIG_UPDATED_EVENT,
  CLI_SYSTEM_PRESETS,
  MAX_SAVED_CLI_INSTRUCTIONS,
  MAX_SAVED_CLI_KEYS,
  deleteSavedCliKey,
  deleteSavedInstruction,
  isPlausibleGeminiKey,
  loadCliApiKey,
  loadCliConfig,
  loadCliSavedKeysState,
  maskGeminiKey,
  saveCliConfig,
  saveCliSavedKeysState,
  selectSavedCliKey,
  selectSavedInstruction,
  upsertSavedCliKey,
  upsertSavedInstruction,
  type CliGlobalConfig,
  type CliSavedApiKeysState,
  type CliSystemPresetId,
} from '../lib/cliEngine';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onUpdateSettings: (s: Settings, path?: string) => void;
  tasks: Task[];
  onUpdateTasks: (tasks: Task[]) => void;
  sessions: Session[];
  onUpdateSessions: (sessions: Session[]) => void;
  onToast: (msg: string, type?: '' | 'err') => void;
  onConfirm: (
    title: string,
    text: string,
    okLabel: string,
    fn: () => void,
    danger?: boolean
  ) => void;
  presets?: PomodoroPreset[];
  onSavePreset?: (preset: PomodoroPreset) => void;
  onSelectPreset?: (preset: PomodoroPreset) => void;
  timerState?: TimerState;
  requestedSection?: SectionKey | null;
  activeTask?: Task;
  currentRoomCode?: string | null;
  onJoinedRoom?: (code: string) => void;
  onLeftRoom?: () => void;
  activeRoom?: StudyRoom | null;
  roomMembers?: RoomMember[];
  roomMessages?: RoomMessage[];
  roomUnreadCount?: number;
  roomChatMuted?: boolean;
  onToggleRoomChatMuted?: () => void;
  roomBreakOnlyAlerts?: boolean;
  onToggleRoomBreakOnlyAlerts?: () => void;
  onMarkRoomChatRead?: () => void;
  onRoomTabChange?: (tab: 'members' | 'chat') => void;
  onEnableHardcoreMode?: () => void;
  ownRoomTaskText?: string;
  ownRoomTaskDone?: boolean;
  onUpdateOwnRoomTask?: (title: string, done: boolean) => void;
  onForceSync?: () => Promise<boolean>;
  onRequestQuitHardcore?: () => void;
  roomChatWindowOpen?: boolean;
  onPopoutRoomChat?: () => void;
  userLevel?: number;
  bountyRecord?: BountyRecord | null;
  profileSnapshot?: RoomMemberProfileSnapshot;
  followRoomSpace?: boolean;
  onToggleFollowRoomSpace?: () => void;
  spaceMuted?: boolean;
  spaceVolume?: number;
  onToggleSpaceMuted?: () => void;
  onChangeSpaceVolume?: (vol: number) => void;
  onSelectRoomSpace?: (space: RoomSpace | null) => Promise<void> | void;
  onToggleRoomNowMode?: () => void;
  onFinishInfiniteTimer?: () => void;
  onToggleSyncedRoomTimer?: () => void;
  roomJoinedAt?: number | null;
}

export type SettingsSectionKey =
  | 'themes'
  | 'clock'
  | 'timer'
  | 'stats'
  | 'quotes'
  | 'music'
  | 'language'
  | 'rooms'
  | 'cloud'
  | 'cli'
  | 'extras';
type SectionKey = SettingsSectionKey;

const thumbsCache = new Map<string, string>();
function getThumbURL(id: string): string {
  if (thumbsCache.has(id)) return thumbsCache.get(id)!;
  const scene = SCENES.find(s => s.id === id);
  if (!scene) return '';
  const cv = renderScene(scene, 400);
  const url = cv.toDataURL('image/jpeg', 0.82);
  thumbsCache.set(id, url);
  return url;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  tasks,
  onUpdateTasks,
  sessions,
  onUpdateSessions,
  onToast,
  onConfirm,
  presets = [],
  onSavePreset,
  onSelectPreset,
  timerState,
  requestedSection,
  activeTask,
  currentRoomCode = null,
  onJoinedRoom,
  onLeftRoom,
  activeRoom = null,
  roomMembers = [],
  roomMessages = [],
  roomUnreadCount = 0,
  roomChatMuted = false,
  onToggleRoomChatMuted,
  roomBreakOnlyAlerts = false,
  onToggleRoomBreakOnlyAlerts,
  onMarkRoomChatRead,
  onRoomTabChange,
  onEnableHardcoreMode,
  ownRoomTaskText,
  ownRoomTaskDone = false,
  onUpdateOwnRoomTask,
  onForceSync,
  onRequestQuitHardcore,
  roomChatWindowOpen = false,
  onPopoutRoomChat,
  userLevel,
  bountyRecord: bountyRecordProp = null,
  profileSnapshot,
  followRoomSpace = true,
  onToggleFollowRoomSpace,
  spaceMuted = true,
  spaceVolume = 35,
  onToggleSpaceMuted,
  onChangeSpaceVolume,
  onSelectRoomSpace,
  onToggleRoomNowMode,
  onFinishInfiniteTimer,
  onToggleSyncedRoomTimer,
  roomJoinedAt = null,
}) => {
  const effectiveNowMode = isEffectiveNowMode(settings.clock.nowMode, activeRoom?.nowMode);
  const clockFontStyle = getClockFontInlineStyle(settings.clock.style);
  const [section, setSection] = useState<SectionKey>('themes');
  const [localBountyRecord, setLocalBountyRecord] = useState<BountyRecord | null>(() => loadLocalBountyRecord());
  useEffect(() => {
    const onBountyUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<BountyRecord>).detail;
      if (detail) setLocalBountyRecord(detail);
    };
    window.addEventListener('peakus:bounty-updated', onBountyUpdated);
    return () => window.removeEventListener('peakus:bounty-updated', onBountyUpdated);
  }, []);
  const activeBountyRecord = bountyRecordProp ?? localBountyRecord;
  useEffect(() => {
    if (open && requestedSection) {
      setSection(requestedSection);
    }
    if (open) {
      setLocalBountyRecord(loadLocalBountyRecord());
    }
  }, [open, requestedSection]);
  const [editMode, setEditMode] = useState<ModeKey>(settings.mode);
  const [themeTab, setThemeTab] = useState<'scenes' | 'video' | 'uploads' | 'atmosphere'>('scenes');
  const [libCat, setLibCat] = useState<string>('all');
  const [seeAll, setSeeAll] = useState<Set<string>>(new Set());
  const [accOpen, setAccOpen] = useState(false);
  const [customUploads, setCustomUploads] = useState<CustomImage[]>([]);

  // 3 Custom Pomodoro Presets
  const [editablePresets, setEditablePresets] = useState<PomodoroPreset[]>(presets);
  useEffect(() => {
    if (presets && presets.length) {
      setEditablePresets(presets);
    }
  }, [presets, open]);

  const handleUpdatePresetField = (id: string, field: keyof PomodoroPreset, val: any) => {
    setEditablePresets(prev =>
      prev.map(p => (p.id === id ? { ...p, [field]: val } : p))
    );
  };

  const handleSavePreset = (preset: PomodoroPreset) => {
    saveCustomPreset(preset);
    if (onSavePreset) onSavePreset(preset);
    onToast(`${preset.name} saved & synced.`);
  };

  const handleApplyPreset = (preset: PomodoroPreset) => {
    saveCustomPreset(preset);
    if (onSavePreset) onSavePreset(preset);
    if (onSelectPreset) {
      onSelectPreset(preset);
    } else {
      const nextSettings = applyPresetToSettings(settings, preset);
      onUpdateSettings(nextSettings, 'timer');
    }
    onToast(`Applied ${preset.name} (${preset.focus}m/${preset.short}m)`);
  };

  // YouTube Background Input
  const [ytBgUrlInput, setYtBgUrlInput] = useState('');

  // Custom Tally Emojis
  const [customEmojiDraft, setCustomEmojiDraft] = useState<string[]>(() =>
    settings.timer.customTallyEmojis && settings.timer.customTallyEmojis.length === 4
      ? settings.timer.customTallyEmojis
      : DEFAULT_CUSTOM_EMOJIS
  );
  useEffect(() => {
    if (settings.timer.customTallyEmojis && settings.timer.customTallyEmojis.length === 4) {
      setCustomEmojiDraft(settings.timer.customTallyEmojis);
    }
  }, [settings.timer.customTallyEmojis]);

  // Stats tab states
  const [statPeriod, setStatPeriod] = useState<string>('week');
  const [heatMetric, setHeatMetric] = useState<'hours' | 'sessions'>('hours');
  const [heatSpan, setHeatSpan] = useState<'6m' | '1y'>('6m');
  const [histLimit, setHistLimit] = useState<number>(20);

  // Sync tab states
  const [syncKeyInput, setSyncKeyInput] = useState('');
  const [genSyncKey, setGenSyncKey] = useState('');
  const [, setSyncTick] = useState(0);

  // CLI Config tab states
  const [cliKey, setCliKey] = useState<string>(() => loadCliApiKey());
  const [cliSavedKeys, setCliSavedKeys] = useState<CliSavedApiKeysState>(() => loadCliSavedKeysState());
  const [cliKeyLabelDraft, setCliKeyLabelDraft] = useState<string>('');
  const [cliKeyDraft, setCliKeyDraft] = useState<string>('');
  const [cliShowKey, setCliShowKey] = useState(false);
  const [cliConfig, setCliConfig] = useState<CliGlobalConfig>(() => loadCliConfig());
  const [cliSlotNameDraft, setCliSlotNameDraft] = useState<string>(() => {
    const cfg = loadCliConfig();
    const active = cfg.savedInstructions?.find(s => s.id === cfg.activeSavedInstructionId);
    return active?.name || '';
  });
  const lastActiveSlotIdRef = useRef<string | null>(cliConfig.activeSavedInstructionId ?? null);

  useEffect(() => {
    const onUpdated = () => {
      const next = loadCliConfig();
      setCliConfig(next);
      setCliSavedKeys(loadCliSavedKeysState());
      setCliKey(loadCliApiKey());
      const nextActiveId = next.activeSavedInstructionId ?? null;
      if (nextActiveId !== lastActiveSlotIdRef.current) {
        lastActiveSlotIdRef.current = nextActiveId;
        const active = next.savedInstructions?.find(s => s.id === nextActiveId);
        if (active) setCliSlotNameDraft(active.name);
      }
    };
    window.addEventListener(CLI_CONFIG_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(CLI_CONFIG_UPDATED_EVENT, onUpdated);
  }, []);

  // Custom color hex draft states (supports live picker + manual hex typing)
  const resolvedPalette = resolveAppearancePalette(settings.appearance);
  const [accentHexInput, setAccentHexInput] = useState(resolvedPalette.accent);
  const [accentTextHexInput, setAccentTextHexInput] = useState(resolvedPalette.accentText);
  const [bgBaseHexInput, setBgBaseHexInput] = useState(resolvedPalette.bgBase);
  const [cardHexInput, setCardHexInput] = useState(resolvedPalette.card);
  const [clockHexInput, setClockHexInput] = useState(settings.clock.color || '#ffffff');
  const currentModeBg = settings.modes[editMode as keyof typeof settings.modes]?.bg;
  const currentSolidHex = currentModeBg?.kind === 'color' ? currentModeBg.color : '#1e1b4b';
  const [solidHexInput, setSolidHexInput] = useState(currentSolidHex);

  useEffect(() => {
    setAccentHexInput(resolvedPalette.accent);
    setAccentTextHexInput(resolvedPalette.accentText);
    setBgBaseHexInput(resolvedPalette.bgBase);
    setCardHexInput(resolvedPalette.card);
  }, [
    resolvedPalette.accent,
    resolvedPalette.accentText,
    resolvedPalette.bgBase,
    resolvedPalette.card,
  ]);

  useEffect(() => {
    setClockHexInput(settings.clock.color || '#ffffff');
  }, [settings.clock.color]);

  useEffect(() => {
    setSolidHexInput(currentSolidHex);
  }, [currentSolidHex]);

  const lang = settings.language || 'en';

  const NAV_ITEMS: {
    key: SectionKey;
    label: string;
    icon: string;
    badge?: string;
    badgeLive?: boolean;
    dot?: boolean;
  }[] = [
    { key: 'themes', label: t('tabThemes', lang), icon: 'palette' },
    { key: 'clock', label: t('tabClock', lang), icon: 'clock' },
    { key: 'timer', label: lang === 'en' ? 'Focus Timer' : t('tabTimer', lang), icon: 'timer' },
    { key: 'stats', label: t('tabStats', lang), icon: 'chart' },
    { key: 'quotes', label: t('tabQuotes', lang), icon: 'quote' },
    { key: 'music', label: t('music', lang), icon: 'headphones' },
    { key: 'language', label: t('tabLanguage', lang), icon: 'globe' },
    {
      key: 'rooms',
      label: 'Rooms',
      icon: 'users',
      badge: currentRoomCode ? 'LIVE' : 'NEW',
      badgeLive: !!currentRoomCode,
    },
    { key: 'cloud', label: 'Account', icon: 'cloud', dot: !!auth.currentUser },
    { key: 'cli', label: t('tabCliConfig', lang) || 'CLI Config', icon: 'terminal' },
    { key: 'extras', label: t('tabExtras', lang), icon: 'sparkles' },
  ];

  useEffect(() => {
    if (!open) return;
    setEditMode(settings.mode);
    setCliSavedKeys(loadCliSavedKeysState());
    setCliKey(loadCliApiKey());
    setCliConfig(loadCliConfig());
  }, [open, settings.mode]);

  useEffect(() => {
    const syncCli = () => {
      setCliSavedKeys(loadCliSavedKeysState());
      setCliKey(loadCliApiKey());
      setCliConfig(loadCliConfig());
    };
    window.addEventListener(CLI_CONFIG_UPDATED_EVENT, syncCli);
    return () => window.removeEventListener(CLI_CONFIG_UPDATED_EVENT, syncCli);
  }, []);

  useEffect(() => {
    return sync.subscribe(() => {
      setSyncTick(tCount => tCount + 1);
    });
  }, []);

  useEffect(() => {
    if (accOpen || section === 'themes') {
      imageDB
        .list()
        .then((list: CustomImage[]) => setCustomUploads(list.sort((a, b) => b.createdAt - a.createdAt)))
        .catch(() => {});
    }
  }, [accOpen, section]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const currentModeCfg =
    settings.modes[editMode as keyof typeof settings.modes] ||
    (DEFAULTS.modes as any)[editMode] ||
    DEFAULTS.modes.focus;

  const updateSettingField = (path: string, val: any) => {
    const keys = path.replace('@', editMode).split('.');
    const nextSettings = clone(settings);
    let o = nextSettings;
    for (let i = 0; i < keys.length - 1; i++) {
      o = (o as any)[keys[i]];
    }
    (o as any)[keys.at(-1)!] = val;
    onUpdateSettings(nextSettings, path.replace('@', editMode));
  };

  const handleSelectColorTheme = (themeId: ColorThemeId) => {
    const nextSettings = clone(settings);
    nextSettings.appearance = applyColorThemeToAppearance(nextSettings.appearance, themeId);
    onUpdateSettings(nextSettings, 'appearance.colorTheme');
    if (themeId === 'custom') {
      setThemeTab('atmosphere');
      onToast('Custom color template active');
    } else {
      const preset = COLOR_THEME_TEMPLATES.find(p => p.id === themeId) || DEFAULT_COLOR_THEME;
      onToast(`${preset.emoji} ${preset.name} theme applied`);
    }
  };

  const handleUpdateCustomColorToken = (
    field: 'accent' | 'accentText' | 'bgBase' | 'cardColor',
    rawVal: string
  ) => {
    const val = normalizeHex(rawVal);
    if (!val) return;
    const nextSettings = clone(settings);
    const prevPalette = resolveAppearancePalette(nextSettings.appearance);
    const prevAutoText = deriveAccentText(prevPalette.accent);
    nextSettings.appearance = {
      ...nextSettings.appearance,
      colorTheme: 'custom',
      accent: prevPalette.accent,
      accentText: prevPalette.accentText,
      bgBase: prevPalette.bgBase,
      cardColor: prevPalette.card,
      [field]: val,
    };
    if (
      field === 'accent' &&
      prevPalette.accentText.toLowerCase() === prevAutoText.toLowerCase()
    ) {
      nextSettings.appearance.accentText = deriveAccentText(val);
    }
    onUpdateSettings(nextSettings, `appearance.${field}`);
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || !files.length) return;
    for (const f of Array.from(files)) {
      const isVideo =
        f.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi|m4v)$/i.test(f.name);
      const isImage =
        f.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|avif)$/i.test(f.name);
      if (!isImage && !isVideo) {
        onToast(` ${f.name}  format not supported. Please upload an image or video.`, 'err');
        continue;
      }
      if (f.size > 80 * 1024 * 1024) {
        onToast(` ${f.name}  exceeds 80 MB limit.`, 'err');
        continue;
      }
      const id = uid(isVideo ? 'vid' : 'img');
      try {
        await imageDB.put({
          id,
          name: f.name.slice(0, 80),
          blob: f,
          type: isVideo ? 'video' : 'image',
          size: f.size,
          createdAt: Date.now(),
        });
        if (isVideo) {
          updateSettingField(`modes.@.bg`, { kind: 'videoUpload', videoUploadId: id, videoName: f.name });
          onToast(`Video background set for ${editMode}: ${f.name}`);
        } else {
          updateSettingField(`modes.@.bg`, { kind: 'upload', id });
          onToast(`Wallpaper set for ${editMode}: ${f.name}`);
        }
      } catch {
        onToast('Could not save media file (storage full or blocked).', 'err');
      }
    }
    imageDB.list().then((list: CustomImage[]) => setCustomUploads(list)).catch(() => {});
  };

  const deleteUpload = async (id: string, name: string) => {
    onConfirm(
      'Delete Media?',
      `Remove "${name}" from storage?`,
      'Delete',
      async () => {
        await imageDB.delete(id);
        if (
          (currentModeCfg.bg.kind === 'upload' && currentModeCfg.bg.id === id) ||
          (currentModeCfg.bg.kind === 'videoUpload' && currentModeCfg.bg.videoUploadId === id)
        ) {
          updateSettingField(
            `modes.@.bg`,
            clone(((DEFAULTS.modes as any)[editMode] || DEFAULTS.modes.focus).bg)
          );
        }
        setCustomUploads(prev => prev.filter(x => x.id !== id));
      }
    );
  };

  const handleApplyYtBgUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const input = ytBgUrlInput.trim();
    if (!input) return;

    const id = extractYouTubeId(input);
    if (id) {
      // Auto-save pasted YouTube link in browser storage
      saveLink(input, 'YouTube Video Background', 'bg');
      updateSettingField(`modes.@.bg`, {
        kind: 'youtube',
        youtubeId: id,
        youtubeTitle: 'YouTube Video',
      });
      setYtBgUrlInput('');
      onToast(t('applyYtBg', lang));
      return;
    }

    if (isDirectVideoUrl(input)) {
      // Auto-save direct video loop in browser storage
      saveLink(input, 'Direct Video Loop', 'bg');
      updateSettingField(`modes.@.bg`, {
        kind: 'videoUrl',
        videoUrl: input,
        videoName: 'Direct Video',
      });
      setYtBgUrlInput('');
      onToast('Video background set successfully.');
      return;
    }

    onToast('Please enter a valid YouTube link or video URL (.mp4, .webm).', 'err');
  };

  const handleSelectSavedBgLink = (item: SavedLinkItem) => {
    if (item.youtubeId) {
      updateSettingField(`modes.@.bg`, {
        kind: 'youtube',
        youtubeId: item.youtubeId,
        youtubeTitle: item.title,
      });
      onToast(`Background set: ${item.title}`);
    } else if (item.url) {
      updateSettingField(`modes.@.bg`, {
        kind: 'videoUrl',
        videoUrl: item.url,
        videoName: item.title,
      });
      onToast(`Background set: ${item.title}`);
    }
  };

  const handleApplyYtPreset = (preset: YouTubePreset) => {
    updateSettingField(`modes.@.bg`, {
      kind: 'youtube',
      youtubeId: preset.id,
      youtubeTitle: preset.title,
    });
    onToast(`Background set: ${preset.title}`);
  };

  /* ----- Themes Tab Render (Revamped Anti-Bloat Architecture) ----- */
  const renderThemes = () => {
    const bg = currentModeCfg.bg;
    const isEn = lang === 'en';

    const SCENE_NAMES_EN: Record<string, string> = {
      cafe: 'Rainy Cafe',
      bosque: 'Enchanted Forest',
      ventana: 'Window Rain Drops',
      calle: 'Rainy City Night',
      ciudad: 'Cyberpunk Metropolis',
      escritorio: 'Cozy Desk Night',
      chimenea: 'Fireplace Cabin',
      biblioteca: 'Grand Library',
      nubes: 'Pastel Lofi Clouds',
      pico: 'Sunset Mountain Peak',
      lago: 'Alpine Sunrise Lake',
      estrellas: 'Starry Galaxy',
      campina: 'Meadow Countryside',
      pinar: 'Misty Pine Forest',
      termal: 'Neon Thermal Glow',
      algodon: 'Cotton Candy Sky',
      otono: 'Golden Autumn Leaves',
      aurora: 'Boreal Northern Lights',
      medianoche: 'Deep Midnight Velvet',
      'a-ondas': 'Ocean Blue Waves',
      'a-ondas-rosa': 'Sakura Pink Waves',
      'a-dunas': 'Golden Desert Dunes',
      'a-orbes': 'Cosmic Twilight Orbs',
    };

    const SOLID_NAMES_EN: Record<string, string> = {
      '#0e1024': 'Midnight Navy',
      '#1f2126': 'Graphite Black',
      '#2a1538': 'Deep Plum',
      '#13261d': 'Forest Moss',
      '#0d2233': 'Ocean Abyss',
      '#3b2a22': 'Espresso Roast',
      '#c9b79c': 'Warm Sand',
      '#d8a7b1': 'Dusty Rose',
    };

    const ACCENT_PRESETS = [
      { color: '#8fbf8a', name: 'Matcha Leaf' },
      { color: '#f2a07b', name: 'Peach Dusk' },
      { color: '#6fb7d6', name: 'Ocean Mist' },
      { color: '#5e6ad2', name: 'Indigo Focus' },
      { color: '#7c3aed', name: 'Electric Violet' },
      { color: '#10b981', name: 'Emerald Zen' },
      { color: '#f59e0b', name: 'Amber Sunset' },
      { color: '#ec4899', name: 'Sakura Pink' },
    ];

    const getSceneTitle = (id: string, fallback: string) => {
      if (isEn && SCENE_NAMES_EN[id]) return SCENE_NAMES_EN[id];
      return fallback;
    };

    const bgDisplayName =
      bg.kind === 'scene' && bg.id
        ? getSceneTitle(bg.id, SCENES.find((s: any) => s.id === bg.id)?.name || 'Scene')
        : bg.kind === 'color' && bg.color
        ? (isEn && SOLID_NAMES_EN[bg.color]) ||
          (SOLIDS.find((s: [string, string]) => s[0] === bg.color) || [0, 'Solid Color'])[1]
        : bg.kind === 'youtube'
        ? bg.youtubeTitle || `YouTube (${bg.youtubeId})`
        : bg.kind === 'videoUpload'
        ? `Video: ${bg.videoName || 'Uploaded'}`
        : bg.kind === 'videoUrl'
        ? bg.videoName || 'HD Video Loop'
        : 'Uploaded Wallpaper';

    const uploadedVideos = customUploads.filter(u => u.type === 'video');
    const uploadedImages = customUploads.filter(u => u.type !== 'video');

    const SCENE_FILTER_CATEGORIES = [
      { id: 'all', label: isEn ? 'All Scenes' : t('allScenes', lang) },
      { id: 'animated', label: isEn ? '✨ Animated' : t('animatedOnly', lang) },
      { id: 'rain', label: isEn ? '🌧️ Rain & Lofi' : 'Lluvia' },
      { id: 'urban', label: isEn ? '🏙️ Urban Nights' : 'Urbano' },
      { id: 'nature', label: isEn ? '🌲 Nature & Forest' : 'Naturaleza' },
      { id: 'interior', label: isEn ? '☕ Cozy Indoors' : 'Interiores' },
      { id: 'scenic', label: isEn ? '🌄 Scenic Views' : 'Paisajes' },
      { id: 'abstract', label: isEn ? '🎨 Abstract' : 'Abstracto' },
      { id: 'gradient', label: isEn ? '⬛ Minimal Solids' : t('minimalSolids', lang) },
    ];

    const filteredScenes = SCENES.filter(s => {
      if (libCat === 'all') return true;
      if (libCat === 'animated') return !!s.anim;
      return s.cats.includes(libCat as any);
    });

    return (
      <div className="content-inner" style={{ maxWidth: '760px' }}>
        {/* Header */}
        <div style={{ marginBottom: '18px' }}>
          <h1 id="setTitle" style={{ fontSize: '30px', fontWeight: 800, letterSpacing: '-0.03em' }}>
            {t('tabThemes', lang)}
          </h1>
          <p className="sub-t" style={{ fontSize: '14px', margin: '4px 0 0', color: 'var(--muted)' }}>
            {lang === 'en' ? 'Pick your theme for each mode.' : t('themesSubtitle', lang)}
          </p>
        </div>

        {/* Compact Inline Mode Selector Pill (matching reference Image 1) */}
        <div className="themes-mode-seg" role="tablist" aria-label="Theme edit mode">
          {(['home', 'focus', 'ambient'] as ModeKey[]).map(m => {
            const isSelected = m === editMode;
            const modeLabel =
              m === 'focus'
                ? t('modeFocus', lang)
                : m === 'home'
                ? t('modeHome', lang)
                : t('modeAmbient', lang);

            return (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setEditMode(m)}
                className={isSelected ? 'active' : ''}
              >
                {modeLabel}
              </button>
            );
          })}
        </div>

        {/* Quick Color Theme Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
            padding: '10px 12px',
            borderRadius: '12px',
            backgroundColor: 'rgba(255, 255, 255, 0.025)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            marginBottom: '14px',
          }}
        >
          <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--muted)' }}>
            Color Theme
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {COLOR_THEME_TEMPLATES.map(tpl => {
              const active = resolvedPalette.themeId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectColorTheme(tpl.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '5px 11px',
                    borderRadius: '999px',
                    fontSize: '12.5px',
                    fontWeight: 650,
                    backgroundColor: active ? 'var(--accent-soft)' : 'rgba(255, 255, 255, 0.03)',
                    color: active ? 'var(--accent-text)' : 'rgba(255, 255, 255, 0.78)',
                    border: `1px solid ${active ? tpl.accent : 'rgba(255, 255, 255, 0.1)'}`,
                    boxShadow: active ? `0 0 12px ${tpl.accent}44` : 'none',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <span
                    style={{
                      width: '10px',
                      height: '10px',
                      borderRadius: '50%',
                      backgroundColor: tpl.accent,
                      boxShadow: `0 0 6px ${tpl.accent}`,
                    }}
                  />
                  <span>{tpl.emoji} {tpl.name}</span>
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={resolvedPalette.themeId === 'custom'}
              onClick={() => {
                handleSelectColorTheme('custom');
                setThemeTab('atmosphere');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 11px',
                borderRadius: '999px',
                fontSize: '12.5px',
                fontWeight: 650,
                backgroundColor:
                  resolvedPalette.themeId === 'custom'
                    ? 'var(--accent-soft)'
                    : 'rgba(255, 255, 255, 0.03)',
                color:
                  resolvedPalette.themeId === 'custom'
                    ? 'var(--accent-text)'
                    : 'rgba(255, 255, 255, 0.78)',
                border: `1px solid ${
                  resolvedPalette.themeId === 'custom'
                    ? resolvedPalette.accent
                    : 'rgba(255, 255, 255, 0.1)'
                }`,
                transition: 'all 0.15s ease',
              }}
            >
              <span>🎨 Custom</span>
            </button>
          </div>
        </div>

        {/* Clean Mode Preview Card (matching reference Image 1) */}
        <div
          className="preview-card"
          aria-label={`${t('preview', lang)}: ${bgDisplayName}`}
          style={{
            position: 'relative',
            aspectRatio: '16/9',
            maxHeight: '280px',
            width: '100%',
            borderRadius: '14px',
            overflow: 'hidden',
            backgroundColor: bg.kind === 'color' ? bg.color : '#0d0d14',
            marginBottom: '18px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <div className={`bg-motion-zoom${currentModeCfg.kenBurns ? ' on' : ''}`}>
            <div className={`bg-motion-shake${currentModeCfg.shakeEffect ? ' on' : ''}`}>
              {(bg.kind === 'scene' || bg.kind === 'youtube') && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    backgroundImage:
                      bg.kind === 'scene' && bg.id
                        ? `url("${getThumbURL(bg.id)}")`
                        : bg.kind === 'youtube' && bg.youtubeId
                        ? `url("https://img.youtube.com/vi/${bg.youtubeId}/hqdefault.jpg")`
                        : undefined,
                    backgroundSize: 'cover',
                    backgroundPosition: `${currentModeCfg.posX}% ${currentModeCfg.posY}%`,
                  }}
                />
              )}
              {bg.kind === 'videoUpload' && (
                <video
                  autoPlay
                  loop
                  muted
                  playsInline
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                  src={
                    customUploads.find(u => u.id === bg.videoUploadId)?.blob
                      ? URL.createObjectURL(customUploads.find(u => u.id === bg.videoUploadId)!.blob)
                      : undefined
                  }
                />
              )}
              {bg.kind === 'videoUrl' && bg.videoUrl && (
                <video
                  autoPlay
                  loop
                  muted
                  playsInline
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                  src={bg.videoUrl}
                />
              )}
            </div>
          </div>

          {/* Color Template Atmosphere Preview Overlay */}
          {resolvedPalette.templateAtmosphere && resolvedPalette.templateAtmosphereOpacity > 0 && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: resolvedPalette.atmosphereGradient,
                opacity: resolvedPalette.templateAtmosphereOpacity / 100,
                pointerEvents: 'none',
                transition: 'opacity 0.2s ease',
              }}
            />
          )}

          {/* Dim and Blur Overlays */}
          <div
            className="pv-dim"
            style={{
              position: 'absolute',
              inset: 0,
              backgroundColor: '#000000',
              opacity: currentModeCfg.dim / 100,
              backdropFilter: currentModeCfg.blur ? `blur(${currentModeCfg.blur}px)` : undefined,
              WebkitBackdropFilter: currentModeCfg.blur ? `blur(${currentModeCfg.blur}px)` : undefined,
              transition: 'opacity 0.2s ease, backdrop-filter 0.2s ease',
            }}
          />

          {/* Key Tone Vignette in Preview */}
          {currentModeCfg.keyTone && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background:
                  'radial-gradient(ellipse at 50% 50%, transparent 35%, rgba(0, 0, 0, 0.45) 75%, rgba(0, 0, 0, 0.78) 100%)',
                mixBlendMode: 'multiply',
                pointerEvents: 'none',
              }}
            />
          )}

          {/* Center Clock Preview */}
          <div
            className="pv-clock"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              ...clockFontStyle,
              fontSize: 'clamp(32px, 5vw, 52px)',
              color: settings.clock.color || '#ffffff',
              textShadow: '0 2px 18px rgba(0, 0, 0, 0.55)',
              userSelect: 'none',
              pointerEvents: 'none',
            }}
          >
            {effectiveNowMode
              ? NOW_DISPLAY_TEXT
              : editMode === 'focus'
              ? settings.timer.mode === 'infinite'
                ? '00:00'
                : `${settings.timer.focus}:00`
              : editMode === 'home'
              ? '12:00'
              : '1:01'}
          </div>

          {/* Clean Bottom-Left Scene Pill */}
          <div
            style={{
              position: 'absolute',
              bottom: '12px',
              left: '12px',
              maxWidth: 'calc(100% - 24px)',
              padding: '4px 10px',
              borderRadius: '7px',
              backgroundColor: 'rgba(10, 10, 16, 0.74)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              fontSize: '12px',
              fontWeight: 650,
              color: '#ffffff',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {bgDisplayName}
          </div>
        </div>

        {/* Clean Revamped Sub-Tabs */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px',
            backgroundColor: 'rgba(255, 255, 255, 0.03)',
            borderRadius: '12px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            marginBottom: '20px',
            overflowX: 'auto',
          }}
        >
          {[
            { key: 'scenes', label: t('themeTabScenes', lang), icon: 'palette' },
            { key: 'video', label: t('themeTabVideo', lang), icon: 'youtube' },
            { key: 'uploads', label: t('themeTabUploads', lang), icon: 'upload' },
            { key: 'atmosphere', label: t('themeTabAtmosphere', lang), icon: 'sparkles' },
          ].map(tab => {
            const isTabActive = themeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setThemeTab(tab.key as any)}
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '9px 12px',
                  borderRadius: '9px',
                  fontSize: '13px',
                  fontWeight: 650,
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                  backgroundColor: isTabActive ? 'rgba(255, 255, 255, 0.1)' : 'transparent',
                  color: isTabActive ? '#ffffff' : 'rgba(255, 255, 255, 0.6)',
                  border: isTabActive ? '1px solid rgba(255, 255, 255, 0.14)' : '1px solid transparent',
                }}
              >
                <Icon
                  name={tab.icon}
                  style={{
                    width: '16px',
                    height: '16px',
                    color: isTabActive ? 'var(--accent-text)' : 'inherit',
                  }}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* ================= SUB-TAB 1: SCENES & ART ================= */}
        {themeTab === 'scenes' && (
          <div>
            {/* Category Filter Pills */}
            <div
              style={{
                display: 'flex',
                gap: '8px',
                overflowX: 'auto',
                paddingBottom: '12px',
                marginBottom: '16px',
                scrollbarWidth: 'none',
              }}
            >
              {SCENE_FILTER_CATEGORIES.map(cat => {
                const isCatActive = libCat === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setLibCat(cat.id)}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '999px',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      transition: 'all 0.15s ease',
                      backgroundColor: isCatActive ? 'var(--accent)' : 'rgba(255, 255, 255, 0.05)',
                      color: isCatActive ? '#ffffff' : 'rgba(255, 255, 255, 0.7)',
                      border: isCatActive ? '1px solid var(--accent)' : '1px solid rgba(255, 255, 255, 0.08)',
                      boxShadow: isCatActive ? '0 2px 10px var(--accent-glow)' : 'none',
                    }}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            {/* Scenes Grid */}
            {libCat !== 'gradient' ? (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                  gap: '14px',
                  marginBottom: '24px',
                }}
              >
                {filteredScenes.map(scene => {
                  const isSelected = bg.kind === 'scene' && bg.id === scene.id;
                  const thumb = getThumbURL(scene.id);
                  const title = getSceneTitle(scene.id, scene.name);

                  return (
                    <div
                      key={scene.id}
                      onClick={() => {
                        updateSettingField(`modes.@.bg`, { kind: 'scene', id: scene.id });
                        onToast(`${title} applied to ${editMode}`);
                      }}
                      style={{
                        borderRadius: '12px',
                        overflow: 'hidden',
                        cursor: 'pointer',
                        transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
                        border: isSelected ? '2px solid var(--accent)' : '1px solid rgba(255, 255, 255, 0.08)',
                        backgroundColor: 'rgba(255, 255, 255, 0.02)',
                        boxShadow: isSelected ? '0 4px 18px var(--accent-glow)' : 'none',
                      }}
                      onMouseEnter={e => {
                        if (!isSelected) {
                          e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.22)';
                          e.currentTarget.style.transform = 'translateY(-2px)';
                        }
                      }}
                      onMouseLeave={e => {
                        if (!isSelected) {
                          e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                          e.currentTarget.style.transform = 'none';
                        }
                      }}
                    >
                      <div
                        style={{
                          aspectRatio: '16/10',
                          width: '100%',
                          backgroundImage: `url("${thumb}")`,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center',
                          position: 'relative',
                        }}
                      >
                        {scene.anim && (
                          <span
                            style={{
                              position: 'absolute',
                              top: '8px',
                              left: '8px',
                              fontSize: '10.5px',
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(0, 0, 0, 0.65)',
                              color: '#ffffff',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              backdropFilter: 'blur(6px)',
                            }}
                          >
                            <Icon name="sparkles" style={{ width: '11px', height: '11px', color: '#fbbf24' }} />
                            {isEn ? 'Animated' : 'Animado'}
                          </span>
                        )}
                        {isSelected && (
                          <div
                            style={{
                              position: 'absolute',
                              top: '8px',
                              right: '8px',
                              width: '22px',
                              height: '22px',
                              borderRadius: '50%',
                              backgroundColor: 'var(--accent)',
                              display: 'grid',
                              placeItems: 'center',
                              boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
                            }}
                          >
                            <Icon name="check" style={{ width: '13px', height: '13px', color: '#fff' }} />
                          </div>
                        )}
                      </div>
                      <div style={{ padding: '9px 12px', fontSize: '13px', fontWeight: 650, color: isSelected ? 'var(--accent-text)' : '#ffffff' }}>
                        {title}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}

            {/* Minimal Solids Section */}
            {(libCat === 'all' || libCat === 'gradient') && (
              <div
                style={{
                  padding: '18px 20px',
                  borderRadius: '14px',
                  backgroundColor: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  marginTop: libCat === 'all' ? '12px' : '0',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#ffffff' }}>
                      {isEn ? 'Minimal Solid Colors' : 'Colores sólidos minimalistas'}
                    </h4>
                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--muted)' }}>
                      {isEn ? 'Ultra clean, distraction-free matte backdrops.' : 'Fondos limpios sin distracciones.'}
                    </p>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '10px' }}>
                  {(SOLIDS as [string, string][]).map(([color, defaultName]) => {
                    const isSelected = bg.kind === 'color' && Boolean(bg.color && bg.color.toLowerCase() === color.toLowerCase());
                    const displayName = isEn ? SOLID_NAMES_EN[color] || defaultName : defaultName;

                    return (
                      <button
                        key={color}
                        type="button"
                        onClick={() => {
                          updateSettingField(`modes.@.bg`, { kind: 'color', color });
                          onToast(`${displayName} applied`);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '8px 10px',
                          borderRadius: '10px',
                          backgroundColor: isSelected ? 'var(--accent-soft)' : 'rgba(255, 255, 255, 0.03)',
                          border: `1px solid ${isSelected ? 'var(--accent)' : 'rgba(255, 255, 255, 0.08)'}`,
                          transition: 'all 0.15s ease',
                          cursor: 'pointer',
                        }}
                      >
                        <span
                          style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '6px',
                            backgroundColor: color,
                            border: '1px solid rgba(255, 255, 255, 0.2)',
                            flexShrink: 0,
                          }}
                        />
                        <span style={{ fontSize: '12px', fontWeight: 600, color: isSelected ? 'var(--accent-text)' : '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {displayName}
                        </span>
                      </button>
                    );
                  })}

                  {/* Custom Solid Color */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '6px 10px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(255, 255, 255, 0.03)',
                      border: '1px dashed rgba(255, 255, 255, 0.18)',
                    }}
                  >
                    <input
                      type="color"
                      aria-label={isEn ? 'Custom background color picker' : 'Selector de color propio'}
                      value={normalizeHex(bg.kind === 'color' ? bg.color : '#1e1b4b') || '#1e1b4b'}
                      onInput={e => {
                        const val = normalizeHex((e.target as HTMLInputElement).value);
                        if (val) {
                          setSolidHexInput(val);
                          updateSettingField('modes.@.bg', { kind: 'color', color: val });
                        }
                      }}
                      onChange={e => {
                        const val = normalizeHex(e.target.value);
                        if (val) {
                          setSolidHexInput(val);
                          updateSettingField('modes.@.bg', { kind: 'color', color: val });
                        }
                      }}
                      style={{ width: '26px', height: '26px', borderRadius: '6px', cursor: 'pointer', flexShrink: 0 }}
                    />
                    <input
                      type="text"
                      aria-label={isEn ? 'Custom background hex' : 'Hex de fondo'}
                      value={solidHexInput}
                      maxLength={7}
                      spellCheck={false}
                      onChange={e => {
                        const raw = e.target.value;
                        setSolidHexInput(raw);
                        const val = normalizeHex(raw);
                        if (val) {
                          updateSettingField('modes.@.bg', { kind: 'color', color: val });
                        }
                      }}
                      onBlur={() => {
                        const val = normalizeHex(solidHexInput);
                        if (val) {
                          setSolidHexInput(val);
                          updateSettingField('modes.@.bg', { kind: 'color', color: val });
                        } else {
                          setSolidHexInput(bg.kind === 'color' ? bg.color : '#1e1b4b');
                        }
                      }}
                      placeholder="#1e1b4b"
                      className="hex-text-input"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= SUB-TAB 2: YOUTUBE & VIDEO ================= */}
        {themeTab === 'video' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Input Bar */}
            <div
              style={{
                padding: '20px',
                borderRadius: '14px',
                backgroundColor: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                <Icon name="youtube" style={{ width: '20px', height: '20px', color: '#ef4444' }} />
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#ffffff' }}>
                  {t('ytBackgroundTitle', lang)}
                </h3>
              </div>
              <p style={{ margin: '0 0 16px', fontSize: '13px', color: 'var(--muted)' }}>
                {t('ytBackgroundDesc', lang)}
              </p>

              <form onSubmit={handleApplyYtBgUrl} style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  placeholder={t('enterYtBgUrl', lang)}
                  value={ytBgUrlInput}
                  onChange={e => setYtBgUrlInput(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '10px 14px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    color: '#ffffff',
                    fontSize: '13.5px',
                    outline: 'none',
                  }}
                />
                <button
                  type="submit"
                  className="btn primary"
                  disabled={!ytBgUrlInput.trim()}
                  style={{
                    padding: '10px 18px',
                    fontSize: '13px',
                    fontWeight: 650,
                    backgroundColor: 'var(--accent)',
                    color: '#ffffff',
                    borderRadius: '10px',
                    border: 'none',
                    cursor: ytBgUrlInput.trim() ? 'pointer' : 'not-allowed',
                    opacity: ytBgUrlInput.trim() ? 1 : 0.5,
                  }}
                >
                  {t('applyYtBg', lang)}
                </button>
              </form>
            </div>

            {/* Saved Links Section (Synced with Firestore) */}
            <div
              style={{
                padding: '20px',
                borderRadius: '14px',
                backgroundColor: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#ffffff' }}>
                  {t('savedLinksTitle', lang)}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: 'var(--accent-text)' }}>
                  <Icon name="cloud" style={{ width: '13px', height: '13px' }} />
                  Synced with Cloud
                </span>
              </div>
              <SavedLinksList
                currentActiveId={bg.kind === 'youtube' ? bg.youtubeId : (bg.kind === 'videoUrl' ? bg.videoUrl : undefined)}
                onSelect={handleSelectSavedBgLink}
                lang={lang}
                filterType="bg"
              />
            </div>

            {/* Curated YouTube Presets */}
            <div>
              <h4 style={{ margin: '0 0 12px', fontSize: '15px', fontWeight: 700, color: '#ffffff' }}>
                {t('ytBgPresets', lang)}
              </h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '12px' }}>
                {YOUTUBE_BG_PRESETS.map(preset => {
                  const isSelected = bg.kind === 'youtube' && bg.youtubeId === preset.id;
                  return (
                    <div
                      key={preset.id}
                      onClick={() => handleApplyYtPreset(preset)}
                      style={{
                        borderRadius: '12px',
                        overflow: 'hidden',
                        cursor: 'pointer',
                        transition: 'all 0.18s ease',
                        border: isSelected ? '2px solid var(--accent)' : '1px solid rgba(255, 255, 255, 0.08)',
                        backgroundColor: 'rgba(255, 255, 255, 0.02)',
                        boxShadow: isSelected ? '0 4px 18px var(--accent-glow)' : 'none',
                      }}
                      onMouseEnter={e => {
                        if (!isSelected) {
                          e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.22)';
                          e.currentTarget.style.transform = 'translateY(-2px)';
                        }
                      }}
                      onMouseLeave={e => {
                        if (!isSelected) {
                          e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                          e.currentTarget.style.transform = 'none';
                        }
                      }}
                    >
                      <div
                        style={{
                          aspectRatio: '16/9',
                          width: '100%',
                          backgroundImage: `url("https://img.youtube.com/vi/${preset.id}/mqdefault.jpg")`,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center',
                          position: 'relative',
                        }}
                      >
                        <span
                          style={{
                            position: 'absolute',
                            top: '8px',
                            left: '8px',
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '2px 6px',
                            borderRadius: '4px',
                            backgroundColor: 'rgba(0, 0, 0, 0.7)',
                            color: '#ef4444',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Icon name="youtube" style={{ width: '11px', height: '11px' }} />
                          YouTube
                        </span>
                      </div>
                      <div style={{ padding: '10px 12px' }}>
                        <div style={{ fontSize: '13px', fontWeight: 650, color: isSelected ? 'var(--accent-text)' : '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {preset.title}
                        </div>
                        {preset.author && (
                          <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px' }}>
                            {preset.author}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Curated HD Video Loops */}
            <div>
              <h4 style={{ margin: '0 0 12px', fontSize: '15px', fontWeight: 700, color: '#ffffff' }}>
                Curated HD Video Loops (MP4)
              </h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '12px' }}>
                {DIRECT_VIDEO_PRESETS.map(preset => {
                  const isSelected = bg.kind === 'videoUrl' && bg.videoUrl === preset.url;
                  return (
                    <div
                      key={preset.id}
                      onClick={() => {
                        updateSettingField(`modes.@.bg`, {
                          kind: 'videoUrl',
                          videoUrl: preset.url,
                          videoName: preset.title,
                        });
                        onToast(`Video background set: ${preset.title}`);
                      }}
                      style={{
                        borderRadius: '12px',
                        overflow: 'hidden',
                        cursor: 'pointer',
                        transition: 'all 0.18s ease',
                        border: isSelected ? '2px solid var(--accent)' : '1px solid rgba(255, 255, 255, 0.08)',
                        backgroundColor: 'rgba(255, 255, 255, 0.02)',
                        boxShadow: isSelected ? '0 4px 18px var(--accent-glow)' : 'none',
                      }}
                      onMouseEnter={e => {
                        if (!isSelected) {
                          e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.22)';
                          e.currentTarget.style.transform = 'translateY(-2px)';
                        }
                      }}
                      onMouseLeave={e => {
                        if (!isSelected) {
                          e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                          e.currentTarget.style.transform = 'none';
                        }
                      }}
                    >
                      <div
                        style={{
                          aspectRatio: '16/9',
                          width: '100%',
                          backgroundColor: '#161622',
                          display: 'grid',
                          placeItems: 'center',
                          position: 'relative',
                        }}
                      >
                        <Icon name="video" style={{ width: '28px', height: '28px', color: 'var(--accent-text)' }} />
                        <span
                          style={{
                            position: 'absolute',
                            top: '8px',
                            left: '8px',
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '2px 6px',
                            borderRadius: '4px',
                            backgroundColor: 'rgba(0, 0, 0, 0.7)',
                            color: '#ffffff',
                          }}
                        >
                          HD Video
                        </span>
                      </div>
                      <div style={{ padding: '10px 12px', fontSize: '13px', fontWeight: 650, color: isSelected ? 'var(--accent-text)' : '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {preset.title}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ================= SUB-TAB 3: CUSTOM UPLOADS ================= */}
        {themeTab === 'uploads' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Upload Dropzones */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '28px 20px',
                  borderRadius: '14px',
                  backgroundColor: 'rgba(255, 255, 255, 0.02)',
                  border: '1.5px dashed rgba(255, 255, 255, 0.15)',
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all 0.18s ease',
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.borderColor = 'var(--accent)';
                  e.currentTarget.style.backgroundColor = 'var(--accent-soft)';
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.15)';
                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.02)';
                }}
              >
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/*,.mp4,.webm,.mov"
                  className="sr-only"
                  onChange={e => handleFileUpload(e.target.files)}
                />
                <Icon name="video" style={{ width: '32px', height: '32px', color: 'var(--accent-text)', marginBottom: '10px' }} />
                <span style={{ fontSize: '14px', fontWeight: 700, color: '#ffffff' }}>Upload Video (.mp4, .webm)</span>
                <span style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '4px' }}>Up to 80MB • Seamless loop</span>
              </label>

              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '28px 20px',
                  borderRadius: '14px',
                  backgroundColor: 'rgba(255, 255, 255, 0.02)',
                  border: '1.5px dashed rgba(255, 255, 255, 0.15)',
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all 0.18s ease',
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.borderColor = 'var(--accent)';
                  e.currentTarget.style.backgroundColor = 'var(--accent-soft)';
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.15)';
                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.02)';
                }}
              >
                <input
                  type="file"
                  accept="image/*,.jpg,.jpeg,.png,.webp"
                  className="sr-only"
                  onChange={e => handleFileUpload(e.target.files)}
                />
                <Icon name="image" style={{ width: '32px', height: '32px', color: 'var(--accent-text)', marginBottom: '10px' }} />
                <span style={{ fontSize: '14px', fontWeight: 700, color: '#ffffff' }}>Upload Wallpaper (.jpg, .png)</span>
                <span style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '4px' }}>Crisp custom high-res art</span>
              </label>
            </div>

            {/* Offline Device Notice */}
            <div
              style={{
                padding: '12px 16px',
                borderRadius: '10px',
                backgroundColor: 'rgba(94, 106, 210, 0.08)',
                border: '1px solid rgba(94, 106, 210, 0.25)',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                fontSize: '12.5px',
                color: 'rgba(255, 255, 255, 0.8)',
              }}
            >
              <Icon name="cloud" style={{ width: '18px', height: '18px', color: 'var(--accent)', flexShrink: 0 }} />
              <div>
                <strong>Device-Local Storage:</strong> Files uploaded directly from your computer remain stored on this browser. For effortless cloud syncing across any phone or laptop, use YouTube links!
              </div>
            </div>

            {/* Uploaded Videos */}
            {uploadedVideos.length > 0 && (
              <div>
                <h4 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 12px', color: '#ffffff' }}>
                  Your Uploaded Videos ({uploadedVideos.length})
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '12px' }}>
                  {uploadedVideos.map(up => {
                    const isSelected = bg.kind === 'videoUpload' && bg.videoUploadId === up.id;
                    const blobUrl = URL.createObjectURL(up.blob);

                    return (
                      <div
                        key={up.id}
                        style={{
                          borderRadius: '12px',
                          overflow: 'hidden',
                          border: `1px solid ${isSelected ? 'var(--accent)' : 'rgba(255, 255, 255, 0.08)'}`,
                          backgroundColor: 'rgba(255, 255, 255, 0.02)',
                          position: 'relative',
                        }}
                      >
                        <div
                          onClick={() => {
                            updateSettingField(`modes.@.bg`, {
                              kind: 'videoUpload',
                              videoUploadId: up.id,
                              videoName: up.name,
                            });
                            onToast(`Set ${up.name}`);
                          }}
                          style={{ cursor: 'pointer', aspectRatio: '16/9', width: '100%', position: 'relative', overflow: 'hidden' }}
                        >
                          <video
                            autoPlay
                            loop
                            muted
                            playsInline
                            src={blobUrl}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        </div>
                        <div style={{ padding: '8px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: '12px', fontWeight: 600, color: '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {up.name}
                          </span>
                          <button
                            type="button"
                            aria-label={`Delete ${up.name}`}
                            onClick={() => deleteUpload(up.id, up.name)}
                            style={{ color: 'var(--muted)', padding: '4px', cursor: 'pointer' }}
                            onMouseEnter={e => (e.currentTarget.style.color = '#ef4444')}
                            onMouseLeave={e => (e.currentTarget.style.color = 'var(--muted)')}
                          >
                            <Icon name="trash" style={{ width: '14px', height: '14px' }} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Uploaded Images */}
            {uploadedImages.length > 0 && (
              <div>
                <h4 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 12px', color: '#ffffff' }}>
                  Your Uploaded Wallpapers ({uploadedImages.length})
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '12px' }}>
                  {uploadedImages.map(up => {
                    const isSelected = bg.kind === 'upload' && bg.id === up.id;
                    const blobUrl = URL.createObjectURL(up.blob);

                    return (
                      <div
                        key={up.id}
                        style={{
                          borderRadius: '12px',
                          overflow: 'hidden',
                          border: `1px solid ${isSelected ? 'var(--accent)' : 'rgba(255, 255, 255, 0.08)'}`,
                          backgroundColor: 'rgba(255, 255, 255, 0.02)',
                          position: 'relative',
                        }}
                      >
                        <div
                          onClick={() => {
                            updateSettingField(`modes.@.bg`, { kind: 'upload', id: up.id });
                            onToast(`Set ${up.name}`);
                          }}
                          style={{
                            cursor: 'pointer',
                            aspectRatio: '16/9',
                            width: '100%',
                            backgroundImage: `url("${blobUrl}")`,
                            backgroundSize: 'cover',
                            backgroundPosition: 'center',
                          }}
                        />
                        <div style={{ padding: '8px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: '12px', fontWeight: 600, color: '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {up.name}
                          </span>
                          <button
                            type="button"
                            aria-label={`Delete ${up.name}`}
                            onClick={() => deleteUpload(up.id, up.name)}
                            style={{ color: 'var(--muted)', padding: '4px', cursor: 'pointer' }}
                            onMouseEnter={e => (e.currentTarget.style.color = '#ef4444')}
                            onMouseLeave={e => (e.currentTarget.style.color = 'var(--muted)')}
                          >
                            <Icon name="trash" style={{ width: '14px', height: '14px' }} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= SUB-TAB 4: ATMOSPHERE & ACCENTS ================= */}
        {themeTab === 'atmosphere' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Minecraft-Style GUI Scale Card */}
            <div
              style={{
                padding: '18px 20px',
                borderRadius: '14px',
                backgroundColor: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
                <div>
                  <h3 style={{ margin: '0 0 3px', fontSize: '15.5px', fontWeight: 700, color: '#ffffff' }}>
                    {t('guiScaleTitle', lang)}
                  </h3>
                  <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--muted)' }}>
                    {t('guiScaleDesc', lang)}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn gui-cycle-btn"
                  onClick={() => {
                    const next = cycleGuiScale(settings.appearance.guiScale);
                    updateSettingField('appearance.guiScale', next);
                  }}
                >
                  GUI Scale: {formatGuiScaleLabel(settings.appearance.guiScale, window.innerWidth, window.innerHeight)}
                </button>
              </div>
              <div className="seg gui-scale-seg" role="group" aria-label={t('guiScaleTitle', lang)}>
                {GUI_SCALE_OPTIONS.map(opt => {
                  const active = normalizeGuiScale(settings.appearance.guiScale) === opt.value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateSettingField('appearance.guiScale', opt.value)}
                    >
                      {opt.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Visual Atmosphere Card */}
            <div
              style={{
                padding: '20px',
                borderRadius: '14px',
                backgroundColor: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <h3 style={{ margin: '0 0 4px', fontSize: '16px', fontWeight: 700, color: '#ffffff' }}>
                Lighting & Readability ({editMode} mode)
              </h3>
              <p style={{ margin: '0 0 18px', fontSize: '13px', color: 'var(--muted)' }}>
                Fine-tune darkness, blur, and canvas alignment for optimal study contrast.
              </p>

              {/* Dim Slider */}
              <div className="slider-row" style={{ marginBottom: '14px' }}>
                <label style={{ fontSize: '13.5px', fontWeight: 600, color: '#ffffff' }}>{t('bgDim', lang)}</label>
                <input
                  type="range"
                  min="0"
                  max="90"
                  value={currentModeCfg.dim}
                  style={{ '--p': `${(currentModeCfg.dim / 90) * 100}%` } as any}
                  onChange={e => updateSettingField(`modes.@.dim`, Number(e.target.value))}
                />
                <output style={{ fontWeight: 700, color: 'var(--accent-text)' }}>{currentModeCfg.dim}%</output>
              </div>

              {/* Blur Slider */}
              <div className="slider-row" style={{ marginBottom: '14px' }}>
                <label style={{ fontSize: '13.5px', fontWeight: 600, color: '#ffffff' }}>{t('bgBlur', lang)}</label>
                <input
                  type="range"
                  min="0"
                  max="30"
                  value={currentModeCfg.blur}
                  style={{ '--p': `${(currentModeCfg.blur / 30) * 100}%` } as any}
                  onChange={e => updateSettingField(`modes.@.blur`, Number(e.target.value))}
                />
                <output style={{ fontWeight: 700, color: 'var(--accent-text)' }}>{currentModeCfg.blur}px</output>
              </div>

              {/* PosX Slider */}
              <div className="slider-row" style={{ marginBottom: '14px' }}>
                <label style={{ fontSize: '13.5px', fontWeight: 600, color: '#ffffff' }}>{t('bgPosX', lang)}</label>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={currentModeCfg.posX}
                  style={{ '--p': `${currentModeCfg.posX}%` } as any}
                  onChange={e => updateSettingField(`modes.@.posX`, Number(e.target.value))}
                />
                <output style={{ fontWeight: 700 }}>{currentModeCfg.posX}%</output>
              </div>

              {/* PosY Slider */}
              <div className="slider-row" style={{ marginBottom: '18px' }}>
                <label style={{ fontSize: '13.5px', fontWeight: 600, color: '#ffffff' }}>{t('bgPosY', lang)}</label>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={currentModeCfg.posY}
                  style={{ '--p': `${currentModeCfg.posY}%` } as any}
                  onChange={e => updateSettingField(`modes.@.posY`, Number(e.target.value))}
                />
                <output style={{ fontWeight: 700 }}>{currentModeCfg.posY}%</output>
              </div>

              {/* Particle Animations Switch */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', paddingTop: '14px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                <div>
                  <div style={{ fontWeight: 650, fontSize: '14px', color: '#ffffff' }}>{t('animatedBg', lang)}</div>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                    Raindrops, fireflies, sparks, glowing starry skies.
                  </div>
                </div>
                <div className="seg" role="group" aria-label={t('animatedBg', lang)}>
                  {(['auto', 'on', 'off'] as const).map(a => (
                    <button
                      key={a}
                      type="button"
                      aria-pressed={settings.appearance.animation === a}
                      onClick={() => updateSettingField('appearance.animation', a)}
                      style={{ fontSize: '12.5px', padding: '6px 12px' }}
                    >
                      {{ auto: t('animatedBgAuto', lang), on: t('animatedBgOn', lang), off: t('animatedBgOff', lang) }[a]}
                    </button>
                  ))}
                </div>
              </div>

              {/* Key Tone Effect Toggle */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', paddingTop: '14px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                <div>
                  <div style={{ fontWeight: 650, fontSize: '14px', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span>Key Tone Effect</span>
                    <span
                      style={{
                        fontSize: '11px',
                        padding: '1px 7px',
                        borderRadius: '10px',
                        background: 'var(--accent-soft)',
                        color: 'var(--accent-text)',
                        border: '1px solid var(--accent-border)',
                        fontWeight: 600,
                      }}
                    >
                      Cinematic
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                    Film-grade midtone contrast, highlight compression, and gentle vignette focus.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  id="toggleKeyTone"
                  className="switch"
                  aria-label="Key Tone Effect"
                  aria-checked={!!currentModeCfg.keyTone}
                  onClick={() => updateSettingField('modes.@.keyTone', !currentModeCfg.keyTone)}
                />
              </div>

              {/* Keystroke Effect (Slow Zoom In & Out) Toggle */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', paddingTop: '14px', marginTop: '14px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                <div>
                  <div style={{ fontWeight: 650, fontSize: '14px', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span>Keystroke Effect</span>
                    <span
                      style={{
                        fontSize: '11px',
                        padding: '1px 7px',
                        borderRadius: '10px',
                        background: 'var(--accent-soft)',
                        color: 'var(--accent-text)',
                        border: '1px solid var(--accent-border)',
                        fontWeight: 600,
                      }}
                    >
                      Slow Zoom
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                    Slowly zooms in and out — brings static photos and custom wallpapers to life.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  id="toggleKeystrokeZoom"
                  className="switch"
                  aria-label="Keystroke Effect (Slow Zoom In & Out)"
                  aria-checked={!!currentModeCfg.kenBurns}
                  onClick={() => updateSettingField('modes.@.kenBurns', !currentModeCfg.kenBurns)}
                />
              </div>

              {/* Background Shake Effect Toggle */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', paddingTop: '14px', marginTop: '14px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                <div>
                  <div style={{ fontWeight: 650, fontSize: '14px', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span>Background Shake Effect</span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                    Gentle handheld camera drift and micro-motion across your background canvas.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  id="toggleBgShake"
                  className="switch"
                  aria-label="Background Shake Effect"
                  aria-checked={!!currentModeCfg.shakeEffect}
                  onClick={() => updateSettingField('modes.@.shakeEffect', !currentModeCfg.shakeEffect)}
                />
              </div>
            </div>

            {/* Color Theme Templates & Custom Template Atmosphere */}
            <div
              style={{
                padding: '20px',
                borderRadius: '14px',
                backgroundColor: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
                <div>
                  <h3 style={{ margin: '0 0 4px', fontSize: '16px', fontWeight: 700, color: '#ffffff' }}>
                    Color Theme &amp; Custom Template Atmosphere
                  </h3>
                  <p style={{ margin: 0, fontSize: '13px', color: 'var(--muted)' }}>
                    Choose a curated palette or craft your own accent, text tint, bg-base, card surface, and atmospheric glow.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => handleSelectColorTheme('matcha')}
                  style={{
                    padding: '6px 12px',
                    fontSize: '12px',
                    fontWeight: 650,
                    borderRadius: '9px',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    color: 'var(--accent-text)',
                  }}
                >
                  🍵 Reset to Matcha Default
                </button>
              </div>

              {/* 3 Curated Color Theme Cards + Custom Card */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(165px, 1fr))', gap: '10px', marginBottom: '16px' }}>
                {COLOR_THEME_TEMPLATES.map(tpl => {
                  const isSelected = resolvedPalette.themeId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectColorTheme(tpl.id)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        gap: '9px',
                        padding: '12px',
                        borderRadius: '12px',
                        textAlign: 'left',
                        background: isSelected
                          ? `linear-gradient(145deg, ${tpl.card}, ${tpl.bgBase})`
                          : tpl.bgBase,
                        border: `1.5px solid ${isSelected ? tpl.accent : 'rgba(255, 255, 255, 0.1)'}`,
                        boxShadow: isSelected ? `0 6px 20px ${tpl.accent}38` : 'none',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                        <span style={{ fontSize: '13.5px', fontWeight: 750, color: '#ffffff' }}>
                          {tpl.emoji} {tpl.name}
                        </span>
                        {tpl.id === 'matcha' && (
                          <span
                            style={{
                              fontSize: '10px',
                              fontWeight: 700,
                              padding: '2px 6px',
                              borderRadius: '6px',
                              backgroundColor: `${tpl.accent}28`,
                              color: tpl.accentText,
                              border: `1px solid ${tpl.accent}55`,
                            }}
                          >
                            Default
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <span title={`accent: ${tpl.accent}`} style={{ width: '20px', height: '14px', borderRadius: '4px', backgroundColor: tpl.accent }} />
                        <span title={`accent-text: ${tpl.accentText}`} style={{ width: '20px', height: '14px', borderRadius: '4px', backgroundColor: tpl.accentText }} />
                        <span title={`bg-base: ${tpl.bgBase}`} style={{ width: '20px', height: '14px', borderRadius: '4px', backgroundColor: tpl.bgBase, border: '1px solid rgba(255,255,255,0.18)' }} />
                        <span title={`card: ${tpl.card}`} style={{ width: '20px', height: '14px', borderRadius: '4px', backgroundColor: tpl.card, border: '1px solid rgba(255,255,255,0.18)' }} />
                      </div>
                      <div style={{ fontSize: '11px', color: tpl.accentText, fontFamily: 'var(--mono, monospace)' }}>
                        {tpl.accent} · {tpl.rgb.join(', ')}
                      </div>
                    </button>
                  );
                })}

                {/* Custom Template Card */}
                <button
                  type="button"
                  onClick={() => handleSelectColorTheme('custom')}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    gap: '9px',
                    padding: '12px',
                    borderRadius: '12px',
                    textAlign: 'left',
                    background:
                      resolvedPalette.themeId === 'custom'
                        ? `linear-gradient(145deg, ${resolvedPalette.card}, ${resolvedPalette.bgBase})`
                        : 'rgba(255, 255, 255, 0.03)',
                    border: `1.5px solid ${
                      resolvedPalette.themeId === 'custom'
                        ? resolvedPalette.accent
                        : 'rgba(255, 255, 255, 0.1)'
                    }`,
                    boxShadow:
                      resolvedPalette.themeId === 'custom'
                        ? `0 6px 20px ${resolvedPalette.accent}38`
                        : 'none',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                    <span style={{ fontSize: '13.5px', fontWeight: 750, color: '#ffffff' }}>
                      🎨 Custom
                    </span>
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 700,
                        padding: '2px 6px',
                        borderRadius: '6px',
                        backgroundColor: 'rgba(255, 255, 255, 0.08)',
                        color: 'var(--muted)',
                      }}
                    >
                      Template
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ width: '20px', height: '14px', borderRadius: '4px', backgroundColor: resolvedPalette.accent }} />
                    <span style={{ width: '20px', height: '14px', borderRadius: '4px', backgroundColor: resolvedPalette.accentText }} />
                    <span style={{ width: '20px', height: '14px', borderRadius: '4px', backgroundColor: resolvedPalette.bgBase, border: '1px solid rgba(255,255,255,0.18)' }} />
                    <span style={{ width: '20px', height: '14px', borderRadius: '4px', backgroundColor: resolvedPalette.card, border: '1px solid rgba(255,255,255,0.18)' }} />
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--accent-text)', fontFamily: 'var(--mono, monospace)' }}>
                    {resolvedPalette.accent} · {resolvedPalette.rgbString}
                  </div>
                </button>
              </div>

              {/* Color Template Atmosphere Overlay & Backdrop Sync */}
              <div
                style={{
                  padding: '14px 16px',
                  borderRadius: '12px',
                  backgroundColor: 'rgba(255, 255, 255, 0.025)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  marginBottom: '16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: resolvedPalette.templateAtmosphere ? '12px' : 0 }}>
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 650, color: '#ffffff' }}>
                      Color Template Atmosphere
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                      Bathes your background scene in the active color template&apos;s ambient glow and tint.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    className="switch"
                    aria-label="Color Template Atmosphere"
                    aria-checked={resolvedPalette.templateAtmosphere}
                    onClick={() =>
                      updateSettingField(
                        'appearance.templateAtmosphere',
                        !resolvedPalette.templateAtmosphere
                      )
                    }
                  />
                </div>

                {resolvedPalette.templateAtmosphere && (
                  <div className="slider-row" style={{ marginBottom: '12px' }}>
                    <label style={{ fontSize: '13px', fontWeight: 600, color: '#ffffff' }}>
                      Atmosphere Intensity
                    </label>
                    <input
                      type="range"
                      min="0"
                      max="75"
                      value={resolvedPalette.templateAtmosphereOpacity}
                      style={{ '--p': `${(resolvedPalette.templateAtmosphereOpacity / 75) * 100}%` } as any}
                      onChange={e =>
                        updateSettingField('appearance.templateAtmosphereOpacity', Number(e.target.value))
                      }
                    />
                    <output style={{ fontWeight: 700, color: 'var(--accent-text)' }}>
                      {resolvedPalette.templateAtmosphereOpacity}%
                    </output>
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                    Active RGB: <strong style={{ color: 'var(--accent-text)' }}>{resolvedPalette.rgbString}</strong> · Base{' '}
                    <strong style={{ color: '#ffffff' }}>{resolvedPalette.bgBase}</strong> / Card{' '}
                    <strong style={{ color: '#ffffff' }}>{resolvedPalette.card}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      updateSettingField('modes.@.bg', { kind: 'color', color: resolvedPalette.bgBase });
                      onToast(`Set ${editMode} backdrop to ${resolvedPalette.bgBase}`);
                    }}
                    style={{
                      padding: '5px 11px',
                      fontSize: '12px',
                      fontWeight: 650,
                      borderRadius: '8px',
                      border: '1px solid var(--accent-border)',
                      backgroundColor: 'var(--accent-dark)',
                      color: 'var(--accent-text)',
                    }}
                  >
                    Use {resolvedPalette.bgBase} as {editMode} backdrop
                  </button>
                </div>
              </div>

              {/* Custom Color Template Token Editor (accent, accent-text, bg-base, card) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: '10px',
                  marginBottom: '16px',
                }}
              >
                {/* 1. Accent */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <input
                      type="color"
                      aria-label="Custom UI accent color picker"
                      value={resolvedPalette.accent}
                      title="Pick custom accent color"
                      onInput={e => {
                        const val = normalizeHex((e.target as HTMLInputElement).value);
                        if (val) {
                          setAccentHexInput(val);
                          handleUpdateCustomColorToken('accent', val);
                        }
                      }}
                      onChange={e => {
                        const val = normalizeHex(e.target.value);
                        if (val) {
                          setAccentHexInput(val);
                          handleUpdateCustomColorToken('accent', val);
                        }
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#ffffff' }}>accent</div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)' }}>RGB: {resolvedPalette.rgbString}</div>
                    </div>
                  </div>
                  <input
                    type="text"
                    id="customAccentHexInput"
                    aria-label="Custom UI accent hex"
                    value={accentHexInput}
                    maxLength={7}
                    spellCheck={false}
                    placeholder="#8fbf8a"
                    className="hex-text-input"
                    style={{ width: '84px' }}
                    onChange={e => {
                      const raw = e.target.value;
                      setAccentHexInput(raw);
                      const val = normalizeHex(raw);
                      if (val) handleUpdateCustomColorToken('accent', val);
                    }}
                    onBlur={() => {
                      const val = normalizeHex(accentHexInput);
                      if (val) {
                        setAccentHexInput(val);
                        handleUpdateCustomColorToken('accent', val);
                      } else {
                        setAccentHexInput(resolvedPalette.accent);
                      }
                    }}
                  />
                </div>

                {/* 2. Accent Text */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <input
                      type="color"
                      aria-label="Custom accent text color picker"
                      value={resolvedPalette.accentText}
                      title="Pick accent-text color"
                      onInput={e => {
                        const val = normalizeHex((e.target as HTMLInputElement).value);
                        if (val) {
                          setAccentTextHexInput(val);
                          handleUpdateCustomColorToken('accentText', val);
                        }
                      }}
                      onChange={e => {
                        const val = normalizeHex(e.target.value);
                        if (val) {
                          setAccentTextHexInput(val);
                          handleUpdateCustomColorToken('accentText', val);
                        }
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#ffffff' }}>accent-text</div>
                      <button
                        type="button"
                        onClick={() => handleUpdateCustomColorToken('accentText', deriveAccentText(resolvedPalette.accent))}
                        style={{ fontSize: '11px', color: 'var(--accent-text)', textDecoration: 'underline', padding: 0 }}
                      >
                        Auto-tint
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    aria-label="Custom accent-text hex"
                    value={accentTextHexInput}
                    maxLength={7}
                    spellCheck={false}
                    placeholder="#cfe8cb"
                    className="hex-text-input"
                    style={{ width: '84px' }}
                    onChange={e => {
                      const raw = e.target.value;
                      setAccentTextHexInput(raw);
                      const val = normalizeHex(raw);
                      if (val) handleUpdateCustomColorToken('accentText', val);
                    }}
                    onBlur={() => {
                      const val = normalizeHex(accentTextHexInput);
                      if (val) {
                        setAccentTextHexInput(val);
                        handleUpdateCustomColorToken('accentText', val);
                      } else {
                        setAccentTextHexInput(resolvedPalette.accentText);
                      }
                    }}
                  />
                </div>

                {/* 3. bg-base */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <input
                      type="color"
                      aria-label="Custom bg-base color picker"
                      value={resolvedPalette.bgBase}
                      title="Pick bg-base color"
                      onInput={e => {
                        const val = normalizeHex((e.target as HTMLInputElement).value);
                        if (val) {
                          setBgBaseHexInput(val);
                          handleUpdateCustomColorToken('bgBase', val);
                        }
                      }}
                      onChange={e => {
                        const val = normalizeHex(e.target.value);
                        if (val) {
                          setBgBaseHexInput(val);
                          handleUpdateCustomColorToken('bgBase', val);
                        }
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#ffffff' }}>bg-base</div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Canvas &amp; panel base</div>
                    </div>
                  </div>
                  <input
                    type="text"
                    aria-label="Custom bg-base hex"
                    value={bgBaseHexInput}
                    maxLength={7}
                    spellCheck={false}
                    placeholder="#0b0f0c"
                    className="hex-text-input"
                    style={{ width: '84px' }}
                    onChange={e => {
                      const raw = e.target.value;
                      setBgBaseHexInput(raw);
                      const val = normalizeHex(raw);
                      if (val) handleUpdateCustomColorToken('bgBase', val);
                    }}
                    onBlur={() => {
                      const val = normalizeHex(bgBaseHexInput);
                      if (val) {
                        setBgBaseHexInput(val);
                        handleUpdateCustomColorToken('bgBase', val);
                      } else {
                        setBgBaseHexInput(resolvedPalette.bgBase);
                      }
                    }}
                  />
                </div>

                {/* 4. card */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <input
                      type="color"
                      aria-label="Custom card color picker"
                      value={resolvedPalette.card}
                      title="Pick card surface color"
                      onInput={e => {
                        const val = normalizeHex((e.target as HTMLInputElement).value);
                        if (val) {
                          setCardHexInput(val);
                          handleUpdateCustomColorToken('cardColor', val);
                        }
                      }}
                      onChange={e => {
                        const val = normalizeHex(e.target.value);
                        if (val) {
                          setCardHexInput(val);
                          handleUpdateCustomColorToken('cardColor', val);
                        }
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#ffffff' }}>card</div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Cards &amp; popovers</div>
                    </div>
                  </div>
                  <input
                    type="text"
                    aria-label="Custom card hex"
                    value={cardHexInput}
                    maxLength={7}
                    spellCheck={false}
                    placeholder="#121a14"
                    className="hex-text-input"
                    style={{ width: '84px' }}
                    onChange={e => {
                      const raw = e.target.value;
                      setCardHexInput(raw);
                      const val = normalizeHex(raw);
                      if (val) handleUpdateCustomColorToken('cardColor', val);
                    }}
                    onBlur={() => {
                      const val = normalizeHex(cardHexInput);
                      if (val) {
                        setCardHexInput(val);
                        handleUpdateCustomColorToken('cardColor', val);
                      } else {
                        setCardHexInput(resolvedPalette.card);
                      }
                    }}
                  />
                </div>
              </div>

              {/* Quick Accent Swatches */}
              <div style={{ fontSize: '12px', fontWeight: 650, color: 'var(--muted)', marginBottom: '8px' }}>
                Quick Accent Swatches
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '8px' }}>
                {ACCENT_PRESETS.map(preset => {
                  const isSelected = resolvedPalette.accent.toLowerCase() === preset.color.toLowerCase();
                  return (
                    <button
                      key={preset.color}
                      type="button"
                      onClick={() => {
                        handleUpdateCustomColorToken('accent', preset.color);
                        onToast(`${preset.name} applied`);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '9px',
                        padding: '7px 10px',
                        borderRadius: '9px',
                        backgroundColor: isSelected ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.02)',
                        border: `1px solid ${isSelected ? preset.color : 'rgba(255, 255, 255, 0.08)'}`,
                        boxShadow: isSelected ? `0 0 10px ${preset.color}44` : 'none',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <span
                        style={{
                          width: '16px',
                          height: '16px',
                          borderRadius: '50%',
                          backgroundColor: preset.color,
                          boxShadow: `0 0 8px ${preset.color}88`,
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ fontSize: '12px', fontWeight: 650, color: isSelected ? '#ffffff' : 'rgba(255, 255, 255, 0.8)' }}>
                        {preset.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Restore Mode Defaults */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '8px' }}>
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  updateSettingField(`modes.@`, clone(DEFAULTS.modes[editMode as keyof typeof DEFAULTS.modes]));
                  onToast(t('restoreTheme', lang));
                }}
                style={{
                  padding: '8px 16px',
                  fontSize: '13px',
                  fontWeight: 600,
                  borderRadius: '10px',
                  color: 'var(--muted)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                }}
              >
                {t('restoreTheme', lang)}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  /* ----- Language Tab Render ----- */
  const renderLanguage = () => {
    const languages: { code: LanguageCode; name: string; native: string; desc: string }[] = [
      {
        code: 'en',
        name: 'English',
        native: 'English (US)',
        desc: 'Default international English interface and quotes.',
      },
      {
        code: 'ta',
        name: 'Tamil',
        native: 'தமிழ் (Tamil)',
        desc: 'தமிழ் இடைமுகம், பொன்மொழிகள் மற்றும் தனிப்பயன் நேரமானி.',
      },
      {
        code: 'es',
        name: 'Spanish',
        native: 'Español',
        desc: 'Interfaz y frases en español para estudiar con calma.',
      },
    ];

    return (
      <div className="content-inner">
        <h1 id="setTitle">{t('tabLanguage', lang)}</h1>
        <p className="sub-t">
          {lang === 'ta'
            ? 'உங்கள் விருப்பத்திற்கேற்ப பயன்பாட்டின் மொழியைத் தேர்வு செய்யவும்.'
            : 'Select your preferred interface language. Peakus adapts all text and quotes instantly.'}
        </p>

        <div className="card">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {languages.map(l => {
              const isSelected = (settings.language || 'en') === l.code;
              return (
                <button
                  key={l.code}
                  onClick={() => {
                    const next = { ...settings, language: l.code };
                    onUpdateSettings(next, 'language');
                    onToast(`Language changed to ${l.native}`);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '14px 18px',
                    borderRadius: '12px',
                    background: isSelected ? 'var(--accent-soft)' : 'var(--card-2)',
                    border: `1.5px solid ${isSelected ? 'var(--accent)' : 'var(--line-2)'}`,
                    textAlign: 'left',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <b style={{ fontSize: '16px', color: isSelected ? '#fff' : 'var(--text)' }}>
                        {l.native}
                      </b>
                      <span style={{ fontSize: '12px', color: 'var(--muted)' }}>({l.name})</span>
                    </div>
                    <span style={{ display: 'block', fontSize: '13px', color: 'var(--muted)', marginTop: '2px' }}>
                      {l.desc}
                    </span>
                  </div>

                  {isSelected && (
                    <span style={{ color: 'var(--accent-text)', width: '22px', height: '22px' }}>
                      <Icon name="check" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  /* ----- Music Tab Render ----- */
  const renderMusic = () => {
    const music = settings.music;
    return (
      <div className="content-inner">
        <h1 id="setTitle">{t('music', lang)}</h1>
        <p className="sub-t">{t('musicDesc', lang)}</p>

        <div className="card">
          <div className="row center-y">
            <div className="txt">
              <b>{t('musicTitle', lang)}</b>
              <span>{music.playing ? t('streamPlaying', lang) : t('streamPaused', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={music.playing}
              onClick={() => updateSettingField('music.playing', !music.playing)}
            />
          </div>

          <div className="slider-row" style={{ marginTop: '12px' }}>
            <label>{t('musicVolume', lang)}</label>
            <input
              type="range"
              min="0"
              max="100"
              value={music.volume}
              style={{ '--p': `${music.volume}%` } as any}
              onChange={e => updateSettingField('music.volume', Number(e.target.value))}
            />
            <output>{music.volume}%</output>
          </div>
        </div>

        <div className="card">
          <h3>{t('presetStreams', lang)}</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '12px' }}>
            {YOUTUBE_MUSIC_PRESETS.map(preset => {
              const isCurrent = music.youtubeId === preset.id;
              return (
                <button
                  key={preset.id}
                  onClick={() => {
                    const next = {
                      ...settings,
                      music: {
                        ...music,
                        youtubeId: preset.id,
                        title: preset.title,
                        streamUrl: preset.url,
                        playing: true,
                      },
                    };
                    onUpdateSettings(next, 'music');
                    onToast(`${t('nowStreaming', lang)}: ${preset.title}`);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    background: isCurrent ? 'var(--accent-soft)' : 'var(--card-2)',
                    border: `1px solid ${isCurrent ? 'var(--accent)' : 'var(--line-2)'}`,
                    textAlign: 'left',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ color: isCurrent ? 'var(--accent-text)' : 'var(--muted)' }}>
                      <Icon name="disc" />
                    </span>
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 600 }}>{preset.title}</div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)' }}>{preset.author}</div>
                    </div>
                  </div>
                  {isCurrent && music.playing ? (
                    <span style={{ color: '#34d399' }}>
                      <Icon name="volume" />
                    </span>
                  ) : (
                    <span style={{ color: 'var(--muted)' }}>
                      <Icon name="play" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  /* ----- Clock Tab Render ----- */
  const renderClock = () => {
    const c = settings.clock;
    const styles: [string, string][] = [
      ['bold', 'Bold Display'],
      ['thin', 'Thin Display'],
      ['minimal', 'Minimal Sans'],
      ['serif', 'Serif Elegant'],
      ['hand', 'Handwritten'],
      ['minimal-light', 'Light Sans'],
      ['serif-condensed', 'Condensed Serif'],
      ['outfit', 'Outfit Modern'],
      ['plus-jakarta', 'Plus Jakarta Sans'],
      ['dm-sans', 'DM Sans Geometric'],
      ['fraunces', 'Fraunces Editorial'],
      ['space-mono', 'Space Mono Code'],
      ['syne', 'Syne Brutalist'],
    ];

    return (
      <div className="content-inner">
        <h1 id="setTitle">{t('tabClock', lang)}</h1>
        <p className="sub-t">{t('clockSubtitle', lang)}</p>

        <div className="card">
          <h3>{t('clockSubtitle', lang)}</h3>
          <div className="opt-grid two">
            {[
              ['12', t('format12', lang), '2:24'],
              ['24', t('format24', lang), '14:24'],
            ].map(([v, n, text]) => (
              <button
                key={v}
                className="opt"
                aria-pressed={c.format === v}
                onClick={() => updateSettingField('clock.format', v)}
              >
                <span className="face photo" style={{ backgroundColor: 'var(--card-2)' }}>
                  <span
                    className="fclock"
                    style={{
                      ...(c.nowMode
                        ? clockFontStyle
                        : { fontFamily: 'var(--display-font)', fontWeight: 800 }),
                      fontSize: '34px',
                    }}
                  >
                    {c.nowMode ? NOW_DISPLAY_TEXT : text}
                  </span>
                </span>
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="row center-y">
            <div className="txt">
              <b>{t('nowModeTitle', lang)}</b>
              <span>{t('nowModeDesc', lang)}</span>
            </div>
            <button
              type="button"
              id="toggleNowMode"
              data-testid="toggleNowMode"
              className="switch"
              role="switch"
              aria-label={t('nowModeTitle', lang)}
              aria-checked={!!c.nowMode}
              onClick={() => updateSettingField('clock.nowMode', !c.nowMode)}
            />
          </div>

          <div className="row center-y">
            <div className="txt">
              <b>{t('flipClock', lang)}</b>
              <span>{t('flipClockDesc', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={c.flip}
              onClick={() => updateSettingField('clock.flip', !c.flip)}
            />
          </div>

          <div className="row center-y">
            <div className="txt">
              <b>{t('showSeconds', lang)}</b>
              <span>{t('showSecondsDesc', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={c.seconds}
              onClick={() => updateSettingField('clock.seconds', !c.seconds)}
            />
          </div>

          <div className="row center-y">
            <div className="txt">
              <b>{t('showDate', lang)}</b>
              <span>{t('showDateDesc', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={c.date}
              onClick={() => updateSettingField('clock.date', !c.date)}
            />
          </div>

          <div className="row center-y">
            <div className="txt">
              <b>{t('dynamicGreetings', lang)}</b>
              <span>{t('dynamicGreetingsDesc', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={c.dynamicGreetings}
              onClick={() => updateSettingField('clock.dynamicGreetings', !c.dynamicGreetings)}
            />
          </div>

          <div className="row center-y">
            <div className="txt">
              <b>{t('showGreetings', lang)}</b>
              <span>{t('showGreetingsDesc', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={c.greetings}
              onClick={() => updateSettingField('clock.greetings', !c.greetings)}
            />
          </div>

          <div className="field" style={{ marginTop: '8px' }}>
            <label htmlFor="nameIn">{t('yourName', lang)}</label>
            <input
              type="text"
              id="nameIn"
              maxLength={40}
              value={settings.name}
              style={{ maxWidth: '280px' }}
              onChange={e => updateSettingField('name', e.target.value)}
            />
          </div>
        </div>

        <div className="card">
          <h3>{t('clockStyleTitle', lang)}</h3>
          <div className="opt-grid">
            {styles.map(([v, n]) => (
              <button
                key={v}
                className="opt"
                data-testid={`clockStyleBtn-${v}`}
                aria-pressed={c.style === v}
                onClick={() => updateSettingField('clock.style', v)}
              >
                <span className="face photo" style={{ backgroundColor: 'var(--card-2)' }}>
                  <span
                    className={`clock style-${v}${c.nowMode ? ' is-now' : ''}`}
                    style={{ fontSize: c.nowMode ? '32px' : '38px', color: '#fff' }}
                  >
                    {c.nowMode ? NOW_DISPLAY_TEXT : '9:24'}
                  </span>
                </span>
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          <h3>{t('clockSize', lang)}</h3>
          <div className="slider-row">
            <label>{t('clockSize', lang)}</label>
            <input
              type="range"
              min="50"
              max="170"
              step="5"
              value={c.size}
              style={{ '--p': `${((c.size - 50) / 120) * 100}%` } as any}
              onChange={e => updateSettingField('clock.size', Number(e.target.value))}
            />
            <output>{c.size}%</output>
          </div>

          <div className="row center-y">
            <div className="txt">
              <b>{t('clockColor', lang)}</b>
            </div>
            <div className="swatches">
              {['#ffffff', '#fff4e0', '#e9ddff', '#d6f5e8', '#ffd9e6', '#cfe8ff'].map(col => (
                <button
                  key={col}
                  type="button"
                  className="swatch"
                  style={{ background: col }}
                  aria-label={`Clock color ${col}`}
                  aria-pressed={c.color.toLowerCase() === col.toLowerCase()}
                  onClick={() => updateSettingField('clock.color', col)}
                />
              ))}
              <input
                type="color"
                aria-label="Custom clock color picker"
                value={normalizeHex(c.color) || '#ffffff'}
                onInput={e => {
                  const val = normalizeHex((e.target as HTMLInputElement).value);
                  if (val) {
                    setClockHexInput(val);
                    updateSettingField('clock.color', val);
                  }
                }}
                onChange={e => {
                  const val = normalizeHex(e.target.value);
                  if (val) {
                    setClockHexInput(val);
                    updateSettingField('clock.color', val);
                  }
                }}
              />
              <input
                type="text"
                id="customClockHexInput"
                aria-label="Custom clock hex"
                value={clockHexInput}
                maxLength={7}
                spellCheck={false}
                placeholder="#ffffff"
                className="hex-text-input"
                onChange={e => {
                  const raw = e.target.value;
                  setClockHexInput(raw);
                  const val = normalizeHex(raw);
                  if (val) {
                    updateSettingField('clock.color', val);
                  }
                }}
                onBlur={() => {
                  const val = normalizeHex(clockHexInput);
                  if (val) {
                    setClockHexInput(val);
                    updateSettingField('clock.color', val);
                  } else {
                    setClockHexInput(c.color);
                  }
                }}
              />
            </div>
          </div>

          <div className="section-actions">
            <button
              className="btn ghost"
              onClick={() => {
                updateSettingField('clock', clone(DEFAULTS.clock));
                onToast(t('restoreClock', lang));
              }}
            >
              {t('restoreClock', lang)}
            </button>
          </div>
        </div>
      </div>
    );
  };

  /* ----- Timer Tab Render ----- */
  const renderTimer = () => {
    const tSettings = settings.timer;
    const infinite = !tSettings.hardcoreMode && tSettings.mode === 'infinite';
    const pomo = !infinite && tSettings.mode === 'pomodoro';
    const activeTask = tasks.find(x => x.active && !x.deleted && !x.done);
    const sampleFaceText = effectiveNowMode ? NOW_DISPLAY_TEXT : infinite ? '00:00' : '25:00';
    const sampleFaceStyle = effectiveNowMode ? clockFontStyle : undefined;

    const timerStyles = [
      [
        'default',
        'Default',
        <span key="def" style={{ ...sampleFaceStyle, fontSize: '24px', fontWeight: sampleFaceStyle?.fontWeight ?? 600 }}>
          {sampleFaceText}
        </span>,
      ],
      [
        'flip',
        'Flip',
        effectiveNowMode ? (
          <span key="flip" style={{ display: 'flex', gap: '4px', ...clockFontStyle }}>
            {['N', 'O', 'W'].map(ch => (
              <b key={ch} style={{ background: '#2a2a32', padding: '5px 8px', borderRadius: '5px', fontSize: '18px' }}>
                {ch}
              </b>
            ))}
          </span>
        ) : (
          <span key="flip" style={{ display: 'flex', gap: '6px' }}>
            <b style={{ background: '#2a2a32', padding: '6px 9px', borderRadius: '5px', fontSize: '20px' }}>
              {infinite ? '0' : '2'}
            </b>
            <b style={{ background: '#2a2a32', padding: '6px 9px', borderRadius: '5px', fontSize: '20px' }}>
              {infinite ? '0' : '5'}
            </b>
          </span>
        ),
      ],
      [
        'bar',
        'Progress Bar',
        <span key="bar" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
          <small className="fsmall" style={sampleFaceStyle}>{sampleFaceText}</small>
          <i style={{ display: 'block', width: '110px', height: '7px', borderRadius: '9px', background: 'linear-gradient(90deg,#fff 62%,#555 62%)' }} />
        </span>,
      ],
      [
        'gauge',
        'Gauge Ring',
        <span key="gauge" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <svg width="36" height="36" viewBox="0 0 36 36">
            <circle cx="18" cy="18" r="14" fill="none" stroke="#555" strokeWidth="5" />
            <circle cx="18" cy="18" r="14" fill="none" stroke="#fff" strokeWidth="5" strokeDasharray="88" strokeDashoffset="22" transform="rotate(-90 18 18)" />
          </svg>
          <small className="fsmall" style={sampleFaceStyle}>{sampleFaceText}</small>
        </span>,
      ],
      [
        'dots',
        'Dot Matrix',
        <span key="dots" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
          <span style={{ display: 'grid', gridTemplateColumns: 'repeat(8,5px)', gap: '3px' }}>
            {Array.from({ length: 24 }, (_, i) => (
              <i key={i} style={{ width: '5px', height: '5px', background: '#fff', opacity: i < 17 ? 1 : 0.3 }} />
            ))}
          </span>
          <small className="fsmall" style={sampleFaceStyle}>{sampleFaceText}</small>
        </span>,
      ],
      [
        'pie',
        'Pie Fill',
        <span key="pie" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <svg width="34" height="34" viewBox="0 0 34 34">
            <circle cx="17" cy="17" r="15" fill="#555" />
            <path d="M17 17V2a15 15 0 1 1-15 15z" fill="#fff" />
          </svg>
          <small className="fsmall" style={sampleFaceStyle}>{sampleFaceText}</small>
        </span>,
      ],
    ];

    const alerts = audioX.getAlerts() as Record<string, { name: string }>;

    return (
      <div className="content-inner">
        <h1 id="setTitle">{t('tabTimer', lang)}</h1>
        <p className="sub-t">{t('timerSubtitle', lang)}</p>

        <div className="card">
          <div className="field">
            <label htmlFor="tmMode">{t('timerMode', lang)}</label>
            <select
              id="tmMode"
              data-testid="selectTimerMode"
              value={tSettings.hardcoreMode ? 'pomodoro' : tSettings.mode}
              disabled={!!tSettings.hardcoreMode}
              onChange={e => updateSettingField('timer.mode', e.target.value)}
            >
              <option value="pomodoro">{t('pomoMode', lang)}</option>
              <option value="countdown">{t('countdownMode', lang)}</option>
              <option value="infinite">{t('infiniteMode', lang)}</option>
            </select>
          </div>

          {infinite && (
            <div
              data-testid="infiniteModeNotice"
              style={{
                marginTop: '10px',
                padding: '12px 14px',
                borderRadius: '12px',
                background: 'rgba(var(--accent-rgb), 0.12)',
                border: '1px solid rgba(var(--accent-rgb), 0.3)',
                fontSize: '12.5px',
                color: 'rgba(255,255,255,0.88)',
                lineHeight: 1.5,
              }}
            >
              <strong>∞ {t('infiniteMode', lang)}:</strong> {t('infiniteModeDesc', lang)}
            </div>
          )}

          {pomo && (
            <div className="row center-y">
              <div className="txt">
                <b>{t('etaModeTitle', lang)}</b>
                <span>
                  {t('etaModeDesc', lang)}{' '}
                  {activeTask
                    ? activeTask.estimate
                      ? `(${activeTask.title}: ${activeTask.estimate} min)`
                      : `(${activeTask.title})`
                    : ''}
                </span>
              </div>
              <button
                className="switch"
                role="switch"
                aria-checked={tSettings.etaMode}
                onClick={() => updateSettingField('timer.etaMode', !tSettings.etaMode)}
              />
            </div>
          )}

          {!infinite && (
            <>
              <h3 style={{ marginTop: '14px' }}>{t('durationsTitle', lang)}</h3>
              <p className="desc">{t('durationsDesc', lang)}</p>

              {/* Quick Apply Preset Chips */}
              {pomo && presets.length > 0 && (
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--muted)', marginBottom: '8px' }}>
                    {t('presetsTitle', lang)}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {presets.map(p => {
                      const isCurrent =
                        settings.timer.focus === p.focus &&
                        settings.timer.short === p.short &&
                        settings.timer.long === p.long;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onSelectPreset && onSelectPreset(p)}
                          style={{
                            padding: '6px 14px',
                            borderRadius: '8px',
                            fontSize: '12.5px',
                            fontWeight: 650,
                            backgroundColor: isCurrent ? 'var(--accent)' : 'rgba(255, 255, 255, 0.08)',
                            border: isCurrent ? '1px solid rgba(255, 255, 255, 0.35)' : '1px solid rgba(255, 255, 255, 0.12)',
                            color: isCurrent ? '#ffffff' : 'rgba(255, 255, 255, 0.8)',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          {p.name} ({p.focus}m / {p.short}m)
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="fields">
                {pomo ? (
                  <>
                    <div className="field">
                      <label>{t('focusDur', lang)}</label>
                      <span className="num">
                        <input
                          type="number"
                          min="1"
                          max="240"
                          value={tSettings.focus}
                          onChange={e => updateSettingField('timer.focus', Number(e.target.value))}
                        />
                        <span>min</span>
                      </span>
                    </div>
                    <div className="field">
                      <label>{t('shortDur', lang)}</label>
                      <span className="num">
                        <input
                          type="number"
                          min="1"
                          max="120"
                          value={tSettings.short}
                          onChange={e => updateSettingField('timer.short', Number(e.target.value))}
                        />
                        <span>min</span>
                      </span>
                    </div>
                    <div className="field">
                      <label>{t('longDur', lang)}</label>
                      <span className="num">
                        <input
                          type="number"
                          min="1"
                          max="180"
                          value={tSettings.long}
                          onChange={e => updateSettingField('timer.long', Number(e.target.value))}
                        />
                        <span>min</span>
                      </span>
                    </div>
                    <div className="field">
                      <label>
                        {t('sessionsUntilLong', lang)}
                        {tSettings.hardcoreMode && (
                          <span className="hardcore-lock-tag" style={{ marginLeft: '6px' }}>
                            {t('hardcoreLockedBadge', lang)}
                          </span>
                        )}
                      </label>
                      <span className="num">
                        <input
                          type="number"
                          min="1"
                          max="12"
                          disabled={!!tSettings.hardcoreMode}
                          value={tSettings.hardcoreMode ? 4 : tSettings.cycles}
                          onChange={e => updateSettingField('timer.cycles', Number(e.target.value))}
                        />
                        <span>ses.</span>
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="field">
                    <label>{t('countdownDur', lang)}</label>
                    <span className="num">
                      <input
                        type="number"
                        min="1"
                        max="600"
                        value={tSettings.countdown}
                        onChange={e => updateSettingField('timer.countdown', Number(e.target.value))}
                      />
                      <span>min</span>
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* 3 Custom Pomodoro Presets Card (Saved in browser) */}
        {pomo && (
          <div className="card">
            <h3>
              <Icon name="timer" /> {t('presetsTitle', lang)}
            </h3>
            <p className="desc">{t('presetsDesc', lang)}</p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '12px' }}>
              {editablePresets.map((preset, index) => {
                const isCurrent =
                  settings.timer.focus === preset.focus &&
                  settings.timer.short === preset.short &&
                  settings.timer.long === preset.long;

                return (
                  <div
                    key={preset.id}
                    style={{
                      padding: '14px',
                      borderRadius: '12px',
                      background: isCurrent ? 'var(--accent-soft)' : 'var(--card-2)',
                      border: `1.5px solid ${isCurrent ? 'var(--accent)' : 'var(--line-2)'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 180px', minWidth: 0 }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: isCurrent ? 'var(--accent)' : 'rgba(255,255,255,0.12)',
                            color: '#fff',
                            flexShrink: 0,
                          }}
                        >
                          Preset #{index + 1}
                        </span>
                        <input
                          type="text"
                          value={preset.name}
                          placeholder={t('presetName', lang)}
                          style={{
                            fontWeight: 700,
                            fontSize: '13px',
                            padding: '4px 8px',
                            flex: '1 1 auto',
                            minWidth: 0,
                            maxWidth: '180px',
                          }}
                          onChange={e => handleUpdatePresetField(preset.id, 'name', e.target.value)}
                        />
                      </div>

                      <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: '5px 12px', fontSize: '12px' }}
                          onClick={() => handleSavePreset(preset)}
                        >
                          {t('savePreset', lang)}
                        </button>
                        <button
                          type="button"
                          className="btn primary"
                          style={{ padding: '5px 12px', fontSize: '12px' }}
                          onClick={() => handleApplyPreset(preset)}
                        >
                          {t('applyPreset', lang)}
                        </button>
                      </div>
                    </div>

                    <div className="preset-fields">
                      <div className="field">
                        <label>{t('focusDur', lang)}</label>
                        <span className="num">
                          <input
                            type="number"
                            min="1"
                            max="240"
                            value={preset.focus}
                            onChange={e =>
                              handleUpdatePresetField(preset.id, 'focus', Number(e.target.value))
                            }
                          />
                          <span>m</span>
                        </span>
                      </div>
                      <div className="field">
                        <label>{t('shortDur', lang)}</label>
                        <span className="num">
                          <input
                            type="number"
                            min="1"
                            max="120"
                            value={preset.short}
                            onChange={e =>
                              handleUpdatePresetField(preset.id, 'short', Number(e.target.value))
                            }
                          />
                          <span>m</span>
                        </span>
                      </div>
                      <div className="field">
                        <label>{t('longDur', lang)}</label>
                        <span className="num">
                          <input
                            type="number"
                            min="1"
                            max="180"
                            value={preset.long}
                            onChange={e =>
                              handleUpdatePresetField(preset.id, 'long', Number(e.target.value))
                            }
                          />
                          <span>m</span>
                        </span>
                      </div>
                      <div className="field">
                        <label>{t('sessionsUntilLong', lang)}</label>
                        <span className="num">
                          <input
                            type="number"
                            min="1"
                            max="12"
                            value={preset.cycles}
                            onChange={e =>
                              handleUpdatePresetField(preset.id, 'cycles', Number(e.target.value))
                            }
                          />
                          <span>ses</span>
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="card">
          <h3>{t('timerStyleTitle', lang)}</h3>
          <div className="opt-grid">
            {timerStyles.map(([v, n, face]) => (
              <button
                key={v as string}
                className="opt"
                aria-pressed={tSettings.style === v}
                onClick={() => updateSettingField('timer.style', v)}
              >
                <span className="face">{face}</span>
                {n as string}
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          {/* Flow Mode Toggle */}
          <div className="row center-y">
            <div className="txt">
              <b>
                {t('flowMode', lang)}
                {infinite && (
                  <span className="hardcore-lock-tag" style={{ marginLeft: '6px' }}>
                    Disabled in Infinite
                  </span>
                )}
              </b>
              <span>{t('flowModeDesc', lang)}</span>
            </div>
            <button
              id="toggleFlowMode"
              className={`switch ${infinite ? 'locked' : ''}`}
              role="switch"
              aria-checked={infinite ? false : !!tSettings.flowMode}
              aria-disabled={infinite}
              onClick={() => {
                if (infinite) {
                  onToast('Flow Mode is not needed in Infinite Mode — timer already runs open-ended.', 'err');
                  return;
                }
                updateSettingField('timer.flowMode', !tSettings.flowMode);
              }}
            />
          </div>

          {/* Hardcore Mode Toggle */}
          <div className="row center-y">
            <div className="txt">
              <b>
                {t('hardcoreMode', lang)}{' '}
                <span className="hc-xp-pill">+{Math.round(BOUNTY_HARDCORE_BONUS * 100)}% Bounty Bonus</span>
                {infinite && (
                  <span
                    data-testid="hardcoreInfiniteDisabledTag"
                    className="hardcore-lock-tag"
                    style={{ marginLeft: '6px' }}
                  >
                    Unavailable in Infinite
                  </span>
                )}
              </b>
              <span>
                {infinite
                  ? 'Hardcore Mode does not work on Infinite Mode.'
                  : t('hardcoreModeDesc', lang)}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              {tSettings.hardcoreMode && onRequestQuitHardcore && (
                <button
                  type="button"
                  id="btnSettingsQuitHardcore"
                  className="hardcore-quit-btn"
                  onClick={onRequestQuitHardcore}
                >
                  {t('quitHardcore', lang)}
                </button>
              )}
              <button
                id="toggleHardcoreMode"
                className={`switch ${infinite ? 'locked' : ''}`}
                role="switch"
                aria-label={t('hardcoreMode', lang)}
                aria-checked={infinite ? false : !!tSettings.hardcoreMode}
                aria-disabled={infinite}
                onClick={() => {
                  if (infinite) {
                    onToast('Hardcore Mode does not work on Infinite Mode.', 'err');
                    return;
                  }
                  if (tSettings.hardcoreMode) {
                    onRequestQuitHardcore?.();
                    return;
                  }
                  updateSettingField('timer.hardcoreMode', true);
                  onToast('Hardcore Mode ON — Auto-start Focus & Breaks locked. Finish 4 sessions or Quit!');
                }}
              />
            </div>
          </div>

          <div className="row center-y">
            <div className="txt">
              <b>{t('progressBar', lang)}</b>
              <span>{t('progressBarDesc', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={tSettings.progressBar}
              onClick={() => updateSettingField('timer.progressBar', !tSettings.progressBar)}
            />
          </div>

          <div className="row center-y">
            <div className="txt">
              <b>{t('notifyOnEnd', lang)}</b>
              <span>{t('notifyOnEndDesc', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={tSettings.notify}
              onClick={async () => {
                if (!tSettings.notify && 'Notification' in window) {
                  const perm = await Notification.requestPermission();
                  if (perm !== 'granted') return;
                }
                updateSettingField('timer.notify', !tSettings.notify);
              }}
            />
          </div>

          {!infinite && (
            <div className="row center-y">
              <div className="txt">
                <b>
                  {pomo ? t('autoBreak', lang) : 'Auto-restart'}
                  {tSettings.hardcoreMode && (
                    <span className="hardcore-lock-tag" data-testid="autoBreakLockTag">
                      {t('hardcoreLockedBadge', lang)}
                    </span>
                  )}
                </b>
                <span>{pomo ? t('autoBreakDesc', lang) : 'Restart countdown on end.'}</span>
              </div>
              <button
                id="toggleAutoBreak"
                className={`switch ${tSettings.hardcoreMode ? 'locked' : ''}`}
                role="switch"
                aria-label={pomo ? t('autoBreak', lang) : 'Auto-restart'}
                aria-checked={tSettings.hardcoreMode ? true : tSettings.autoBreak}
                aria-disabled={!!tSettings.hardcoreMode}
                onClick={() => {
                  if (tSettings.hardcoreMode) {
                    onToast('Locked in Hardcore Mode — Auto-start Breaks is mandatory!', 'err');
                    return;
                  }
                  updateSettingField('timer.autoBreak', !tSettings.autoBreak);
                }}
              />
            </div>
          )}

          {pomo && (
            <div className="row center-y">
              <div className="txt">
                <b>
                  {t('autoFocus', lang)}
                  {tSettings.hardcoreMode && (
                    <span className="hardcore-lock-tag" data-testid="autoFocusLockTag">
                      {t('hardcoreLockedBadge', lang)}
                    </span>
                  )}
                </b>
                <span>{t('autoFocusDesc', lang)}</span>
              </div>
              <button
                id="toggleAutoFocus"
                className={`switch ${tSettings.hardcoreMode ? 'locked' : ''}`}
                role="switch"
                aria-label={t('autoFocus', lang)}
                aria-checked={tSettings.hardcoreMode ? true : tSettings.autoFocus}
                aria-disabled={!!tSettings.hardcoreMode}
                onClick={() => {
                  if (tSettings.hardcoreMode) {
                    onToast('Locked in Hardcore Mode — Auto-start Focus is mandatory!', 'err');
                    return;
                  }
                  updateSettingField('timer.autoFocus', !tSettings.autoFocus);
                }}
              />
            </div>
          )}

          <div className="row center-y">
            <div className="txt">
              <b>{t('showStreakSetting', lang)}</b>
              <span>{t('showStreakDesc', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={tSettings.showStreak}
              onClick={() => updateSettingField('timer.showStreak', !tSettings.showStreak)}
            />
          </div>

          <div className="field" style={{ marginTop: '8px' }}>
            <label>{t('streakGoalSetting', lang)}</label>
            <span className="num">
              <input
                type="number"
                min="1"
                max="600"
                value={tSettings.streakGoal}
                onChange={e => updateSettingField('timer.streakGoal', Number(e.target.value))}
              />
              <span>min</span>
            </span>
          </div>
        </div>

        <div className="card">
          <h3>{t('alertSoundTitle', lang)}</h3>
          <p className="desc">{t('alertSoundDesc', lang)}</p>

          <div
            className="seg outline-chips"
            role="group"
            aria-label="Alert sound"
            style={{ marginBottom: '14px' }}
          >
            {Object.entries(alerts).map(([id, a]) => (
              <button
                key={id}
                aria-pressed={tSettings.sound === id}
                onClick={() => {
                  updateSettingField('timer.sound', id);
                  audioX.playAlert(id, tSettings.volume);
                }}
              >
                {a.name}
              </button>
            ))}
          </div>

          <div className="slider-row">
            <label>{t('alertVolume', lang)}</label>
            <input
              type="range"
              min="0"
              max="100"
              value={tSettings.volume}
              style={{ '--p': `${tSettings.volume}%` } as any}
              onChange={e => updateSettingField('timer.volume', Number(e.target.value))}
            />
            <output>{tSettings.volume}%</output>
          </div>
        </div>

        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 style={{ margin: 0 }}>
                <Icon name="timer" /> Changing Icons (Session Tallies)
              </h3>
              <p className="desc" style={{ margin: '4px 0 0' }}>
                The icon advances as you finish more focus sessions.
              </p>
            </div>
            {tSettings.tallies === 'emoji' && (
              <span
                style={{
                  fontSize: '11.5px',
                  padding: '3px 9px',
                  borderRadius: '20px',
                  background: 'var(--accent-soft)',
                  color: 'var(--accent-text)',
                  fontWeight: 650,
                  border: '1px solid var(--accent-border)',
                }}
              >
                Aesthetic Mode
              </span>
            )}
          </div>

          {/* Style Selector */}
          <div className="seg" role="group" aria-label="Tally display style" style={{ marginBottom: '16px' }}>
            <button
              type="button"
              aria-pressed={tSettings.tallies === 'emoji'}
              onClick={() => updateSettingField('timer.tallies', 'emoji')}
            >
              🎨 Emoji Progression
            </button>
            <button
              type="button"
              aria-pressed={tSettings.tallies === 'dots'}
              onClick={() => updateSettingField('timer.tallies', 'dots')}
            >
              ● Classic Dots
            </button>
            <button
              type="button"
              aria-pressed={tSettings.tallies === 'numbers'}
              onClick={() => updateSettingField('timer.tallies', 'numbers')}
            >
              🔢 Numbers (1/4)
            </button>
            <button
              type="button"
              aria-pressed={tSettings.tallies === 'none'}
              onClick={() => updateSettingField('timer.tallies', 'none')}
            >
              ✕ Hidden
            </button>
          </div>

          {/* If Emoji Progression is selected, render live preview and themes grid */}
          {tSettings.tallies === 'emoji' && (
            <>
              {/* Live Preview Strip */}
              <div
                style={{
                  padding: '14px 18px',
                  borderRadius: '12px',
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid var(--line-2)',
                  marginBottom: '16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 650 }}>
                    Live Stage Preview
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginTop: '8px' }}>
                    {resolveTallyEmojis(tSettings.tallyTheme, tSettings.customTallyEmojis, 4).map((emoji, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: '3px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: '24px',
                            opacity: idx < 2 ? 1 : idx === 2 ? 0.9 : 0.3,
                            filter: idx < 2 ? 'drop-shadow(0 2px 6px rgba(0,0,0,0.3))' : undefined,
                            transform: idx < 2 ? 'scale(1.05)' : undefined,
                            transition: 'all 0.2s ease',
                          }}
                        >
                          {emoji}
                        </span>
                        <span
                          style={{
                            width: '4px',
                            height: '4px',
                            borderRadius: '50%',
                            background: idx < 2 ? 'var(--accent)' : idx === 2 ? '#ffffff' : 'rgba(255,255,255,0.2)',
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ fontSize: '12px', color: 'var(--muted)', textAlign: 'right' }}>
                  Current Theme:{' '}
                  <b style={{ color: '#ffffff' }}>
                    {tSettings.tallyTheme === 'custom'
                      ? 'Custom Emojis'
                      : getTallyTheme(tSettings.tallyTheme).name}
                  </b>
                  <div style={{ fontSize: '11px', color: 'var(--faint)' }}>
                    Progresses as you focus and complete sessions
                  </div>
                </div>
              </div>

              {/* Theme Grid Matching Reference Screenshot */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                  gap: '10px',
                  marginBottom: '16px',
                }}
              >
                {TALLY_THEMES.map(theme => {
                  const isSelected = (tSettings.tallyTheme || DEFAULT_TALLY_THEME) === theme.id;
                  return (
                    <button
                      type="button"
                      key={theme.id}
                      onClick={() => updateSettingField('timer.tallyTheme', theme.id)}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '12px',
                        background: isSelected ? 'var(--accent-soft)' : 'rgba(255, 255, 255, 0.03)',
                        border: `1.5px solid ${isSelected ? 'var(--accent)' : 'var(--line-2)'}`,
                        boxShadow: isSelected ? '0 4px 16px var(--accent-glow)' : 'none',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                    >
                      {/* Radio Circle */}
                      <span
                        style={{
                          width: '18px',
                          height: '18px',
                          borderRadius: '50%',
                          border: `2px solid ${isSelected ? 'var(--accent)' : 'rgba(255, 255, 255, 0.3)'}`,
                          display: 'grid',
                          placeItems: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {isSelected && (
                          <span
                            style={{
                              width: '8px',
                              height: '8px',
                              borderRadius: '50%',
                              background: 'var(--accent)',
                            }}
                          />
                        )}
                      </span>

                      {/* 4 Emojis */}
                      <span
                        style={{
                          fontSize: '18px',
                          letterSpacing: '2px',
                          flexShrink: 0,
                          lineHeight: 1,
                        }}
                      >
                        {theme.emojis.join(' ')}
                      </span>

                      {/* Theme Name */}
                      <span
                        style={{
                          fontSize: '13px',
                          fontWeight: isSelected ? 700 : 550,
                          color: isSelected ? '#ffffff' : 'rgba(255, 255, 255, 0.85)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {theme.name}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Custom Emojis ("Choose Your Own") Card */}
              <div
                style={{
                  padding: '16px',
                  borderRadius: '12px',
                  background: tSettings.tallyTheme === 'custom' ? 'var(--accent-soft)' : 'rgba(255, 255, 255, 0.03)',
                  border: `1.5px solid ${tSettings.tallyTheme === 'custom' ? 'var(--accent)' : 'var(--line-2)'}`,
                  marginBottom: '16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button
                      type="button"
                      onClick={() => updateSettingField('timer.tallyTheme', 'custom')}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        cursor: 'pointer',
                        color: 'inherit',
                      }}
                    >
                      <span
                        style={{
                          width: '18px',
                          height: '18px',
                          borderRadius: '50%',
                          border: `2px solid ${tSettings.tallyTheme === 'custom' ? 'var(--accent)' : 'rgba(255, 255, 255, 0.3)'}`,
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        {tSettings.tallyTheme === 'custom' && (
                          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--accent)' }} />
                        )}
                      </span>
                      <b style={{ fontSize: '14px', color: '#ffffff' }}>Choose Your Own Emojis (Custom Tally)</b>
                    </button>
                  </div>

                  <span style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                    Type or paste any 4 emojis for your sessions
                  </span>
                </div>

                {/* 4 Custom Emoji Inputs */}
                <div
                  data-testid="customTallyEmojiGrid"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                    gap: '10px',
                    width: '100%',
                    maxWidth: '360px',
                    marginBottom: '14px',
                  }}
                >
                  {[0, 1, 2, 3].map(idx => (
                    <div key={idx} style={{ textAlign: 'center', minWidth: 0 }}>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', marginBottom: '4px' }}>
                        Session {idx + 1}
                      </div>
                      <input
                        type="text"
                        maxLength={4}
                        aria-label={`Session ${idx + 1} custom emoji`}
                        value={customEmojiDraft[idx] || ''}
                        onChange={e => {
                          const val = e.target.value.trim();
                          const next = [...customEmojiDraft];
                          next[idx] = val || (idx === 0 ? '🌰' : idx === 1 ? '🌱' : idx === 2 ? '🌿' : '🌳');
                          setCustomEmojiDraft(next);
                          updateSettingField('timer.customTallyEmojis', next);
                          updateSettingField('timer.tallyTheme', 'custom');
                        }}
                        style={{
                          width: '100%',
                          minWidth: 0,
                          boxSizing: 'border-box',
                          textAlign: 'center',
                          fontSize: '20px',
                          height: '42px',
                          padding: '4px',
                          borderRadius: '8px',
                          background: 'rgba(0,0,0,0.3)',
                          border: '1px solid var(--line-2)',
                        }}
                      />
                    </div>
                  ))}
                </div>

                {/* Quick Inspirations */}
                <div>
                  <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginBottom: '8px' }}>
                    Quick presets:
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {[
                      { name: 'Cats & Dogs', emojis: ['🐱', '🐶', '🦊', '🦁'] },
                      { name: 'Power Crown', emojis: ['💎', '🔥', '⚡', '👑'] },
                      { name: 'Floral Bloom', emojis: ['🌸', '🌺', '🌼', '🌻'] },
                      { name: 'Arcade Legend', emojis: ['🎮', '🕹️', '⚔️', '🏆'] },
                      { name: 'Foodie Party', emojis: ['🍕', '🍔', '🍟', '🍦'] },
                      { name: 'Cosmic Star', emojis: ['✨', '🌟', '🌙', '🪐'] },
                    ].map(preset => (
                      <button
                        type="button"
                        key={preset.name}
                        className="btn ghost"
                        style={{ fontSize: '12px', padding: '4px 10px', height: '30px' }}
                        onClick={() => {
                          setCustomEmojiDraft(preset.emojis);
                          updateSettingField('timer.customTallyEmojis', preset.emojis);
                          updateSettingField('timer.tallyTheme', 'custom');
                          onToast(`Applied ${preset.name} emojis!`);
                        }}
                      >
                        {preset.emojis.join(' ')} {preset.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}

          <div className="section-actions">
            <button
              className="btn ghost"
              onClick={() => {
                updateSettingField('timer', clone(DEFAULTS.timer));
                onToast(t('restoreTimer', lang));
              }}
            >
              {t('restoreTimer', lang)}
            </button>
          </div>
        </div>
      </div>
    );
  };

  /* ----- Stats Tab Render ----- */
  const renderStats = () => {
    const STAT_PERIODS = [
      { id: 'today', label: 'Today' },
      { id: 'week', label: 'Week' },
      { id: 'month', label: 'Month' },
      { id: '3m', label: '3 Months' },
      { id: '6m', label: '6 Months' },
      { id: '1y', label: '1 Year' },
      { id: 'all', label: 'All Time' },
    ];

    const getPeriodCutoff = (period: string): number => {
      const todayStart = startOfDay(Date.now());
      if (period === 'today') return todayStart;
      if (period === 'week') return addDays(todayStart, -6);
      if (period === 'month') return addDays(todayStart, -29);
      if (period === '3m') return addDays(todayStart, -89);
      if (period === '6m') return addDays(todayStart, -179);
      if (period === '1y') return addDays(todayStart, -364);
      return 0;
    };

    const cutoffMs = getPeriodCutoff(statPeriod);
    const filteredSessions =
      cutoffMs > 0 ? sessions.filter(s => s.start >= cutoffMs) : sessions;

    const allStats = computeStats(sessions, tasks, settings.timer.streakGoal);
    const periodStats = computeStats(filteredSessions, tasks, settings.timer.streakGoal);
    const todayKey = toLocalDateKey();
    const rawFocusHours = allStats.totalFocusMs / 3600000;
    const decayedToday =
      activeBountyRecord?.streakResetDate === todayKey && allStats.todayFocusMs === 0;
    const effectiveStreak = decayedToday ? 0 : allStats.currentStreak;
    const fallbackSeed = computeSeedBounty(userLevel ?? 1, rawFocusHours);
    const currentBounty = clampBountyValue(activeBountyRecord?.bounty ?? fallbackSeed, fallbackSeed);
    const peakBounty = Math.max(
      currentBounty,
      clampBountyValue(activeBountyRecord?.peakBounty ?? currentBounty, currentBounty)
    );
    const bountyTier =
      activeBountyRecord?.bountyTier ?? getBountyTier(currentBounty, rawFocusHours);
    const tierProgress = getNextBountyTierProgress(currentBounty, rawFocusHours);
    const freezeAvailable = activeBountyRecord?.streakFreezeWeek !== getIsoWeekKey();
    const streakBonusPct =
      Math.min(BOUNTY_STREAK_BONUS_MAX_DAYS, Math.max(0, effectiveStreak)) *
      Math.round(BOUNTY_STREAK_BONUS_PER_DAY * 100);
    const hardcoreBonusPct = Math.round(BOUNTY_HARDCORE_BONUS * 100);

    const weeks = heatSpan === '6m' ? 26 : 53;
    const heatCells = allStats.generateHeatmap(weeks).map(cell => (
      <i
        key={cell.dateStr}
        className={cell.isFuture ? 'future' : (cell.level ? `l${cell.level}` : '')}
        title={cell.label}
      />
    ));

    const handleDeleteSession = (id: string) => {
      const next = sessions.filter(s => s.id !== id);
      onUpdateSessions(next);
      sync.touch();
    };

    const activePeriodLabel =
      STAT_PERIODS.find(p => p.id === statPeriod)?.label || 'All Time';

    return (
      <div className="content-inner" style={{ maxWidth: '760px' }}>
        <h1 id="setTitle">{lang === 'en' ? 'Focus Stats' : t('tabStats', lang)}</h1>
        <p className="sub-t">
          {lang === 'en'
            ? 'Refine your workflow with insights into your productivity patterns.'
            : t('statsSubtitle', lang)}
        </p>

        {/* Focus Bounty Progression Card */}
        <div className="card stats-level-card" data-testid="statsBountyCard">
          <div className="slc-top">
            <div className="slc-left">
              <div className="slc-eyebrow-row">
                <span className="slc-season-pill">🏴‍☠️ Focus Bounty</span>
                {decayedToday ? (
                  <span className="slc-penalty-pill" data-testid="statsBountyDecayPill">
                    ⚠️ Bounty Decayed Today · Focus to Recover
                  </span>
                ) : freezeAvailable ? (
                  <span className="slc-safe-pill">🧊 Weekly Freeze Ready</span>
                ) : (
                  <span className="slc-risk-pill">🧊 Weekly Freeze Used</span>
                )}
              </div>
              <div className="slc-title-row">
                <span
                  className="text-xl sm:text-2xl font-black text-amber-200 tabular-nums"
                  data-testid="statsBountyValue"
                >
                  {formatPosterBounty(currentBounty)}
                </span>
                <BountyTierBadge tier={bountyTier} size="md" />
              </div>
            </div>
            <div className="slc-right">
              <div className="slc-pct">{tierProgress.progressPercent}%</div>
              <div className="slc-next-txt" data-testid="statsBountyNextLabel">
                {tierProgress.remainingLabel}
              </div>
            </div>
          </div>

          <div className="slc-bar-track" aria-label="Bounty tier progress">
            <div
              className="slc-bar-fill"
              style={{ width: `${tierProgress.isMaxTier ? 100 : tierProgress.progressPercent}%` }}
            />
          </div>

          <div className="slc-metrics">
            <div className="slc-metric">
              <span className="slc-m-label">Current Bounty</span>
              <span className="slc-m-val tabular-nums">฿ {formatCompactBountyNumber(currentBounty)}</span>
            </div>
            <div className="slc-metric">
              <span className="slc-m-label">Peak Bounty</span>
              <span className="slc-m-val tabular-nums">฿ {formatCompactBountyNumber(peakBounty)}</span>
            </div>
            <div className="slc-metric is-hardcore">
              <span className="slc-m-label">🔥 Hardcore Bonus</span>
              <span className="slc-m-val">+{hardcoreBonusPct}% ฿</span>
            </div>
            <div className="slc-metric">
              <span className="slc-m-label">Streak Bonus</span>
              <span className="slc-m-val">+{streakBonusPct}% ฿</span>
            </div>
          </div>

          <div className="slc-foot">
            <span>
              Base <strong>1M ฿/hr</strong> (+{hardcoreBonusPct}% Hardcore · +1%/d streak up to +20%) · Pirate King: <strong>฿ 5B &amp; 5,000h</strong>
            </span>
            <span className="slc-hardcore-tip">
              🧊 1 Weekly Streak Freeze protects missed days · Decay drops up to -15% down to 60% Peak Bounty
            </span>
          </div>
        </div>

        {/* Period Filter Pills (matching reference Image 2) */}
        <div className="stats-periods" role="group" aria-label="Stats time period">
          {STAT_PERIODS.map(p => (
            <button
              key={p.id}
              type="button"
              className={`period-chip ${statPeriod === p.id ? 'active' : ''}`}
              aria-pressed={statPeriod === p.id}
              onClick={() => setStatPeriod(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="stat-cards">
          <div className="stat c1">
            <div className="s-top">
              {t('currentStreak', lang)} <Icon name="flameO" />
            </div>
            <div className="s-val">
              {effectiveStreak}{' '}
              {effectiveStreak === 1 ? t('streakDaySingle', lang) : t('streakDays', lang)}
            </div>
            <div className="s-foot">
              {t('bestStreak', lang)}: {allStats.bestStreak} • {settings.timer.streakGoal}m/d
            </div>
          </div>

          <div className="stat c2">
            <div className="s-top">
              {t('focusTime', lang)} <Icon name="bolt" />
            </div>
            <div className="s-val">{fmtDur(periodStats.totalFocusMs)}</div>
            <div className="s-foot">{activePeriodLabel}</div>
          </div>

          <div className="stat c3">
            <div className="s-top">
              {t('sessionsStat', lang)} <Icon name="stopwatch" />
            </div>
            <div className="s-val">{periodStats.completedFocusSessionsCount}</div>
            <div className="s-foot">
              + {periodStats.interruptedFocusSessionsCount} interrupted
            </div>
          </div>

          <div className="stat c4">
            <div className="s-top">
              {t('tasksCompleted', lang)} <Icon name="listcheck" />
            </div>
            <div className="s-val">{periodStats.completedTasksCount}</div>
            <div className="s-foot">Done in list</div>
          </div>

          <div className="stat c5">
            <div className="s-top">
              {t('breakTime', lang)} <Icon name="coffee" />
            </div>
            <div className="s-val">{fmtDur(periodStats.totalBreakMs)}</div>
            <div className="s-foot">Recharge time</div>
          </div>

          <div className="stat c6">
            <div className="s-top">
              {t('dailyAverage', lang)} <Icon name="gauge" />
            </div>
            <div className="s-val">
              {fmtDur(periodStats.dailyAverageFocusMs)}
            </div>
            <div className="s-foot">Per active day</div>
          </div>
        </div>

        {/* Focus Analytics Graph */}
        <FocusAnalyticsGraph sessions={sessions} tasks={tasks} settings={settings} lang={lang} />

        {/* Heatmap */}
        <div className="card">
          <h3>{t('focusCalendar', lang)}</h3>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
              margin: '10px 0 14px',
            }}
          >
            <div className="seg" role="group" aria-label="Span">
              {(['6m', '1y'] as const).map(s => (
                <button
                  key={s}
                  aria-pressed={heatSpan === s}
                  onClick={() => setHeatSpan(s)}
                >
                  {{ '6m': '6 Months', '1y': '1 Year' }[s]}
                </button>
              ))}
            </div>
          </div>

          <div
            className="heat-wrap"
            role="img"
            aria-label="Focus heatmap"
          >
            <div className="heat">{heatCells}</div>
          </div>

          <div className="legend">
            <span>Past</span>
            <span className="scale">
              Less{' '}
              <i style={{ background: 'rgba(255, 255, 255, 0.06)' }} />
              <i style={{ background: 'color-mix(in srgb, var(--accent) 26%, rgba(255,255,255,0.04))' }} />
              <i style={{ background: 'color-mix(in srgb, var(--accent) 50%, rgba(255,255,255,0.04))' }} />
              <i style={{ background: 'color-mix(in srgb, var(--accent) 76%, rgba(255,255,255,0.04))' }} />
              <i style={{ background: 'var(--accent)' }} /> More
            </span>
            <span>Today</span>
          </div>
        </div>

        {/* Distribution by task */}
        <div className="card">
          <h3>{t('byTaskTitle', lang)}</h3>
          <p className="desc">{t('byTaskTitle', lang)}</p>
          {periodStats.taskDistribution.length > 0 ? (
            <div className="dist">
              {periodStats.taskDistribution.slice(0, 8).map(d => (
                <div key={d.id} className="dist-row">
                  <span className="n">{d.title}</span>
                  <span className="v">
                    {fmtDur(d.ms)} • {Math.round((d.ms / (periodStats.totalFocusMs || 1)) * 100 || 0)}%
                  </span>
                  <span className="b">
                    <i
                      style={{
                        width: `${Math.min(100, Math.round((d.ms / (periodStats.totalFocusMs || 1)) * 100))}%`,
                      }}
                    />
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="desc">No tasks logged yet</p>
          )}
        </div>

        {/* Session history */}
        <div className="card">
          <h3>{t('historyTitle', lang)}</h3>
          {sessions.length > 0 ? (
            <>
              <ul className="hist">
                {sessions.slice(0, histLimit).map(s => {
                  const d = new Date(s.start);
                  const e = new Date(s.end);
                  return (
                    <li key={s.id}>
                      <div>
                        <div className="h-t">
                          {s.title || (s.kind === 'focus' ? t('phaseFocus', lang) : t('phaseShort', lang))}
                          <span className={`pill ${s.completed ? 'ok' : 'warn'}`}>
                            {s.completed ? 'Complete' : 'Interrupted'}
                          </span>
                          {s.hardcore && s.completed && (
                            <span className="pill hc" title="Hardcore 2.5× level hours">
                              🔥 2.5×
                            </span>
                          )}
                        </div>
                        <div className="h-s">
                          {d.toLocaleDateString(lang === 'ta' ? 'ta-IN' : 'en-US', { day: 'numeric', month: 'short' })} •{' '}
                          <span style={effectiveNowMode ? clockFontStyle : undefined}>
                            {effectiveNowMode
                              ? NOW_DISPLAY_TEXT
                              : `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} - ${e.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                          </span>
                        </div>
                      </div>
                      <div className="h-d">{fmtDur(s.ms)}</div>
                      <button
                        className="mini"
                        aria-label="Delete session"
                        onClick={() => handleDeleteSession(s.id)}
                      >
                        <Icon name="trash" />
                      </button>
                    </li>
                  );
                })}
              </ul>

              {sessions.length > histLimit && (
                <div className="section-actions" style={{ justifyContent: 'center' }}>
                  <button
                    className="btn ghost"
                    onClick={() => setHistLimit(prev => prev + 20)}
                  >
                    View more ({sessions.length - histLimit})
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="empty">
              <strong>No sessions yet</strong>
              Start the timer in Focus mode to record progress.
            </div>
          )}
        </div>
      </div>
    );
  };

  /* ----- Quotes Tab Render ----- */
  const renderQuotes = () => {
    const q = settings.quotes;
    const isToxic = !!q.toxicMotivation;
    const currentQuoteList = getActiveQuoteList(lang, isToxic);
    return (
      <div className="content-inner">
        <h1 id="setTitle">{t('tabQuotes', lang)}</h1>
        <p className="sub-t">
          {isToxic
            ? 'Unfiltered Toxic Motivation discipline quotes active in top right corner.'
            : 'Calming wisdom and inspiring quotes in top right corner.'}
        </p>

        <div className="card">
          <div className="row center-y">
            <div className="txt">
              <b>Show quotes</b>
              <span>Corner stays free when disabled.</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={q.show}
              onClick={() => updateSettingField('quotes.show', !q.show)}
            />
          </div>

          <div className="field" style={{ marginTop: '6px' }}>
            <label htmlFor="qRot">Rotation</label>
            <select
              id="qRot"
              value={q.rotation}
              onChange={e => updateSettingField('quotes.rotation', e.target.value)}
            >
              <option value="daily">Daily quote</option>
              <option value="hourly">Hourly quote</option>
              <option value="visit">Every time I open</option>
            </select>
          </div>
        </div>

        <div className="card">
          <h3>Custom Quote</h3>
          <p className="desc">If enabled, replaces curated quotes with your own motto.</p>
          <textarea
            maxLength={200}
            rows={3}
            placeholder="e.g. Max your focus, master your day."
            value={q.custom}
            onChange={e => updateSettingField('quotes.custom', e.target.value)}
          />

          <div className="row center-y">
            <div className="txt">
              <b>Use custom quote</b>
              <span>{q.custom.trim() ? '' : 'Type a quote above to activate.'}</span>
              {q.useCustom && q.custom.trim() && q.godMode && (
                <div className="quote-god-sub">{GOD_MODE_QUOTE_TAG}</div>
              )}
            </div>
            <button
              className="switch"
              role="switch"
              disabled={!q.custom.trim()}
              aria-checked={q.useCustom}
              onClick={() => updateSettingField('quotes.useCustom', !q.useCustom)}
            />
          </div>
        </div>

        <div className="card">
          <h3>
            {isToxic ? 'Toxic Motivation Quotes' : 'Included Quotes'} (
            {isToxic && lang === 'es' ? 'EN' : lang.toUpperCase()})
          </h3>
          <p className="desc">
            {currentQuoteList.length} {isToxic ? 'toxic motivation' : 'curated'} quotes in{' '}
            {lang === 'ta' ? 'Tamil' : !isToxic && lang === 'es' ? 'Spanish' : 'English'}.
          </p>
          <ul
            style={{
              margin: 0,
              paddingLeft: '18px',
              color: 'var(--muted)',
              columns: 2,
              columnGap: '28px',
              fontSize: '13.5px',
            }}
          >
            {currentQuoteList.map((x, i) => (
              <li key={i} style={{ marginBottom: q.godMode ? '10px' : '6px' }}>
                <div>{x}</div>
                {q.godMode && <div className="quote-god-sub">{GOD_MODE_QUOTE_TAG}</div>}
              </li>
            ))}
          </ul>
        </div>

        <div className="card god-egg-card" data-testid="godModeCard">
          <div className="row center-y">
            <div className="txt">
              <b>God</b>
              <span>Secret easter egg toggle.</span>
            </div>
            <button
              id="toggleGodMode"
              type="button"
              className="switch"
              role="switch"
              aria-label="God"
              aria-checked={!!q.godMode}
              onClick={() => {
                const nextVal = !q.godMode;
                updateSettingField('quotes.godMode', nextVal);
                onToast(nextVal ? 'God mode enabled.' : 'God mode disabled.');
              }}
            />
          </div>
        </div>
      </div>
    );
  };

  /* ----- Extras & Rebrand Tab Render ----- */
  const renderExtras = () => {
    const isFsActive = !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
    const toggleFs = async () => {
      try {
        if (isFsActive) {
          if (document.exitFullscreen) await document.exitFullscreen();
          else if ((document as any).webkitExitFullscreen)
            await (document as any).webkitExitFullscreen();
        } else {
          if (document.documentElement.requestFullscreen)
            await document.documentElement.requestFullscreen();
          else if ((document as any).webkitRequestFullscreen)
            await (document as any).webkitRequestFullscreen();
        }
      } catch {
        onToast('Fullscreen not allowed here.', 'err');
      }
    };

    return (
      <div className="content-inner">
        <h1 id="setTitle">{t('tabExtras', lang)}</h1>
        <p className="sub-t">{t('extrasSubtitle', lang)}</p>

        {/* Rebranding & Credits Card */}
        <div
          className="card"
          style={{
            background: 'linear-gradient(135deg, var(--accent-soft), rgba(255, 255, 255, 0.02))',
            borderColor: 'var(--accent-border)',
            boxShadow: '0 8px 24px -8px var(--accent-glow)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '8px' }}>
            <PeakusMountainLogo size={42} />
            <div>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>Peakus</h3>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--accent-text)', fontWeight: 600 }}>
                max your focus
              </p>
            </div>
          </div>

          <p className="desc" style={{ marginTop: '10px', marginBottom: '14px', color: 'var(--text)' }}>
            {t('creditsDesc', lang)}{' '}
            <strong style={{ color: 'var(--accent-text)' }}>human.exr</strong>
          </p>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <a
              href="https://www.instagram.com/human.exr"
              target="_blank"
              rel="noopener noreferrer"
              className="btn primary"
              style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Icon name="external" /> Instagram: @human.exr
            </a>
          </div>
        </div>

        {/* Science & App Guide Card */}
        <div className="card" data-testid="extrasScienceCard">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <Icon name="sparkles" />
            <h3 style={{ margin: 0 }}>About Peakus</h3>
          </div>
          <p className="desc" style={{ marginTop: '4px', marginBottom: '12px' }}>
            Explore how Peakus works and the focus science behind its timers, streaks, and study environments.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <a
              href="https://peakus-w6drp.surething.host/"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="extrasScienceLink"
              className="btn"
              style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <span>Know about the app and the science of peakus</span>
              <Icon name="external" />
            </a>
          </div>
        </div>

        {/* Open-Source Repository Card */}
        <div className="card" data-testid="extrasRepoCard">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <Icon name="github" />
            <h3 style={{ margin: 0 }}>GitHub Repository</h3>
          </div>
          <p className="desc" style={{ marginTop: '4px', marginBottom: '12px' }}>
            Official open-source codebase for Peakus — browse the architecture, follow new updates, report bugs, star the project, or contribute features and ambient tools.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <a
              href="https://github.com/humanbruh69/PEAKUS"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="extrasGithubRepoLink"
              className="btn"
              style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Icon name="github" />
              <span>humanbruh69/PEAKUS</span>
              <Icon name="external" />
            </a>
          </div>
        </div>

        {/* Install Peakus App (PWA) Card */}
        <PWAInstallButton variant="card" onToast={onToast} />

        <div className="card" data-testid="guiScaleCard">
          <div className="row center-y" style={{ alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
            <div className="txt" style={{ flex: '1 1 220px' }}>
              <b>{t('guiScaleTitle', lang)}</b>
              <span>{t('guiScaleDesc', lang)}</span>
            </div>
            <button
              type="button"
              id="btnCycleGuiScale"
              data-testid="guiScaleCycleBtn"
              className="btn gui-cycle-btn"
              onClick={() => {
                const next = cycleGuiScale(settings.appearance.guiScale);
                updateSettingField('appearance.guiScale', next);
              }}
            >
              GUI Scale: {formatGuiScaleLabel(settings.appearance.guiScale, window.innerWidth, window.innerHeight)}
            </button>
          </div>
          <div className="seg gui-scale-seg" role="group" aria-label={t('guiScaleTitle', lang)} style={{ marginTop: '12px' }}>
            {GUI_SCALE_OPTIONS.map(opt => {
              const active = normalizeGuiScale(settings.appearance.guiScale) === opt.value;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  data-testid={`guiScaleOpt-${String(opt.value)}`}
                  aria-pressed={active}
                  onClick={() => updateSettingField('appearance.guiScale', opt.value)}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        <div className="card">
          <div className="row center-y">
            <div className="txt">
              <b>{t('autoHideTitle', lang)}</b>
              <span>{t('autoHideDesc', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={settings.appearance.autoHide}
              onClick={() =>
                updateSettingField('appearance.autoHide', !settings.appearance.autoHide)
              }
            />
          </div>

          {settings.appearance.autoHide && (
            <div className="slider-row">
              <label>{t('autoHideDelay', lang)}</label>
              <input
                type="range"
                min="2"
                max="60"
                value={settings.appearance.autoHideDelay}
                style={
                  {
                    '--p': `${((settings.appearance.autoHideDelay - 2) / 58) * 100}%`,
                  } as any
                }
                onChange={e =>
                  updateSettingField('appearance.autoHideDelay', Number(e.target.value))
                }
              />
              <output>{settings.appearance.autoHideDelay} s</output>
            </div>
          )}

          <div className="row center-y">
            <div className="txt">
              <b>{t('showLogoTitle', lang)}</b>
              <span>{t('showLogoDesc', lang)}</span>
            </div>
            <button
              className="switch"
              role="switch"
              aria-checked={settings.appearance.showLogo}
              onClick={() =>
                updateSettingField('appearance.showLogo', !settings.appearance.showLogo)
              }
            />
          </div>

          <div className="row center-y">
            <div className="txt">
              <b>Toxic Motivation</b>
              <span>
                Hardcore, unfiltered discipline quotes (35 quotes in English & Tamil).
              </span>
            </div>
            <button
              id="toggleToxicMotivation"
              className="switch"
              role="switch"
              aria-label="Toxic Motivation"
              aria-checked={!!settings.quotes.toxicMotivation}
              onClick={() => {
                const nextVal = !settings.quotes.toxicMotivation;
                updateSettingField('quotes.toxicMotivation', nextVal);
                onToast(nextVal ? 'Toxic Motivation enabled.' : 'Toxic Motivation disabled.');
              }}
            />
          </div>
        </div>

        <div className="card">
          <h3>{t('fullscreen', lang)}</h3>
          <button className="btn" onClick={toggleFs}>
            <Icon name="expand" /> {isFsActive ? t('exitFullscreen', lang) : t('fullscreen', lang)}
          </button>
        </div>

        <div className="card">
          <h3>{t('shortcutsTitle', lang)}</h3>
          <div className="kbd-list">
            <kbd>Space</kbd>
            <span>Start / Pause timer</span>
            <kbd>R</kbd>
            <span>Reset timer (asks confirmation first)</span>
            <kbd>N / S</kbd>
            <span>Skip interval (warns first; blocked in Hardcore Mode)</span>
            <kbd>1</kbd>
            <span>Home mode</span>
            <kbd>2</kbd>
            <span>Focus mode</span>
            <kbd>3</kbd>
            <span>Ambient mode</span>
            <kbd>T</kbd>
            <span>Toggle Tasks</span>
            <kbd>M</kbd>
            <span>Toggle Ambient Sounds</span>
            <kbd>G</kbd>
            <span>Open Study Rooms</span>
            <kbd>Z</kbd>
            <span>Toggle Zen Mode</span>
            <kbd>F</kbd>
            <span>Toggle Fullscreen</span>
            <kbd>W</kbd>
            <span>Toggle Weather widget</span>
            <kbd>Y</kbd>
            <span>Toggle StudyTube</span>
            <kbd>P</kbd>
            <span>Toggle PDF Studio</span>
            <kbd>K</kbd>
            <span>Toggle Peakus CLI</span>
            <kbd>,</kbd>
            <span>Open Settings</span>
            <kbd>Esc</kbd>
            <span>Close panels</span>
          </div>
        </div>
      </div>
    );
  };

  /* ----- Study Rooms Tab Render ----- */
  const renderRooms = () => {
    const stats = computeStats(sessions, tasks, settings.timer.streakGoal);
    const safeTimerState: TimerState = timerState || {
      status: 'idle',
      phase: 'focus',
      remainingMs: 0,
      durationMs: 0,
      cycle: 0,
      startedAt: null,
      sessionStartedAt: null,
      interrupted: false,
    };

    return (
      <div className="content-inner" style={{ maxWidth: '760px' }}>
        <h1 id="setTitle">Rooms</h1>
        <p className="sub-t">
          Create or join collaborative study halls with live timers, progress sharing, and focus chat.
        </p>
        <StudyRoomPanel
          embedded
          managedExternally
          room={activeRoom}
          members={roomMembers}
          messages={roomMessages}
          unreadCount={roomUnreadCount}
          chatMuted={roomChatMuted}
          onToggleChatMuted={onToggleRoomChatMuted}
          breakOnlyAlerts={roomBreakOnlyAlerts}
          onToggleBreakOnlyAlerts={onToggleRoomBreakOnlyAlerts}
          onMarkChatRead={onMarkRoomChatRead}
          onActiveTabChange={onRoomTabChange}
          isHardcoreMode={!!settings.timer.hardcoreMode}
          onEnableHardcoreMode={onEnableHardcoreMode}
          ownTaskText={ownRoomTaskText}
          ownTaskDone={ownRoomTaskDone}
          onUpdateOwnTask={onUpdateOwnRoomTask}
          timerState={safeTimerState}
          activeTask={activeTask}
          todayFocusMs={stats.todayFocusMs}
          onToast={onToast}
          currentRoomCode={currentRoomCode}
          onJoinedRoom={onJoinedRoom || (() => {})}
          onLeftRoom={onLeftRoom || (() => {})}
          roomChatWindowOpen={roomChatWindowOpen}
          onPopoutChatWindow={onPopoutRoomChat}
          userLevel={userLevel ?? 1}
          profileSnapshot={profileSnapshot}
          onUpdateSettingsName={name => updateSettingField('name', name)}
          isInfiniteMode={settings.timer.mode === 'infinite'}
          nowMode={!!settings.clock.nowMode}
          clockStyle={settings.clock.style}
          onToggleRoomNowMode={onToggleRoomNowMode}
          onFinishInfiniteTimer={onFinishInfiniteTimer}
          onToggleSyncedRoomTimer={onToggleSyncedRoomTimer}
          roomJoinedAt={roomJoinedAt}
        />
      </div>
    );
  };

  /* ----- Cloud Sync Tab Render ----- */
  const renderCloud = () => {
    const cloudStats = computeStats(sessions, tasks, settings.timer.streakGoal);
    return (
      <div className="content-inner">
        <h1 id="setTitle">Account</h1>
        <p className="sub-t">
          Automatic background sync for your stats, tasks, saved links, and preferences.
        </p>
        <CloudAccountSection
          settings={settings}
          sessions={sessions}
          streakDays={cloudStats.currentStreak}
          timerState={
            timerState || {
              status: 'idle',
              phase: 'focus',
              remainingMs: 0,
              durationMs: 0,
              cycle: 0,
              startedAt: null,
              sessionStartedAt: null,
              interrupted: false,
            }
          }
          onToast={onToast}
          lang={lang}
          onUpdateSettingsName={name => updateSettingField('name', name)}
          onForceSync={onForceSync}
          nowMode={effectiveNowMode}
          clockStyle={settings.clock.style}
        />
      </div>
    );
  };

  /* ----- CLI Config Tab Render ----- */
  const renderCliConfig = () => {
    const activeSavedKey = cliSavedKeys.activeKeyId
      ? cliSavedKeys.keys.find(k => k.id === cliSavedKeys.activeKeyId) || null
      : null;
    const isKeysFull = cliSavedKeys.keys.length >= MAX_SAVED_CLI_KEYS;

    const handleSaveCliKeySubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const cleaned = cliKeyDraft.trim();
      if (!cleaned) {
        onToast('Paste a Gemini API key to save.', 'err');
        return;
      }
      if (!isPlausibleGeminiKey(cleaned)) {
        onToast('Gemini key must be at least 20 characters with no spaces.', 'err');
        return;
      }
      const res = upsertSavedCliKey(cliSavedKeys, {
        label: cliKeyLabelDraft,
        key: cleaned,
      });
      if (!res.saved) {
        onToast(res.error || 'Unable to save API key.', 'err');
        return;
      }
      const savedState = saveCliSavedKeysState(res.state);
      setCliSavedKeys(savedState);
      setCliKey(res.saved.key);
      setCliKeyLabelDraft('');
      setCliKeyDraft('');
      setCliShowKey(false);
      onToast(`Saved "${res.saved.label}" (${maskGeminiKey(res.saved.key)})`);
    };

    const handleSelectSavedKey = (keyId: string | null) => {
      const next = saveCliSavedKeysState(selectSavedCliKey(cliSavedKeys, keyId));
      setCliSavedKeys(next);
      const picked = keyId ? next.keys.find(k => k.id === keyId) || null : null;
      setCliKey(picked?.key || '');
      if (picked) {
        onToast(`Switched active key to "${picked.label}"`);
      } else {
        onToast('Switched to default server key.');
      }
    };

    const handleDeleteSavedKey = (keyId: string, label: string) => {
      const next = saveCliSavedKeysState(deleteSavedCliKey(cliSavedKeys, keyId));
      setCliSavedKeys(next);
      const active = next.activeKeyId ? next.keys.find(k => k.id === next.activeKeyId) || null : null;
      setCliKey(active?.key || '');
      onToast(`Removed saved API key "${label}"`);
    };

    const savedSlots = cliConfig.savedInstructions || [];
    const activeSavedSlot = savedSlots.find(s => s.id === cliConfig.activeSavedInstructionId) || null;
    const isSlotsFull = savedSlots.length >= MAX_SAVED_CLI_INSTRUCTIONS;

    const handleSelectPreset = (presetId: CliSystemPresetId) => {
      const preset = CLI_SYSTEM_PRESETS.find(p => p.id === presetId);
      const next: CliGlobalConfig = {
        ...cliConfig,
        systemPresetId: presetId,
        activeSavedInstructionId: null,
        customSystemPrompt:
          presetId === 'custom' ? cliConfig.customSystemPrompt : preset?.prompt || cliConfig.customSystemPrompt,
      };
      setCliConfig(saveCliConfig(next));
      if (presetId !== 'custom') setCliSlotNameDraft('');
      onToast(`CLI persona set to ${preset?.label || 'Custom'}`);
    };

    const handleSelectSavedSlot = (slotId: string) => {
      const next = saveCliConfig(selectSavedInstruction(cliConfig, slotId));
      lastActiveSlotIdRef.current = next.activeSavedInstructionId ?? null;
      setCliConfig(next);
      const picked = next.savedInstructions?.find(s => s.id === slotId);
      if (picked) {
        setCliSlotNameDraft(picked.name);
        onToast(`Activated instruction "${picked.name}"`);
      }
    };

    const handleSaveNewSlot = () => {
      const result = upsertSavedInstruction(cliConfig, {
        name: cliSlotNameDraft,
        prompt: cliConfig.customSystemPrompt,
      });
      if (!result.saved) {
        onToast(result.error || 'Unable to save instruction.', 'err');
        return;
      }
      lastActiveSlotIdRef.current = result.config.activeSavedInstructionId ?? null;
      const savedCfg = saveCliConfig(result.config);
      setCliConfig(savedCfg);
      setCliSlotNameDraft(result.saved.name);
      onToast(`Saved "${result.saved.name}" (${savedCfg.savedInstructions?.length || 0}/${MAX_SAVED_CLI_INSTRUCTIONS})`);
    };

    const handleUpdateActiveSlot = () => {
      if (!activeSavedSlot) return;
      const result = upsertSavedInstruction(cliConfig, {
        id: activeSavedSlot.id,
        name: cliSlotNameDraft,
        prompt: cliConfig.customSystemPrompt,
      });
      if (!result.saved) {
        onToast(result.error || 'Unable to update instruction.', 'err');
        return;
      }
      lastActiveSlotIdRef.current = result.config.activeSavedInstructionId ?? null;
      const savedCfg = saveCliConfig(result.config);
      setCliConfig(savedCfg);
      setCliSlotNameDraft(result.saved.name);
      onToast(`Updated "${result.saved.name}"`);
    };

    const handleDeleteSavedSlot = (slotId: string, slotName: string) => {
      const next = deleteSavedInstruction(cliConfig, slotId);
      lastActiveSlotIdRef.current = next.activeSavedInstructionId ?? null;
      const savedCfg = saveCliConfig(next);
      setCliConfig(savedCfg);
      if (activeSavedSlot?.id === slotId) {
        setCliSlotNameDraft('');
      }
      onToast(`Removed saved instruction "${slotName}"`);
    };

    return (
      <div className="content-inner">
        <h1 id="setTitle">{t('tabCliConfig', lang) || 'CLI Config'}</h1>
        <p className="sub-t">
          Manage your local BYOK Gemini API key and default terminal system instructions.
        </p>

        <form className="card" data-testid="settingsCliKeyCard" onSubmit={handleSaveCliKeySubmit}>
          <div className="row center-y" style={{ marginBottom: '6px' }}>
            <div className="txt">
              <b>BYOK Gemini API Keys</b>
              <span>
                Stored exclusively in this browser&apos;s local storage and forwarded via HTTPS header. Never synced to Cloud.
              </span>
            </div>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: cliKey ? 'var(--accent-text)' : 'var(--muted)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {activeSavedKey
                ? `${activeSavedKey.label} · ${maskGeminiKey(activeSavedKey.key)}`
                : cliKey
                ? maskGeminiKey(cliKey)
                : 'Using server key'}
            </span>
          </div>

          <div className="cli-saved-section" data-testid="settingsCliSavedKeysSection" style={{ marginTop: '12px' }}>
            <div className="cli-saved-head">
              <span className="cli-saved-title">Saved Keys</span>
              <span className="cli-saved-count" data-testid="settingsCliSavedKeysCount">
                {cliSavedKeys.keys.length} / {MAX_SAVED_CLI_KEYS}
              </span>
            </div>

            {cliSavedKeys.keys.length > 0 ? (
              <div className="cli-saved-list" role="list" aria-label="Saved Gemini API keys">
                {cliSavedKeys.keys.map(entry => {
                  const isActive = cliSavedKeys.activeKeyId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      role="listitem"
                      className={`cli-saved-item ${isActive ? 'is-active' : ''}`}
                      data-testid={`cliSavedKey-${entry.id}`}
                    >
                      <button
                        type="button"
                        className="cli-saved-select"
                        aria-pressed={isActive}
                        onClick={() => handleSelectSavedKey(entry.id)}
                      >
                        <span className="cli-saved-name">
                          {entry.label}
                          {isActive && <span className="cli-saved-active-tag"> · active</span>}
                        </span>
                        <span
                          className="cli-saved-preview"
                          style={{ fontFamily: 'var(--cli-mono, ui-monospace, monospace)' }}
                        >
                          {maskGeminiKey(entry.key)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="cli-saved-del"
                        aria-label={`Delete API key ${entry.label}`}
                        title={`Delete ${entry.label}`}
                        onClick={() => handleDeleteSavedKey(entry.id, entry.label)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="cli-saved-empty">
                No saved API keys yet. Add up to {MAX_SAVED_CLI_KEYS} keys below and switch between them anytime.
              </p>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' }}>
            <input
              type="text"
              data-testid="settingsCliKeyLabelInput"
              value={cliKeyLabelDraft}
              maxLength={40}
              onChange={e => setCliKeyLabelDraft(e.target.value)}
              placeholder="Label (e.g. Paid, Backup...)"
              autoComplete="off"
              aria-label="API key label"
              style={{ flex: '1 1 160px' }}
            />
            <input
              type={cliShowKey ? 'text' : 'password'}
              data-testid="settingsCliKeyInput"
              value={cliKeyDraft}
              onChange={e => setCliKeyDraft(e.target.value)}
              placeholder="AIzaSy..."
              autoComplete="off"
              spellCheck={false}
              aria-label="Gemini API key"
              style={{ flex: '2 1 220px', fontFamily: 'var(--cli-mono, ui-monospace, monospace)' }}
            />
            <button
              type="button"
              className="btn"
              onClick={() => setCliShowKey(v => !v)}
            >
              {cliShowKey ? 'Hide' : 'Show'}
            </button>
            <button
              type="submit"
              data-testid="settingsCliKeySaveBtn"
              className="btn primary"
              disabled={isKeysFull}
            >
              Save Key
            </button>
            {(activeSavedKey || cliKey) && (
              <button
                type="button"
                data-testid="settingsCliKeyClearBtn"
                className="btn"
                onClick={() => handleSelectSavedKey(null)}
              >
                Use Server Key
              </button>
            )}
          </div>
          {isKeysFull && (
            <div className="cli-saved-limit-hint" style={{ marginTop: '8px' }}>
              Max {MAX_SAVED_CLI_KEYS} saved keys reached — remove one to add another.
            </div>
          )}
        </form>

        <div className="card" data-testid="settingsCliSystemCard">
          <div className="row" style={{ marginBottom: '12px', paddingTop: 0, borderTop: 0 }}>
            <div className="txt">
              <b>System Instructions</b>
              <span>
                Shape reasoning style, tone, and output structure across Peakus CLI tabs.
              </span>
            </div>
          </div>

          <div className="seg outline-chips" role="group" aria-label="System instruction presets" style={{ marginBottom: '14px' }}>
            {CLI_SYSTEM_PRESETS.map(preset => (
              <button
                key={preset.id}
                type="button"
                data-testid={`cliPreset-${preset.id}`}
                aria-pressed={cliConfig.systemPresetId === preset.id && !activeSavedSlot}
                onClick={() => handleSelectPreset(preset.id)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="cli-saved-section" data-testid="settingsCliSavedSection">
            <div className="cli-saved-head">
              <span className="cli-saved-title">Saved Instructions</span>
              <span className="cli-saved-count" data-testid="settingsCliSavedCount">
                {savedSlots.length} / {MAX_SAVED_CLI_INSTRUCTIONS}
              </span>
            </div>

            {savedSlots.length > 0 ? (
              <div className="cli-saved-list" role="list" aria-label="Saved system instructions">
                {savedSlots.map(slot => {
                  const isActive = cliConfig.activeSavedInstructionId === slot.id && cliConfig.systemPresetId === 'custom';
                  return (
                    <div
                      key={slot.id}
                      role="listitem"
                      className={`cli-saved-item ${isActive ? 'is-active' : ''}`}
                      data-testid={`cliSavedSlot-${slot.id}`}
                    >
                      <button
                        type="button"
                        className="cli-saved-select"
                        aria-pressed={isActive}
                        onClick={() => handleSelectSavedSlot(slot.id)}
                      >
                        <span className="cli-saved-name">
                          {slot.name}
                          {isActive && <span className="cli-saved-active-tag"> · active</span>}
                        </span>
                        <span className="cli-saved-preview">{slot.prompt}</span>
                      </button>
                      <button
                        type="button"
                        className="cli-saved-del"
                        aria-label={`Delete instruction ${slot.name}`}
                        title={`Delete ${slot.name}`}
                        onClick={() => handleDeleteSavedSlot(slot.id, slot.name)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="cli-saved-empty">
                No saved custom instructions yet. Name a prompt below and save up to {MAX_SAVED_CLI_INSTRUCTIONS}.
              </p>
            )}
          </div>

          <div className="cli-saved-editor-name">
            <label htmlFor="cliInstructionNameInput" className="cli-saved-name-label">
              Instruction Name
            </label>
            <input
              id="cliInstructionNameInput"
              type="text"
              data-testid="settingsCliInstructionNameInput"
              value={cliSlotNameDraft}
              maxLength={48}
              onChange={e => setCliSlotNameDraft(e.target.value)}
              placeholder="e.g. Strict TypeScript Mentor, Biology Exam Coach..."
            />
          </div>

          <textarea
            data-testid="settingsCliSystemTextarea"
            value={cliConfig.customSystemPrompt}
            onChange={e => {
              const next: CliGlobalConfig = {
                ...cliConfig,
                systemPresetId: 'custom',
                customSystemPrompt: e.target.value,
              };
              setCliConfig(next);
            }}
            onBlur={() => {
              saveCliConfig(cliConfig);
            }}
            placeholder="Write custom system instructions for Peakus CLI..."
            rows={4}
            style={{ width: '100%', fontFamily: 'ui-monospace, monospace', fontSize: '12.5px' }}
          />

          <div className="cli-saved-actions">
            {isSlotsFull && !activeSavedSlot && (
              <span className="cli-saved-limit-hint">
                Max {MAX_SAVED_CLI_INSTRUCTIONS} saved slots reached — select a slot to update or delete one.
              </span>
            )}
            <div className="cli-saved-btns">
              {activeSavedSlot && (
                <button
                  type="button"
                  data-testid="settingsCliUpdateSlotBtn"
                  className="btn"
                  onClick={handleUpdateActiveSlot}
                >
                  Update Slot
                </button>
              )}
              <button
                type="button"
                data-testid="settingsCliSaveNewSlotBtn"
                className="btn"
                disabled={isSlotsFull}
                onClick={handleSaveNewSlot}
              >
                Save as New ({savedSlots.length}/{MAX_SAVED_CLI_INSTRUCTIONS})
              </button>
              <button
                type="button"
                data-testid="settingsCliSystemSaveBtn"
                className="btn primary"
                onClick={() => {
                  saveCliConfig(cliConfig);
                  onToast('CLI system instructions updated.');
                }}
              >
                Apply Instructions
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div
        className="settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="setTitle"
      >
        <nav className="side" aria-label="Settings navigation">
          <button
            className="x-btn"
            aria-label="Close settings"
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
          {NAV_ITEMS.map(item => (
            <button
              key={item.key}
              className="nav-btn"
              data-nav={item.key}
              aria-current={section === item.key ? 'page' : false}
              onClick={() => setSection(item.key)}
            >
              <Icon name={item.icon} />
              <span className="nav-label">{item.label}</span>
              {item.badge && (
                <span className={`nav-badge ${item.badgeLive ? 'live' : ''}`}>
                  {item.badge}
                </span>
              )}
              {item.dot && <span className="nav-dot" aria-hidden="true" />}
            </button>
          ))}
          <div className="side-note" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <PeakusMountainLogo size={26} />
            <div>
              <b>Peakus</b> — max your focus
              <br />
              <span style={{ fontSize: '11px', color: 'var(--accent-text)' }}>Credits: human.exr</span>
            </div>
          </div>
        </nav>

        <div className="content">
          {section === 'themes' && renderThemes()}
          {section === 'clock' && renderClock()}
          {section === 'timer' && renderTimer()}
          {section === 'stats' && renderStats()}
          {section === 'quotes' && renderQuotes()}
          {section === 'music' && renderMusic()}
          {section === 'language' && renderLanguage()}
          {section === 'rooms' && renderRooms()}
          {section === 'cloud' && renderCloud()}
          {section === 'cli' && renderCliConfig()}
          {section === 'extras' && renderExtras()}
        </div>
      </div>
    </>
  );
};
