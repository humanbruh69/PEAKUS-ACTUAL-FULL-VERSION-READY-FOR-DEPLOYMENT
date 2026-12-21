export const LEFT_DOCK_COLLAPSED_STORAGE_KEY = 'peakus.left_dock_collapsed';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export function readLeftDockCollapsed(storage?: StorageLike | null): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return false;
    const raw = store.getItem(LEFT_DOCK_COLLAPSED_STORAGE_KEY);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

export function writeLeftDockCollapsed(collapsed: boolean, storage?: StorageLike | null): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return;
    store.setItem(LEFT_DOCK_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export interface LeftDockIndicatorInput {
  anySoundPlaying: boolean;
  musicPlaying: boolean;
  hasOpenTools: boolean;
  roomUnreadCount: number;
}

export interface LeftDockIndicators {
  hasActiveAudio: boolean;
  hasOpenTools: boolean;
  unreadCount: number;
  hasAny: boolean;
}

export function getLeftDockIndicators(input: LeftDockIndicatorInput): LeftDockIndicators {
  const hasActiveAudio = Boolean(input.anySoundPlaying || input.musicPlaying);
  const hasOpenTools = Boolean(input.hasOpenTools);
  const unreadCount = Math.max(0, Math.floor(input.roomUnreadCount || 0));
  return {
    hasActiveAudio,
    hasOpenTools,
    unreadCount,
    hasAny: hasActiveAudio || hasOpenTools || unreadCount > 0,
  };
}

export const ROOM_CLUSTER_IDLE_HIDE_MS = 4500;

export interface RoomClusterVisibilityInput {
  hasActiveRoom: boolean;
  isHoveredOrFocused: boolean;
  roomChatOpen: boolean;
  unreadCount: number;
  pinnedOpen: boolean;
}

export function shouldKeepRoomClusterExpanded(input: RoomClusterVisibilityInput): boolean {
  if (!input.hasActiveRoom) return false;
  return Boolean(
    input.isHoveredOrFocused ||
      input.roomChatOpen ||
      input.pinnedOpen ||
      input.unreadCount > 0
  );
}

