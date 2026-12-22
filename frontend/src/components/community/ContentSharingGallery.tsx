import React, { useMemo, useState } from 'react';
import { SharedContentType, SharedContentView } from '../../utils/community';

export interface ContentSharingGalleryProps {
  items: SharedContentView[];
  currentUserId: string;
  isMuted?: boolean;
  onShareContent: (input: {
    type: SharedContentType;
    title: string;
    summary: string;
    body: string;
    tags: string[];
  }) => void;
  onUpvoteContent: (contentId: string) => void;
  onFlagContent: (contentId: string, reason: string) => void;
}

export const ContentSharingGallery: React.FC<ContentSharingGalleryProps> = ({
  items,
  currentUserId,
  isMuted = false,
  onShareContent,
  onUpvoteContent,
  onFlagContent,
}) => {
  const [filterType, setFilterType] = useState<SharedContentType | 'all'>('all');
  const [type, setType] = useState<SharedContentType>('guide');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState('');

  const visible = useMemo(
    () =>
      items
        .filter((i) => !i.hidden)
        .filter((i) => (filterType === 'all' ? true : i.type === filterType)),
    [items, filterType],
  );

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (isMuted || title.trim().length < 3 || body.trim().length < 5) return;
    onShareContent({
      type,
      title: title.trim(),
      summary: body.trim().slice(0, 110),
      body: body.trim(),
      tags: tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    });
    setTitle('');
    setBody('');
    setTags('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <form
        onSubmit={handlePublish}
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
        <div style={{ fontWeight: 700, color: '#F8FAFC' }}>Share Community Content</div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <select
            aria-label="Content type"
            value={type}
            onChange={(e) => setType(e.target.value as SharedContentType)}
            style={{
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px',
            }}
          >
            <option value="guide">Strategy Guide</option>
            <option value="ship_build">Ship Build</option>
            <option value="nebula_map">Nebula Map</option>
            <option value="fan_art">Fan Art</option>
          </select>
          <input
            aria-label="Content title"
            placeholder="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={isMuted}
            style={{
              flex: 1,
              minWidth: '180px',
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px',
            }}
          />
          <input
            aria-label="Content tags"
            placeholder="Tags (comma separated)"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            disabled={isMuted}
            style={{
              width: '180px',
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px',
            }}
          />
        </div>
        <textarea
          aria-label="Content body"
          placeholder="Write your guide, ship spec, or sector coordinates..."
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={isMuted}
          rows={2}
          style={{
            backgroundColor: '#0F172A',
            color: '#F8FAFC',
            border: '1px solid #334155',
            borderRadius: '6px',
            padding: '8px',
          }}
        />
        <div>
          <button
            type="submit"
            disabled={isMuted}
            style={{
              backgroundColor: '#A855F7',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              padding: '8px 14px',
              fontWeight: 600,
              cursor: isMuted ? 'not-allowed' : 'pointer',
            }}
          >
            Publish Content
          </button>
        </div>
      </form>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {(['all', 'guide', 'ship_build', 'nebula_map', 'fan_art'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setFilterType(t)}
            style={{
              backgroundColor: filterType === t ? '#A855F7' : '#1E293B',
              color: '#FFFFFF',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '5px 12px',
              fontSize: '0.8rem',
              cursor: 'pointer',
            }}
          >
            {t === 'all' ? 'All' : t.replace('_', ' ')}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px' }}>
        {visible.map((item) => (
          <div
            key={item.id}
            style={{
              backgroundColor: '#1E293B',
              border: '1px solid #334155',
              borderRadius: '10px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ color: '#F8FAFC' }}>{item.title}</strong>
              <span style={{ fontSize: '0.72rem', color: '#A855F7', textTransform: 'uppercase' }}>
                {item.type.replace('_', ' ')}
              </span>
            </div>
            <p style={{ margin: 0, color: '#CBD5E1', fontSize: '0.85rem' }}>{item.body}</p>
            <div style={{ fontSize: '0.75rem', color: '#94A3B8' }}>
              by {item.authorId} {item.tags.length > 0 ? `· #${item.tags.join(' #')}` : ''}
            </div>
            <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => onUpvoteContent(item.id)}
                style={{
                  backgroundColor: item.upvoters.includes(currentUserId) ? '#10B981' : '#0F172A',
                  color: '#FFFFFF',
                  border: '1px solid #334155',
                  borderRadius: '6px',
                  padding: '5px 10px',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                }}
              >
                ▲ {item.upvoters.length}
              </button>
              <button
                type="button"
                onClick={() => onFlagContent(item.id, 'Reported by community member')}
                style={{
                  backgroundColor: '#0F172A',
                  color: '#F59E0B',
                  border: '1px solid #334155',
                  borderRadius: '6px',
                  padding: '5px 10px',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                }}
              >
                Report
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
