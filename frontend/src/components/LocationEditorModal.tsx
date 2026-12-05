import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Loader2, Trash2 } from 'lucide-react';
import { api, type StorageLocation } from '../api/client';
import { Button } from './Button';
import { ConfirmModal } from './ConfirmModal';
import { useToast } from '../contexts/ToastContext';
import { invalidateInventoryLocations } from '../utils/inventoryQueries';

interface LocationEditorModalProps {
  /** The location to edit. */
  location: StorageLocation;
  /** Number of Home Assistant sensors bound to it; they go with the location when it is deleted. */
  sensorCount?: number;
  onClose: () => void;
}

/**
 * Edit one storage location (name, max. spools) and delete it while it holds no
 * spools. Same fields, texts and rules as the editor in LocationsModal, opened
 * straight from a box on the storage page.
 */
export function LocationEditorModal({ location, sensorCount = 0, onClose }: LocationEditorModalProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [name, setName] = useState(location.name);
  const [maxSpools, setMaxSpools] = useState(location.max_spools === null ? '' : String(location.max_spools));
  const [confirmDelete, setConfirmDelete] = useState(false);

  const invalidate = () => {
    invalidateInventoryLocations(queryClient);
    queryClient.invalidateQueries({ queryKey: ['inventory-spools'] });
    queryClient.invalidateQueries({ queryKey: ['spoolman-inventory-spools'] });
    queryClient.invalidateQueries({ queryKey: ['locationHaSensors'] });
    queryClient.invalidateQueries({ queryKey: ['locationHaSensorReadings'] });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const trimmed = name.trim();
      if (!trimmed) throw new Error(t('locations.nameRequired'));
      const parsedMax = maxSpools.trim() === '' ? null : Number.parseInt(maxSpools, 10);
      if (parsedMax !== null && (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 1000)) {
        throw new Error(t('locations.maxSpoolsInvalid'));
      }
      return api.updateLocation(location.id, { name: trimmed, max_spools: parsedMax });
    },
    onSuccess: () => {
      showToast(t('locations.updated'), 'success');
      invalidate();
      onClose();
    },
    onError: (err: Error) => {
      showToast(err.message || t('locations.saveFailed'), 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.deleteLocation(location.id),
    onSuccess: () => {
      showToast(t('locations.deleted'), 'success');
      invalidate();
      onClose();
    },
    onError: (err: Error) => {
      setConfirmDelete(false);
      showToast(err.message || t('locations.deleteFailed'), 'error');
    },
  });

  const busy = saveMutation.isPending || deleteMutation.isPending;
  const hasSpools = location.spool_count > 0;

  // Esc closes the editor, but not while a request is in flight and not
  // underneath the delete confirmation (which handles its own Esc).
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy || confirmDelete) return;
      onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [busy, confirmDelete, onClose]);

  const titleId = 'location-editor-title';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div
        className="absolute inset-0 bg-black/60"
        onClick={() => {
          if (!busy) onClose();
        }}
      />
      <div
        className="relative w-full max-w-md mx-4 bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-xl p-6 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h3 id={titleId} className="text-lg font-semibold text-white mb-4">
          {t('locations.edit')}
        </h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
        >
          <label className="block text-sm font-medium text-bambu-gray mb-1" htmlFor="location-editor-name">
            {t('locations.name')}
          </label>
          <input
            id="location-editor-name"
            type="text"
            maxLength={255}
            className="w-full px-3 py-2 bg-bambu-dark border border-bambu-dark-tertiary rounded-lg text-white text-sm focus:outline-none focus:border-bambu-green mb-4"
            placeholder={t('locations.createPlaceholder')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <label className="block text-sm font-medium text-bambu-gray mb-1" htmlFor="location-editor-max-spools">
            {t('locations.maxSpools')}
          </label>
          <input
            id="location-editor-max-spools"
            type="number"
            min={1}
            max={1000}
            step={1}
            className="w-full px-3 py-2 bg-bambu-dark border border-bambu-dark-tertiary rounded-lg text-white text-sm focus:outline-none focus:border-bambu-green mb-1"
            placeholder={t('locations.maxSpoolsPlaceholder')}
            value={maxSpools}
            onChange={(e) => setMaxSpools(e.target.value)}
          />
          <p className="text-xs text-bambu-gray mb-4">{t('locations.maxSpoolsHint')}</p>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              className="p-1.5 text-bambu-gray hover:text-red-600 dark:hover:text-red-400 rounded disabled:opacity-40 disabled:hover:text-bambu-gray"
              disabled={hasSpools || busy}
              onClick={() => setConfirmDelete(true)}
              title={hasSpools ? t('locations.deleteBlocked') : t('common.delete')}
              aria-label={t('locations.deleteAria', { name: location.name })}
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={busy || !name.trim()}>
                {saveMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                {t('common.save')}
              </Button>
            </div>
          </div>
        </form>
      </div>

      {confirmDelete && (
        <ConfirmModal
          title={t('locations.confirmDelete', { name: location.name })}
          message={
            sensorCount > 0 ? t('locations.confirmDeleteMessageWithSensors') : t('locations.confirmDeleteMessage')
          }
          confirmText={t('common.delete')}
          variant="danger"
          isLoading={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  );
}
