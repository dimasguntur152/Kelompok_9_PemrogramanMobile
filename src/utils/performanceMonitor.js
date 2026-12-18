import React, { Profiler } from 'react';

const IS_DEV = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';
const FRAME_BUDGET_MS = 16;
const MAX_TRACKED_COMPONENTS = 32;

const renderStatsMap = new Map();
const asyncTimingsMap = new Map();
let lastScreenTransition = null;

/**
 * Mencatat metrik render komponen (khusus mode __DEV__).
 * Menggunakan struktur Map dengan batas maksimum agar tidak menimbulkan memory leak baru.
 */
export const recordRenderMetric = (id, phase, actualDuration, baseDuration) => {
  if (!IS_DEV || !id) return;

  if (!renderStatsMap.has(id) && renderStatsMap.size >= MAX_TRACKED_COMPONENTS) {
    const oldestKey = renderStatsMap.keys().next().value;
    renderStatsMap.delete(oldestKey);
  }

  const prev = renderStatsMap.get(id) || {
    renderCount: 0,
    mountCount: 0,
    updateCount: 0,
    slowRenderCount: 0,
    lastRenderMs: 0,
    maxRenderMs: 0,
    totalRenderMs: 0,
    lastBaseMs: 0,
  };

  const roundedActual = Math.round(actualDuration * 100) / 100;
  const roundedBase = Math.round(baseDuration * 100) / 100;
  const isSlow = roundedActual >= FRAME_BUDGET_MS;

  const next = {
    renderCount: prev.renderCount + 1,
    mountCount: prev.mountCount + (phase === 'mount' ? 1 : 0),
    updateCount: prev.updateCount + (phase === 'update' ? 1 : 0),
    slowRenderCount: prev.slowRenderCount + (isSlow ? 1 : 0),
    lastRenderMs: roundedActual,
    maxRenderMs: Math.max(prev.maxRenderMs, roundedActual),
    totalRenderMs: Math.round((prev.totalRenderMs + roundedActual) * 100) / 100,
    lastBaseMs: roundedBase,
  };

  renderStatsMap.set(id, next);

  // Hanya log saat melewati anggaran 1 frame (16 ms) agar console tidak membanjiri JS thread
  if (isSlow) {
    console.log(
      `[PerfMonitor][SlowRender] ${id} (${phase}): ${roundedActual}ms (base: ${roundedBase}ms)`
    );
  }
};

/**
 * Mengukur durasi operasi asynchronous (misal fetch menu atau foto profil) pada mode __DEV__.
 */
export const measureAsync = async (label, fn) => {
  if (!IS_DEV) {
    return fn();
  }

  const start = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

  try {
    return await fn();
  } finally {
    const end = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
    const durationMs = Math.round((end - start) * 100) / 100;

    if (!asyncTimingsMap.has(label) && asyncTimingsMap.size >= MAX_TRACKED_COMPONENTS) {
      const oldestKey = asyncTimingsMap.keys().next().value;
      asyncTimingsMap.delete(oldestKey);
    }
    asyncTimingsMap.set(label, {
      lastDurationMs: durationMs,
      recordedAt: new Date().toISOString(),
    });
  }
};

/**
 * Mencatat perpindahan layar untuk korelasi pemantauan performa di Expo Go.
 */
export const markScreenTransition = (screenName) => {
  if (!IS_DEV || !screenName) return;
  lastScreenTransition = {
    screen: screenName,
    timestamp: new Date().toISOString(),
  };
};

/**
 * Mengambil ringkasan metrik performa JS dan statistik Hermes (jika tersedia di runtime).
 */
export const getPerformanceSummary = () => {
  const components = {};
  renderStatsMap.forEach((value, key) => {
    components[key] = {
      ...value,
      avgRenderMs:
        value.renderCount > 0
          ? Math.round((value.totalRenderMs / value.renderCount) * 100) / 100
          : 0,
    };
  });

  const asyncOperations = {};
  asyncTimingsMap.forEach((value, key) => {
    asyncOperations[key] = { ...value };
  });

  let hermesHeapMB = null;
  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.HermesInternal &&
      typeof globalThis.HermesInternal.getInstrumentedStats === 'function'
    ) {
      const stats = globalThis.HermesInternal.getInstrumentedStats();
      if (stats && typeof stats.js_allocatedBytes === 'number') {
        hermesHeapMB = Math.round((stats.js_allocatedBytes / (1024 * 1024)) * 100) / 100;
      }
    }
  } catch (_err) {
    hermesHeapMB = null;
  }

  return {
    lastScreenTransition,
    hermesHeapMB,
    components,
    asyncOperations,
  };
};

/**
 * Mencetak snapshot ringkas ke Metro console pada mode __DEV__ untuk dokumentasi BEFORE/AFTER.
 */
export const logPerformanceSnapshot = (trigger = 'manual') => {
  if (!IS_DEV) return null;
  const summary = getPerformanceSummary();
  console.log(`[PerfMonitor][Snapshot:${trigger}]`, JSON.stringify(summary));
  return summary;
};

/**
 * Mereset metrik pemantauan untuk sesi pengujian baru.
 */
export const resetPerformanceStats = () => {
  renderStatsMap.clear();
  asyncTimingsMap.clear();
  lastScreenTransition = null;
};

/**
 * Wrapper React Profiler khusus __DEV__. Pada production build langsung me-render children tanpa overhead.
 */
export const RenderProfiler = ({ id, children }) => {
  if (!IS_DEV) {
    return children;
  }

  return (
    <Profiler
      id={id}
      onRender={(profilerId, phase, actualDuration, baseDuration) => {
        recordRenderMetric(profilerId, phase, actualDuration, baseDuration);
      }}
    >
      {children}
    </Profiler>
  );
};
