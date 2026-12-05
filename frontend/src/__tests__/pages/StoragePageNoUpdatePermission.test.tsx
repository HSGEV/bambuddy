/**
 * Without inventory:update the storage page is read-only: no edit button on
 * the boxes (and no dragging, which the page decides by the same permission).
 */

import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { render } from '../utils';
import { server } from '../mocks/server';
import StoragePage from '../../pages/StoragePage';

vi.mock('../../contexts/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../contexts/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({ ...actual.useAuth(), hasPermission: (permission: string) => permission !== 'inventory:update' }),
  };
});

describe('StoragePage without inventory:update', () => {
  it('hides the edit button of the boxes', async () => {
    server.use(
      http.get('/api/v1/settings/spoolman', () => HttpResponse.json({ spoolman_enabled: 'false' })),
      http.get('/api/v1/inventory/spools', () => HttpResponse.json([])),
      http.get('/api/v1/inventory/locations', () =>
        HttpResponse.json([
          { id: 10, name: 'Drybox 1', identifier: null, max_spools: 4, spool_count: 0, created_at: '', updated_at: '' },
        ]),
      ),
      http.get('/api/v1/location-ha-sensors/', () => HttpResponse.json([])),
    );
    render(<StoragePage />);
    await screen.findByText('Drybox 1');
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  });
});
