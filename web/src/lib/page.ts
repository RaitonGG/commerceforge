import { lazy, type ComponentType } from 'react';

/**
 * After an update, a tab that is already open still asks for the old build's page files, which no
 * longer exist. Reload once to pick up the new build instead of showing an error. The timestamp
 * stops a reload loop if the files are really missing.
 */
export function page<T extends { default: ComponentType<any> }>(load: () => Promise<T>) {
  return lazy(() => load().catch((e: unknown) => {
    const last = Number(sessionStorage.getItem('cf-chunk-reload') || 0);
    if (Date.now() - last > 30_000) {
      sessionStorage.setItem('cf-chunk-reload', String(Date.now()));
      window.location.reload();
      return new Promise<T>(() => {});
    }
    throw e;
  }));
}
