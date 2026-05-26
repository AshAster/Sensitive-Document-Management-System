import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/components/ui/use-toast";
import { mockUsers, User as MockUser } from "@/data/mockData";

const LOCAL_AUTH_USERS_KEY = "sentry-vault-local-users";
const LOCAL_AUTH_SESSION_KEY = "sentry-vault-local-session";
const USE_SUPABASE_AUTH = import.meta.env.VITE_AUTH_PROVIDER === "supabase";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function isMockUser(value: unknown): value is MockUser {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.name === "string" &&
    typeof candidate.email === "string" &&
    typeof candidate.password === "string"
  );
}

function getStoredUsers(): MockUser[] {
  if (typeof window === "undefined") {
    return mockUsers;
  }

  const stored = window.localStorage.getItem(LOCAL_AUTH_USERS_KEY);
  if (!stored) {
    return mockUsers;
  }

  try {
    const parsed: unknown = JSON.parse(stored);
    if (Array.isArray(parsed) && parsed.every(isMockUser)) {
      return [...mockUsers, ...parsed];
    }
  } catch (error) {
    console.error("Failed to load local users:", error);
  }

  return mockUsers;
}

function saveStoredUser(user: MockUser) {
  const storedUsers = getStoredUsers().filter(
    (storedUser) => !mockUsers.some((mockUser) => mockUser.id === storedUser.id)
  );

  window.localStorage.setItem(
    LOCAL_AUTH_USERS_KEY,
    JSON.stringify([...storedUsers, user])
  );
}

function createLocalUser(user: MockUser): User {
  const timestamp = new Date().toISOString();

  return {
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: timestamp,
    confirmed_at: timestamp,
    last_sign_in_at: timestamp,
    app_metadata: {
      provider: "local",
      providers: ["local"],
    },
    user_metadata: {
      full_name: user.name,
    },
    identities: [],
    created_at: timestamp,
    updated_at: timestamp,
  } as User;
}

function createLocalSession(user: MockUser): Session {
  return {
    access_token: `local-access-token-${user.id}`,
    refresh_token: `local-refresh-token-${user.id}`,
    expires_in: 31536000,
    expires_at: Math.floor(Date.now() / 1000) + 31536000,
    token_type: "bearer",
    user: createLocalUser(user),
  } as Session;
}

function loadLocalSession(): Session | null {
  if (typeof window === "undefined") {
    return null;
  }

  const stored = window.localStorage.getItem(LOCAL_AUTH_SESSION_KEY);
  if (!stored) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(stored);
    if (
      parsed &&
      typeof parsed === "object" &&
      "user" in parsed &&
      isMockUser((parsed as { user: unknown }).user)
    ) {
      return createLocalSession((parsed as { user: MockUser }).user);
    }
  } catch (error) {
    console.error("Failed to load local session:", error);
  }

  window.localStorage.removeItem(LOCAL_AUTH_SESSION_KEY);
  return null;
}

function saveLocalSession(user: MockUser) {
  window.localStorage.setItem(LOCAL_AUTH_SESSION_KEY, JSON.stringify({ user }));
}

function clearLocalSession() {
  window.localStorage.removeItem(LOCAL_AUTH_SESSION_KEY);
}

function createLocalUserId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `local-${Date.now()}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();

  useEffect(() => {
    if (!USE_SUPABASE_AUTH) {
      const localSession = loadLocalSession();
      setSession(localSession);
      setUser(localSession?.user ?? null);
      setIsLoading(false);
      return;
    }

    // Fetch initial session
    const fetchSession = async () => {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) {
          console.error("Error fetching initial session:", error);
          toast({
            title: "Session Error",
            description: "Failed to load session. Please try again.",
            variant: "destructive",
          });
        }
        setSession(session);
        setUser(session?.user ?? null);
      } catch (error) {
        console.error("Unexpected error fetching session:", error);
        toast({
          title: "Unexpected Error",
          description: "An error occurred while loading session.",
          variant: "destructive",
        });
      } finally {
        setIsLoading(false);
      }
    };

    // Set up auth state listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        console.log("Auth event:", event, "Session:", session);
        setSession(session);
        setUser(session?.user ?? null);
        setIsLoading(false);
      }
    );

    fetchSession();

    // Cleanup subscription on unmount
    return () => {
      subscription.unsubscribe();
    };
  }, [toast]);

  const login = async (email: string, password: string): Promise<boolean> => {
    if (!USE_SUPABASE_AUTH) {
      const user = getStoredUsers().find(
        (storedUser) =>
          storedUser.email.toLowerCase() === email.trim().toLowerCase() &&
          storedUser.password === password
      );

      if (!user) {
        toast({
          title: "Login Failed",
          description: "Invalid email or password.",
          variant: "destructive",
        });
        return false;
      }

      const localSession = createLocalSession(user);
      saveLocalSession(user);
      setSession(localSession);
      setUser(localSession.user);
      toast({
        title: "Login Successful",
        description: "You have been logged in successfully.",
      });
      return true;
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        console.error("Login error:", error);
        toast({
          title: "Login Failed",
          description: error.message || "Invalid email or password.",
          variant: "destructive",
        });
        return false;
      }

      setSession(data.session);
      setUser(data.user);
      toast({
        title: "Login Successful",
        description: "You have been logged in successfully.",
      });
      return true;
    } catch (error) {
      console.error("Unexpected login error:", error);
      toast({
        title: "Login Error",
        description: "An unexpected error occurred during login.",
        variant: "destructive",
      });
      return false;
    }
  };

  const register = async (name: string, email: string, password: string): Promise<boolean> => {
    if (!USE_SUPABASE_AUTH) {
      const existingUser = getStoredUsers().find(
        (storedUser) => storedUser.email.toLowerCase() === email.trim().toLowerCase()
      );

      if (existingUser) {
        toast({
          title: "Registration Failed",
          description: "Email already in use.",
          variant: "destructive",
        });
        return false;
      }

      const user: MockUser = {
        id: createLocalUserId(),
        name: name.trim(),
        email: email.trim(),
        password,
      };

      saveStoredUser(user);
      saveLocalSession(user);

      const localSession = createLocalSession(user);
      setSession(localSession);
      setUser(localSession.user);

      toast({
        title: "Registration Successful",
        description: "Your local demo account is ready.",
      });
      return true;
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: name,
          },
        },
      });

      if (error) {
        console.error("Registration error:", error);
        toast({
          title: "Registration Failed",
          description: error.message || "Could not register user.",
          variant: "destructive",
        });
        return false;
      }

      if (data.user) {
        setUser(data.user);
        setSession(data.session);
        toast({
          title: "Registration Successful",
          description: "Please check your email to confirm your account.",
        });
      }
      return true;
    } catch (error) {
      console.error("Unexpected registration error:", error);
      toast({
        title: "Registration Error",
        description: "An unexpected error occurred during registration.",
        variant: "destructive",
      });
      return false;
    }
  };

  const logout = async (): Promise<void> => {
    if (!USE_SUPABASE_AUTH) {
      clearLocalSession();
      setSession(null);
      setUser(null);
      toast({
        title: "Logged Out",
        description: "You have been logged out successfully.",
      });
      return;
    }

    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        console.error("Logout error:", error);
        toast({
          title: "Logout Failed",
          description: error.message || "Could not log out.",
          variant: "destructive",
        });
        return;
      }
      setSession(null);
      setUser(null);
      toast({
        title: "Logged Out",
        description: "You have been logged out successfully.",
      });
    } catch (error) {
      console.error("Unexpected logout error:", error);
      toast({
        title: "Logout Error",
        description: "An unexpected error occurred during logout.",
        variant: "destructive",
      });
    }
  };

  return (
    <AuthContext.Provider value={{ user, session, isLoading, login, logout, register }}>
      {isLoading ? null : children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
