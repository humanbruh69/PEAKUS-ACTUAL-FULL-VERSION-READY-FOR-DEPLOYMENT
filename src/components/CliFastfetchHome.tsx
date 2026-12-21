import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import type { FastfetchData } from '../lib/cliFastfetch';
import type { CliSession } from '../lib/cliEngine';

export const CLI_WELCOME_VIDEO_URL = 'https://files.catbox.moe/7eyyie.mp4';

interface CliFastfetchHomeProps {
  data: FastfetchData;
  animationsDisabled?: boolean;
  compact?: boolean;
  needsKeySetup?: boolean;
  sessions?: CliSession[];
  activeSessionId?: string;
  onSelectSession?: (sessionId: string) => void;
  onDeleteSession?: (sessionId: string) => void;
  onRunSlash?: (command: string) => void;
  onPrefillPrompt?: (prompt: string) => void;
  onOpenCliConfig?: () => void;
  onAttachFile?: () => void;
}

function formatRelativeTime(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const CliFastfetchHome: React.FC<CliFastfetchHomeProps> = ({
  data,
  animationsDisabled = false,
  compact = false,
  needsKeySetup = false,
  sessions = [],
  activeSessionId,
  onSelectSession,
  onDeleteSession,
  onRunSlash,
  onPrefillPrompt,
  onOpenCliConfig,
}) => {
  const [videoFailed, setVideoFailed] = useState(false);
  const [showAllRecent, setShowAllRecent] = useState(false);
  const [recentQuery, setRecentQuery] = useState('');

  const containerProps = animationsDisabled
    ? {}
    : {
        initial: { opacity: 0, y: 10 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -8, scale: 0.99 },
        transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const },
      };

  const displayName = data.handle && data.handle !== 'focus' ? data.handle : 'there';

  const modelRow = data.rows.find(r => r.key === 'model')?.value || 'Sonnet 5.5';
  const modelName = modelRow.split('·')[0].trim();
  const focusRow = data.rows.find(r => r.key === 'focus')?.value || '';

  const allRecentSessions = useMemo(() => {
    return [...sessions]
      .filter(s => s.messages.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 50);
  }, [sessions]);

  const filteredRecentSessions = useMemo(() => {
    const q = recentQuery.trim().toLowerCase();
    if (!q) return allRecentSessions;
    return allRecentSessions.filter(s => {
      if ((s.title || '').toLowerCase().includes(q)) return true;
      return s.messages.some(m => (m.text || '').toLowerCase().includes(q));
    });
  }, [allRecentSessions, recentQuery]);

  const visibleRecentSessions = showAllRecent
    ? filteredRecentSessions
    : filteredRecentSessions.slice(0, 5);
  const hasMoreRecent = allRecentSessions.length > 5;

  return (
    <motion.section
      {...containerProps}
      className={`cli-cc-wrap ${compact ? 'is-compact' : ''}`}
      data-testid="cliWelcomeHome"
      aria-label="Peakus CLI Welcome"
    >
      <fieldset className="cli-cc-card">
        <legend className="cli-cc-legend">Peakus CLI</legend>

        <div className="cli-cc-grid">
          {/* Left column: Welcome + Mascot video + Model metadata (no API key) */}
          <div className="cli-cc-left">
            <motion.h2
              className="cli-cc-welcome"
              initial={animationsDisabled ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: animationsDisabled ? 0 : 0.04, ease: [0.22, 1, 0.36, 1] }}
            >
              Welcome back {displayName}!
            </motion.h2>

            <motion.div
              className="cli-cc-mascot-wrap"
              initial={animationsDisabled ? false : { opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 26, delay: animationsDisabled ? 0 : 0.08 }}
            >
              {!videoFailed ? (
                <video
                  key={CLI_WELCOME_VIDEO_URL}
                  className="cli-cc-mascot-video"
                  src={CLI_WELCOME_VIDEO_URL}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  aria-label="Peakus CLI mascot animation"
                  onError={() => setVideoFailed(true)}
                />
              ) : (
                <div className="cli-cc-mascot-fallback" aria-hidden="true">
                  <span className="cli-cc-fallback-glyph">›_</span>
                </div>
              )}
            </motion.div>

            <motion.div
              className="cli-cc-meta"
              initial={animationsDisabled ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: animationsDisabled ? 0 : 0.14, ease: [0.22, 1, 0.36, 1] }}
            >
              {modelName} · Peakus-max
            </motion.div>
            {focusRow && (
              <motion.div
                className="cli-cc-submeta"
                initial={animationsDisabled ? false : { opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: animationsDisabled ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                {focusRow}
              </motion.div>
            )}
            <motion.div
              className="cli-cc-path"
              initial={animationsDisabled ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.24, delay: animationsDisabled ? 0 : 0.22 }}
            >
              ~/peakus
            </motion.div>
          </div>

          {/* Right column: Tips + Recent activity (chat history up to 50) */}
          <div className="cli-cc-right">
            <motion.div
              className="cli-cc-section"
              initial={animationsDisabled ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: animationsDisabled ? 0 : 0.1, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="cli-cc-section-title">Tips for getting started</div>
              <div className="cli-cc-tips-list">
                <motion.button
                  type="button"
                  whileTap={animationsDisabled ? undefined : { scale: 0.985 }}
                  className="cli-cc-tip-btn"
                  onClick={() => onRunSlash?.('/help')}
                >
                  Run <span className="cli-cc-cmd">/help</span> to see commands, shortcuts, and @mentions
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={animationsDisabled ? undefined : { scale: 0.985 }}
                  className="cli-cc-tip-btn"
                  onClick={() =>
                    onPrefillPrompt?.('Prioritize @tasks and suggest a focus block.')
                  }
                >
                  Use <span className="cli-cc-cmd">@tasks</span> or{' '}
                  <span className="cli-cc-cmd">@notes</span> to pull live workspace context
                </motion.button>
                {needsKeySetup && onOpenCliConfig && (
                  <motion.button
                    type="button"
                    whileTap={animationsDisabled ? undefined : { scale: 0.985 }}
                    className="cli-cc-tip-btn is-cta"
                    onClick={onOpenCliConfig}
                  >
                    Open Settings → CLI Config to add your Gemini key
                  </motion.button>
                )}
              </div>
            </motion.div>

            <div className="cli-cc-hr" aria-hidden="true" />

            <motion.div
              className="cli-cc-section"
              initial={animationsDisabled ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: animationsDisabled ? 0 : 0.16, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="cli-cc-section-head">
                <div className="cli-cc-section-title">Recent activity</div>
                {allRecentSessions.length > 0 && (
                  <span className="cli-cc-recent-count">{allRecentSessions.length}/50</span>
                )}
              </div>
              {allRecentSessions.length === 0 ? (
                <div className="cli-cc-empty">No recent activity</div>
              ) : (
                <>
                  {showAllRecent && hasMoreRecent && (
                    <div className="cli-cc-search-wrap">
                      <input
                        type="search"
                        className="cli-cc-search-input"
                        value={recentQuery}
                        onChange={e => setRecentQuery(e.target.value)}
                        placeholder={`Search ${allRecentSessions.length} chats...`}
                        aria-label="Search recent chats"
                      />
                      {recentQuery && (
                        <button
                          type="button"
                          className="cli-cc-search-clear"
                          aria-label="Clear search"
                          onClick={() => setRecentQuery('')}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  )}
                  {visibleRecentSessions.length === 0 ? (
                    <div className="cli-cc-empty">No chats matching "{recentQuery.trim()}"</div>
                  ) : (
                  <ul className={`cli-cc-recent-list ${showAllRecent ? 'is-expanded' : ''}`} role="list">
                    {visibleRecentSessions.map((sess, sIdx) => {
                      const isActive = sess.id === activeSessionId;
                      const msgCount = sess.messages.length;
                      const lastUserMsg = [...sess.messages]
                        .reverse()
                        .find(m => m.role === 'user')?.text;
                      const label = sess.title || (lastUserMsg ? lastUserMsg.slice(0, 42) : 'Untitled chat');

                      return (
                        <motion.li
                          key={sess.id}
                          className={`cli-cc-recent-row ${isActive ? 'is-active' : ''}`}
                          initial={animationsDisabled ? false : { opacity: 0, x: -6 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{
                            duration: 0.2,
                            delay: animationsDisabled ? 0 : Math.min(0.18 + sIdx * 0.035, 0.42),
                            ease: [0.22, 1, 0.36, 1],
                          }}
                        >
                          <button
                            type="button"
                            className={`cli-cc-recent-item ${isActive ? 'is-active' : ''}`}
                            onClick={() => onSelectSession?.(sess.id)}
                            title={lastUserMsg || label}
                          >
                            <span className="cli-cc-recent-title">{label}</span>
                            <span className="cli-cc-recent-meta">
                              {msgCount} msg · {formatRelativeTime(sess.updatedAt)}
                            </span>
                          </button>
                          {onDeleteSession && (
                            <button
                              type="button"
                              className="cli-cc-recent-del"
                              aria-label={`Delete ${label}`}
                              title="Delete chat"
                              onClick={e => {
                                e.stopPropagation();
                                onDeleteSession(sess.id);
                              }}
                            >
                              ×
                            </button>
                          )}
                        </motion.li>
                      );
                    })}
                  </ul>
                  )}
                  {hasMoreRecent && (
                    <motion.button
                      type="button"
                      whileTap={animationsDisabled ? undefined : { scale: 0.96 }}
                      className="cli-cc-show-all-btn"
                      onClick={() =>
                        setShowAllRecent(v => {
                          if (v) setRecentQuery('');
                          return !v;
                        })
                      }
                    >
                      {showAllRecent
                        ? 'Show fewer'
                        : `View all ${allRecentSessions.length} chats`}
                    </motion.button>
                  )}
                </>
              )}
            </motion.div>
          </div>
        </div>
      </fieldset>
    </motion.section>
  );
};
