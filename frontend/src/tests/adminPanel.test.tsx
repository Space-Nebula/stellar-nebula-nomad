import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { AdminPanel } from '../views/AdminPanel';

describe('Comprehensive Admin Panel (#725)', () => {
  test('denies access to non-admin roles', () => {
    render(<AdminPanel userRole="player" />);
    expect(screen.getByRole('alert')).toBeDefined();
    expect(screen.getByText('Admin Access Denied')).toBeDefined();
  });

  test('restricts visible tabs based on RBAC role permissions', () => {
    render(<AdminPanel userRole="viewer" />);
    expect(screen.getByRole('tab', { name: 'Analytics Overview' })).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Configuration' })).toBeDefined();
    expect(screen.queryByRole('tab', { name: /Emergency/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /Users/i })).toBeNull();
  });

  test('supports user suspension and logs to immutable audit trail', () => {
    render(<AdminPanel userRole="admin" initialTab="users" />);

    const suspendButtons = screen.getAllByText('Suspend');
    fireEvent.click(suspendButtons[0]);

    fireEvent.click(screen.getByRole('tab', { name: /Audit Trail/i }));
    expect(screen.getByText(/user_status_suspended/i)).toBeDefined();
  });

  test('validates runtime configuration before saving', () => {
    render(<AdminPanel userRole="admin" initialTab="config" />);

    fireEvent.change(screen.getByLabelText('Max Batch Size'), {
      target: { value: '5000' },
    });
    fireEvent.click(screen.getByText('Save Configuration'));
    expect(screen.getByRole('alert').textContent).toContain('between 1 and 1000');

    fireEvent.change(screen.getByLabelText('Max Batch Size'), {
      target: { value: '250' },
    });
    fireEvent.click(screen.getByText('Save Configuration'));
    expect(screen.getByText(/Runtime Configuration \(Rev 2\)/)).toBeDefined();
  });

  test('requires two-step confirmation for emergency pause and trips circuit breakers', () => {
    render(<AdminPanel userRole="super_admin" initialTab="emergency" />);

    fireEvent.change(screen.getByLabelText('Emergency action reason'), {
      target: { value: 'Critical liquidity anomaly' },
    });

    // First click arms confirmation
    fireEvent.click(screen.getByText('Pause System'));
    expect(screen.getByText('Confirm Emergency Pause')).toBeDefined();

    // Second click pauses system
    fireEvent.click(screen.getByText('Confirm Emergency Pause'));
    expect(screen.getByText(/Global Emergency Pause: PAUSED/)).toBeDefined();

    // Trip trading circuit breaker
    fireEvent.click(screen.getByText('Trip trading'));
    expect(screen.getByText('Reset trading')).toBeDefined();

    // Audit trail records both emergency events
    fireEvent.click(screen.getByRole('tab', { name: /Audit Trail/i }));
    expect(screen.getByText(/emergency_pause/i)).toBeDefined();
    expect(screen.getByText(/circuit_breaker_open/i)).toBeDefined();
  });
});
