import { create } from 'zustand';
import type { Account, CloudProvider, KronoError, ProviderStatus } from '../core/types';
import { api } from '../services/tauriApi';

/** Cuenta opcional para respaldar el workspace. Sin conectarla, todo vive en SQLite local. */
interface AuthState {
  account: Account | null;
  providers: ProviderStatus[];
  /** Proveedor con el navegador abierto esperando la autorización. */
  connecting: CloudProvider | null;
  syncing: boolean;
  error: KronoError | null;
  refresh: () => Promise<void>;
  signIn: (provider: CloudProvider, endpoint?: string, token?: string) => Promise<void>;
  cancel: () => Promise<void>;
  signOut: () => Promise<void>;
  push: () => Promise<boolean>;
  pull: () => Promise<number | null>;
}

export const useAuthStore = create<AuthState>((set) => {
  const guarded = async <T,>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    set({ syncing: true, error: null });
    try {
      return await fn();
    } catch (error) {
      set({ error: error as KronoError });
      return fallback;
    } finally {
      set({ syncing: false });
    }
  };

  return {
    account: null,
    providers: [],
    connecting: null,
    syncing: false,
    error: null,
    refresh: async () => {
      const [account, providers] = await Promise.all([api.cloudStatus(), api.cloudProviders()]);
      set({ account, providers });
    },
    signIn: async (provider, endpoint, token) => {
      set({ connecting: provider, error: null });
      try {
        set({ account: await api.cloudSignIn(provider, endpoint, token) });
      } catch (error) {
        set({ error: error as KronoError });
      } finally {
        set({ connecting: null });
      }
    },
    cancel: () => api.cloudCancelSignIn(),
    signOut: async () => {
      await api.cloudSignOut();
      set({ account: null, error: null });
    },
    push: () => guarded(async () => (await api.cloudPush(), true), false),
    pull: () => guarded(api.cloudPull, null),
  };
});
