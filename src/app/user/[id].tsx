import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AuthModal } from "../../components/AuthModal";
import { supabase } from "../../lib/supabase";
import { useThemePreference } from "../../lib/theme-preference";

const palette = {
  light: {
    bg: "#FFFFFF",
    card: "#F4F8FF",
    surface: "#EAF1FF",
    border: "#D6E4FF",
    text: "#0B192C",
    muted: "#4B6382",
    primary: "#1D63ED",
    primaryText: "#FFFFFF",
    backdrop: "rgba(11, 25, 44, 0.55)",
    handle: "#CBD5E1",
  },
  dark: {
    bg: "#05080F",
    card: "#0C1424",
    surface: "#12203A",
    border: "#1E3252",
    text: "#F3F7FF",
    muted: "#9BB0CE",
    primary: "#3B82F6",
    primaryText: "#05080F",
    backdrop: "rgba(0, 0, 0, 0.72)",
    handle: "#334155",
  },
};

const GRID_COLUMNS = 3;
const GRID_GAP = 4;
const HORIZONTAL_PADDING = 20;

interface PublicProfile {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

interface UserEventItem {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  starts_at: string;
  created_at: string;
  status: string;
  places?: { name: string } | { name: string }[] | null;
}

function getInitials(name?: string | null, username?: string | null): string {
  const source = name?.trim() || username?.trim() || "PX";
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getPlaceLabel(eventItem: UserEventItem): string {
  const label = Array.isArray(eventItem.places)
    ? eventItem.places[0]?.name
    : eventItem.places?.name;
  return label ?? "Praia Grande";
}

export default function UserProfileScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const targetUserId = typeof id === "string" ? id : "";

  const scheme = useThemePreference().resolvedTheme === "dark" ? "dark" : "light";
  const colors = palette[scheme];

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [events, setEvents] = useState<UserEventItem[]>([]);
  const [recruitersCount, setRecruitersCount] = useState(0);
  const [recruitingCount, setRecruitingCount] = useState(0);
  const [isRecruited, setIsRecruited] = useState(false);
  const [togglingRecruit, setTogglingRecruit] = useState(false);
  const [authVisible, setAuthVisible] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<UserEventItem | null>(
    null,
  );

  const tileSize = Math.floor(
    (width - HORIZONTAL_PADDING * 2 - GRID_GAP * (GRID_COLUMNS - 1)) /
      GRID_COLUMNS,
  );

  const loadUserProfile = useCallback(
    async (isRefresh = false) => {
      if (!targetUserId) {
        setNotFound(true);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();
      const viewerId = session?.user?.id ?? null;
      setCurrentUserId(viewerId);

      const [
        { data: profileData, error: profileError },
        { data: eventsData },
        { count: recruitersTotal },
        { count: recruitingTotal },
        myRecruitRes,
      ] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, display_name, username, avatar_url")
          .eq("id", targetUserId)
          .maybeSingle(),
        supabase
          .from("events")
          .select(
            "id, title, description, image_url, starts_at, created_at, status, places(name)",
          )
          .eq("author_id", targetUserId)
          .order("created_at", { ascending: false }),
        supabase
          .from("profile_recruits")
          .select("*", { count: "exact", head: true })
          .eq("target_id", targetUserId),
        supabase
          .from("profile_recruits")
          .select("*", { count: "exact", head: true })
          .eq("recruiter_id", targetUserId),
        viewerId && viewerId !== targetUserId
          ? supabase
              .from("profile_recruits")
              .select("id")
              .eq("recruiter_id", viewerId)
              .eq("target_id", targetUserId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      if (profileError || !profileData) {
        setProfile(null);
        setEvents([]);
        setRecruitersCount(0);
        setRecruitingCount(0);
        setIsRecruited(false);
        setNotFound(true);
      } else {
        setProfile(profileData as PublicProfile);
        setEvents((eventsData ?? []) as UserEventItem[]);
        setRecruitersCount(recruitersTotal ?? 0);
        setRecruitingCount(recruitingTotal ?? 0);
        setIsRecruited(Boolean(myRecruitRes?.data));
        setNotFound(false);
      }

      setLoading(false);
      setRefreshing(false);
    },
    [targetUserId],
  );

  useEffect(() => {
    void loadUserProfile(false);
  }, [loadUserProfile]);

  async function handleToggleRecruit() {
    if (!targetUserId || togglingRecruit) return;

    let uid = currentUserId;
    if (!uid) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      uid = session?.user?.id ?? null;
      setCurrentUserId(uid);
    }

    if (!uid) {
      setAuthVisible(true);
      return;
    }

    if (uid === targetUserId) return;

    const prevRecruited = isRecruited;
    const prevCount = recruitersCount;

    setTogglingRecruit(true);
    setIsRecruited(!prevRecruited);
    setRecruitersCount(Math.max(0, prevCount + (prevRecruited ? -1 : 1)));

    const { error } = prevRecruited
      ? await supabase
          .from("profile_recruits")
          .delete()
          .eq("recruiter_id", uid)
          .eq("target_id", targetUserId)
      : await supabase
          .from("profile_recruits")
          .insert({ recruiter_id: uid, target_id: targetUserId });

    if (error) {
      setIsRecruited(prevRecruited);
      setRecruitersCount(prevCount);
    }

    setTogglingRecruit(false);
  }

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.bg }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const displayName = profile?.display_name?.trim() || "Morador de PG";
  const username = profile?.username?.trim() || "";
  const isOwnProfile = Boolean(currentUserId && currentUserId === targetUserId);

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.bg }]}
      edges={["top"]}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadUserProfile(true)}
            tintColor={colors.primary}
          />
        }
      >
        {/* Barra superior simples com voltar */}
        <View style={styles.topBar}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            style={({ pressed }) => [
              styles.backBtn,
              { backgroundColor: colors.card, borderColor: colors.border },
              pressed && { opacity: 0.75 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Voltar"
          >
            <Text style={[styles.backText, { color: colors.text }]}>
              ← Voltar
            </Text>
          </Pressable>
        </View>

        {notFound ? (
          <View style={styles.emptyState}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Perfil não encontrado
            </Text>
            <Text style={[styles.sectionBody, { color: colors.muted }]}>
              Esse usuário não existe ou não está disponível no momento.
            </Text>
          </View>
        ) : (
          <>
            {/* Cabeçalho do perfil */}
            <View style={styles.headerBlock}>
              <View style={styles.headerRow}>
                {profile?.avatar_url ? (
                  <Image
                    source={{ uri: profile.avatar_url }}
                    style={[
                      styles.avatarImage,
                      { backgroundColor: colors.card },
                    ]}
                  />
                ) : (
                  <View
                    style={[styles.avatar, { backgroundColor: colors.primary }]}
                  >
                    <Text
                      style={[styles.avatarText, { color: colors.primaryText }]}
                    >
                      {getInitials(displayName, username)}
                    </Text>
                  </View>
                )}

                <View style={styles.identity}>
                  <Text
                    style={[styles.name, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {displayName}
                  </Text>
                  {!!username && (
                    <Text
                      style={[styles.handleText, { color: colors.primary }]}
                      numberOfLines={1}
                    >
                      @{username}
                    </Text>
                  )}
                </View>

                {!isOwnProfile && (
                  <Pressable
                    onPress={() => void handleToggleRecruit()}
                    disabled={togglingRecruit}
                    hitSlop={6}
                    style={({ pressed }) => [
                      styles.recruitBtn,
                      {
                        backgroundColor: isRecruited
                          ? colors.primary
                          : "transparent",
                        borderColor: colors.primary,
                        opacity: pressed || togglingRecruit ? 0.8 : 1,
                      },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={
                      isRecruited
                        ? `Cancelar recrutamento de ${displayName}`
                        : `Recrutar ${displayName}`
                    }
                  >
                    <Text
                      style={[
                        styles.recruitBtnText,
                        {
                          color: isRecruited
                            ? colors.primaryText
                            : colors.primary,
                        },
                      ]}
                    >
                      {isRecruited ? "Recrutado" : "Recrutar"}
                    </Text>
                  </Pressable>
                )}
              </View>

              <View style={styles.statsRow}>
                <View style={styles.statInline}>
                  <Text style={[styles.statValue, { color: colors.text }]}>
                    {events.length}
                  </Text>
                  <Text style={[styles.statLabel, { color: colors.muted }]}>
                    {events.length === 1 ? "divulgação" : "divulgações"}
                  </Text>
                </View>

                <View style={styles.statInline}>
                  <Text style={[styles.statValue, { color: colors.text }]}>
                    {recruitersCount}
                  </Text>
                  <Text style={[styles.statLabel, { color: colors.muted }]}>
                    {recruitersCount === 1 ? "recrutador" : "Recrutações"}
                  </Text>
                </View>

                <View style={styles.statInline}>
                  <Text style={[styles.statValue, { color: colors.text }]}>
                    {recruitingCount}
                  </Text>
                  <Text style={[styles.statLabel, { color: colors.muted }]}>
                    {recruitingCount === 1 ? "recrutação" : "Recrutas"}
                  </Text>
                </View>
              </View>
            </View>

            {/* Grade de divulgações */}
            <View style={styles.sectionContent}>
              {events.length === 0 ? (
                <View style={styles.emptyState}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    Nenhuma divulgação ainda
                  </Text>
                  <Text style={[styles.sectionBody, { color: colors.muted }]}>
                    Esse perfil ainda não publicou eventos no Projeto X.
                  </Text>
                </View>
              ) : (
                <View style={styles.grid}>
                  {events.map((ev) => (
                    <Pressable
                      key={ev.id}
                      onPress={() => setSelectedEvent(ev)}
                      style={({ pressed }) => [
                        styles.gridTile,
                        {
                          width: tileSize,
                          height: tileSize * 1.25,
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Abrir detalhes de ${ev.title}`}
                    >
                      {ev.image_url ? (
                        <Image
                          source={{ uri: ev.image_url }}
                          style={StyleSheet.absoluteFill}
                          resizeMode="cover"
                        />
                      ) : (
                        <View style={styles.gridFallback}>
                          <Text
                            style={[
                              styles.gridFallbackText,
                              { color: colors.muted },
                            ]}
                            numberOfLines={3}
                          >
                            {ev.title}
                          </Text>
                        </View>
                      )}

                      <View style={styles.gridOverlay}>
                        <Text
                          style={styles.gridOverlayTitle}
                          numberOfLines={1}
                        >
                          {ev.title}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* Bottom Sheet: Detalhes da divulgação (somente leitura) */}
      <Modal
        visible={selectedEvent !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedEvent(null)}
      >
        <View
          style={[styles.sheetBackdrop, { backgroundColor: colors.backdrop }]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setSelectedEvent(null)}
          />

          {selectedEvent && (
            <View
              style={[
                styles.sheetContainer,
                {
                  backgroundColor: colors.bg,
                  borderTopColor: colors.border,
                },
              ]}
            >
              <View
                style={[styles.sheetHandle, { backgroundColor: colors.handle }]}
              />

              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.sheetScroll}
              >
                {selectedEvent.image_url && (
                  <Image
                    source={{ uri: selectedEvent.image_url }}
                    style={[
                      styles.sheetImage,
                      { backgroundColor: colors.card },
                    ]}
                    resizeMode="cover"
                  />
                )}

                <Text
                  style={[styles.sheetTitle, { color: colors.text }]}
                  numberOfLines={3}
                >
                  {selectedEvent.title || getPlaceLabel(selectedEvent)}
                </Text>

                {!!selectedEvent.description && (
                  <Text style={[styles.sheetDesc, { color: colors.muted }]}>
                    {selectedEvent.description}
                  </Text>
                )}

                <Text style={[styles.sheetMeta, { color: colors.muted }]}>
                  {getPlaceLabel(selectedEvent)} •{" "}
                  {new Date(
                    selectedEvent.created_at || selectedEvent.starts_at,
                  ).toLocaleString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </Text>
              </ScrollView>

              <View
                style={[
                  styles.sheetActions,
                  { borderTopColor: colors.border },
                ]}
              >
                <Pressable
                  onPress={() => setSelectedEvent(null)}
                  style={[
                    styles.sheetCloseBtn,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.sheetCloseText,
                      { color: colors.primaryText },
                    ]}
                  >
                    Fechar
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>
      </Modal>

      <AuthModal
        visible={authVisible}
        contextLabel={displayName}
        colors={colors}
        onClose={() => setAuthVisible(false)}
        onAuthenticated={() => {
          setAuthVisible(false);
          void loadUserProfile(true);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  container: {
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingTop: 14,
    paddingBottom: 96,
    gap: 20,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
  },
  backBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  backText: {
    fontSize: 13,
    fontWeight: "800",
  },
  headerBlock: {
    gap: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 999,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarImage: {
    width: 60,
    height: 60,
    borderRadius: 999,
  },
  avatarText: {
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  identity: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontSize: 21,
    fontWeight: "900",
  },
  handleText: {
    fontSize: 13,
    fontWeight: "700",
  },
  recruitBtn: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  recruitBtnText: {
    fontSize: 13,
    fontWeight: "800",
  },
  statsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 16,
  },
  statInline: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  statValue: {
    fontSize: 18,
    fontWeight: "900",
  },
  statLabel: {
    fontSize: 14,
    fontWeight: "600",
  },
  sectionContent: {
    gap: 10,
    paddingVertical: 4,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: "800",
  },
  sectionBody: {
    fontSize: 14,
    lineHeight: 21,
  },
  emptyState: {
    gap: 8,
    paddingVertical: 12,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: GRID_GAP,
  },
  gridTile: {
    borderRadius: 10,
    borderWidth: 1,
    overflow: "hidden",
    justifyContent: "flex-end",
  },
  gridFallback: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
    padding: 8,
  },
  gridFallbackText: {
    fontSize: 12,
    fontWeight: "700",
    textAlign: "center",
  },
  gridOverlay: {
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    paddingHorizontal: 6,
    paddingVertical: 5,
  },
  gridOverlayTitle: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheetContainer: {
    maxHeight: "86%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingTop: 10,
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 14,
  },
  sheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 999,
    alignSelf: "center",
  },
  sheetScroll: {
    gap: 12,
    paddingBottom: 6,
  },
  sheetImage: {
    width: "100%",
    height: 260,
    borderRadius: 16,
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: "900",
  },
  sheetDesc: {
    fontSize: 14,
    lineHeight: 21,
  },
  sheetMeta: {
    fontSize: 13,
    fontWeight: "600",
  },
  sheetActions: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 12,
    borderTopWidth: 1,
  },
  sheetCloseBtn: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetCloseText: {
    fontSize: 14,
    fontWeight: "800",
  },
});