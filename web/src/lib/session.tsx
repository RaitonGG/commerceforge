import { createContext, useContext } from 'react';
export interface Me {
  user: { id: string; email: string; name: string; role: 'owner' | 'admin' | 'member'; isInstanceAdmin: boolean; prefs: Record<string, any> } | null;
  org?: { id: string; name: string; planId: string | null; settings: any };
  orgs?: { id: string; name: string; role: string }[];
  csrf?: string; mode?: 'self-hosted' | 'hosted'; setup?: boolean; allowSignup?: boolean; sampleMode?: boolean;
}
export const SessionCtx = createContext<{ me: Me; refresh: () => void }>({ me: { user: null }, refresh: () => {} });
export const useSession = () => useContext(SessionCtx);
