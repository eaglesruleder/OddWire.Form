import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// No IndexedDB or image stand-ins: the package must not need any browser storage.
afterEach(cleanup);
