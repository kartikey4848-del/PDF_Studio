"use client";

import { create } from "zustand";
import {
  authApi,
  clearStoredTokens,
  getStoredTokens,
  setStoredTokens,
} from "@/services/api";
import { User } from "@/types/auth";

interface AuthState {
  user: User | null;
  isLoading: boolean;
  isInitialized: boolean;
  error: string | null;
  hydrate: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  updateProfile: (name: string) => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isLoading: false,
  isInitialized: false,
  error: null,

  hydrate: async () => {
    const { accessToken, refreshToken } = getStoredTokens();
    if (!accessToken && !refreshToken) {
      set({ user: null, isInitialized: true, isLoading: false });
      return;
    }

    set({ isLoading: true });
    try {
      const user = await authApi.me();
      set({ user, isInitialized: true, isLoading: false, error: null });
    } catch {
      clearStoredTokens();
      set({ user: null, isInitialized: true, isLoading: false });
    }
  },

  login: async (email, password) => {
    set({ isLoading: true, error: null });
    try {
      const res = await authApi.login({ email, password });
      setStoredTokens(res.access_token, res.refresh_token);
      set({ user: res.user, isLoading: false, isInitialized: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to sign in";
      set({ isLoading: false, error: message });
      throw err;
    }
  },

  register: async (name, email, password) => {
    set({ isLoading: true, error: null });
    try {
      const res = await authApi.register({ name, email, password });
      setStoredTokens(res.access_token, res.refresh_token);
      set({ user: res.user, isLoading: false, isInitialized: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to register";
      set({ isLoading: false, error: message });
      throw err;
    }
  },

  updateProfile: async (name) => {
    const updated = await authApi.updateMe({ name });
    set({ user: updated });
  },

  logout: async () => {
    try {
      await authApi.logout();
    } catch {
      // Ignore network errors on logout
    } finally {
      clearStoredTokens();
      set({ user: null, isInitialized: true });
    }
  },
}));
