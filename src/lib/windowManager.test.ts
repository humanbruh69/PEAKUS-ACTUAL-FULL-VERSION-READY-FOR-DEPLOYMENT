import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_TOOL_WINDOW_IDS,
  DESKTOP_DOCK_CLEARANCE,
  applyWindowDragStop,
  applyWindowResizeStop,
  bringWindowToFront,
  closeWindow,
  computeSnapRect,
  createInitialDesktopWindowsState,
  detectSnapZone,
  getTopFocusedWindowId,
  minimizeWindow,
  openOrRestoreWindow,
  sanitizeDesktopWindowsState,
  toggleMaximizeWindow,
  toggleToolFromDock,
  toggleToolFromShortcutOrMenu,
} from './windowManager';

test('detectSnapZone identifies left, right, and top edges within 24px threshold', () => {
  assert.equal(detectSnapZone(0, 300, 1440), 'left');
  assert.equal(detectSnapZone(24, 300, 1440), 'left');
  assert.equal(detectSnapZone(25, 300, 1440), null);

  assert.equal(detectSnapZone(1440, 300, 1440), 'right');
  assert.equal(detectSnapZone(1416, 300, 1440), 'right');
  assert.equal(detectSnapZone(1415, 300, 1440), null);

  assert.equal(detectSnapZone(700, 10, 1440), 'top');
  assert.equal(detectSnapZone(700, 24, 1440), 'top');
  assert.equal(detectSnapZone(700, 25, 1440), null);
});

test('computeSnapRect creates left 50%, right 50%, and top full workspace above bottom dock', () => {
  const vw = 1440;
  const vh = 900;
  const expectedHeight = vh - DESKTOP_DOCK_CLEARANCE - 16;

  const left = computeSnapRect('left', vw, vh);
  const right = computeSnapRect('right', vw, vh);
  const top = computeSnapRect('top', vw, vh);

  assert.equal(left.x, 8);
  assert.equal(left.y, 8);
  assert.equal(left.height, expectedHeight);
  assert.ok(Math.abs(left.width - vw / 2) <= 20);

  assert.equal(right.y, 8);
  assert.equal(right.height, expectedHeight);
  assert.ok(right.x >= Math.floor(vw / 2) - 4);
  assert.ok(Math.abs(right.width - vw / 2) <= 20);

  assert.equal(top.x, 8);
  assert.equal(top.y, 8);
  assert.equal(top.width, vw - 16);
  assert.equal(top.height, expectedHeight);
});

test('z-order focus stacking updates cleanly across multiple open windows', () => {
  let state = createInitialDesktopWindowsState(1440, 900);
  state = openOrRestoreWindow(state, 'notes', 1440, 900);
  state = openOrRestoreWindow(state, 'calculator', 1440, 900);
  state = openOrRestoreWindow(state, 'weather', 1440, 900);

  assert.equal(getTopFocusedWindowId(state), 'weather');
  assert.equal(state.zOrder.at(-1), 'weather');

  state = bringWindowToFront(state, 'notes');
  assert.equal(getTopFocusedWindowId(state), 'notes');
  assert.equal(state.zOrder.at(-1), 'notes');

  // Minimizing top window falls back focus to next highest open window
  state = minimizeWindow(state, 'notes');
  assert.equal(state.windows.notes.isOpen, true);
  assert.equal(state.windows.notes.isMinimized, true);
  assert.equal(getTopFocusedWindowId(state), 'weather');

  // Restoring from dock brings it back to front
  state = toggleToolFromDock(state, 'notes', 1440, 900);
  assert.equal(state.windows.notes.isMinimized, false);
  assert.equal(getTopFocusedWindowId(state), 'notes');
});

test('drag stop snapping and maximize/restore preserve previous floating bounds', () => {
  let state = createInitialDesktopWindowsState(1440, 900);
  state = openOrRestoreWindow(state, 'todo', 1440, 900);
  state = applyWindowResizeStop(
    state,
    'todo',
    { x: 140, y: 90, width: 520, height: 480 },
    1440,
    900
  );

  const floatingBounds = { ...state.windows.todo.bounds };

  // Snap to left
  state = applyWindowDragStop(state, 'todo', 10, 120, 'left', 1440, 900);
  assert.equal(state.windows.todo.snapZone, 'left');
  assert.equal(state.windows.todo.isMaximized, false);
  assert.deepEqual(state.windows.todo.prevBounds, floatingBounds);

  // Maximize from snapped state still keeps original floating prevBounds
  state = toggleMaximizeWindow(state, 'todo', 1440, 900);
  assert.equal(state.windows.todo.isMaximized, true);
  assert.equal(state.windows.todo.bounds.width, 1440 - 16);

  // Restore goes back to floating bounds
  state = toggleMaximizeWindow(state, 'todo', 1440, 900);
  assert.equal(state.windows.todo.isMaximized, false);
  assert.equal(state.windows.todo.snapZone, null);
  assert.deepEqual(state.windows.todo.bounds, floatingBounds);
});

test('shortcut/menu toggle focuses background window first before closing on second press', () => {
  let state = createInitialDesktopWindowsState(1440, 900);
  state = toggleToolFromShortcutOrMenu(state, 'notes', 1440, 900);
  state = toggleToolFromShortcutOrMenu(state, 'calculator', 1440, 900);
  assert.equal(getTopFocusedWindowId(state), 'calculator');

  // Pressing Notes shortcut while Calculator is top-most focuses Notes without closing it
  state = toggleToolFromShortcutOrMenu(state, 'notes', 1440, 900);
  assert.equal(state.windows.notes.isOpen, true);
  assert.equal(getTopFocusedWindowId(state), 'notes');

  // Pressing Notes shortcut while already focused closes it
  state = toggleToolFromShortcutOrMenu(state, 'notes', 1440, 900);
  assert.equal(state.windows.notes.isOpen, false);
});

test('sanitizeDesktopWindowsState validates persisted state and clamps off-screen bounds', () => {
  const sanitized = sanitizeDesktopWindowsState(
    {
      windows: {
        notes: {
          id: 'notes',
          isOpen: true,
          isMinimized: false,
          isMaximized: false,
          snapZone: null,
          bounds: { x: 4000, y: -200, width: 100, height: 100 },
          prevBounds: null,
        },
        weather: {
          id: 'weather',
          isOpen: false,
          isMinimized: true, // invalid since not open -> corrected to false
          isMaximized: false,
          snapZone: null,
          bounds: 'broken',
        },
      },
      zOrder: ['weather', 'unknown', 'notes'],
    },
    1000,
    700
  );

  assert.equal(sanitized.windows.notes.isOpen, true);
  assert.ok(sanitized.windows.notes.bounds.x + sanitized.windows.notes.bounds.width <= 1000);
  assert.ok(sanitized.windows.notes.bounds.y >= 8);
  assert.equal(sanitized.windows.weather.isMinimized, false);
  assert.equal(sanitized.zOrder.length, ALL_TOOL_WINDOW_IDS.length);

  const closed = closeWindow(sanitized, 'notes');
  assert.equal(closed.windows.notes.isOpen, false);
});

test('roomChat opens as a compact small chat window and supports focus, snap, and close', () => {
  let state = createInitialDesktopWindowsState(1440, 900);
  state = openOrRestoreWindow(state, 'roomChat', 1440, 900);

  const chatWin = state.windows.roomChat;
  assert.equal(chatWin.isOpen, true);
  assert.equal(chatWin.isMinimized, false);
  assert.ok(chatWin.bounds.width <= 400);
  assert.ok(chatWin.bounds.height <= 500);
  assert.equal(getTopFocusedWindowId(state), 'roomChat');

  state = applyWindowDragStop(state, 'roomChat', 1425, 200, 'right', 1440, 900);
  assert.equal(state.windows.roomChat.snapZone, 'right');

  state = closeWindow(state, 'roomChat');
  assert.equal(state.windows.roomChat.isOpen, false);
});

test('pdfStudio opens with shortcut P, supports maximize/restore, snap and focus', () => {
  let state = createInitialDesktopWindowsState(1440, 900);
  assert.equal(ALL_TOOL_WINDOW_IDS.includes('pdfStudio'), true);

  // Toggle open
  state = toggleToolFromShortcutOrMenu(state, 'pdfStudio', 1440, 900);
  assert.equal(state.windows.pdfStudio.isOpen, true);
  assert.equal(getTopFocusedWindowId(state), 'pdfStudio');

  // Maximize
  state = toggleMaximizeWindow(state, 'pdfStudio', 1440, 900);
  assert.equal(state.windows.pdfStudio.isMaximized, true);
  assert.equal(state.windows.pdfStudio.snapZone, 'top');

  // Restore
  state = toggleMaximizeWindow(state, 'pdfStudio', 1440, 900);
  assert.equal(state.windows.pdfStudio.isMaximized, false);
  assert.equal(state.windows.pdfStudio.snapZone, null);

  // Toggle close
  state = toggleToolFromShortcutOrMenu(state, 'pdfStudio', 1440, 900);
  assert.equal(state.windows.pdfStudio.isOpen, false);
});

test('peakusCli opens with shortcut K in full screen across desktop, tablet, and mobile viewports', () => {
  for (const [vw, vh] of [
    [1440, 900],
    [1024, 768],
    [390, 844],
  ]) {
    let state = createInitialDesktopWindowsState(vw, vh);
    assert.equal(ALL_TOOL_WINDOW_IDS.includes('peakusCli'), true);

    state = toggleToolFromShortcutOrMenu(state, 'peakusCli', vw, vh);
    assert.equal(state.windows.peakusCli.isOpen, true);
    assert.equal(state.windows.peakusCli.isMaximized, true);
    assert.deepEqual(state.windows.peakusCli.bounds, { x: 0, y: 0, width: vw, height: vh });
    assert.equal(getTopFocusedWindowId(state), 'peakusCli');

    // Maximize/drag/resize attempts keep peakusCli full screen
    state = toggleMaximizeWindow(state, 'peakusCli', vw, vh);
    assert.equal(state.windows.peakusCli.isMaximized, true);
    assert.deepEqual(state.windows.peakusCli.bounds, { x: 0, y: 0, width: vw, height: vh });

    state = applyWindowDragStop(state, 'peakusCli', 120, 80, null, vw, vh);
    assert.deepEqual(state.windows.peakusCli.bounds, { x: 0, y: 0, width: vw, height: vh });

    state = applyWindowResizeStop(
      state,
      'peakusCli',
      { x: 50, y: 50, width: 600, height: 480 },
      vw,
      vh
    );
    assert.deepEqual(state.windows.peakusCli.bounds, { x: 0, y: 0, width: vw, height: vh });

    state = toggleToolFromShortcutOrMenu(state, 'peakusCli', vw, vh);
    assert.equal(state.windows.peakusCli.isOpen, false);
  }
});

test('sanitizeDesktopWindowsState promotes legacy floating peakusCli bounds to full screen', () => {
  const sanitized = sanitizeDesktopWindowsState(
    {
      windows: {
        peakusCli: {
          id: 'peakusCli',
          isOpen: true,
          isMinimized: false,
          isMaximized: false,
          snapZone: null,
          bounds: { x: 200, y: 120, width: 780, height: 620 },
          prevBounds: null,
        },
      },
      zOrder: ['peakusCli'],
    },
    1440,
    900
  );

  assert.equal(sanitized.windows.peakusCli.isOpen, true);
  assert.equal(sanitized.windows.peakusCli.isMaximized, true);
  assert.deepEqual(sanitized.windows.peakusCli.bounds, {
    x: 0,
    y: 0,
    width: 1440,
    height: 900,
  });
});

