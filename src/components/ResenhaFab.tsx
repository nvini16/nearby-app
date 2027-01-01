import { Ionicons } from "@expo/vector-icons";
import { usePathname, useRouter } from "expo-router";
import { Pressable, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useThemePreference } from "../lib/theme-preference";

const FAB_SIZE = 54;

const palette = {
  light: {
    bg: "#FFFFFF",
    border: "#D6E4FF",
    icon: "#1D63ED",
    activeBg: "#1D63ED",
    activeIcon: "#FFFFFF",
    shadow: "#0B192C",
  },
  dark: {
    bg: "#0C1424",
    border: "#1E3252",
    icon: "#3B82F6",
    activeBg: "#3B82F6",
    activeIcon: "#05080F",
    shadow: "#000000",
  },
};

export function ResenhaFab({
  hideInChatRoom = true,
  hideInPublish = true,
}: {
  hideInChatRoom?: boolean;
  hideInPublish?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { resolvedTheme } = useThemePreference();
  const colors = palette[resolvedTheme];

  const isResenhaList =
  pathname === "/resenha" ||
  pathname === "/(tabs)/resenha" ||
  pathname.endsWith("/resenha");

const isResenhaRoom =
  pathname.startsWith("/resenha/") ||
  pathname.startsWith("/(tabs)/resenha/");

const isPublish = pathname.startsWith("/publish");

if ((hideInChatRoom && isResenhaRoom) || (hideInPublish && isPublish)) {
  return null;
}

function handlePress() {
  if (isResenhaList) return;
  router.navigate("/(tabs)/resenha" as never);
}

  // Acima do AppTabs (~66px + margem) com safe area inferior
  const bottomOffset = Math.max(insets.bottom, 12) + 84;

  function handlePress() {
  const target = "/(tabs)/resenha"; // troque para "/resenha" se não estiver em (tabs)
  if (pathname === target || pathname === "/resenha") return;

  try {
    router.push(target);
  } catch {
    router.navigate(target);
  }
  console.log("FAB:", pathname)
}

  return (
    <Pressable
      onPress={handlePress}
      style={({ pressed }) => [
        styles.fab,
        {
          bottom: bottomOffset,
          backgroundColor: isResenhaList ? colors.activeBg : colors.bg,
          borderColor: isResenhaList ? colors.activeBg : colors.border,
          shadowColor: colors.shadow,
          transform: [{ scale: pressed ? 0.94 : 1 }],
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel="Abrir Resenha"
    >
      <Ionicons
        name={isResenhaList ? "chatbubbles" : "chatbubbles-outline"}
        size={24}
        color={isResenhaList ? colors.activeIcon : colors.icon}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: "absolute",
    right: 16,
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 999,
    elevation: 16,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
  },
}); 