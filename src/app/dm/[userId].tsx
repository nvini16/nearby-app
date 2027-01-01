import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { AuthModal } from "../../components/AuthModal";
import {
  type AnchorRect,
  MessageArcMenu,
} from "../../components/MessageArcMenu";
import { SwipeableMessageRow } from "../../components/SwipeableMessageRow";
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
    incomingBg: "#EAF1FF",
  },
  dark: {
    bg: "#05080F",
    card: "#0C1424",
    border: "#1E3252",
    text: "#F3F7FF",
    muted: "#9BB0CE",
    primary: "#3B82F6",
    primaryText: "#05080F",
    incomingBg: "#111D33",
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
  pending?: boolean;
  reply_to_id?: string | null;
  reply_to_sender_id?: string | null;
  reply_to_content?: string | null;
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

export default function DmThreadScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { resolvedTheme } = useThemePreference();
  const colors = palette[resolvedTheme];

  const params = useLocalSearchParams<{ userId?: string; name?: string }>();
  const targetUserId = typeof params.userId === "string" ? params.userId : "";
  const initialName = typeof params.name === "string" ? params.name : "Recruta";

  const listRef = useRef<FlatList<DirectMessageRow>>(null);

  const bubbleRefs = useRef<Record<string, View | null>>({});
  const [arcTarget, setArcTarget] = useState<{
    message: DirectMessageRow;
    rect: AnchorRect;
  } | null>(null);
  const [replyTo, setReplyTo] = useState<DirectMessageRow | null>(null);

  const [userId, setUserId] = useState<string | null>(null);
  const [authVisible, setAuthVisible] = useState(false);
  const [peer, setPeer] = useState<ProfileMeta>({
    id: targetUserId,
    label: initialName,
    display_name: null,
    username: null,
    avatar_url: null,
  });

  const [messages, setMessages] = useState<DirectMessageRow[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const markIncomingAsRead = useCallback(
    async (uid: string, messageIds?: string[]) => {
      if (!uid || !targetUserId) return;

      let query = supabase
        .from("direct_messages")
        .update({ read_at: new Date().toISOString() })
        .eq("sender_id", targetUserId)
        .eq("recipient_id", uid)
        .is("read_at", null);

      if (messageIds && messageIds.length > 0) {
        query = query.in("id", messageIds);
      }

      const { data } = await query.select("id, read_at");
      if (!data || data.length === 0) return;

      const readMap = new Map<string, string | null>();
      for (const row of data as Array<{ id: string; read_at: string | null }>) {
        readMap.set(row.id, row.read_at);
      }

      setMessages((prev) =>
        prev.map((m) =>
          readMap.has(m.id) ? { ...m, read_at: readMap.get(m.id) ?? null } : m,
        ),
      );
    },
    [targetUserId],
  );

  const loadThread = useCallback(async () => {
    if (!targetUserId) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const uid = sessionData.session?.user?.id ?? null;
      setUserId(uid);

      const { data: profileData } = await supabase
        .from("profiles")
        .select("id, username, display_name, avatar_url")
        .eq("id", targetUserId)
        .maybeSingle();

      if (profileData) {
        setPeer(
          toProfileMeta(
            profileData as {
              id: string;
              username?: string | null;
              display_name?: string | null;
              avatar_url?: string | null;
            },
          ),
        );
      }

      if (!uid) {
        setMessages([]);
        setErrorMsg("Entre na sua conta para conversar.");
        return;
      }

      const { data, error } = await supabase
        .from("direct_messages")
        .select(
          "id, sender_id, recipient_id, content, created_at, read_at, reply_to_id, reply_to_sender_id, reply_to_content",
        )
        .or(
          `and(sender_id.eq.${uid},recipient_id.eq.${targetUserId}),and(sender_id.eq.${targetUserId},recipient_id.eq.${uid})`,
        )
        .order("created_at", { ascending: true })
        .limit(150);

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      const rows = (data as DirectMessageRow[]) ?? [];
      setMessages(rows);

      const unreadIds = rows
        .filter((m) => m.recipient_id === uid && !m.read_at)
        .map((m) => m.id);
      if (unreadIds.length > 0) {
        void markIncomingAsRead(uid, unreadIds);
      }
    } finally {
      setLoading(false);
    }
  }, [markIncomingAsRead, targetUserId]);

  useEffect(() => {
    void loadThread();
  }, [loadThread]);

  // Realtime para novas mensagens e atualizações de read_at
  useEffect(() => {
    if (!userId || !targetUserId) return;

    const channel = supabase
      .channel(`dm-thread-${userId}-${targetUserId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "direct_messages",
          filter: `recipient_id=eq.${userId}`,
        },
        (payload) => {
          const incoming = payload.new as DirectMessageRow;
          if (incoming.sender_id !== targetUserId) return;

          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming],
          );
          void markIncomingAsRead(userId, [incoming.id]);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "direct_messages",
          filter: `sender_id=eq.${userId}`,
        },
        (payload) => {
          const incoming = payload.new as DirectMessageRow;
          if (incoming.recipient_id !== targetUserId) return;

          setMessages((prev) => {
            const withoutTemp = prev.filter(
              (m) =>
                !(
                  m.pending &&
                  m.sender_id === incoming.sender_id &&
                  m.content === incoming.content
                ),
            );
            if (withoutTemp.some((m) => m.id === incoming.id)) {
              return withoutTemp;
            }
            return [...withoutTemp, incoming];
          });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "direct_messages",
          filter: `sender_id=eq.${userId}`,
        },
        (payload) => {
          const updated = payload.new as DirectMessageRow;
          if (updated.recipient_id !== targetUserId) return;

          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)),
          );
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [markIncomingAsRead, targetUserId, userId]);

  useEffect(() => {
    if (messages.length === 0) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: true });
    }, 80);
    return () => clearTimeout(timer);
  }, [messages.length]);

  const canSend = useMemo(
    () => Boolean(targetUserId && draft.trim().length > 0 && !sending),
    [draft, sending, targetUserId],
  );

  async function handleSend() {
    const content = draft.trim();
    if (!content || !targetUserId || sending) return;

    let uid = userId;
    if (!uid) {
      const { data } = await supabase.auth.getSession();
      uid = data.session?.user?.id ?? null;
      setUserId(uid);
    }

    if (!uid) {
      setAuthVisible(true);
      return;
    }

    if (uid === targetUserId) {
      setErrorMsg("Não é possível enviar DM para si mesmo.");
      return;
    }

    const activeReply = replyTo;
    const tempId = `temp-dm-${Date.now()}`;
    const optimistic: DirectMessageRow = {
      id: tempId,
      sender_id: uid,
      recipient_id: targetUserId,
      content,
      created_at: new Date().toISOString(),
      read_at: null,
      pending: true,
      reply_to_id: activeReply?.id ?? null,
      reply_to_sender_id: activeReply?.sender_id ?? null,
      reply_to_content: activeReply?.content ?? null,
    };

    setDraft("");
    setReplyTo(null);
    setErrorMsg(null);
    setSending(true);
    setMessages((prev) => [...prev, optimistic]);

    try {
      const { data, error } = await supabase
        .from("direct_messages")
        .insert({
          sender_id: uid,
          recipient_id: targetUserId,
          content,
          reply_to_id: activeReply?.id ?? null,
          reply_to_sender_id: activeReply?.sender_id ?? null,
          reply_to_content: activeReply?.content ?? null,
        })
        .select(
          "id, sender_id, recipient_id, content, created_at, read_at, reply_to_id, reply_to_sender_id, reply_to_content",
        )
        .single();
      if (error) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setDraft(content);
        setErrorMsg(error.message);
        return;
      }

      const saved = data as DirectMessageRow;
      setMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== tempId);
        if (filtered.some((m) => m.id === saved.id)) return filtered;
        return [...filtered, saved];
      });
    } finally {
      setSending(false);
    }
  }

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
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Voltar"
        >
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </Pressable>

        <Pressable
          onPress={() =>
            router.push({
              pathname: "/profile/[id]",
              params: {
                id: peer.id,
                ...(peer.username ? { username: peer.username } : {}),
              },
            } as never)
          }
          style={styles.headerTrigger}
        >
          {peer.avatar_url ? (
            <Image source={{ uri: peer.avatar_url }} style={styles.avatar} />
          ) : (
            <View
              style={[
                styles.avatarFallback,
                { backgroundColor: `${colors.primary}20` },
              ]}
            >
              <Text style={[styles.initials, { color: colors.primary }]}>
                {getInitials(peer.label)}
              </Text>
            </View>
          )}

          <View style={styles.flex}>
            <Text
              style={[styles.headerTitle, { color: colors.text }]}
              numberOfLines={1}
            >
              {peer.display_name || peer.label}
            </Text>
            {peer.username && (
              <Text style={[styles.headerSubtitle, { color: colors.muted }]}>
                @{peer.username}
              </Text>
            )}
          </View>
        </Pressable>
      </View>

      {/* Mensagens */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={0}
      >
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : !userId ? (
          <View style={styles.center}>
            <Text style={[styles.emptyText, { color: colors.muted }]}>
              {errorMsg ?? "Entre na sua conta para conversar."}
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
            ref={listRef}
            style={styles.flex}
            data={messages}
            keyExtractor={(item) => item.id}
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Text style={[styles.emptyText, { color: colors.muted }]}>
                  Nenhuma mensagem ainda. Mande o primeiro oi!
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const isMine = item.sender_id === userId;
              return (
                <View
                  style={isMine ? styles.bubbleRowMine : styles.bubbleRowOther}
                >
                  <SwipeableMessageRow
                    isMine={isMine}
                    accentColor={colors.primary}
                    onReply={() => setReplyTo(item)}
                  >
                    <Pressable
                      onLongPress={() => {
                        bubbleRefs.current[item.id]?.measureInWindow(
                          (x, y, width, height) => {
                            setArcTarget({
                              message: item,
                              rect: { x, y, width, height },
                            });
                          },
                        );
                      }}
                      delayLongPress={220}
                    >
                      <View
                        ref={(el) => {
                          bubbleRefs.current[item.id] = el;
                        }}
                        collapsable={false}
                        style={[
                          styles.bubble,
                          isMine
                            ? [styles.bubbleMine, { backgroundColor: colors.primary }]
                            : [
                              styles.bubbleOther,
                              {
                                backgroundColor: colors.incomingBg,
                                borderColor: colors.border,
                              },
                            ],
                          item.pending && { opacity: 0.7 },
                        ]}
                      >
                        {item.reply_to_content && (
                          <View
                            style={[
                              styles.quoteBox,
                              {
                                backgroundColor: isMine
                                  ? "rgba(255,255,255,0.16)"
                                  : "rgba(29,99,237,0.08)",
                                borderLeftColor: isMine
                                  ? colors.primaryText
                                  : colors.primary,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.quoteAuthor,
                                {
                                  color: isMine
                                    ? colors.primaryText
                                    : colors.primary,
                                },
                              ]}
                              numberOfLines={1}
                            >
                              {item.reply_to_sender_id === userId
                                ? "Você"
                                : peer.label}
                            </Text>
                            <Text
                              style={[
                                styles.quoteText,
                                {
                                  color: isMine
                                    ? `${colors.primaryText}D9`
                                    : colors.muted,
                                },
                              ]}
                              numberOfLines={1}
                            >
                              {item.reply_to_content}
                            </Text>
                          </View>
                        )}

                        <Text
                          style={[
                            styles.messageText,
                            { color: isMine ? colors.primaryText : colors.text },
                          ]}
                        >
                          {item.content}
                        </Text>

                        <View style={styles.metaRow}>
                          <Text
                            style={[
                              styles.timeText,
                              {
                                color: isMine
                                  ? `${colors.primaryText}CC`
                                  : colors.muted,
                              },
                            ]}
                          >
                            {item.pending
                              ? "Enviando..."
                              : formatTime(item.created_at)}
                          </Text>
                          {isMine && !item.pending && (
                            <Ionicons
                              name={item.read_at ? "checkmark-done" : "checkmark"}
                              size={13}
                              color={
                                item.read_at
                                  ? colors.primaryText
                                  : `${colors.primaryText}99`
                              }
                            />
                          )}
                        </View>
                      </View>
                    </Pressable>
                  </SwipeableMessageRow>
                </View>
              );
            }}
          />
        )}

        {Boolean(errorMsg) && Boolean(userId) && (
          <Text style={styles.errorBanner} numberOfLines={2}>
            {errorMsg}
          </Text>
        )}

        {Boolean(userId) && replyTo && (
          <View
            style={[
              styles.replyBanner,
              {
                backgroundColor: colors.card,
                borderTopColor: colors.border,
              },
            ]}
          >
            <View style={styles.flex}>
              <Text style={[styles.replyLabel, { color: colors.primary }]}>
                Respondendo a{" "}
                {replyTo.sender_id === userId ? "Você" : peer.label}
              </Text>
              <Text
                style={[styles.replyText, { color: colors.muted }]}
                numberOfLines={1}
              >
                {replyTo.content}
              </Text>
            </View>
            <Pressable onPress={() => setReplyTo(null)} hitSlop={8}>
              <Ionicons name="close" size={18} color={colors.muted} />
            </Pressable>
          </View>
        )}

        {/* Composer */}
        {Boolean(userId) && (
          <View
            style={[
              styles.composerWrap,
              {
                backgroundColor: colors.card,
                borderTopColor: colors.border,
                paddingBottom:
                  keyboardHeight > 0 ? 10 : Math.max(insets.bottom, 10),
              },
            ]}
          >
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={`Mensagem para ${peer.label}...`}
              placeholderTextColor={colors.muted}
              multiline
              maxLength={1000}
              style={[
                styles.composerInput,
                {
                  backgroundColor: colors.bg,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            <Pressable
              onPress={() => void handleSend()}
              disabled={!canSend}
              style={[
                styles.sendBtn,
                { backgroundColor: canSend ? colors.primary : colors.border },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Enviar mensagem"
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.primaryText} />
              ) : (
                <Ionicons
                  name="send"
                  size={18}
                  color={canSend ? colors.primaryText : colors.muted}
                />
              )}
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>

      <MessageArcMenu
        visible={Boolean(arcTarget)}
        anchor={arcTarget?.rect ?? null}
        isMine={arcTarget?.message.sender_id === userId}
        colors={colors}
        messageContent={arcTarget?.message.content ?? ""}
        hasDraftToPaste={Boolean(draft.trim())}
        onClose={() => setArcTarget(null)}
        onSelectEmoji={(emoji) => {
          // plugar persistência/estado de reação aqui
          console.log("DM emoji:", arcTarget?.message.id, emoji);
        }}
        onPasteToDraft={(text) =>
          setDraft((prev) => (prev ? `${prev} ${text}` : text))
        }
        onReply={() => {
          if (arcTarget) setReplyTo(arcTarget.message);
        }}
      />

      <AuthModal
        visible={authVisible}
        contextLabel="Entrar para enviar mensagens diretas"
        colors={colors}
        onClose={() => setAuthVisible(false)}
        onAuthenticated={() => {
          setAuthVisible(false);
          void loadThread();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTrigger: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: { width: 38, height: 38, borderRadius: 999 },
  avatarFallback: {
    width: 38,
    height: 38,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  initials: { fontSize: 13, fontWeight: "900" },
  headerTitle: { fontSize: 16, fontWeight: "800" },
  headerSubtitle: { fontSize: 11, fontWeight: "600" },
  listContent: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 16, gap: 8 },
  emptyWrap: { paddingVertical: 40, alignItems: "center" },
  emptyText: { fontSize: 13, fontWeight: "600", textAlign: "center" },
  bubble: { maxWidth: "82%", borderRadius: 16, paddingHorizontal: 13, paddingVertical: 9, gap: 4 },
  bubbleMine: { alignSelf: "flex-end" },
  bubbleOther: { alignSelf: "flex-start", borderWidth: 1 },
  messageText: { fontSize: 14, lineHeight: 20, fontWeight: "500" },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4 },
  timeText: { fontSize: 10, fontWeight: "600" },
  errorBanner: { color: "#EF4444", fontSize: 12, fontWeight: "700", paddingHorizontal: 16, paddingBottom: 6 },
  composerWrap: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  composerInput: {
    flex: 1,
    minHeight: 42,
    maxHeight: 116,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 14,
    fontWeight: "500",
  },
  sendBtn: { width: 42, height: 42, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  loginBtn: { borderRadius: 12, paddingHorizontal: 20, paddingVertical: 10 },
  loginBtnText: { fontSize: 14, fontWeight: "800" },

  replyBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyLabel: { fontSize: 11, fontWeight: "800" },
  replyText: { fontSize: 12, fontWeight: "500" },
  quoteBox: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 2,
    gap: 1,
  },
  quoteAuthor: { fontSize: 11, fontWeight: "800" },
  quoteText: { fontSize: 12, fontWeight: "500" },

  bubbleRowMine: { alignSelf: "flex-end", alignItems: "flex-end" },
  bubbleRowOther: { alignSelf: "flex-start", alignItems: "flex-start" },
});