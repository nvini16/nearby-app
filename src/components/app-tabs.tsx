import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";
import { useThemePreference } from "../lib/theme-preference";
import { AuthModal } from "./AuthModal";

const palette = {
  light: {
    barBg: "#FFFFFF",
    fadeStart: "rgba(255, 255, 255, 1)",
    fadeEnd: "rgba(255, 255, 255, 0)",
    border: "#D6E4FF",
    text: "#0B192C",
    muted: "#4B6382",
    primary: "#1D63ED",
    primaryText: "#FFFFFF",
    inactivePill: "#F4F8FF",
    shadow: "#0B192C",
  },
  dark: {
    barBg: "#0C1424",
    fadeStart: "rgba(12, 20, 36, 1)",
    fadeEnd: "rgba(12, 20, 36, 0)",
    border: "#1E3252",
    text: "#F3F7FF",
    muted: "#9BB0CE",
    primary: "#3B82F6",
    primaryText: "#05080F",
    inactivePill: "#12203A",
    shadow: "#000000",
  },
};

export function AppTabs() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { resolvedTheme } = useThemePreference();
  const colors = palette[resolvedTheme];

  const [authVisible, setAuthVisible] = useState(false);
  const [authTarget, setAuthTarget] = useState<"publish" | "profile">("publish");
  const [sessionChecked, setSessionChecked] = useState(false);
  const [isAuthed, setIsAuthed] = useState(false);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setIsAuthed(Boolean(data.session?.user));
      setSessionChecked(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!mounted) return;
        setIsAuthed(Boolean(session?.user));
        setSessionChecked(true);
      },
    );

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const isHome = pathname === "/" || pathname === "/index";
  const isExplore = pathname.startsWith("/explore");
  const isPublish = pathname.startsWith("/publish");
  const isProfile = pathname.startsWith("/profile");
  const isSettings = pathname.startsWith("/settings");

  async function handlePublishAction() {
    let authed = isAuthed;
    if (!sessionChecked) {
      const { data } = await supabase.auth.getSession();
      authed = Boolean(data.session?.user);
    }

    if (!authed) {
      setAuthTarget("publish");
      setAuthVisible(true);
      return;
    }

    router.push("/publish");
  }

  function handleProfileTab() {
    if (!isAuthed) {
      setAuthTarget("profile");
      setAuthVisible(true);
      return;
    }
    router.push({ pathname: "/profile", params: { focus: "events" } });
  }

  return (
    <>
      <View
        pointerEvents="box-none"
        style={[
          styles.wrapper,
          { paddingBottom: Math.max(insets.bottom, 12) },
        ]}
      >
        <View
          style={[
            styles.bar,
            {
              backgroundColor: colors.barBg,
              borderColor: colors.border,
              shadowColor: colors.shadow,
            },
          ]}
        >
          <View style={styles.clipMask}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
            >
              {/* Home */}
              <Pressable
                onPress={() => router.replace("/(tabs)")}
                style={({ pressed }) => [
                  styles.tabItem,
                  isHome
                    ? [
                        styles.tabItemActive,
                        {
                          backgroundColor: colors.primary,
                          borderColor: colors.barBg,
                          shadowColor: colors.primary,
                        },
                      ]
                    : { backgroundColor: "transparent" },
                  pressed && { opacity: 0.8 },
                ]}
                accessibilityRole="tab"
                accessibilityState={{ selected: isHome }}
                accessibilityLabel="Home"
              >
                <Ionicons
                  name={isHome ? "home" : "home-outline"}
                  size={20}
                  color={isHome ? colors.primaryText : colors.muted}
                />
                <Text
                  style={[
                    styles.tabLabel,
                    { color: isHome ? colors.primaryText : colors.muted },
                  ]}
                  numberOfLines={1}
                >
                  Home
                </Text>
              </Pressable>

              {/* Explore */}
              <Pressable
                onPress={() => router.replace("/(tabs)/explore")}
                style={({ pressed }) => [
                  styles.tabItem,
                  isExplore
                    ? [
                        styles.tabItemActive,
                        {
                          backgroundColor: colors.primary,
                          borderColor: colors.barBg,
                          shadowColor: colors.primary,
                        },
                      ]
                    : { backgroundColor: "transparent" },
                  pressed && { opacity: 0.8 },
                ]}
                accessibilityRole="tab"
                accessibilityState={{ selected: isExplore }}
                accessibilityLabel="Explore"
              >
                <Ionicons
                  name={isExplore ? "compass" : "compass-outline"}
                  size={20}
                  color={isExplore ? colors.primaryText : colors.muted}
                />
                <Text
                  style={[
                    styles.tabLabel,
                    { color: isExplore ? colors.primaryText : colors.muted },
                  ]}
                  numberOfLines={1}
                >
                  Explore
                </Text>
              </Pressable>

              {/* Ação central: Divulgar (pronta para asset autoral do Projeto X) */}
              <Pressable
                onPress={() => void handlePublishAction()}
                style={({ pressed }) => [
                  styles.actionBtn,
                  {
                    backgroundColor: isPublish
                      ? colors.primary
                      : colors.inactivePill,
                    borderColor: isPublish ? colors.barBg : colors.border,
                    shadowColor: colors.primary,
                    transform: [
                      { translateY: isPublish ? -2 : 0 },
                      { scale: pressed ? 0.94 : 1 },
                    ],
                  },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: isPublish }}
                accessibilityLabel="Publicar divulgação"
              >
                {/* Troque por <Image source={require("@/assets/images/tab-fab-x.png")} ... /> quando tiver o asset */}
                <Ionicons
                  name="add"
                  size={28}
                  color={isPublish ? colors.primaryText : colors.primary}
                />
              </Pressable>

              {/* Perfil */}
              <Pressable
                onPress={handleProfileTab}
                style={({ pressed }) => [
                  styles.tabItem,
                  isProfile
                    ? [
                        styles.tabItemActive,
                        {
                          backgroundColor: colors.primary,
                          borderColor: colors.barBg,
                          shadowColor: colors.primary,
                        },
                      ]
                    : { backgroundColor: "transparent" },
                  pressed && { opacity: 0.8 },
                ]}
                accessibilityRole="tab"
                accessibilityState={{ selected: isProfile }}
                accessibilityLabel="Perfil"
              >
                <Ionicons
                  name={isProfile ? "person" : "person-outline"}
                  size={20}
                  color={isProfile ? colors.primaryText : colors.muted}
                />
                <Text
                  style={[
                    styles.tabLabel,
                    { color: isProfile ? colors.primaryText : colors.muted },
                  ]}
                  numberOfLines={1}
                >
                  Perfil
                </Text>
              </Pressable>

              {/* Config */}
              <Pressable
                onPress={() => router.push("/settings")}
                style={({ pressed }) => [
                  styles.tabItem,
                  isSettings
                    ? [
                        styles.tabItemActive,
                        {
                          backgroundColor: colors.primary,
                          borderColor: colors.barBg,
                          shadowColor: colors.primary,
                        },
                      ]
                    : { backgroundColor: "transparent" },
                  pressed && { opacity: 0.8 },
                ]}
                accessibilityRole="tab"
                accessibilityState={{ selected: isSettings }}
                accessibilityLabel="Configurações"
              >
                <Ionicons
                  name={isSettings ? "settings" : "settings-outline"}
                  size={20}
                  color={isSettings ? colors.primaryText : colors.muted}
                />
                <Text
                  style={[
                    styles.tabLabel,
                    { color: isSettings ? colors.primaryText : colors.muted },
                  ]}
                  numberOfLines={1}
                >
                  Config
                </Text>
              </Pressable>
            </ScrollView>

            <LinearGradient
              pointerEvents="none"
              colors={[colors.fadeStart, colors.fadeEnd]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.edgeFadeLeft}
            />

            <LinearGradient
              pointerEvents="none"
              colors={[colors.fadeEnd, colors.fadeStart]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.edgeFadeRight}
            />
          </View>
        </View>
      </View>

      <AuthModal
        visible={authVisible}
        contextLabel={
          authTarget === "publish" ? "Divulgar no Projeto X" : "Seu perfil"
        }
        colors={{
          bg: colors.barBg,
          card: colors.inactivePill,
          border: colors.border,
          text: colors.text,
          muted: colors.muted,
          primary: colors.primary,
          primaryText: colors.primaryText,
        }}
        onClose={() => setAuthVisible(false)}
        onAuthenticated={() => {
          setAuthVisible(false);
          if (authTarget === "publish") {
            router.push("/publish");
          } else {
            router.push({ pathname: "/profile", params: { focus: "events" } });
          }
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    alignItems: "center",
  },
  bar: {
    width: "100%",
    maxWidth: 460,
    height: 68,
    borderRadius: 999,
    borderWidth: 1,
    overflow: "visible",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
    elevation: 10,
  },
  clipMask: {
    flex: 1,
    borderRadius: 999,
    overflow: "hidden",
    position: "relative",
  },
  scrollContent: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 22,
    gap: 6,
  },
  tabItem: {
    minWidth: 74,
    height: 50,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  tabItemActive: {
    height: 52,
    transform: [{ translateY: -2 }],
    borderWidth: 2,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: "800",
  },
  actionBtn: {
    width: 50,
    height: 50,
    borderRadius: 999,
    borderWidth: 1.5,
    marginHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  edgeFadeLeft: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: 30,
    borderTopLeftRadius: 999,
    borderBottomLeftRadius: 999,
  },
  edgeFadeRight: {
    position: "absolute",
    top: 0,
    bottom: 0,
    right: 0,
    width: 30,
    borderTopRightRadius: 999,
    borderBottomRightRadius: 999,
  },
});