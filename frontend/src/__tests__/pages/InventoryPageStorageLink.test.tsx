/**
 * The storage location of a spool links to its box on the storage page, in
 * the table column and in the cards view, and the link names the spool so the
 * storage page can highlight it.
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { render } from '../utils';
import { server } from '../mocks/server';
import InventoryPageRouter from '../../pages/InventoryPage';

const BASE = {
  subtype: null, brand: 'eSun', color_name: 'Blue', rgba: '0000FFFF',
  extra_colors: null, effect_type: null, label_weight: 1000, core_weight: 250, core_weight_catalog_id: null,
  weight_used: 400, slicer_filament: null, slicer_filament_name: null, nozzle_temp_min: null,
  nozzle_temp_max: null, note: null, added_full: null, last_used: null, encode_time: null, tag_uid: null,
  tray_uuid: null, data_origin: null, tag_type: null, archived_at: null, created_at: '2025-01-01T00:00:00Z',
  updated_at: '2025-01-01T00:00:00Z', k_profiles: [], cost_per_kg: null, last_scale_weight: null,
  last_weighed_at: null, category: null, low_stock_threshold_pct: null,
  spoolman_id: null, spoolman_filament_id: null,
};

const LINKED = { ...BASE, id: 5, material: 'PETG', location_id: 7, storage_location: 'Drybox 1' };
const LEGACY = { ...BASE, id: 6, material: 'ABS', location_id: null, storage_location: 'Old shelf' };

const COLUMNS = JSON.stringify([
  { id: 'material', label: 'Material', visible: true },
  { id: 'storage_location', label: 'Storage', visible: true },
]);

function mockStorage() {
  vi.mocked(localStorage.getItem).mockImplementation((key: string) =>
    key === 'bambuddy-inventory-columns' ? COLUMNS : null,
  );
  server.use(http.get('/api/v1/inventory/spools', () => HttpResponse.json([LINKED, LEGACY])));
}

afterEach(() => {
  vi.mocked(localStorage.getItem).mockReset();
});

describe('InventoryPage — storage location links', () => {
  it('links the table column to the box on the storage page', async () => {
    mockStorage();
    render(<InventoryPageRouter />);

    const link = await screen.findByRole('link', { name: 'Drybox 1' });
    expect(link).toHaveAttribute('href', '/storage#location-7-spool-5');
    // A spool that only has the legacy text has no box to open: plain text.
    expect(screen.getByText('Old shelf').closest('a')).toBeNull();
  });

  it('shows and links the location on the cards, without a sensor', async () => {
    mockStorage();
    const user = userEvent.setup();
    render(<InventoryPageRouter />);

    await screen.findByRole('link', { name: 'Drybox 1' });
    await user.click(screen.getByRole('button', { name: /cards/i }));

    // The table is gone, so the link found below belongs to a card.
    await waitFor(() => expect(screen.queryAllByRole('columnheader')).toHaveLength(0));
    await waitFor(() => {
      const links = screen.getAllByRole('link', { name: /Drybox 1/ });
      expect(links.some((a) => a.getAttribute('href') === '/storage#location-7-spool-5')).toBe(true);
    });
    expect(screen.getByText('Old shelf').closest('a')).toBeNull();
  });
});
