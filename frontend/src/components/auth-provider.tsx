"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { me } from "@/lib/api";
import { loadSettings, saveSettings } from "@/lib/storage";
import type { UserOut } from "@/lib/types";

interface AuthContextValue {
  user: UserOut | null;
  loading: boolean;
  setUser: (u: UserOut | null) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  setUser: () => {},
  logout: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<UserOut | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const settings = loadSettings();
    if (settings.accessToken) {
      me()
        .then((u) => {
          setUser(u);
          saveSettings({ ...settings, user: u });
        })
        .catch(() => {
          saveSettings({ ...settings, accessToken: null, user: null });
        })
        .finally(() => setLoading(false));
    } else {
      const t = setTimeout(() => setLoading(false), 0);
      return () => clearTimeout(t);
    }
  }, []);

  const logout = () => {
    const settings = loadSettings();
    saveSettings({ ...settings, accessToken: null, user: null });
    setUser(null);
    router.push("/login");
  };

  return (
    <AuthContext.Provider value={{ user, loading, setUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}