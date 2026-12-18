import React, { useMemo, useState } from 'react';
import {
  CommunityRole,
  ForumCategory,
  ForumReplyView,
  ForumThreadView,
  canModerateCommunity,
  formatRelativeTimestamp,
} from '../../utils/community';

export interface DiscussionForumProps {
  threads: ForumThreadView[];
  repliesByThread: Record<string, ForumReplyView[]>;
  currentUserId: string;
  userRole: CommunityRole;
  isMuted?: boolean;
  onCreateThread: (input: {
    category: ForumCategory;
    title: string;
    body: string;
    tags: string[];
  }) => void;
  onAddReply: (threadId: string, body: string) => void;
  onToggleUpvote: (threadId: string) => void;
  onFlagThread: (threadId: string, reason: string) => void;
  onHideThread?: (threadId: string, hidden: boolean) => void;
  onLockThread?: (threadId: string, locked: boolean) => void;
}

const CATEGORIES: Array<{ id: ForumCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All Topics' },
  { id: 'general', label: 'General' },
  { id: 'strategy', label: 'Strategy' },
  { id: 'trading', label: 'Trading' },
  { id: 'guilds', label: 'Guilds' },
  { id: 'guides', label: 'Guides' },
  { id: 'announcements', label: 'Announcements' },
];

export const DiscussionForum: React.FC<DiscussionForumProps> = ({
  threads,
  repliesByThread,
  currentUserId,
  userRole,
  isMuted = false,
  onCreateThread,
  onAddReply,
  onToggleUpvote,
  onFlagThread,
  onHideThread,
  onLockThread,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<ForumCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(threads[0]?.id ?? null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<ForumCategory>('general');
  const [tagsInput, setTagsInput] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [flagReason, setFlagReason] = useState('');

  const isMod = canModerateCommunity(userRole);

  const visibleThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return threads
      .filter((t) => (isMod ? true : !t.hidden))
      .filter((t) => (selectedCategory === 'all' ? true : t.category === selectedCategory))
      .filter((t) =>
        q
          ? t.title.toLowerCase().includes(q) ||
            t.body.toLowerCase().includes(q) ||
            t.tags.some((tag) => tag.toLowerCase().includes(q))
          : true,
      );
  }, [threads, isMod, selectedCategory, search]);

  const activeThread =
    visibleThreads.find((t) => t.id === activeThreadId) ?? visibleThreads[0] ?? null;
  const activeReplies = activeThread
    ? (repliesByThread[activeThread.id] ?? []).filter((r) => (isMod ? true : !r.hidden))
    : [];

  const handleSubmitThread = (e: React.FormEvent) => {
    e.preventDefault();
    if (isMuted || title.trim().length < 3 || body.trim().length < 3) return;
    onCreateThread({
      category,
      title: title.trim(),
      body: body.trim(),
      tags: tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    });
    setTitle('');
    setBody('');
    setTagsInput('');
  };

  const handleSubmitReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || activeThread.locked || isMuted || replyBody.trim().length < 2) return;
    onAddReply(activeThread.id, replyBody.trim());
    setReplyBody('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Filters */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(cat.id)}
            style={{
              backgroundColor: selectedCategory === cat.id ? '#2563EB' : '#1E293B',
              color: selectedCategory === cat.id ? '#FFFFFF' : '#CBD5E1',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '6px 12px',
              fontSize: '0.82rem',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            {cat.label}
          </button>
        ))}
        <input
          type="search"
          aria-label="Search discussions"
          placeholder="Search threads or tags..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            marginLeft: 'auto',
            backgroundColor: '#0F172A',
            color: '#F8FAFC',
            border: '1px solid #334155',
            borderRadius: '6px',
            padding: '6px 12px',
            fontSize: '0.85rem',
            minWidth: '200px',
          }}
        />
      </div>

      {/* New Thread Composer */}
      <form
        onSubmit={handleSubmitThread}
        style={{
          backgroundColor: '#1E293B',
          border: '1px solid #334155',
          borderRadius: '10px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ fontWeight: 700, color: '#F8FAFC', fontSize: '0.95rem' }}>
          Start a New Discussion
        </div>
        {isMuted && (
          <div role="alert" style={{ color: '#F87171', fontSize: '0.82rem' }}>
            Your account is currently muted and cannot create threads or replies.
          </div>
        )}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <select
            aria-label="Thread category"
            value={category}
            onChange={(e) => setCategory(e.target.value as ForumCategory)}
            style={{
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px',
            }}
          >
            {CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <input
            aria-label="Thread title"
            placeholder="Discussion title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={isMuted}
            style={{
              flex: 1,
              minWidth: '200px',
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px 12px',
            }}
          />
          <input
            aria-label="Thread tags"
            placeholder="Tags (comma separated)"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            disabled={isMuted}
            style={{
              width: '190px',
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px 12px',
            }}
          />
        </div>
        <textarea
          aria-label="Thread body"
          placeholder="Share your strategy, question, or proposal..."
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={isMuted}
          rows={2}
          style={{
            backgroundColor: '#0F172A',
            color: '#F8FAFC',
            border: '1px solid #334155',
            borderRadius: '6px',
            padding: '8px 12px',
            resize: 'vertical',
          }}
        />
        <div>
          <button
            type="submit"
            disabled={isMuted}
            style={{
              backgroundColor: '#2563EB',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              padding: '8px 16px',
              fontWeight: 600,
              cursor: isMuted ? 'not-allowed' : 'pointer',
              opacity: isMuted ? 0.6 : 1,
            }}
          >
            Post Thread
          </button>
        </div>
      </form>

      {/* Split Thread List & Detail */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {visibleThreads.length === 0 ? (
            <div style={{ color: '#94A3B8', padding: '16px', backgroundColor: '#1E293B', borderRadius: '8px' }}>
              No discussions match your filter.
            </div>
          ) : (
            visibleThreads.map((t) => {
              const selected = activeThread?.id === t.id;
              return (
                <div
                  key={t.id}
                  onClick={() => setActiveThreadId(t.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setActiveThreadId(t.id);
                  }}
                  style={{
                    backgroundColor: selected ? '#1E293B' : '#0F172A',
                    border: `1px solid ${selected ? '#38BDF8' : '#334155'}`,
                    borderRadius: '8px',
                    padding: '12px',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, color: '#F8FAFC' }}>{t.title}</span>
                    <span style={{ fontSize: '0.72rem', color: '#38BDF8', textTransform: 'uppercase' }}>
                      {t.category}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#94A3B8', marginTop: '6px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <span>by {t.authorId}</span>
                    <span>{t.replyCount} replies</span>
                    <span>▲ {t.upvoters.length}</span>
                    <span>{formatRelativeTimestamp(t.updatedAt)}</span>
                    {t.pinned && <span style={{ color: '#F59E0B' }}>Pinned</span>}
                    {t.locked && <span style={{ color: '#EF4444' }}>Locked</span>}
                    {t.hidden && <span style={{ color: '#F87171' }}>Hidden</span>}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Active Thread Detail */}
        {activeThread && (
          <div
            style={{
              backgroundColor: '#1E293B',
              border: '1px solid #334155',
              borderRadius: '10px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, color: '#F8FAFC' }}>{activeThread.title}</h3>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => onToggleUpvote(activeThread.id)}
                  style={{
                    backgroundColor: activeThread.upvoters.includes(currentUserId)
                      ? '#10B981'
                      : '#0F172A',
                    color: '#FFFFFF',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    padding: '4px 10px',
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                  }}
                >
                  ▲ Upvote ({activeThread.upvoters.length})
                </button>
                {isMod && onLockThread && (
                  <button
                    type="button"
                    onClick={() => onLockThread(activeThread.id, !activeThread.locked)}
                    style={{
                      backgroundColor: '#334155',
                      color: '#F8FAFC',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '4px 10px',
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                    }}
                  >
                    {activeThread.locked ? 'Unlock' : 'Lock'}
                  </button>
                )}
                {isMod && onHideThread && (
                  <button
                    type="button"
                    onClick={() => onHideThread(activeThread.id, !activeThread.hidden)}
                    style={{
                      backgroundColor: '#7F1D1D',
                      color: '#FCA5A5',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '4px 10px',
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                    }}
                  >
                    {activeThread.hidden ? 'Restore' : 'Hide'}
                  </button>
                )}
              </div>
            </div>

            <p style={{ margin: 0, color: '#CBD5E1', lineHeight: 1.5 }}>{activeThread.body}</p>

            {/* Flag control */}
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <input
                aria-label="Flag reason"
                placeholder="Report reason..."
                value={flagReason}
                onChange={(e) => setFlagReason(e.target.value)}
                style={{
                  flex: 1,
                  backgroundColor: '#0F172A',
                  color: '#F8FAFC',
                  border: '1px solid #334155',
                  borderRadius: '6px',
                  padding: '5px 8px',
                  fontSize: '0.8rem',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  if (flagReason.trim().length >= 3) {
                    onFlagThread(activeThread.id, flagReason.trim());
                    setFlagReason('');
                  }
                }}
                style={{
                  backgroundColor: '#0F172A',
                  color: '#F59E0B',
                  border: '1px solid #F59E0B',
                  borderRadius: '6px',
                  padding: '5px 10px',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                }}
              >
                Flag Thread
              </button>
            </div>

            {/* Replies */}
            <div style={{ borderTop: '1px solid #334155', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ color: '#94A3B8', fontSize: '0.8rem', fontWeight: 600 }}>
                Replies ({activeReplies.length})
              </div>
              {activeReplies.map((r) => (
                <div
                  key={r.id}
                  style={{
                    backgroundColor: '#0F172A',
                    padding: '10px',
                    borderRadius: '6px',
                    border: '1px solid #1E293B',
                  }}
                >
                  <div style={{ fontSize: '0.75rem', color: '#38BDF8', marginBottom: '4px' }}>
                    {r.authorId} · {formatRelativeTimestamp(r.createdAt)}
                  </div>
                  <div style={{ fontSize: '0.88rem', color: '#E2E8F0' }}>{r.body}</div>
                </div>
              ))}

              <form onSubmit={handleSubmitReply} style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                <input
                  aria-label="Reply text"
                  placeholder={activeThread.locked ? 'Thread is locked' : 'Write a reply...'}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  disabled={activeThread.locked || isMuted}
                  style={{
                    flex: 1,
                    backgroundColor: '#0F172A',
                    color: '#F8FAFC',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    padding: '8px 10px',
                  }}
                />
                <button
                  type="submit"
                  disabled={activeThread.locked || isMuted}
                  style={{
                    backgroundColor: '#38BDF8',
                    color: '#0F172A',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '8px 14px',
                    fontWeight: 700,
                    cursor: activeThread.locked || isMuted ? 'not-allowed' : 'pointer',
                  }}
                >
                  Reply
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
