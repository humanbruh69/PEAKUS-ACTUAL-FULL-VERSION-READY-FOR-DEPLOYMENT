import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CLI_MEMORY_CATEGORIES,
  MAX_CLI_MEMORY_CONTENT_LENGTH,
  MAX_PROMPT_MEMORIES,
  formatMemoryRelativeTime,
  searchCliMemories,
  type CliMemoryCategory,
  type CliMemoryItem,
} from '../lib/cliMemoryEngine';

interface CliMemoryDrawerProps {
  open: boolean;
  onClose: () => void;
  animationsDisabled?: boolean;
  memories: CliMemoryItem[];
  loading: boolean;
  error: string | null;
  isCloudSignedIn: boolean;
  onSaveMemory: (args: {
    content: string;
    category?: string;
    replaceId?: string;
  }) => Promise<{ memory: CliMemoryItem; action: 'saved' | 'updated'; summary: string }>;
  onDeleteMemory: (id: string) => Promise<{ deletedId: string; summary: string }>;
  onToast: (msg: string, type?: 'err' | '') => void;
}

const CATEGORY_LABELS: Record<CliMemoryCategory, string> = {
  study: 'Study',
  preference: 'Preference',
  fact: 'Fact',
  project: 'Project',
};

export const CliMemoryDrawer: React.FC<CliMemoryDrawerProps> = ({
  open,
  onClose,
  animationsDisabled = false,
  memories,
  loading,
  error,
  isCloudSignedIn,
  onSaveMemory,
  onDeleteMemory,
  onToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CliMemoryCategory>('all');
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftContent, setDraftContent] = useState('');
  const [draftCategory, setDraftCategory] = useState<CliMemoryCategory>('study');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const filteredMemories = useMemo(() => {
    const byQuery = searchCliMemories(memories, searchQuery);
    if (categoryFilter === 'all') return byQuery;
    return byQuery.filter(item => item.category === categoryFilter);
  }, [memories, searchQuery, categoryFilter]);

  const resetComposer = () => {
    setComposerOpen(false);
    setEditingId(null);
    setDraftContent('');
    setDraftCategory('study');
    setFormError(null);
  };

  const openAddComposer = () => {
    setEditingId(null);
    setDraftContent('');
    setDraftCategory(categoryFilter === 'all' ? 'study' : categoryFilter);
    setFormError(null);
    setComposerOpen(true);
  };

  const openEditComposer = (item: CliMemoryItem) => {
    setEditingId(item.id);
    setDraftContent(item.content);
    setDraftCategory(item.category);
    setFormError(null);
    setComposerOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const cleaned = draftContent.trim();
    if (!cleaned) {
      setFormError('Memory content cannot be empty.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const res = await onSaveMemory({
        content: cleaned,
        category: draftCategory,
        replaceId: editingId || undefined,
      });
      onToast(res.summary);
      resetComposer();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save memory.';
      setFormError(msg);
      onToast(msg, 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: CliMemoryItem) => {
    if (deletingId) return;
    setDeletingId(item.id);
    try {
      const res = await onDeleteMemory(item.id);
      if (editingId === item.id) {
        resetComposer();
      }
      onToast(res.summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete memory.';
      onToast(msg, 'err');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="cli-mem-backdrop"
          initial={animationsDisabled ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={animationsDisabled ? undefined : { opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Cloud Memory drawer"
            data-testid="cliMemoryDrawer"
            className="cli-mem-drawer"
            initial={animationsDisabled ? false : { opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={animationsDisabled ? undefined : { opacity: 0, x: 24 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={e => e.stopPropagation()}
          >
            <div className="cli-mem-head">
              <div className="cli-mem-title-wrap">
                <div className="cli-mem-title-row">
                  <span className="cli-mem-title">Cloud Memory</span>
                  <span className={`cli-mem-sync-badge ${isCloudSignedIn ? 'is-cloud' : 'is-preview'}`}>
                    {isCloudSignedIn ? 'Firestore Synced' : 'Local Preview'}
                  </span>
                </div>
                <span className="cli-mem-sub">
                  {memories.length} stored · top {Math.min(memories.length, MAX_PROMPT_MEMORIES)}/{MAX_PROMPT_MEMORIES} auto-injected per prompt
                </span>
              </div>
              <div className="cli-mem-head-actions">
                <button
                  type="button"
                  data-testid="cliMemoryAddToggleBtn"
                  className="cli-primary-btn"
                  onClick={() => (composerOpen && !editingId ? resetComposer() : openAddComposer())}
                >
                  {composerOpen && !editingId ? 'Cancel' : '+ Add'}
                </button>
                <button
                  type="button"
                  data-testid="cliMemoryCloseBtn"
                  className="cli-ghost-btn"
                  aria-label="Close Cloud Memory drawer"
                  onClick={onClose}
                >
                  Close
                </button>
              </div>
            </div>

            {composerOpen && (
              <form className="cli-mem-form" onSubmit={handleSave}>
                <div className="cli-mem-form-head">
                  <span>{editingId ? `Edit memory [${editingId}]` : 'Add new cloud memory'}</span>
                  <span className="cli-mem-char-count">
                    {draftContent.length}/{MAX_CLI_MEMORY_CONTENT_LENGTH}
                  </span>
                </div>

                <div className="cli-mem-cat-row" role="radiogroup" aria-label="Memory category">
                  {CLI_MEMORY_CATEGORIES.map(cat => (
                    <button
                      key={cat}
                      type="button"
                      role="radio"
                      aria-checked={draftCategory === cat}
                      className={`cli-mem-cat-btn is-${cat} ${draftCategory === cat ? 'is-active' : ''}`}
                      onClick={() => setDraftCategory(cat)}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  ))}
                </div>

                <textarea
                  data-testid="cliMemoryContentInput"
                  className="cli-mem-textarea"
                  value={draftContent}
                  onChange={e => setDraftContent(e.target.value.slice(0, MAX_CLI_MEMORY_CONTENT_LENGTH))}
                  placeholder="e.g., Preparing for Fluid Mechanics final on Dec 18; prefers 50m Pomodoro blocks."
                  rows={3}
                  aria-label="Memory content"
                />

                {formError && <div className="cli-mem-error-banner">{formError}</div>}

                <div className="cli-mem-form-actions">
                  <button
                    type="button"
                    className="cli-util-btn"
                    onClick={resetComposer}
                    disabled={saving}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="cliMemorySaveBtn"
                    className="cli-primary-btn"
                    disabled={saving}
                  >
                    {saving ? 'Saving...' : editingId ? 'Update Memory' : 'Save Memory'}
                  </button>
                </div>
              </form>
            )}

            <div className="cli-mem-toolbar">
              <input
                type="search"
                data-testid="cliMemorySearchInput"
                className="cli-mem-search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search memories by keyword or category..."
                aria-label="Search memories"
              />
              <div className="cli-mem-filter-row" role="tablist" aria-label="Filter memories by category">
                {(['all', ...CLI_MEMORY_CATEGORIES] as const).map(cat => (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={categoryFilter === cat}
                    className={`cli-mem-filter-btn ${categoryFilter === cat ? 'is-active' : ''}`}
                    onClick={() => setCategoryFilter(cat)}
                  >
                    {cat === 'all' ? `All (${memories.length})` : CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
            </div>

            {error && <div className="cli-mem-error-banner is-top">{error}</div>}

            <div className="cli-mem-list" data-testid="cliMemoryList">
              {loading ? (
                <div className="cli-mem-state-box">Syncing memories from Firestore...</div>
              ) : filteredMemories.length === 0 ? (
                <div className="cli-mem-state-box">
                  {memories.length === 0
                    ? 'No memories stored yet. Tell Peakus CLI what to remember or click + Add above.'
                    : 'No memories match your current search filter.'}
                </div>
              ) : (
                filteredMemories.map(item => (
                  <div key={item.id} className="cli-mem-card" data-testid={`cliMemoryCard-${item.id}`}>
                    <div className="cli-mem-card-head">
                      <span className={`cli-mem-badge is-${item.category}`}>
                        {item.category}
                      </span>
                      <span className="cli-mem-meta">
                        #{item.id.slice(0, 8)} · {formatMemoryRelativeTime(item.updatedAtMs)}
                      </span>
                      <div className="cli-mem-card-actions">
                        <button
                          type="button"
                          className="cli-code-btn"
                          aria-label={`Edit memory: ${item.content.slice(0, 32)}`}
                          onClick={() => openEditComposer(item)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="cli-code-btn is-danger"
                          disabled={deletingId === item.id}
                          aria-label={`Delete memory: ${item.content.slice(0, 32)}`}
                          onClick={() => handleDelete(item)}
                        >
                          {deletingId === item.id ? '...' : 'Delete'}
                        </button>
                      </div>
                    </div>
                    <div className="cli-mem-card-body">{item.content}</div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
