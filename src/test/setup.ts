import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { clearAllPreviewCaches } from '@/lib/previewCache';

afterEach(() => {
  cleanup();
  clearAllPreviewCaches();
  window.localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
});
