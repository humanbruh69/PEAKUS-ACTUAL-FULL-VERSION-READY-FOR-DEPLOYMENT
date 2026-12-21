import type { TranslationDictionary } from './i18n';

export type ToolWindowId =
  | 'notes'
  | 'calculator'
  | 'todo'
  | 'weather'
  | 'roomChat'
  | 'studyTube'
  | 'pdfStudio'
  | 'peakusCli';

export type SnapZone = 'left' | 'right' | 'top' | null;

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowState {
  id: ToolWindowId;
  isOpen: boolean;
  isMinimized: boolean;
  isMaximized: boolean;
  snapZone: SnapZone;
  bounds: WindowBounds;
  prevBounds: WindowBounds | null;
}

export interface DesktopWindowsState {
  windows: Record<ToolWindowId, WindowState>;
  zOrder: ToolWindowId[];
}

export interface ToolWindowMeta {
  id: ToolWindowId;
  titleKey: keyof TranslationDictionary;
  fallbackTitle: string;
  iconName: string;
  shortcut?: string;
  defaultWidth: number;
  defaultHeight: number;
  minWidth: number;
  minHeight: number;
  staggerOffset: { x: number; y: number };
}

export const WINDOW_STORAGE_KEY = 'peakus.desktop.windows.v1';
export const SNAP_THRESHOLD_PX = 24;
export const DESKTOP_DOCK_CLEARANCE = 84;
export const MOBILE_BREAKPOINT_PX = 768;
export const WINDOW_Z_BASE = 22;

export const ALL_TOOL_WINDOW_IDS: ToolWindowId[] = [
  'notes',
  'calculator',
  'todo',
  'weather',
  'roomChat',
  'studyTube',
  'pdfStudio',
  'peakusCli',
];

export const TOOL_WINDOW_META: Record<ToolWindowId, ToolWindowMeta> = {
  notes: {
    id: 'notes',
    titleKey: 'notepadTitle',
    fallbackTitle: 'Quick Notes',
    iconName: 'pencil',
    defaultWidth: 492,
    defaultHeight: 540,
    minWidth: 340,
    minHeight: 340,
    staggerOffset: { x: -350, y: -32 },
  },
  calculator: {
    id: 'calculator',
    titleKey: 'calculator',
    fallbackTitle: 'Calculator',
    iconName: 'calculator',
    shortcut: 'C',
    defaultWidth: 368,
    defaultHeight: 540,
    minWidth: 310,
    minHeight: 440,
    staggerOffset: { x: 340, y: -22 },
  },
  todo: {
    id: 'todo',
    titleKey: 'todoList',
    fallbackTitle: 'To-dos',
    iconName: 'todoBell',
    shortcut: 'L',
    defaultWidth: 640,
    defaultHeight: 600,
    minWidth: 380,
    minHeight: 420,
    staggerOffset: { x: 95, y: 26 },
  },
  weather: {
    id: 'weather',
    titleKey: 'weather',
    fallbackTitle: 'Weather',
    iconName: 'sunCloud',
    shortcut: 'W',
    defaultWidth: 430,
    defaultHeight: 590,
    minWidth: 340,
    minHeight: 400,
    staggerOffset: { x: 20, y: -18 },
  },
  roomChat: {
    id: 'roomChat',
    titleKey: 'roomChat',
    fallbackTitle: 'Room Chat',
    iconName: 'messageSquare',
    defaultWidth: 372,
    defaultHeight: 480,
    minWidth: 300,
    minHeight: 330,
    staggerOffset: { x: 380, y: 18 },
  },
  studyTube: {
    id: 'studyTube',
    titleKey: 'studyTube',
    fallbackTitle: 'StudyTube',
    iconName: 'youtube',
    shortcut: 'Y',
    defaultWidth: 760,
    defaultHeight: 720,
    minWidth: 380,
    minHeight: 420,
    staggerOffset: { x: -40, y: 0 },
  },
  pdfStudio: {
    id: 'pdfStudio',
    titleKey: 'pdfStudio',
    fallbackTitle: 'PDF Studio',
    iconName: 'fileText',
    shortcut: 'P',
    defaultWidth: 800,
    defaultHeight: 680,
    minWidth: 420,
    minHeight: 460,
    staggerOffset: { x: 45, y: -10 },
  },
  peakusCli: {
    id: 'peakusCli',
    titleKey: 'peakusCli',
    fallbackTitle: 'Peakus CLI',
    iconName: 'terminal',
    shortcut: 'K',
    defaultWidth: 780,
    defaultHeight: 620,
    minWidth: 420,
    minHeight: 420,
    staggerOffset: { x: -20, y: -12 },
  },
};

export function clampBoundsToViewport(
  bounds: WindowBounds,
  viewportW: number,
  viewportH: number,
  minWidth = 310,
  minHeight = 340,
  dockClearance = DESKTOP_DOCK_CLEARANCE
): WindowBounds {
  const safeW = Math.max(360, viewportW);
  const safeH = Math.max(400, viewportH);
  const maxAvailW = Math.max(280, safeW - 16);
  const maxAvailH = Math.max(260, safeH - dockClearance - 16);

  const width = Math.min(maxAvailW, Math.max(Math.min(minWidth, maxAvailW), Math.round(bounds.width)));
  const height = Math.min(maxAvailH, Math.max(Math.min(minHeight, maxAvailH), Math.round(bounds.height)));

  const maxX = Math.max(8, safeW - width - 8);
  const maxY = Math.max(8, safeH - dockClearance - height - 8);

  const x = Math.min(maxX, Math.max(8, Math.round(bounds.x)));
  const y = Math.min(maxY, Math.max(8, Math.round(bounds.y)));

  return { x, y, width, height };
}

export function computeFullscreenRect(
  viewportW: number,
  viewportH: number
): WindowBounds {
  return {
    x: 0,
    y: 0,
    width: Math.max(320, Math.round(viewportW)),
    height: Math.max(320, Math.round(viewportH)),
  };
}

export function getDefaultWindowBounds(
  id: ToolWindowId,
  viewportW: number,
  viewportH: number
): WindowBounds {
  if (id === 'peakusCli') {
    return computeFullscreenRect(viewportW, viewportH);
  }
  const meta = TOOL_WINDOW_META[id];
  const safeW = Math.max(360, viewportW);
  const safeH = Math.max(400, viewportH);
  const usableH = Math.max(260, safeH - DESKTOP_DOCK_CLEARANCE);

  const rawX = Math.round((safeW - meta.defaultWidth) / 2 + meta.staggerOffset.x);
  const rawY = Math.round((usableH - meta.defaultHeight) / 2 + meta.staggerOffset.y);

  return clampBoundsToViewport(
    {
      x: rawX,
      y: rawY,
      width: meta.defaultWidth,
      height: meta.defaultHeight,
    },
    safeW,
    safeH,
    meta.minWidth,
    meta.minHeight
  );
}

export function createInitialDesktopWindowsState(
  viewportW = 1440,
  viewportH = 900
): DesktopWindowsState {
  const windows = {} as Record<ToolWindowId, WindowState>;
  for (const id of ALL_TOOL_WINDOW_IDS) {
    const isCli = id === 'peakusCli';
    windows[id] = {
      id,
      isOpen: false,
      isMinimized: false,
      isMaximized: isCli,
      snapZone: isCli ? 'top' : null,
      bounds: getDefaultWindowBounds(id, viewportW, viewportH),
      prevBounds: null,
    };
  }
  return {
    windows,
    zOrder: [...ALL_TOOL_WINDOW_IDS],
  };
}

export function detectSnapZone(
  pointerX: number,
  pointerY: number,
  viewportW: number,
  threshold = SNAP_THRESHOLD_PX
): SnapZone {
  if (!Number.isFinite(pointerX) || !Number.isFinite(pointerY) || !Number.isFinite(viewportW)) {
    return null;
  }
  if (pointerX <= threshold) return 'left';
  if (pointerX >= viewportW - threshold) return 'right';
  if (pointerY <= threshold) return 'top';
  return null;
}

export function computeSnapRect(
  zone: Exclude<SnapZone, null>,
  viewportW: number,
  viewportH: number,
  dockClearance = DESKTOP_DOCK_CLEARANCE
): WindowBounds {
  const safeW = Math.max(360, Math.round(viewportW));
  const safeH = Math.max(400, Math.round(viewportH));
  const gap = 8;
  const fullHeight = Math.max(260, safeH - dockClearance - gap * 2);

  if (zone === 'top') {
    return {
      x: gap,
      y: gap,
      width: Math.max(320, safeW - gap * 2),
      height: fullHeight,
    };
  }

  const halfGap = 6;
  const halfWidth = Math.max(260, Math.floor((safeW - gap * 2 - halfGap) / 2));

  if (zone === 'left') {
    return {
      x: gap,
      y: gap,
      width: halfWidth,
      height: fullHeight,
    };
  }

  return {
    x: gap + halfWidth + halfGap,
    y: gap,
    width: Math.max(260, safeW - gap - (gap + halfWidth + halfGap)),
    height: fullHeight,
  };
}

export function bringWindowToFront(
  state: DesktopWindowsState,
  id: ToolWindowId
): DesktopWindowsState {
  const filtered = state.zOrder.filter(item => item !== id);
  return {
    ...state,
    zOrder: [...filtered, id],
  };
}

export function getTopFocusedWindowId(state: DesktopWindowsState): ToolWindowId | null {
  for (let i = state.zOrder.length - 1; i >= 0; i--) {
    const id = state.zOrder[i];
    const win = state.windows[id];
    if (win && win.isOpen && !win.isMinimized) {
      return id;
    }
  }
  return null;
}

export function getOpenWindows(state: DesktopWindowsState): WindowState[] {
  return ALL_TOOL_WINDOW_IDS.map(id => state.windows[id]).filter(w => w.isOpen);
}

export function openOrRestoreWindow(
  state: DesktopWindowsState,
  id: ToolWindowId,
  viewportW: number,
  viewportH: number
): DesktopWindowsState {
  const cur = state.windows[id];
  const meta = TOOL_WINDOW_META[id];
  const isCli = id === 'peakusCli';
  const nextBounds = isCli
    ? computeFullscreenRect(viewportW, viewportH)
    : cur.isMaximized
    ? computeSnapRect('top', viewportW, viewportH)
    : cur.snapZone
    ? computeSnapRect(cur.snapZone, viewportW, viewportH)
    : clampBoundsToViewport(cur.bounds, viewportW, viewportH, meta.minWidth, meta.minHeight);

  const nextState: DesktopWindowsState = {
    ...state,
    windows: {
      ...state.windows,
      [id]: {
        ...cur,
        isOpen: true,
        isMinimized: false,
        isMaximized: isCli ? true : cur.isMaximized,
        snapZone: isCli ? 'top' : cur.snapZone,
        bounds: nextBounds,
      },
    },
  };
  return bringWindowToFront(nextState, id);
}

export function minimizeWindow(
  state: DesktopWindowsState,
  id: ToolWindowId
): DesktopWindowsState {
  const cur = state.windows[id];
  if (!cur.isOpen) return state;
  return {
    ...state,
    windows: {
      ...state.windows,
      [id]: {
        ...cur,
        isMinimized: true,
      },
    },
  };
}

export function closeWindow(
  state: DesktopWindowsState,
  id: ToolWindowId
): DesktopWindowsState {
  const cur = state.windows[id];
  if (!cur.isOpen && !cur.isMinimized) return state;
  return {
    ...state,
    windows: {
      ...state.windows,
      [id]: {
        ...cur,
        isOpen: false,
        isMinimized: false,
      },
    },
  };
}

export function toggleMaximizeWindow(
  state: DesktopWindowsState,
  id: ToolWindowId,
  viewportW: number,
  viewportH: number
): DesktopWindowsState {
  const cur = state.windows[id];
  const meta = TOOL_WINDOW_META[id];

  if (id === 'peakusCli') {
    return bringWindowToFront(
      {
        ...state,
        windows: {
          ...state.windows,
          [id]: {
            ...cur,
            isOpen: true,
            isMinimized: false,
            isMaximized: true,
            snapZone: 'top',
            prevBounds: null,
            bounds: computeFullscreenRect(viewportW, viewportH),
          },
        },
      },
      id
    );
  }

  if (cur.isMaximized) {
    const restored = cur.prevBounds
      ? clampBoundsToViewport(cur.prevBounds, viewportW, viewportH, meta.minWidth, meta.minHeight)
      : getDefaultWindowBounds(id, viewportW, viewportH);

    return bringWindowToFront(
      {
        ...state,
        windows: {
          ...state.windows,
          [id]: {
            ...cur,
            isOpen: true,
            isMinimized: false,
            isMaximized: false,
            snapZone: null,
            bounds: restored,
            prevBounds: null,
          },
        },
      },
      id
    );
  }

  const savedPrev = cur.snapZone && cur.prevBounds ? cur.prevBounds : cur.bounds;
  return bringWindowToFront(
    {
      ...state,
      windows: {
        ...state.windows,
        [id]: {
          ...cur,
          isOpen: true,
          isMinimized: false,
          isMaximized: true,
          snapZone: 'top',
          prevBounds: savedPrev,
          bounds: computeSnapRect('top', viewportW, viewportH),
        },
      },
    },
    id
  );
}

export function applyWindowDragStop(
  state: DesktopWindowsState,
  id: ToolWindowId,
  x: number,
  y: number,
  snapZone: SnapZone,
  viewportW: number,
  viewportH: number
): DesktopWindowsState {
  const cur = state.windows[id];
  const meta = TOOL_WINDOW_META[id];

  if (id === 'peakusCli') {
    return bringWindowToFront(
      {
        ...state,
        windows: {
          ...state.windows,
          [id]: {
            ...cur,
            isMaximized: true,
            snapZone: 'top',
            prevBounds: null,
            bounds: computeFullscreenRect(viewportW, viewportH),
          },
        },
      },
      id
    );
  }

  if (snapZone) {
    const savedPrev = cur.snapZone && cur.prevBounds ? cur.prevBounds : cur.bounds;
    return bringWindowToFront(
      {
        ...state,
        windows: {
          ...state.windows,
          [id]: {
            ...cur,
            isMaximized: snapZone === 'top',
            snapZone,
            prevBounds: savedPrev,
            bounds: computeSnapRect(snapZone, viewportW, viewportH),
          },
        },
      },
      id
    );
  }

  const clamped = clampBoundsToViewport(
    {
      x,
      y,
      width: cur.bounds.width,
      height: cur.bounds.height,
    },
    viewportW,
    viewportH,
    meta.minWidth,
    meta.minHeight
  );

  return bringWindowToFront(
    {
      ...state,
      windows: {
        ...state.windows,
        [id]: {
          ...cur,
          isMaximized: false,
          snapZone: null,
          prevBounds: null,
          bounds: clamped,
        },
      },
    },
    id
  );
}

export function applyWindowResizeStop(
  state: DesktopWindowsState,
  id: ToolWindowId,
  bounds: WindowBounds,
  viewportW: number,
  viewportH: number
): DesktopWindowsState {
  const cur = state.windows[id];
  if (id === 'peakusCli') {
    return bringWindowToFront(
      {
        ...state,
        windows: {
          ...state.windows,
          [id]: {
            ...cur,
            isMaximized: true,
            snapZone: 'top',
            prevBounds: null,
            bounds: computeFullscreenRect(viewportW, viewportH),
          },
        },
      },
      id
    );
  }
  const meta = TOOL_WINDOW_META[id];
  const clamped = clampBoundsToViewport(bounds, viewportW, viewportH, meta.minWidth, meta.minHeight);

  return bringWindowToFront(
    {
      ...state,
      windows: {
        ...state.windows,
        [id]: {
          ...cur,
          isMaximized: false,
          snapZone: null,
          prevBounds: null,
          bounds: clamped,
        },
      },
    },
    id
  );
}

export function toggleToolFromShortcutOrMenu(
  state: DesktopWindowsState,
  id: ToolWindowId,
  viewportW: number,
  viewportH: number
): DesktopWindowsState {
  const cur = state.windows[id];
  const topId = getTopFocusedWindowId(state);

  if (!cur.isOpen || cur.isMinimized || topId !== id) {
    return openOrRestoreWindow(state, id, viewportW, viewportH);
  }
  return closeWindow(state, id);
}

export function toggleToolFromDock(
  state: DesktopWindowsState,
  id: ToolWindowId,
  viewportW: number,
  viewportH: number
): DesktopWindowsState {
  const cur = state.windows[id];
  const topId = getTopFocusedWindowId(state);

  if (!cur.isOpen || cur.isMinimized || topId !== id) {
    return openOrRestoreWindow(state, id, viewportW, viewportH);
  }
  return minimizeWindow(state, id);
}

function isValidBounds(raw: unknown): raw is WindowBounds {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Record<string, unknown>;
  return (
    typeof b.x === 'number' &&
    Number.isFinite(b.x) &&
    typeof b.y === 'number' &&
    Number.isFinite(b.y) &&
    typeof b.width === 'number' &&
    Number.isFinite(b.width) &&
    typeof b.height === 'number' &&
    Number.isFinite(b.height)
  );
}

export function sanitizeDesktopWindowsState(
  raw: unknown,
  viewportW = 1440,
  viewportH = 900
): DesktopWindowsState {
  const fallback = createInitialDesktopWindowsState(viewportW, viewportH);
  if (!raw || typeof raw !== 'object') return fallback;

  const parsed = raw as Record<string, unknown>;
  const rawWindows = parsed.windows as Record<string, unknown> | undefined;
  const windows = { ...fallback.windows };

  if (rawWindows && typeof rawWindows === 'object') {
    for (const id of ALL_TOOL_WINDOW_IDS) {
      const rw = rawWindows[id] as Record<string, unknown> | undefined;
      if (!rw || typeof rw !== 'object') continue;
      const meta = TOOL_WINDOW_META[id];
      const isCli = id === 'peakusCli';
      const snapZone: SnapZone = isCli
        ? 'top'
        : rw.snapZone === 'left' || rw.snapZone === 'right' || rw.snapZone === 'top'
        ? rw.snapZone
        : null;
      const isMaximized = isCli ? true : Boolean(rw.isMaximized);
      const isOpen = Boolean(rw.isOpen);
      const isMinimized = isOpen && Boolean(rw.isMinimized);

      const rawBounds = isValidBounds(rw.bounds)
        ? rw.bounds
        : fallback.windows[id].bounds;
      const clampedBounds = isCli
        ? computeFullscreenRect(viewportW, viewportH)
        : isMaximized
        ? computeSnapRect('top', viewportW, viewportH)
        : snapZone
        ? computeSnapRect(snapZone, viewportW, viewportH)
        : clampBoundsToViewport(rawBounds, viewportW, viewportH, meta.minWidth, meta.minHeight);

      const prevBounds = isCli
        ? null
        : isValidBounds(rw.prevBounds)
        ? clampBoundsToViewport(rw.prevBounds, viewportW, viewportH, meta.minWidth, meta.minHeight)
        : null;

      windows[id] = {
        id,
        isOpen,
        isMinimized,
        isMaximized,
        snapZone,
        bounds: clampedBounds,
        prevBounds,
      };
    }
  }

  const rawZ = Array.isArray(parsed.zOrder) ? parsed.zOrder : [];
  const validZ: ToolWindowId[] = [];
  for (const item of rawZ) {
    if (ALL_TOOL_WINDOW_IDS.includes(item as ToolWindowId) && !validZ.includes(item as ToolWindowId)) {
      validZ.push(item as ToolWindowId);
    }
  }
  for (const id of ALL_TOOL_WINDOW_IDS) {
    if (!validZ.includes(id)) validZ.push(id);
  }

  return { windows, zOrder: validZ };
}

export function loadDesktopWindowsState(
  viewportW = typeof window !== 'undefined' ? window.innerWidth : 1440,
  viewportH = typeof window !== 'undefined' ? window.innerHeight : 900
): DesktopWindowsState {
  try {
    const raw = localStorage.getItem(WINDOW_STORAGE_KEY);
    if (!raw) return createInitialDesktopWindowsState(viewportW, viewportH);
    return sanitizeDesktopWindowsState(JSON.parse(raw), viewportW, viewportH);
  } catch {
    return createInitialDesktopWindowsState(viewportW, viewportH);
  }
}

export function saveDesktopWindowsState(state: DesktopWindowsState): void {
  try {
    localStorage.setItem(WINDOW_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}
