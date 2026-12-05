/**
 * Tests for the StoragePage overview: boxes, free slots, sensors, drag-and-drop.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { render } from '../utils';
import { server } from '../mocks/server';
import StoragePage from '../../pages/StoragePage';

const baseSpool = {
  subtype: null,
  color_name: 'Black',
  rgba: '000000FF',
  extra_colors: null,
  effect_type: null,
  brand: 'Bambu Lab',
  label_weight: 1000,
  weight_used: 250,
  archived_at: null,
};

const spools = [
  { ...baseSpool, id: 1, material: 'PLA', location_id: 10 },
  { ...baseSpool, id: 2, material: 'PETG', location_id: 10 },
  { ...baseSpool, id: 3, material: 'ABS', location_id: null },
];

const locations = [
  { id: 10, name: 'Drybox 1', identifier: null, max_spools: 4, spool_count: 2, created_at: '', updated_at: '' },
  { id: 11, name: 'Shelf A', identifier: null, max_spools: null, spool_count: 0, created_at: '', updated_at: '' },
];

describe('StoragePage', () => {
  let patched: { id: string; body: unknown } | null;

  beforeEach(() => {
    patched = null;
    server.use(
      http.get('/api/v1/settings/spoolman', () => HttpResponse.json({ spoolman_enabled: 'false' })),
      http.get('/api/v1/inventory/spools', () => HttpResponse.json(spools)),
      http.get('/api/v1/inventory/locations', () => HttpResponse.json(locations)),
      http.get('/api/v1/location-ha-sensors/', () =>
        HttpResponse.json([{ id: 1, location_id: 10, name: 'Temp', entity_id: 'sensor.t' }]),
      ),
      http.get('/api/v1/location-ha-sensors/by-location/10/readings', () =>
        HttpResponse.json([
          {
            id: 1,
            name: 'Temp',
            entity_id: 'sensor.t',
            kind: 'numeric',
            device_class: 'temperature',
            unit: '°C',
            state: '23.5',
            value: 23.5,
            alerting: false,
            reachable: true,
            alert_state: null,
            alert_above: null,
            alert_below: null,
            last_changed: null,
            show_on_card: true,
          },
        ]),
      ),
      http.patch('/api/v1/inventory/spools/:id', async ({ params, request }) => {
        patched = { id: String(params.id), body: await request.json() };
        return HttpResponse.json({ ...spools[2], location_id: 11 });
      }),
    );
  });

  it('shows every location with its fill level and free slots', async () => {
    render(<StoragePage />);
    expect(await screen.findByText('Drybox 1')).toBeInTheDocument();
    expect(screen.getByText('Shelf A')).toBeInTheDocument();
    expect(screen.getByText('2 / 4')).toBeInTheDocument();
    // 4 slots, 2 filled: two dashed free slots.
    expect(screen.getAllByText('Free')).toHaveLength(2);
  });

  it('shows the sensor reading of a location', async () => {
    render(<StoragePage />);
    expect(await screen.findByText(/23\.5/)).toBeInTheDocument();
  });

  it('lists spools without a location in their own box', async () => {
    render(<StoragePage />);
    await screen.findByText('Drybox 1');
    const unassigned = await screen.findByTestId('storage-box-0');
    expect(unassigned).toHaveTextContent('ABS');
  });

  it('moves a spool to another box by drag and drop', async () => {
    render(<StoragePage />);
    await screen.findByText('Drybox 1');
    const unassigned = await screen.findByTestId('storage-box-0');
    const spoolLink = unassigned.querySelector('a[draggable="true"]') as HTMLElement;
    const target = screen.getByTestId('storage-box-11');

    const dataTransfer = {
      data: {} as Record<string, string>,
      setData(type: string, value: string) {
        this.data[type] = value;
      },
      getData(type: string) {
        return this.data[type] ?? '';
      },
      effectAllowed: '',
      dropEffect: '',
    };
    fireEvent.dragStart(spoolLink, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() => expect(patched).not.toBeNull());
    expect(patched).toEqual({ id: '3', body: { location_id: 11 } });
  });

  describe('deep link from the inventory (#location-<id>)', () => {
    afterEach(() => {
      window.history.pushState({}, '', '/');
      vi.restoreAllMocks();
    });

    it('scrolls to the linked box and rings it', async () => {
      const scrollSpy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
      window.history.pushState({}, '', '/storage#location-11');
      render(<StoragePage />);
      const box = await screen.findByTestId('storage-box-11');
      expect(box).toHaveAttribute('id', 'location-11');
      await waitFor(() => expect(box).toHaveAttribute('data-highlighted', 'true'));
      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy.mock.instances[0]).toBe(box);
      expect(screen.getByTestId('storage-box-10')).not.toHaveAttribute('data-highlighted');
    });

    it('rings the linked spool, not the others, and scrolls to it', async () => {
      const scrollSpy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
      window.history.pushState({}, '', '/storage#location-10-spool-2');
      render(<StoragePage />);
      const box = await screen.findByTestId('storage-box-10');
      await waitFor(() => expect(document.getElementById('storage-spool-2')).toHaveAttribute('data-highlighted', 'true'));
      expect(document.getElementById('storage-spool-1')).not.toHaveAttribute('data-highlighted');
      expect(box).toHaveAttribute('data-highlighted', 'true');
      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy.mock.instances[0]).toBe(document.getElementById('storage-spool-2'));
    });

    it('falls back to the box when the spool no longer sits in it', async () => {
      const scrollSpy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
      // Spool 2 is in box 10, the link says box 11.
      window.history.pushState({}, '', '/storage#location-11-spool-2');
      render(<StoragePage />);
      const box = await screen.findByTestId('storage-box-11');
      await waitFor(() => expect(box).toHaveAttribute('data-highlighted', 'true'));
      expect(document.getElementById('storage-spool-2')).not.toHaveAttribute('data-highlighted');
      expect(scrollSpy.mock.instances[0]).toBe(box);
    });

    it('does not scroll without a hash', async () => {
      const scrollSpy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
      render(<StoragePage />);
      await screen.findByTestId('storage-box-11');
      expect(scrollSpy).not.toHaveBeenCalled();
    });
  });

  describe('editing a location from its box', () => {
    let locationPatch: { id: string; body: unknown } | null;
    let deletedId: string | null;

    beforeEach(() => {
      locationPatch = null;
      deletedId = null;
      server.use(
        http.patch('/api/v1/inventory/locations/:id', async ({ params, request }) => {
          locationPatch = { id: String(params.id), body: await request.json() };
          return HttpResponse.json({ ...locations[0], name: 'Drybox 1b', max_spools: 6 });
        }),
        http.delete('/api/v1/inventory/locations/:id', ({ params }) => {
          deletedId = String(params.id);
          return HttpResponse.json({ status: 'deleted' });
        }),
      );
    });

    it('shows an edit button on every location box but not on the box without a location', async () => {
      render(<StoragePage />);
      const drybox = await screen.findByTestId('storage-box-10');
      expect(within(drybox).getByRole('button', { name: 'Edit Drybox 1' })).toBeInTheDocument();
      expect(within(screen.getByTestId('storage-box-11')).getByRole('button', { name: 'Edit Shelf A' })).toBeInTheDocument();
      expect(within(screen.getByTestId('storage-box-0')).queryByRole('button', { name: /^Edit/ })).toBeNull();
    });

    it('opens the editor with the values of that location and saves name and max spools', async () => {
      const user = userEvent.setup();
      render(<StoragePage />);
      await user.click(await screen.findByRole('button', { name: 'Edit Drybox 1' }));

      const dialog = await screen.findByRole('dialog');
      const name = within(dialog).getByLabelText('Name');
      const max = within(dialog).getByLabelText('Max. spools');
      expect(name).toHaveValue('Drybox 1');
      expect(max).toHaveValue(4);

      await user.clear(name);
      await user.type(name, 'Drybox 1b');
      await user.clear(max);
      await user.type(max, '6');
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(locationPatch).not.toBeNull());
      expect(locationPatch).toEqual({ id: '10', body: { name: 'Drybox 1b', max_spools: 6 } });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('clears the limit with an explicit null when the field is emptied', async () => {
      const user = userEvent.setup();
      render(<StoragePage />);
      await user.click(await screen.findByRole('button', { name: 'Edit Drybox 1' }));
      const dialog = await screen.findByRole('dialog');
      await user.clear(within(dialog).getByLabelText('Max. spools'));
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(locationPatch).not.toBeNull());
      expect(locationPatch).toEqual({ id: '10', body: { name: 'Drybox 1', max_spools: null } });
    });

    it('does not offer to delete a location that still holds spools', async () => {
      const user = userEvent.setup();
      render(<StoragePage />);
      await user.click(await screen.findByRole('button', { name: 'Edit Drybox 1' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('button', { name: 'Delete Drybox 1' })).toBeDisabled();
    });

    it('deletes an empty location after confirmation', async () => {
      const user = userEvent.setup();
      render(<StoragePage />);
      await user.click(await screen.findByRole('button', { name: 'Edit Shelf A' }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Delete Shelf A' }));
      await user.click(await screen.findByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(deletedId).toBe('11'));
    });
  });
});
