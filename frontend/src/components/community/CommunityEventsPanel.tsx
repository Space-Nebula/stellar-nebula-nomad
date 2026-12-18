import React, { useState } from 'react';
import { CommunityEventView, getEventStatus } from '../../utils/community';

export interface CommunityEventsPanelProps {
  events: CommunityEventView[];
  currentUserId: string;
  isMuted?: boolean;
  onCreateEvent: (input: {
    title: string;
    description: string;
    category: CommunityEventView['category'];
    sector: string;
    startsAt: number;
    endsAt: number;
    maxParticipants: number;
  }) => void;
  onToggleRsvp: (eventId: string, attending: boolean) => void;
}

export const CommunityEventsPanel: React.FC<CommunityEventsPanelProps> = ({
  events,
  currentUserId,
  isMuted = false,
  onCreateEvent,
  onToggleRsvp,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [sector, setSector] = useState('Sector 4-B');
  const [category, setCategory] = useState<CommunityEventView['category']>('expedition');
  const [maxParticipants, setMaxParticipants] = useState(25);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isMuted || title.trim().length < 3) return;
    const start = Date.now() + 3_600_000 * 6;
    onCreateEvent({
      title: title.trim(),
      description: description.trim() || 'Community-organized Stellar Nebula Nomad event.',
      category,
      sector: sector.trim() || 'Central Hub',
      startsAt: start,
      endsAt: start + 7_200_000,
      maxParticipants: Math.max(2, maxParticipants),
    });
    setTitle('');
    setDescription('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <form
        onSubmit={handleSubmit}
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
        <div style={{ fontWeight: 700, color: '#F8FAFC' }}>Schedule a Community Event</div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            aria-label="Event title"
            placeholder="Event name"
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
          <select
            aria-label="Event category"
            value={category}
            onChange={(e) => setCategory(e.target.value as CommunityEventView['category'])}
            style={{
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px',
            }}
          >
            <option value="expedition">Expedition</option>
            <option value="tournament">Tournament</option>
            <option value="trading_fair">Trading Fair</option>
            <option value="guild_meetup">Guild Meetup</option>
            <option value="ama">AMA</option>
          </select>
          <input
            aria-label="Event sector"
            placeholder="Sector / Location"
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            disabled={isMuted}
            style={{
              width: '150px',
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px',
            }}
          />
          <input
            aria-label="Max participants"
            type="number"
            min={2}
            max={500}
            value={maxParticipants}
            onChange={(e) => setMaxParticipants(Number(e.target.value) || 25)}
            disabled={isMuted}
            style={{
              width: '90px',
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px',
            }}
          />
        </div>
        <input
          aria-label="Event description"
          placeholder="Brief event agenda & rewards..."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={isMuted}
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
              backgroundColor: '#2563EB',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              padding: '8px 14px',
              fontWeight: 600,
              cursor: isMuted ? 'not-allowed' : 'pointer',
            }}
          >
            Schedule Event
          </button>
        </div>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '14px' }}>
        {events.map((ev) => {
          const status = getEventStatus(ev);
          const attending = ev.participants.includes(currentUserId);
          const full = ev.participants.length >= ev.maxParticipants && !attending;
          const pct = Math.min(100, Math.round((ev.participants.length / ev.maxParticipants) * 100));

          return (
            <div
              key={ev.id}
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
                <strong style={{ color: '#F8FAFC' }}>{ev.title}</strong>
                <span
                  style={{
                    fontSize: '0.72rem',
                    textTransform: 'uppercase',
                    fontWeight: 700,
                    color: status === 'live' ? '#10B981' : status === 'cancelled' ? '#EF4444' : '#38BDF8',
                  }}
                >
                  {status}
                </span>
              </div>
              <p style={{ margin: 0, color: '#CBD5E1', fontSize: '0.85rem' }}>{ev.description}</p>
              <div style={{ color: '#94A3B8', fontSize: '0.78rem' }}>
                Host: {ev.hostId} · Sector: {ev.sector}
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#94A3B8' }}>
                  <span>Capacity</span>
                  <span>
                    {ev.participants.length} / {ev.maxParticipants}
                  </span>
                </div>
                <div style={{ height: '6px', backgroundColor: '#0F172A', borderRadius: '4px', overflow: 'hidden', marginTop: '4px' }}>
                  <div style={{ width: `${pct}%`, height: '100%', backgroundColor: '#38BDF8' }} />
                </div>
              </div>
              <button
                type="button"
                disabled={ev.cancelled || full}
                onClick={() => onToggleRsvp(ev.id, !attending)}
                style={{
                  marginTop: '6px',
                  backgroundColor: attending ? '#334155' : '#10B981',
                  color: attending ? '#F8FAFC' : '#0F172A',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '7px 12px',
                  fontWeight: 700,
                  cursor: ev.cancelled || full ? 'not-allowed' : 'pointer',
                  opacity: ev.cancelled || full ? 0.6 : 1,
                }}
              >
                {ev.cancelled ? 'Cancelled' : attending ? 'Cancel RSVP' : full ? 'Event Full' : 'RSVP Now'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
