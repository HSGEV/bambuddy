import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Boxes, Loader2, MapPin, Pencil, Search, Warehouse } from 'lucide-react';
import { api, type InventorySpool, type LocationHASensorReading, type StorageLocation } from '../api/client';
import { Button } from '../components/Button';
import { FilamentSwatch } from '../components/FilamentSwatch';
import { LocationEditorModal } from '../components/LocationEditorModal';
import { LocationsModal } from '../components/LocationsModal';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useUiSettings } from '../hooks/useUiSettings';
import { describeHASensorReading, iconForHASensor } from '../utils/haSensorDisplay';
import { inventoryLocationsQueryKey } from '../utils/inventoryQueries';
import {
  locationSensorReadingAlertStatus,
  locationSensorValueColorClass,
  useLocationSensorColorPrefs,
} from '../utils/locationSensorDefaults';
import { spoolMatchesQuery } from '../utils/inventorySearch';

/** Drop-target id for spools that have no storage location. */
const UNASSIGNED = 0;
const DRAG_MIME = 'application/x-bambuddy-spool';

interface StorageBox {
  /** Location id, or UNASSIGNED for the "no location" box. */
  id: number;
  name: string;
  maxSpools: number | null;
  spools: InventorySpool[];
}

function remainingPercent(spool: InventorySpool): number {
  if (!spool.label_weight) return 0;
  return Math.max(0, Math.min(100, ((spool.label_weight - spool.weight_used) / spool.label_weight) * 100));
}

function spoolTitle(spool: InventorySpool): string {
  return [spool.brand, spool.material, spool.subtype].filter(Boolean).join(' ');
}

interface SpoolSlotProps {
  spool: InventorySpool;
  draggable: boolean;
  dimmed: boolean;
  /** True for a moment after a deep link (#location-<id>-spool-<id>) jumped to this spool. */
  highlighted: boolean;
  onDragStart: (spoolId: number) => void;
  onDragEnd: () => void;
}

function SpoolSlot({ spool, draggable, dimmed, highlighted, onDragStart, onDragEnd }: SpoolSlotProps) {
  const { t } = useTranslation();
  const percent = remainingPercent(spool);
  const label = `${spoolTitle(spool)}${spool.color_name ? ` · ${spool.color_name}` : ''}`;

  return (
    <Link
      id={`storage-spool-${spool.id}`}
      data-highlighted={highlighted ? 'true' : undefined}
      to={`/inventory?spool=${spool.id}`}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_MIME, String(spool.id));
        e.dataTransfer.effectAllowed = 'move';
        onDragStart(spool.id);
      }}
      onDragEnd={onDragEnd}
      title={`#${spool.id} ${label} — ${t('storage.remaining', { percent: Math.round(percent) })}`}
      className={`flex items-center gap-2 rounded-lg border bg-bambu-dark px-2 py-2 min-w-0 hover:border-bambu-green transition-shadow ${
        highlighted ? 'border-bambu-green ring-2 ring-bambu-green' : 'border-bambu-dark-tertiary'
      } ${draggable ? 'cursor-grab active:cursor-grabbing' : ''} ${dimmed ? 'opacity-30' : ''}`}
    >
      <FilamentSwatch
        rgba={spool.rgba}
        extraColors={spool.extra_colors}
        effectType={spool.effect_type}
        subtype={spool.subtype}
        className="w-7 h-7"
        effectSize="table"
      />
      <div className="min-w-0 flex-1">
        <div className="text-xs text-white truncate">{spoolTitle(spool) || `#${spool.id}`}</div>
        <div className="text-[11px] text-bambu-gray truncate">{spool.color_name ?? '—'}</div>
        <div className="mt-1 h-1 rounded bg-bambu-dark-tertiary overflow-hidden">
          <div
            className={`h-full ${percent < 15 ? 'bg-red-500' : percent < 40 ? 'bg-yellow-500' : 'bg-bambu-green'}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    </Link>
  );
}

function EmptySlot({ highlight }: { highlight: boolean }) {
  const { t } = useTranslation();
  return (
    <div
      className={`flex items-center justify-center rounded-lg border border-dashed px-2 py-2 min-h-[56px] text-[11px] ${
        highlight
          ? 'border-bambu-green text-bambu-green bg-bambu-green/5'
          : 'border-bambu-dark-tertiary text-bambu-gray/60'
      }`}
    >
      {t('storage.freeSlot')}
    </div>
  );
}

interface SensorRowProps {
  readings: LocationHASensorReading[];
}

function SensorRow({ readings }: SensorRowProps) {
  const { t } = useTranslation();
  const prefs = useLocationSensorColorPrefs();
  if (readings.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-2 border-b border-bambu-dark-tertiary/60">
      {readings.map((reading) => {
        const Icon = iconForHASensor(reading);
        const status = locationSensorReadingAlertStatus(reading);
        const color = prefs.colorize
          ? locationSensorValueColorClass(status, prefs.aboveColor, prefs.belowColor, prefs.optimalColor) ||
            'text-bambu-gray'
          : 'text-bambu-gray';
        return (
          <span key={reading.id} className={`inline-flex items-center gap-1.5 text-sm ${color}`} title={reading.name}>
            <Icon className="w-4 h-4" />
            {describeHASensorReading(reading, t, { decimals: 1 })}
          </span>
        );
      })}
    </div>
  );
}

interface StorageBoxCardProps {
  box: StorageBox;
  readings: LocationHASensorReading[];
  canMove: boolean;
  draggingSpoolId: number | null;
  dimmedSpoolIds: Set<number> | null;
  /** True for a moment after a deep link (#location-<id>) jumped here. */
  highlighted: boolean;
  highlightedSpoolId: number | null;
  /** Set when the user may edit locations; the box then shows its edit button. */
  onEdit: (() => void) | null;
  onDragStart: (spoolId: number) => void;
  onDragEnd: () => void;
  onDropSpool: (spoolId: number, targetLocationId: number) => void;
}

function StorageBoxCard({
  box,
  readings,
  canMove,
  draggingSpoolId,
  dimmedSpoolIds,
  highlighted,
  highlightedSpoolId,
  onEdit,
  onDragStart,
  onDragEnd,
  onDropSpool,
}: StorageBoxCardProps) {
  const { t } = useTranslation();
  const [dragOver, setDragOver] = useState(false);

  const count = box.spools.length;
  const overCapacity = box.maxSpools !== null && count > box.maxSpools;
  const freeSlots = box.maxSpools !== null ? Math.max(0, box.maxSpools - count) : 0;
  const isUnassigned = box.id === UNASSIGNED;
  // A drag that started in this very box must not light it up as a target.
  const draggingFromHere = draggingSpoolId !== null && box.spools.some((s) => s.id === draggingSpoolId);
  const acceptsDrop = canMove && draggingSpoolId !== null && !draggingFromHere;

  return (
    <section
      id={`location-${box.id}`}
      data-testid={`storage-box-${box.id}`}
      data-highlighted={highlighted ? 'true' : undefined}
      onDragOver={(e) => {
        if (!acceptsDrop) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(e) => {
        setDragOver(false);
        if (!acceptsDrop) return;
        e.preventDefault();
        const spoolId = Number(e.dataTransfer.getData(DRAG_MIME));
        if (Number.isInteger(spoolId) && spoolId > 0) onDropSpool(spoolId, box.id);
      }}
      className={`rounded-xl border bg-bambu-dark-secondary transition-shadow ${
        dragOver ? 'border-bambu-green ring-2 ring-bambu-green/40' : 'border-bambu-dark-tertiary'
      } ${acceptsDrop && !dragOver ? 'border-dashed border-bambu-green/50' : ''} ${
        highlighted && !dragOver ? 'border-bambu-green ring-2 ring-bambu-green' : ''
      }`}
    >
      <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-bambu-dark-tertiary/60">
        <h2 className="flex items-center gap-2 text-white font-semibold min-w-0">
          {isUnassigned ? (
            <Boxes className="w-4 h-4 text-bambu-gray flex-shrink-0" />
          ) : (
            <MapPin className="w-4 h-4 text-bambu-green flex-shrink-0" />
          )}
          <span className="truncate">{isUnassigned ? t('storage.unassigned') : box.name}</span>
        </h2>
        <div className="flex items-center gap-2 flex-shrink-0">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs flex-shrink-0 ${
              overCapacity ? 'bg-red-500/15 text-red-400' : 'bg-bambu-dark-tertiary text-bambu-gray'
            }`}
            title={overCapacity ? t('storage.overCapacity', { count: count - (box.maxSpools ?? 0) }) : undefined}
          >
            {overCapacity && <AlertTriangle className="w-3 h-3" />}
            {box.maxSpools !== null ? `${count} / ${box.maxSpools}` : count}
          </span>
          {onEdit && !isUnassigned && (
            <button
              type="button"
              onClick={onEdit}
              className="p-1.5 -mr-1.5 flex-shrink-0 text-bambu-gray hover:text-bambu-green rounded"
              title={t('locations.edit')}
              aria-label={t('locations.editAria', { name: box.name })}
            >
              <Pencil className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      <SensorRow readings={readings} />

      <div className="grid gap-2 p-3 grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
        {box.spools.map((spool) => (
          <SpoolSlot
            key={spool.id}
            spool={spool}
            draggable={canMove}
            dimmed={dimmedSpoolIds !== null && !dimmedSpoolIds.has(spool.id)}
            highlighted={highlightedSpoolId === spool.id}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        ))}
        {Array.from({ length: freeSlots }, (_, i) => (
          <EmptySlot key={`free-${i}`} highlight={dragOver} />
        ))}
        {count === 0 && box.maxSpools === null && (
          <div className="col-span-full text-center text-sm text-bambu-gray py-4">
            {isUnassigned ? t('storage.noUnassigned') : t('storage.emptyBox')}
          </div>
        )}
      </div>
    </section>
  );
}

export default function StoragePage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { hasPermission } = useAuth();
  const canMove = hasPermission('inventory:update');
  const { data: uiSettings } = useUiSettings();

  const [search, setSearch] = useState('');
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [onlyFree, setOnlyFree] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [editingLocationId, setEditingLocationId] = useState<number | null>(null);
  const [draggingSpoolId, setDraggingSpoolId] = useState<number | null>(null);
  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  const [highlightedSpoolId, setHighlightedSpoolId] = useState<number | null>(null);
  // The link a jump has already been done for, so a refetch does not scroll again.
  const jumpedLinkRef = useRef<string | null>(null);
  const { hash } = useLocation();

  const { data: spoolmanSettings } = useQuery({
    queryKey: ['spoolman-settings'],
    queryFn: api.getSpoolmanSettings,
  });
  const spoolmanReady = spoolmanSettings !== undefined;
  const spoolmanMode = spoolmanSettings?.spoolman_enabled === 'true';
  const spoolsQueryKey = spoolmanMode ? ['spoolman-inventory-spools'] : ['inventory-spools'];

  const { data: spools = [], isLoading: spoolsLoading } = useQuery({
    queryKey: spoolsQueryKey,
    queryFn: () => (spoolmanMode ? api.getSpoolmanInventorySpools(false) : api.getSpools(false)),
    enabled: spoolmanReady,
  });
  const { data: locations = [], isLoading: locationsLoading } = useQuery({
    queryKey: inventoryLocationsQueryKey,
    queryFn: api.getLocations,
  });
  const { data: sensors = [] } = useQuery({
    queryKey: ['locationHaSensors'],
    queryFn: () => api.getLocationHASensors(),
  });

  const sensorLocationIds = useMemo(() => Array.from(new Set(sensors.map((s) => s.location_id))), [sensors]);
  const pollMs = (uiSettings?.location_sensor_poll_interval || 120) * 1000;
  const readingQueries = useQueries({
    queries: sensorLocationIds.map((locationId) => ({
      queryKey: ['locationHaSensorReadings', locationId],
      queryFn: () => api.getLocationHASensorReadings(locationId, false),
      refetchInterval: pollMs,
    })),
  });
  const readingsByLocation = useMemo(() => {
    const map: Record<number, LocationHASensorReading[]> = {};
    sensorLocationIds.forEach((id, i) => {
      const data = readingQueries[i]?.data;
      if (data) map[id] = data;
    });
    return map;
  }, [sensorLocationIds, readingQueries]);

  const boxes = useMemo<StorageBox[]>(() => {
    const byLocation = new Map<number, InventorySpool[]>();
    for (const spool of spools) {
      const key = spool.location_id ?? UNASSIGNED;
      const list = byLocation.get(key);
      if (list) list.push(spool);
      else byLocation.set(key, [spool]);
    }
    const result: StorageBox[] = locations.map((loc: StorageLocation) => ({
      id: loc.id,
      name: loc.name,
      maxSpools: loc.max_spools,
      spools: byLocation.get(loc.id) ?? [],
    }));
    result.push({ id: UNASSIGNED, name: '', maxSpools: null, spools: byLocation.get(UNASSIGNED) ?? [] });
    return result;
  }, [spools, locations]);

  const query = search.trim();
  const dimmedSpoolIds = useMemo(() => {
    if (!query) return null;
    return new Set(spools.filter((s) => spoolMatchesQuery(s, query)).map((s) => s.id));
  }, [spools, query]);

  const visibleBoxes = useMemo(() => {
    return boxes.filter((box) => {
      const isUnassigned = box.id === UNASSIGNED;
      // The "no location" box only matters while something sits in it.
      if (isUnassigned && box.spools.length === 0 && draggingSpoolId === null) return false;
      if (onlyFree && (isUnassigned || box.maxSpools === null || box.spools.length >= box.maxSpools)) return false;
      if (onlyAlerts) {
        const readings = readingsByLocation[box.id] ?? [];
        if (!readings.some((r) => locationSensorReadingAlertStatus(r) === 'above' || locationSensorReadingAlertStatus(r) === 'below')) {
          return false;
        }
      }
      if (query && dimmedSpoolIds && !box.name.toLowerCase().includes(query.toLowerCase())) {
        if (!box.spools.some((s) => dimmedSpoolIds.has(s.id))) return false;
      }
      return true;
    });
  }, [boxes, onlyFree, onlyAlerts, readingsByLocation, query, dimmedSpoolIds, draggingSpoolId]);

  // Deep link from the inventory (/storage#location-<id> or
  // /storage#location-<id>-spool-<spoolId>): clear the filters so the target
  // cannot be hidden, then scroll to the spool (or to the box when no spool is
  // given) once it is rendered and ring it for a moment.
  const { targetId, targetSpoolId } = useMemo(() => {
    const match = /^#location-(\d+)(?:-spool-(\d+))?$/.exec(hash);
    return {
      targetId: match ? Number(match[1]) : null,
      targetSpoolId: match?.[2] ? Number(match[2]) : null,
    };
  }, [hash]);
  const isLoading = !spoolmanReady || spoolsLoading || locationsLoading;
  const linkKey = hash;

  useEffect(() => {
    if (targetId === null || isLoading || jumpedLinkRef.current === linkKey) return;
    if (search || onlyAlerts || onlyFree) {
      setSearch('');
      setOnlyAlerts(false);
      setOnlyFree(false);
      return;
    }
    const boxEl = document.getElementById(`location-${targetId}`);
    if (!boxEl) return;
    // The spool only counts when it still sits in the linked box; if it was
    // moved meanwhile the jump falls back to the box.
    const spoolInBox =
      targetSpoolId !== null && spools.some((s) => s.id === targetSpoolId && (s.location_id ?? UNASSIGNED) === targetId);
    const spoolEl = spoolInBox ? document.getElementById(`storage-spool-${targetSpoolId}`) : null;
    jumpedLinkRef.current = linkKey;
    (spoolEl ?? boxEl).scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedId(targetId);
    setHighlightedSpoolId(spoolEl ? targetSpoolId : null);
  }, [targetId, targetSpoolId, linkKey, isLoading, search, onlyAlerts, onlyFree, visibleBoxes, spools]);

  useEffect(() => {
    if (highlightedId === null) return;
    const timer = window.setTimeout(() => {
      setHighlightedId(null);
      setHighlightedSpoolId(null);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [highlightedId]);

  const moveMutation = useMutation({
    mutationFn: ({ spoolId, locationId }: { spoolId: number; locationId: number }) => {
      const data = { location_id: locationId === UNASSIGNED ? null : locationId };
      return spoolmanMode ? api.updateSpoolmanInventorySpool(spoolId, data) : api.updateSpool(spoolId, data);
    },
    onSuccess: () => {
      showToast(t('storage.moved'), 'success');
    },
    onError: (err: Error) => {
      showToast(err.message || t('storage.moveFailed'), 'error');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: spoolsQueryKey });
      queryClient.invalidateQueries({ queryKey: inventoryLocationsQueryKey });
    },
  });

  const handleDropSpool = (spoolId: number, targetId: number) => {
    setDraggingSpoolId(null);
    const spool = spools.find((s) => s.id === spoolId);
    if (!spool || (spool.location_id ?? UNASSIGNED) === targetId) return;
    moveMutation.mutate({ spoolId, locationId: targetId });
  };

  const editingLocation = editingLocationId !== null ? locations.find((l) => l.id === editingLocationId) ?? null : null;
  const totalSpools = spools.length;
  const placed = spools.filter((s) => s.location_id).length;

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Warehouse className="w-6 h-6 text-bambu-green" />
            {t('storage.title')}
          </h1>
          <p className="text-bambu-gray mt-1">{t('storage.subtitle', { placed, total: totalSpools })}</p>
        </div>
        <Button variant="secondary" onClick={() => setManageOpen(true)}>
          <MapPin className="w-4 h-4" />
          {t('locations.manage')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-bambu-gray absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('storage.searchPlaceholder')}
            className="w-full pl-9 pr-3 py-2 bg-bambu-dark border border-bambu-dark-tertiary rounded-lg text-white text-sm focus:outline-none focus:border-bambu-green"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-bambu-gray cursor-pointer">
          <input type="checkbox" checked={onlyAlerts} onChange={(e) => setOnlyAlerts(e.target.checked)} />
          {t('storage.filterAlerts')}
        </label>
        <label className="inline-flex items-center gap-2 text-sm text-bambu-gray cursor-pointer">
          <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} />
          {t('storage.filterFree')}
        </label>
        {canMove && <span className="text-xs text-bambu-gray/70">{t('storage.dragHint')}</span>}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16 text-bambu-gray">
          <Loader2 className="w-6 h-6 animate-spin mr-2" />
          {t('common.loading')}
        </div>
      ) : locations.length === 0 ? (
        <div className="text-center py-16 text-bambu-gray space-y-3">
          <p>{t('storage.noLocations')}</p>
          <Button onClick={() => setManageOpen(true)}>{t('locations.add')}</Button>
        </div>
      ) : visibleBoxes.length === 0 ? (
        <div className="text-center py-16 text-bambu-gray">{t('storage.noMatches')}</div>
      ) : (
        <div className="grid gap-4 grid-cols-1 xl:grid-cols-2">
          {visibleBoxes.map((box) => (
            <StorageBoxCard
              key={box.id}
              box={box}
              readings={readingsByLocation[box.id] ?? []}
              canMove={canMove}
              draggingSpoolId={draggingSpoolId}
              dimmedSpoolIds={dimmedSpoolIds}
              highlighted={highlightedId === box.id}
              highlightedSpoolId={highlightedSpoolId}
              onEdit={canMove ? () => setEditingLocationId(box.id) : null}
              onDragStart={setDraggingSpoolId}
              onDragEnd={() => setDraggingSpoolId(null)}
              onDropSpool={handleDropSpool}
            />
          ))}
        </div>
      )}

      <LocationsModal open={manageOpen} onClose={() => setManageOpen(false)} />

      {editingLocation && (
        <LocationEditorModal
          location={editingLocation}
          sensorCount={sensors.filter((sensor) => sensor.location_id === editingLocation.id).length}
          onClose={() => setEditingLocationId(null)}
        />
      )}
    </div>
  );
}
