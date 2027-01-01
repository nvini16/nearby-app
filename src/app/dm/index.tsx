import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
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
    border: "#D6E4FF",
    text: "#0B192C",
    muted: "#4B6382",
    primary: "#1D63ED",
    primaryText: "#FFFFFF",
  },
  dark: {
    bg: "#05080F",
    card: "#0C1424",
    border: "#1E3252",
    text: "#F3F7FF",
    muted: "#9BB0CE",
    primary: "#3B82F6",
    primaryText: "#05080F",
  },
};

interface ProfileMeta {
  id: string;
  label: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

interface DirectMessageRow {
  id: string;
  sender_id: string;
  recipient_id: string;
  content: string;
  created_at: string;
  read_at: string | null;
}

interface DmThreadSummary {
  otherUserId: string;
  profile: ProfileMeta;
  lastContent: string;
  lastCreatedAt: string;
  lastIsMine: boolean;
  unreadCount: number;
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "RX";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toProfileMeta(row: {
  id: string;
  username?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
}): ProfileMeta {
  const cleanUser = row.username?.trim().replace(/^@/, "") || null;
  const cleanDisplay = row.display_name?.trim() || null;
  const label = cleanUser ? `@${cleanUser}` : cleanDisplay || "Recruta";
  return {
    id: row.id,
    label,
    display_name: cleanDisplay,
    username: cleanUser,
    avatar_url: row.avatar_url ?? null,
  };
}

export default function DmInboxScreen() {
  const router = useRouter();
  const { resolvedTheme } = useThemePreference();
  const colors = palette[resolvedTheme];

  const [userId, setUserId] = useState<string | null>(null);
  const [authVisible, setAuthVisible] = useState(false);
  const [search, setSearch] = useState("");
  const [threads, setThreads] = useState<DmThreadSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadThreads = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorMsg(null);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const uid = sessionData.session?.user?.id ?? null;
      setUserId(uid);

      if (!uid) {
        setThreads([]);
        return;
      }

      const { data, error } = await supabase
        .from("direct_messages")
        .select("id, sender_id, recipient_id, content, created_at, read_at")
        .or(`sender_id.eq.${uid},recipient_id.eq.${uid}`)
        .order("created_at", { ascending: false })
        .limit(300);

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      const rows = (data as DirectMessageRow[]) ?? [];
      const grouped = new Map<
        string,
        {
          otherUserId: string;
          lastContent: string;
          lastCreatedAt: string;
          lastIsMine: boolean;
          unreadCount: number;
        }
      >();

      for (const row of rows) {
        const isMine = row.sender_id === uid;
        const otherUserId = isMine ? row.recipient_id : row.sender_id;
        if (!otherUserId || otherUserId === uid) continue;

        const existing = grouped.get(otherUserId);
        const unreadIncrement = !isMine && !row.read_at ? 1 : 0;

        if (!existing) {
          grouped.set(otherUserId, {
            otherUserId,
            lastContent: row.content,
            lastCreatedAt: row.created_at,
            lastIsMine: isMine,
            unreadCount: unreadIncrement,
          });
        } else {
          existing.unreadCount += unreadIncrement;
        }
      }

      const otherIds = Array.from(grouped.keys());
      const profileMap: Record<string, ProfileMeta> = {};

      if (otherIds.length > 0) {
        const { data: profilesData } = await supabase
          .from("profiles")
          .select("id, username, display_name, avatar_url")
          .in("id", otherIds);

        for (const row of (profilesData as Array<{
          id: string;
          username?: string | null;
          display_name?: string | null;
          avatar_url?: string | null;
        }>) ?? []) {
          profileMap[row.id] = toProfileMeta(row);
        }
      }

      const list: DmThreadSummary[] = Array.from(grouped.values()).map(
        (item) => ({
          ...item,
          profile: profileMap[item.otherUserId] ?? {
            id: item.otherUserId,
            label: "Recruta",
            display_name: null,
            username: null,
            avatar_url: null,
          },
        }),
      );

      setThreads(list);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadThreads(false);
    }, [loadThreads]),
  );

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^@/, "");
    if (!q) return threads;

    return threads.filter((item) => {
      const name = (item.profile.display_name ?? "").toLowerCase();
      const user = (item.profile.username ?? "").toLowerCase();
      const preview = item.lastContent.toLowerCase();
      return name.includes(q) || user.includes(q) || preview.includes(q);
    });
  }, [search, threads]);

  return (
    <SafeAreaView
      edges={["top"]}
      style={[styles.root, { backgroundColor: colors.bg }]}
    >
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Voltar"
        >
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>

        <Text style={[styles.headerTitle, { color: colors.text }]}>
          Mensagens
        </Text>

        <View style={styles.iconBtn} />
      </View>

      {/* Busca local */}
      <View style={styles.searchWrap}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Ionicons name="search" size={16} color={colors.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Buscar conversa..."
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            style={[styles.searchInput, { color: colors.text }]}
          />
        </View>
      </View>

      {Boolean(errorMsg) && (
        <Text style={styles.errorBanner} numberOfLines={2}>
          {errorMsg}
        </Text>
      )}

      {/* Corpo */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : !userId ? (
        <View style={styles.center}>
          <Text style={[styles.emptyText, { color: colors.muted }]}>
            Entre na sua conta para ver suas mensagens diretas.
          </Text>
          <Pressable
            onPress={() => setAuthVisible(true)}
            style={[styles.loginBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.loginBtnText, { color: colors.primaryText }]}>
              Entrar
            </Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={filteredThreads}
          keyExtractor={(item) => item.otherUserId}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadThreads(true)}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                {search.trim()
                  ? "Nenhuma conversa encontrada."
                  : "Nenhuma conversa direta ainda."}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const hasUnread = item.unreadCount > 0;
            const title = item.profile.display_name || item.profile.label;

            return (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/dm/[userId]",
                    params: {
                      userId: item.otherUserId,
                      name: item.profile.label,
                    },
                  } as never)
                }
                style={[
                  styles.threadRow,
                  {
                    backgroundColor: colors.card,
                    borderColor: hasUnread ? colors.primary : colors.border,
                  },
                ]}
              >
                {item.profile.avatar_url ? (
                  <Image
                    source={{ uri: item.profile.avatar_url }}
                    style={styles.avatar}
                  />
                ) : (
                  <View
                    style={[
                      styles.avatarFallback,
                      { backgroundColor: `${colors.primary}20` },
                    ]}
                  >
                    <Text style={[styles.initials, { color: colors.primary }]}>
                      {getInitials(item.profile.label)}
                    </Text>
                  </View>
                )}

                <View style={styles.threadBody}>
                  <View style={styles.threadTop}>
                    <Text
                      style={[
                        styles.threadName,
                        { color: colors.text },
                        hasUnread && styles.threadNameUnread,
                      ]}
                      numberOfLines={1}
                    >
                      {title}
                    </Text>
                    <Text style={[styles.timeText, { color: colors.muted }]}>
                      {formatTime(item.lastCreatedAt)}
                    </Text>
                  </View>

                  <View style={styles.threadBottom}>
                    <Text
                      style={[
                        styles.previewText,
                        {
                          color: hasUnread ? colors.text : colors.muted,
                          fontWeight: hasUnread ? "700" : "500",
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {item.lastIsMine
                        ? `Você: ${item.lastContent}`
                        : item.lastContent}
                    </Text>

                    {hasUnread && (
                      <View
                        style={[
                          styles.badge,
                          { backgroundColor: colors.primary },
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            { color: colors.primaryText },
                          ]}
                        >
                          {item.unreadCount > 99 ? "99+" : item.unreadCount}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}

      <AuthModal
        visible={authVisible}
        contextLabel="Entrar para acessar suas DMs"
        colors={colors}
        onClose={() => setAuthVisible(false)}
        onAuthenticated={() => {
          setAuthVisible(false);
          void loadThreads(false);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: { fontSize: 17, fontWeight: "800" },
  searchWrap: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 6 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 42,
  },
  searchInput: { flex: 1, fontSize: 14, fontWeight: "500" },
  errorBanner: {
    color: "#EF4444",
    fontSize: 12,
    fontWeight: "700",
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  listContent: { padding: 14, gap: 8, flexGrow: 1 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 12,
  },
  emptyText: { fontSize: 13, fontWeight: "600", textAlign: "center" },
  loginBtn: {
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  loginBtnText: { fontSize: 14, fontWeight: "800" },
  threadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
  },
  avatar: { width: 44, height: 44, borderRadius: 999 },
  avatarFallback: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  initials: { fontSize: 14, fontWeight: "900" },
  threadBody: { flex: 1, gap: 4 },
  threadTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  threadName: { flex: 1, fontSize: 14, fontWeight: "700" },
  threadNameUnread: { fontWeight: "900" },
  timeText: { fontSize: 11, fontWeight: "600" },
  threadBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  previewText: { flex: 1, fontSize: 13 },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 999,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 11, fontWeight: "900" },
});