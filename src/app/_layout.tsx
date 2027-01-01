import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { View } from "react-native";

import { AnimatedSplashOverlay } from "@/components/animated-icon";
import { ResenhaFab } from "../components/ResenhaFab";
import { useThemePreference } from "../lib/theme-preference";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useThemePreference().resolvedTheme;

  return (
    <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      <View style={{ flex: 1 }}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="publish"
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: "slide_from_bottom",
            }}
          />
        </Stack>
        <ResenhaFab />
      </View>
    </ThemeProvider>
  );
}