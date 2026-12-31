import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import type { UiTheme } from '@/services/customization';
import { apiCache } from '@/services/cache';
import { setAuthCookie, clearAuthCookie } from '@/lib/authCookies';

export interface User {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  role: string;
  permissions: string[];
  team_id?: number;
  employee_id?: string;
  designation?: string;
  profile_photo_path?: string;
  phone?: string;
  emergency_contact?: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  is_approver?: boolean;
  /** Sees the data of one or more teams, without approving or managing. */
  is_secondary_lead?: boolean;
  ui_sounds_off?: boolean;
  /** The person's own theme; empty follows the company theme. */
  ui_theme?: UiTheme | null;
}

interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  setAuth: (user: User, token: string) => void;
  updateUser: (partial: Partial<User>) => void;
  logout: () => void;
}

// "Keep me signed in" was off: the token cookie is a session cookie, so when the browser has been
// closed the cookie is gone. Drop the leftover stored login before the store reads it.
if (typeof window !== 'undefined') {
  try {
    if (localStorage.getItem('rememberDevice') === 'false' && !/(?:^|;\s*)token=/.test(document.cookie)) {
      localStorage.removeItem('token');
      localStorage.removeItem('auth-storage');
    }
  } catch {}
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      isAuthenticated: false,
      setAuth: (user, token) => {
        apiCache.clearAll();
        if (typeof window !== 'undefined') {
          setAuthCookie(token);
        }
        set({ user, token, isAuthenticated: true });
      },
      updateUser: (partial) => set((state) => ({ user: state.user ? { ...state.user, ...partial } : null })),
      logout: () => {
        apiCache.clearAll();
        if (typeof window !== 'undefined') {
          try {
            localStorage.removeItem('token');
            localStorage.removeItem('auth-storage');
            Object.keys(localStorage).forEach((k) => { if (k.startsWith('intersmart_approvals_cache')) localStorage.removeItem(k); });
            clearAuthCookie();
          } catch {}
        }
        set({ user: null, token: null, isAuthenticated: false });
      },
    }),
    {
      name: 'auth-storage', // stored in local storage
    }
  )
);
