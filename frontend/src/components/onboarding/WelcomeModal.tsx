import React, { useState } from 'react';
import { PLAYSTYLE_OPTIONS, PlaystyleFocus } from '../../utils/onboarding';

export interface WelcomeModalProps {
  onComplete: (focus: PlaystyleFocus) => void;
  onSkip: () => void;
}

export const WelcomeModal: React.FC<WelcomeModalProps> = ({ onComplete, onSkip }) => {
  const [selectedFocus, setSelectedFocus] = useState<PlaystyleFocus>(0);

  return (
    <section
      aria-label="Welcome to Stellar Nebula Nomad"
      style={{
        backgroundColor: '#1E293B',
        border: '1px solid #334155',
        borderRadius: '12px',
        padding: '24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      <div>
        <h2 style={{ margin: 0, fontSize: '1.4rem', color: '#F8FAFC' }}>
          Welcome Aboard, Nomad
        </h2>
        <p style={{ margin: '6px 0 0 0', color: '#94A3B8', fontSize: '0.9rem' }}>
          Choose your starting focus to tailor your guided mission briefing and starter rewards.
        </p>
      </div>

      <div
        role="radiogroup"
        aria-label="Playstyle focus"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '10px',
        }}
      >
        {PLAYSTYLE_OPTIONS.map((opt) => {
          const active = selectedFocus === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setSelectedFocus(opt.id)}
              style={{
                textAlign: 'left',
                backgroundColor: active ? '#0F172A' : '#1E293B',
                border: `2px solid ${active ? '#38BDF8' : '#334155'}`,
                borderRadius: '8px',
                padding: '12px',
                cursor: 'pointer',
              }}
            >
              <div style={{ color: '#F8FAFC', fontWeight: 700, fontSize: '0.95rem' }}>
                {opt.label}
              </div>
              <div style={{ color: '#94A3B8', fontSize: '0.8rem', marginTop: '4px' }}>
                {opt.description}
              </div>
            </button>
          );
        })}
      </div>

      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
        <button
          type="button"
          onClick={onSkip}
          style={{
            backgroundColor: 'transparent',
            color: '#94A3B8',
            border: '1px solid #334155',
            borderRadius: '6px',
            padding: '8px 14px',
            cursor: 'pointer',
          }}
        >
          Skip Welcome
        </button>
        <button
          type="button"
          onClick={() => onComplete(selectedFocus)}
          style={{
            backgroundColor: '#2563EB',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: '6px',
            padding: '8px 16px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Begin Onboarding
        </button>
      </div>
    </section>
  );
};
