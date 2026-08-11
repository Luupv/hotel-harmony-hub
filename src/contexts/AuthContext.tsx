import React, { createContext, useContext, useEffect, useState } from 'react';
import { authApi, getToken, getStoredUser, isSelfHostConfigured } from '@/lib/db';
import { SelfHostRequired } from '@/components/SelfHostRequired';

type AppRole = 'admin' | 'staff' | 'viewer' | 'collaborator' | 'housekeeping' | 'roomtype_viewer';

interface Profile {
  id: string;
  user_id?: string;
  username: string;
  full_name: string;
  is_active: boolean;
}

interface User {
  id: string;
  email?: string;
  username?: string;
}

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  role: AppRole | null;
  isLoading: boolean;
  isAdmin: boolean;
  isReadOnly: boolean;
  isHousekeeping: boolean;
  isRoomTypeViewer: boolean;
  canWrite: boolean;
  signIn: (username: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}


const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Self-hosted auth provider (Express.js/MySQL)
function SelfHostedAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Check for existing session
    const checkAuth = async () => {
      try {
        const token = getToken();
        const storedUser = getStoredUser();

        if (token && storedUser) {
          // Validate token by fetching current user
          const { data, error } = await authApi.getCurrentUser();

          // Backend may return either `{ user: {...} }` or the user object directly.
          const payload: any = (data as any)?.user ?? data;
          
          if (payload && !error) {
            const fullName = payload.full_name ?? payload.fullName ?? '';
            const isActive = payload.is_active ?? payload.isActive;

            setUser({ id: payload.id, username: payload.username });
            setProfile({
              id: payload.id,
              username: payload.username,
              full_name: fullName,
              // Treat missing `is_active` as active (older self-hosted APIs)
              is_active: isActive === undefined ? true : Boolean(isActive),
            });
            setRole(payload.role);
          } else {
            // Token invalid, clear storage
            authApi.signOut();
          }
        }
      } catch (error) {
        console.error('Error checking auth:', error);
        // On error, clear auth state
        authApi.signOut();
      } finally {
        setIsLoading(false);
      }
    };

    checkAuth();
  }, []);

  const signIn = async (username: string, password: string) => {
    setIsLoading(true);
    try {
      const { data, error } = await authApi.signIn(username, password);

      if (error) {
        return { error };
      }

      if (data) {
        const u: any = (data as any).user;
        const fullName = u.full_name ?? u.fullName ?? '';
        const isActive = u.is_active ?? u.isActive;

        setUser({ id: u.id, username: u.username });
        setProfile({
          id: u.id,
          username: u.username,
          full_name: fullName,
          is_active: isActive === undefined ? true : Boolean(isActive),
        });
        setRole(u.role);
      }

      return { error: null };
    } catch (error) {
      return { error: error as Error };
    } finally {
      setIsLoading(false);
    }
  };

  const signOut = async () => {
    await authApi.signOut();
    setUser(null);
    setProfile(null);
    setRole(null);
  };

  const isReadOnly = role === 'viewer' || role === 'collaborator' || role === 'housekeeping' || role === 'roomtype_viewer';
  const value: AuthContextType = {
    user,
    profile,
    role,
    isLoading,
    isAdmin: role === 'admin',
    isReadOnly,
    isHousekeeping: role === 'housekeeping',
    isRoomTypeViewer: role === 'roomtype_viewer',
    canWrite: role === 'admin' || role === 'staff',
    signIn,
    signOut,
  };


  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// Main provider that switches based on environment
export function AuthProvider({ children }: { children: React.ReactNode }) {
  if (!isSelfHostConfigured()) {
    return <SelfHostRequired />;
  }
  return <SelfHostedAuthProvider>{children}</SelfHostedAuthProvider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
