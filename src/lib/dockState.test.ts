import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEFT_DOCK_COLLAPSED_STORAGE_KEY,
  ROOM_CLUSTER_IDLE_HIDE_MS,
  getLeftDockIndicators,
  readLeftDockCollapsed,
  shouldKeepRoomClusterExpanded,
  writeLeftDockCollapsed,
  type StorageLike,
} from './dockState';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

test('readLeftDockCollapsed defaults to false and parses truthy values', () => {
  assert.equal(readLeftDockCollapsed(createMemoryStorage()), false);
  assert.equal(readLeftDockCollapsed(createMemoryStorage({ [LEFT_DOCK_COLLAPSED_STORAGE_KEY]: '0' })), false);
  assert.equal(readLeftDockCollapsed(createMemoryStorage({ [LEFT_DOCK_COLLAPSED_STORAGE_KEY]: '1' })), true);
  assert.equal(readLeftDockCollapsed(createMemoryStorage({ [LEFT_DOCK_COLLAPSED_STORAGE_KEY]: 'true' })), true);
});

test('writeLeftDockCollapsed round-trips through storage', () => {
  const storage = createMemoryStorage();
  writeLeftDockCollapsed(true, storage);
  assert.equal(readLeftDockCollapsed(storage), true);
  writeLeftDockCollapsed(false, storage);
  assert.equal(readLeftDockCollapsed(storage), false);
});

test('read/writeLeftDockCollapsed survive throwing storage', () => {
  const broken: StorageLike = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('quota');
    },
  };
  assert.equal(readLeftDockCollapsed(broken), false);
  assert.doesNotThrow(() => writeLeftDockCollapsed(true, broken));
});

test('getLeftDockIndicators aggregates audio, open tools, and unread counts', () => {
  assert.deepEqual(
    getLeftDockIndicators({
      anySoundPlaying: false,
      musicPlaying: false,
      hasOpenTools: false,
      roomUnreadCount: 0,
    }),
    { hasActiveAudio: false, hasOpenTools: false, unreadCount: 0, hasAny: false }
  );

  assert.deepEqual(
    getLeftDockIndicators({
      anySoundPlaying: false,
      musicPlaying: true,
      hasOpenTools: false,
      roomUnreadCount: -3,
    }),
    { hasActiveAudio: true, hasOpenTools: false, unreadCount: 0, hasAny: true }
  );

  assert.deepEqual(
    getLeftDockIndicators({
      anySoundPlaying: true,
      musicPlaying: false,
      hasOpenTools: true,
      roomUnreadCount: 4.8,
    }),
    { hasActiveAudio: true, hasOpenTools: true, unreadCount: 4, hasAny: true }
  );
});

test('shouldKeepRoomClusterExpanded hides when idle and reveals on hover, chat, unread, or pin', () => {
  assert.equal(ROOM_CLUSTER_IDLE_HIDE_MS, 4500);
  assert.equal(
    shouldKeepRoomClusterExpanded({
      hasActiveRoom: false,
      isHoveredOrFocused: true,
      roomChatOpen: true,
      unreadCount: 5,
      pinnedOpen: true,
    }),
    false
  );
  assert.equal(
    shouldKeepRoomClusterExpanded({
      hasActiveRoom: true,
      isHoveredOrFocused: false,
      roomChatOpen: false,
      unreadCount: 0,
      pinnedOpen: false,
    }),
    false
  );
  assert.equal(
    shouldKeepRoomClusterExpanded({
      hasActiveRoom: true,
      isHoveredOrFocused: true,
      roomChatOpen: false,
      unreadCount: 0,
      pinnedOpen: false,
    }),
    true
  );
  assert.equal(
    shouldKeepRoomClusterExpanded({
      hasActiveRoom: true,
      isHoveredOrFocused: false,
      roomChatOpen: true,
      unreadCount: 0,
      pinnedOpen: false,
    }),
    true
  );
  assert.equal(
    shouldKeepRoomClusterExpanded({
      hasActiveRoom: true,
      isHoveredOrFocused: false,
      roomChatOpen: false,
      unreadCount: 2,
      pinnedOpen: false,
    }),
    true
  );
});
