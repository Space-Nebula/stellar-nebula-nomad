import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { CommunityHub } from '../views/CommunityHub';
import { ModerationPanel } from '../components/community/ModerationPanel';

describe('CommunityHub & Social Features (#728)', () => {
  test('creates a new discussion thread and posts a reply', () => {
    render(<CommunityHub currentUserId="pilot-vega" userRole="player" />);

    fireEvent.change(screen.getByLabelText('Thread title'), {
      target: { value: 'Nebula mining tips' },
    });
    fireEvent.change(screen.getByLabelText('Thread body'), {
      target: { value: 'Always bring spare fuel cells to outer sectors.' },
    });
    fireEvent.click(screen.getByText('Post Thread'));

    expect(screen.getByText('Nebula mining tips')).toBeDefined();

    fireEvent.change(screen.getByLabelText('Reply text'), {
      target: { value: 'Great tip for new pilots!' },
    });
    fireEvent.click(screen.getByText('Reply'));
    expect(screen.getByText('Great tip for new pilots!')).toBeDefined();
  });

  test('schedules an event and toggles RSVP', () => {
    render(<CommunityHub currentUserId="pilot-test" userRole="player" initialTab="events" />);

    fireEvent.change(screen.getByLabelText('Event title'), {
      target: { value: 'Deep Space Convoy' },
    });
    fireEvent.click(screen.getByText('Schedule Event'));
    expect(screen.getByText('Deep Space Convoy')).toBeDefined();

    const rsvpBtn = screen.getAllByText('RSVP Now')[0];
    fireEvent.click(rsvpBtn);
    expect(screen.getAllByText('Cancel RSVP').length).toBeGreaterThanOrEqual(2);
  });

  test('publishes shared content and switches to profiles tab', () => {
    render(<CommunityHub currentUserId="pilot-vega" userRole="player" initialTab="content" />);

    fireEvent.change(screen.getByLabelText('Content title'), {
      target: { value: 'Ion Cruiser Build' },
    });
    fireEvent.change(screen.getByLabelText('Content body'), {
      target: { value: 'Max shield capacitor with twin plasma thrusters.' },
    });
    fireEvent.click(screen.getByText('Publish Content'));
    expect(screen.getByText('Ion Cruiser Build')).toBeDefined();

    fireEvent.click(screen.getByRole('tab', { name: 'Profiles' }));
    expect(screen.getByText('Commander Nova')).toBeDefined();
  });

  test('hides moderation tab for regular players and enforces role check in ModerationPanel', () => {
    render(<CommunityHub currentUserId="pilot-vega" userRole="player" />);
    expect(screen.queryByRole('tab', { name: /Moderation/i })).toBeNull();

    render(
      <ModerationPanel
        userRole="player"
        flags={[]}
        mutes={[]}
        onResolveFlag={jest.fn()}
        onMuteUser={jest.fn()}
        onUnmuteUser={jest.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toBeDefined();
  });

  test('allows moderators to resolve flags and mute users', () => {
    render(
      <CommunityHub
        currentUserId="mod-alpha"
        userRole="moderator"
        initialTab="moderation"
        initialFlags={[
          {
            id: 'flg-1',
            targetType: 'thread',
            targetId: 'thr-1',
            reporterId: 'pilot-vega',
            reason: 'Off-topic spam',
            status: 'open',
            createdAt: Date.now(),
          },
        ]}
      />,
    );

    expect(screen.getByText(/Flagged Content Queue \(1 open\)/)).toBeDefined();
    fireEvent.click(screen.getByText('Hide & Resolve'));
    expect(screen.getByText(/Flagged Content Queue \(0 open\)/)).toBeDefined();

    fireEvent.change(screen.getByLabelText('User ID to mute'), {
      target: { value: 'spam-bot' },
    });
    fireEvent.change(screen.getByLabelText('Mute reason'), {
      target: { value: 'Flooding threads' },
    });
    fireEvent.click(screen.getByText('Apply Mute'));
    expect(screen.getByText('spam-bot')).toBeDefined();
  });
});
