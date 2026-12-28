import { useCallback, useEffect, useState } from "react";
import { useColorScheme } from "react-native";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "@projetox:theme_preference";
let memoryPreference: ThemePreference = "system";
const listeners = new Set<(pref: ThemePreference) => void>();

async function readStoredPreference(): Promise<ThemePreference> {
  try {
    const AsyncStorage = (
      await import("@react-native-async-storage/async-storage")
    ).default;
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") {
      memoryPreference = raw;
      return raw;
    }
  } catch {
    // Fallback em memória caso AsyncStorage não esteja instalado
  }
  return memoryPreference;
}

async function writeStoredPreference(pref: ThemePreference): Promise<void> {
  memoryPreference = pref;
  listeners.forEach((fn) => fn(pref));
  try {
    const AsyncStorage = (
      await import("@react-native-async-storage/async-storage")
    ).default;
    await AsyncStorage.setItem(STORAGE_KEY, pref);
  } catch {
    // Mantém em memória no ambiente atual
  }
}

export function useThemePreference() {
  const systemScheme = useColorScheme() === "dark" ? "dark" : "light";
  const [preference, setPreference] = useState<ThemePreference>(memoryPreference);

  useEffect(() => {
    let active = true;
    void readStoredPreference().then((saved) => {
      if (active) setPreference(saved);
    });

    const onChange = (next: ThemePreference) => setPreference(next);
    listeners.add(onChange);
    return () => {
      active = false;
      listeners.delete(onChange);
    };
  }, []);

  const setThemePreference = useCallback(async (next: ThemePreference) => {
    setPreference(next);
    await writeStoredPreference(next);
  }, []);

  const resolvedTheme: ResolvedTheme =
    preference === "system" ? systemScheme : preference;

  return { preference, resolvedTheme, setThemePreference };
}