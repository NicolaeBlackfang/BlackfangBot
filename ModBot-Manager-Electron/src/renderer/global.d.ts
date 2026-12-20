import type { ManagerApi } from '../shared/types';

declare global {
  interface Window { modbot: ManagerApi }
}
export {};
