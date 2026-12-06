import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BirthFormState } from '@/components/BirthForm';
import type { ChartRecord } from '@/lib/sync/types';
import { historyDedupKey } from '@/lib/client/chart-key';
import {
  listCharts,
  migrateLegacyLocalStorageIfNeeded,
  saveChartRecord,
  softDeleteChart,
} from '@/lib/client/storage';
import { useSyncEngineOptional } from '@/lib/client/sync';

export { historyDedupKey };

export interface HistoryEntry {
  id: string;
  label: string;
  form: BirthFormState;
  savedAt: number;
}

function chartRecordToHistoryEntry(record: ChartRecord): HistoryEntry {
  return {
    id: record.id || record.chartKey,
    label: record.label,
    form: record.form,
    savedAt: record.updatedAt,
  };
}

export function useHistory() {
  const sync = useSyncEngineOptional();
  const [fallbackHistory, setFallbackHistory] = useState<HistoryEntry[]>([]);

  useEffect(() => {
    if (sync) return;
    let active = true;
    (async () => {
      await migrateLegacyLocalStorageIfNeeded();
      const rows = await listCharts();
      if (active) {
        setFallbackHistory(rows.map(chartRecordToHistoryEntry));
      }
    })();
    return () => {
      active = false;
    };
  }, [sync]);

  const history = useMemo(() => {
    if (sync) {
      return sync.charts.map(chartRecordToHistoryEntry);
    }
    return fallbackHistory;
  }, [sync, fallbackHistory]);

  const save = useCallback(
    (form: BirthFormState) => {
      if (sync) {
        void sync.saveChart(form);
        return;
      }
      void (async () => {
        await saveChartRecord(form);
        const rows = await listCharts();
        setFallbackHistory(rows.map(chartRecordToHistoryEntry));
      })();
    },
    [sync],
  );

  const remove = useCallback(
    (id: string) => {
      if (sync) {
        void sync.deleteChart(id);
        return;
      }
      void (async () => {
        await softDeleteChart(id);
        const rows = await listCharts();
        setFallbackHistory(rows.map(chartRecordToHistoryEntry));
      })();
    },
    [sync],
  );

  return { history, save, remove };
}
