import { gifInput } from '../lib/chatGif';
import { ChatMessage, GifPicker } from './ChatGif';
import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './Icons';
import { useDopamine } from './DopamineProvider';
import { auth } from '../lib/firebase';
import {
  sendRoomMessage,
  type RoomMember,
  type RoomMessage,
  type StudyRoom,
} from '../lib/studyRooms';
import { BountyTierBadge } from './BountyTierBadge';
import type { BountyTierName } from '../lib/bountyConfig';
import { getBountyTier } from '../lib/bountyEngine';
import type { ClockStyle } from '../types';
import { getClockFontInlineStyle, isEffectiveNowMode } from '../lib/clockDisplay';

interface RoomChatPopoverProps {
  open: boolean;
  isFocused?: boolean;
  room: StudyRoom | null;
  members: RoomMember[];
  messages: RoomMessage[];
  userBountyTier?: BountyTierName;
  chatMuted: boolean;
  onToggleChatMuted: () => void;
  breakOnlyAlerts: boolean;
  onToggleBreakOnlyAlerts: () => void;
  onMarkChatRead: () => void;
  onOpenFullRooms: () => void;
  onToast: (msg: string, type?: 'err' | '') => void;
  onSendLocalDemoMessage?: (text: string, type: 'chat' | 'reaction') => void;
  nowMode?: boolean;
  clockStyle?: ClockStyle;
}

const COMPACT_REACTIONS = [
  { emoji: '🔥', label: 'Keep pushing!' },
  { emoji: '💯', label: 'Crushed it!' },
  { emoji: '☕', label: 'Break time!' },
  { emoji: '🧠', label: 'Locked in!' },
  { emoji: '👏', label: 'Nice focus!' },
];

export const RoomChatPopover: React.FC<RoomChatPopoverProps> = ({
  open,
  isFocused = false,
  room,
  members,
  messages,
  userBountyTier = 'Rookie',
  chatMuted,
  onToggleChatMuted,
  breakOnlyAlerts,
  onToggleBreakOnlyAlerts,
  onMarkChatRead,
  onOpenFullRooms,
  onToast,
  onSendLocalDemoMessage,
  nowMode = false,
  clockStyle = 'bold',
}) => {
  const effectiveNow = isEffectiveNowMode(nowMode, room?.nowMode);
  const nowFontStyle = effectiveNow ? getClockFontInlineStyle(clockStyle) : undefined;
  const { triggerKeystroke, triggerUiClick } = useDopamine();
  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const currentUid = auth.currentUser?.uid;
  const isMutedInRoom = !!(currentUid && room?.mutedUserIds?.includes(currentUid));

  useEffect(() => {
    if (!open) return;
    onMarkChatRead();
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, messages.length, onMarkChatRead]);

  useEffect(() => {
    if (open && isFocused) {
      onMarkChatRead();
    }
  }, [open, isFocused, onMarkChatRead]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!room) return;
    if (isMutedInRoom) {
      onToast('You are muted in chat by the room host.', 'err');
      return;
    }
    const text = chatInput.trim();
    if (!text || sending) return;

    setChatInput('');
    triggerUiClick();

    if (!auth.currentUser && onSendLocalDemoMessage) {
      onSendLocalDemoMessage(text, 'chat');
      return;
    }

    try {
      setSending(true);
      await sendRoomMessage(room.code, text, 'chat');
    } catch (err: any) {
      setChatInput(prev => prev || text);
      onToast(err?.message || 'Failed to send message', 'err');
    } finally {
      setSending(false);
    }
  };

  const handleReaction = async (reaction: { emoji: string; label: string }) => {
    if (!room) return;
    if (isMutedInRoom) {
      onToast('You are muted in chat by the room host.', 'err');
      return;
    }
    triggerUiClick();
    const payload = `${reaction.emoji} ${reaction.label}`;

    if (!auth.currentUser && onSendLocalDemoMessage) {
      onSendLocalDemoMessage(payload, 'reaction');
      return;
    }

    try {
      await sendRoomMessage(room.code, payload, 'reaction');
    } catch (err: any) {
      onToast(err?.message || 'Failed to send reaction', 'err');
    }
  };

  if (!room) {
    return (
      <div
        className="pop room-chat-pop window-embedded"
        id="roomChatPopover"
        data-testid="roomChatWindowContent"
      >
        <div className="room-chat-empty">
          <Icon name="messageSquare" />
          <strong>Not in a study room</strong>
          <span>Join or create a Study Room to use live room chat here.</span>
          <button
            type="button"
            className="room-chat-join-btn"
            onClick={onOpenFullRooms}
          >
            Open Study Rooms
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="pop room-chat-pop window-embedded"
      id="roomChatPopover"
      data-testid="roomChatWindowContent"
      aria-label="Room Chat"
    >
      {/* Compact Room Header Bar */}
      <div className="room-chat-subhead">
        <div className="room-chat-meta">
          <span className="room-chat-room-name">{room.name}</span>
          <span className="room-chat-sep" aria-hidden="true">·</span>
          <span className="room-chat-count">{members.length} in hall</span>
        </div>
        <div className="room-chat-actions">
          <button
            type="button"
            className={`room-chat-mini-btn ${chatMuted ? 'is-muted' : ''}`}
            onClick={() => {
              triggerUiClick();
              onToggleChatMuted();
            }}
            title={chatMuted ? 'Unmute room alerts' : 'Mute room alerts'}
            aria-label={chatMuted ? 'Unmute room alerts' : 'Mute room alerts'}
          >
            <Icon name={chatMuted ? 'bellOff' : 'bell'} />
          </button>
          <button
            type="button"
            className={`room-chat-mini-btn ${breakOnlyAlerts ? 'is-active' : ''}`}
            onClick={() => {
              triggerUiClick();
              onToggleBreakOnlyAlerts();
            }}
            title="Toggle Break-Only Chat Alerts"
            aria-label="Toggle Break-Only Chat Alerts"
          >
            ☕
          </button>
          <button
            type="button"
            className="room-chat-hall-btn"
            onClick={() => {
              triggerUiClick();
              onOpenFullRooms();
            }}
            title="Open full Study Hall modal"
          >
            <Icon name="users" />
            <span>Study Hall</span>
          </button>
        </div>
      </div>

      {/* Live Messages Feed */}
      <div className="room-chat-feed custom-scrollbar" data-testid="roomChatMessagesFeed">
        {messages.length === 0 ? (
          <div className="room-chat-feed-empty">
            <Icon name="messageSquare" />
            <span>No messages yet. Drop a high-five below!</span>
          </div>
        ) : (
          messages.map(msg => {
            const isYou = msg.senderId === currentUid || msg.senderId === 'local-preview-you';
            const isSystem = msg.type === 'system';
            const isNudge = msg.type === 'nudge';
            const isReaction = msg.type === 'reaction';
            const senderMember = members.find(m => m.userId === msg.senderId);
            const senderTier =
              senderMember?.bountyTier ??
              (isYou ? userBountyTier : undefined) ??
              (typeof senderMember?.bounty === 'number'
                ? getBountyTier(senderMember.bounty, senderMember.totalFocusHours || 0)
                : undefined);

            if (isSystem) {
              return (
                <div key={msg.id} className="rc-msg-system">
                  {msg.text}
                </div>
              );
            }

            if (isNudge) {
              return (
                <div key={msg.id} className="rc-msg-nudge">
                  {msg.text}
                </div>
              );
            }

            return (
              <div key={msg.id} className={`rc-msg-row ${isYou ? 'is-you' : ''}`}>
                <div className="rc-msg-meta">
                  <span>{msg.senderName}</span>
                  {senderTier && <BountyTierBadge tier={senderTier} size="xs" />}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums" style={nowFontStyle}>
                    {effectiveNow
                      ? 'NOW'
                      : new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                  </span>
                </div>
                <div
                  className={`rc-msg-bubble ${
                    isReaction ? 'is-reaction' : isYou ? 'is-you' : 'is-peer'
                  }`}
                >
                  <ChatMessage text={msg.text} />
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {isMutedInRoom && (
        <div className="room-chat-muted-banner">
          🔇 You were muted in chat by the room host.
        </div>
      )}

      {/* Quick Reactions Strip */}
      <div className="room-chat-reactions custom-scrollbar">
        {COMPACT_REACTIONS.map(qr => (
          <button
            key={qr.label}
            type="button"
            disabled={isMutedInRoom}
            onClick={() => void handleReaction(qr)}
            className="rc-react-chip"
            title={qr.label}
          >
            <span>{qr.emoji}</span>
            <span>{qr.label}</span>
          </button>
        ))}
      </div>

      {/* Composer */}
      <form onSubmit={handleSend} className="room-chat-composer">
        <GifPicker value={chatInput} change={setChatInput} disabled={isMutedInRoom || sending} />
        <input
          type="text"
          disabled={isMutedInRoom}
          {...gifInput(chatInput, setChatInput)}
          onKeyDown={e => {
            if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
              triggerKeystroke();
            }
          }}
          placeholder={isMutedInRoom ? 'Chat muted by host' : 'Message room...'}
          className="room-chat-input"
          data-testid="roomChatInput"
        />
        <button
          type="submit"
          disabled={!chatInput.trim() || isMutedInRoom || sending}
          aria-label="Send chat message"
          className="room-chat-send"
          data-testid="roomChatSendBtn"
        >
          <Icon name="send" />
        </button>
      </form>
    </div>
  );
};
