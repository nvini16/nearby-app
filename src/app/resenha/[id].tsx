import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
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

interface GroupMeta {
  id: string;
  name: string;
  description: string | null;
  avatar_url: string | null;
  created_by: string | null;
  recruits_count: number;
}

interface ProfileMeta {
  id: string;
  label: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

interface MessageRow {
  id: string;
  group_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  pending?: boolean;
}

interface PickedAvatar {
  uri: string;
  mimeType: string;
  ext: string;
  base64?: string | null;
}

type ProfileModalTab = "profile" | "chat";

function base64ToBytes(base64: string) {
  const binary = globalThis.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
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

export default function ResenhaRoomScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { resolvedTheme } = useThemePreference();
  const colors = palette[resolvedTheme];

  const params = useLocalSearchParams<{ id?: string; name?: string }>();
  const groupId = typeof params.id === "string" ? params.id : "";
  const initialName = typeof params.name === "string" ? params.name : "Resenha";

  const listRef = useRef<FlatList<MessageRow>>(null);

  const bubbleRefs = useRef<Record<string, View | null>>({});
  const [arcTarget, setArcTarget] = useState<{
    message: MessageRow;
    rect: AnchorRect;
  } | null>(null);
  const [replyTo, setReplyTo] = useState<MessageRow | null>(null);

  const [userId, setUserId] = useState<string | null>(null);
  const [authVisible, setAuthVisible] = useState(false);
  const [hasAccess, setHasAccess] = useState(false);
  const [sheetProfile, setSheetProfile] = useState<ProfileMeta | null>(null);
  const [profileTab, setProfileTab] = useState<ProfileModalTab>("profile");
  const [dmDraft, setDmDraft] = useState("");
  const [sendingDm, setSendingDm] = useState(false);
  const [dmFeedback, setDmFeedback] = useState<string | null>(null);
  const [dmError, setDmError] = useState<string | null>(null);

  const [group, setGroup] = useState<GroupMeta>({
    id: groupId,
    name: initialName,
    description: null,
    avatar_url: null,
    created_by: null,
    recruits_count: 0,
  });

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

  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, ProfileMeta>>({});
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState(false);

  // Painel expandido do grupo
  const [infoOpen, setInfoOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [pickedAvatar, setPickedAvatar] = useState<PickedAvatar | null>(null);
  const [savingGroup, setSavingGroup] = useState(false);
  const [deletingGroup, setDeletingGroup] = useState(false);
  const [infoError, setInfoError] = useState<string | null>(null);

  // Adicionar membros
  const [memberSearch, setMemberSearch] = useState("");
  const [searchResults, setSearchResults] = useState<ProfileMeta[]>([]);
  const [searchingMembers, setSearchingMembers] = useState(false);
  const [mutatingMemberId, setMutatingMemberId] = useState<string | null>(null);

  const isOwner = Boolean(
    userId && group.created_by && userId === group.created_by,
  );

  useEffect(() => {
    setAvatarError(false);
  }, [group.avatar_url, groupId]);

  const fetchProfiles = useCallback(async (userIds: string[]) => {
    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
    if (uniqueIds.length === 0) return;

    const { data, error } = await supabase
      .from("profiles")
      .select("id, username, display_name, avatar_url")
      .in("id", uniqueIds);

    if (error || !data) return;

    setProfiles((prev) => {
      const next = { ...prev };
      for (const row of data as Array<{
        id: string;
        username?: string | null;
        display_name?: string | null;
        avatar_url?: string | null;
      }>) {
        next[row.id] = toProfileMeta(row);
      }
      return next;
    });
  }, []);

  const loadRoom = useCallback(async () => {
    if (!groupId) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const uid = sessionData.session?.user?.id ?? null;
      setUserId(uid);

      if (!uid) {
        setHasAccess(false);
        setMessages([]);
        setMemberIds([]);
        setErrorMsg("Entre na sua conta para acessar este grupo.");
        return;
      }

      const [groupRes, membersRes] = await Promise.all([
        supabase
          .from("chat_groups")
          .select("id, name, description, avatar_url, created_by")
          .eq("id", groupId)
          .maybeSingle(),
        supabase
          .from("chat_group_members")
          .select("user_id")
          .eq("group_id", groupId),
      ]);

      const ids = Array.from(
        new Set(
          ((membersRes.data as Array<{ user_id: string }>) ?? []).map(
            (m) => m.user_id,
          ),
        ),
      );

      const gData = groupRes.data as {
        id: string;
        name: string;
        description: string | null;
        avatar_url: string | null;
        created_by: string | null;
      } | null;

      const nextGroup: GroupMeta = {
        id: groupId,
        name: gData?.name ?? initialName,
        description: gData?.description ?? null,
        avatar_url: gData?.avatar_url ?? null,
        created_by: gData?.created_by ?? null,
        recruits_count: ids.length,
      };

      setGroup(nextGroup);
      setEditName(nextGroup.name);
      setEditDesc(nextGroup.description ?? "");
      setMemberIds(ids);

      const allowed =
        Boolean(gData) && (gData?.created_by === uid || ids.includes(uid));
      setHasAccess(allowed);

      if (!allowed) {
        setMessages([]);
        setErrorMsg("Você não faz parte deste grupo.");
        return;
      }

      const { data: messagesData } = await supabase
        .from("chat_messages")
        .select("id, group_id, sender_id, content, created_at")
        .eq("group_id", groupId)
        .order("created_at", { ascending: true })
        .limit(120);

      const rows = (messagesData as MessageRow[]) ?? [];
      setMessages(rows);

      const authorIds = [...ids, ...rows.map((m) => m.sender_id), uid];
      await fetchProfiles(authorIds);
    } catch (err) {
      setHasAccess(false);
      setErrorMsg(
        err instanceof Error ? err.message : "Não foi possível carregar a sala.",
      );
    } finally {
      setLoading(false);
    }
  }, [fetchProfiles, groupId, initialName]);

  useEffect(() => {
    void loadRoom();
  }, [loadRoom]);

  // Realtime para mensagens e membros
  useEffect(() => {
    if (!groupId || !hasAccess) return;

    const channel = supabase
      .channel(`resenha-room-${groupId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_messages",
          filter: `group_id=eq.${groupId}`,
        },
        (payload) => {
          const incoming = payload.new as MessageRow;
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
          void fetchProfiles([incoming.sender_id]);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "chat_messages",
          filter: `group_id=eq.${groupId}`,
        },
        (payload) => {
          const deletedId = (payload.old as { id?: string } | null)?.id;
          if (!deletedId) return;
          setMessages((prev) => prev.filter((m) => m.id !== deletedId));
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_group_members",
          filter: `group_id=eq.${groupId}`,
        },
        async () => {
          const { data } = await supabase
            .from("chat_group_members")
            .select("user_id")
            .eq("group_id", groupId);

          const ids = Array.from(
            new Set(
              ((data as Array<{ user_id: string }>) ?? []).map(
                (m) => m.user_id,
              ),
            ),
          );
          setMemberIds(ids);
          setGroup((prev) => ({ ...prev, recruits_count: ids.length }));
          void fetchProfiles(ids);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [fetchProfiles, groupId, hasAccess]);

  useEffect(() => {
    if (messages.length === 0) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: true });
    }, 80);
    return () => clearTimeout(timer);
  }, [messages.length]);

  // Busca de perfis para adicionar membros
  useEffect(() => {
    if (!infoOpen || !isOwner) return;
    const q = memberSearch.trim().replace(/^@/, "");
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingMembers(true);
      try {
        const { data } = await supabase
          .from("profiles")
          .select("id, username, display_name, avatar_url")
          .or(`username.ilike.%${q}%,display_name.ilike.%${q}%`)
          .limit(12);

        if (cancelled) return;
        const mapped = (
          (data as Array<{
            id: string;
            username?: string | null;
            display_name?: string | null;
            avatar_url?: string | null;
          }>) ?? []
        ).map(toProfileMeta);

        setSearchResults(mapped.filter((p) => !memberIds.includes(p.id)));
      } finally {
        if (!cancelled) setSearchingMembers(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [infoOpen, isOwner, memberIds, memberSearch]);

  const canSend = useMemo(
    () => hasAccess && draft.trim().length > 0 && !sending,
    [draft, hasAccess, sending],
  );

  function handleOpenInfo() {
    if (!hasAccess) return;
    setInfoError(null);
    setEditName(group.name);
    setEditDesc(group.description ?? "");
    setPickedAvatar(null);
    setMemberSearch("");
    setSearchResults([]);
    setInfoOpen(true);
    void fetchProfiles(memberIds);
  }

  async function handlePickGroupAvatar() {
    setInfoError(null);

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setInfoError("Permita o acesso à galeria para trocar a foto.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      base64: true,
    });

    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    const mimeType = asset.mimeType ?? "image/jpeg";
    const extFromMime = mimeType.split("/")[1]?.replace("jpeg", "jpg");
    const extFromUri = asset.uri.split(".").pop()?.split("?")[0]?.toLowerCase();

    setPickedAvatar({
      uri: asset.uri,
      mimeType,
      ext: extFromMime || extFromUri || "jpg",
      base64: asset.base64,
    });
  }

  async function uploadGroupAvatar(uid: string) {
    if (!pickedAvatar) return group.avatar_url;

    const filePath = `${uid}/${Date.now()}.${pickedAvatar.ext}`;
    const body = pickedAvatar.base64
      ? base64ToBytes(pickedAvatar.base64)
      : await (await fetch(pickedAvatar.uri)).arrayBuffer();

    const { error: uploadError } = await supabase.storage
      .from("group-avatars")
      .upload(filePath, body, {
        contentType: pickedAvatar.mimeType,
        upsert: false,
      });

    if (uploadError) {
      throw new Error(uploadError.message);
    }

    const { data } = supabase.storage
      .from("group-avatars")
      .getPublicUrl(filePath);

    return data.publicUrl;
  }

  async function handleSaveGroup() {
    if (!isOwner || !userId) return;
    const cleanName = editName.trim();
    if (!cleanName) {
      setInfoError("Informe o nome do grupo.");
      return;
    }

    setSavingGroup(true);
    setInfoError(null);

    try {
      const nextAvatarUrl = await uploadGroupAvatar(userId);
      const nextDesc = editDesc.trim() || null;

      const { error } = await supabase
        .from("chat_groups")
        .update({
          name: cleanName,
          description: nextDesc,
          avatar_url: nextAvatarUrl,
        })
        .eq("id", groupId)
        .eq("created_by", userId);

      if (error) {
        setInfoError(error.message);
        return;
      }

      setGroup((prev) => ({
        ...prev,
        name: cleanName,
        description: nextDesc,
        avatar_url: nextAvatarUrl,
      }));
      setPickedAvatar(null);
      setAvatarError(false);
      setInfoOpen(false);
    } catch (err) {
      setInfoError(
        err instanceof Error ? err.message : "Não foi possível salvar o grupo.",
      );
    } finally {
      setSavingGroup(false);
    }
  }

  async function handleAddMember(targetId: string) {
    if (!isOwner) return;
    setMutatingMemberId(targetId);
    setInfoError(null);

    try {
      const { error } = await supabase
        .from("chat_group_members")
        .upsert(
          { group_id: groupId, user_id: targetId },
          { onConflict: "group_id,user_id", ignoreDuplicates: true },
        );

      if (error) {
        setInfoError(error.message);
        return;
      }

      const nextIds = Array.from(new Set([...memberIds, targetId]));
      setMemberIds(nextIds);
      setGroup((prev) => ({ ...prev, recruits_count: nextIds.length }));
      setSearchResults((prev) => prev.filter((p) => p.id !== targetId));
      void fetchProfiles([targetId]);
    } finally {
      setMutatingMemberId(null);
    }
  }

  async function handleRemoveMember(targetId: string) {
    const isSelf = targetId === userId;
    if (!isOwner && !isSelf) return;

    setMutatingMemberId(targetId);
    setInfoError(null);

    try {
      const { error } = await supabase
        .from("chat_group_members")
        .delete()
        .eq("group_id", groupId)
        .eq("user_id", targetId);

      if (error) {
        setInfoError(error.message);
        return;
      }

      if (isSelf) {
        setInfoOpen(false);
        router.back();
        return;
      }

      const nextIds = memberIds.filter((id) => id !== targetId);
      setMemberIds(nextIds);
      setGroup((prev) => ({ ...prev, recruits_count: nextIds.length }));
    } finally {
      setMutatingMemberId(null);
    }
  }

  function confirmDeleteGroup() {
    if (!isOwner || deletingGroup) return;
    Alert.alert(
      "Apagar grupo",
      "Isso remove o grupo, os membros e as mensagens. Deseja continuar?",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Apagar",
          style: "destructive",
          onPress: () => void handleDeleteGroup(),
        },
      ],
    );
  }

  async function handleDeleteGroup() {
    if (!isOwner || !userId) return;
    setDeletingGroup(true);
    setInfoError(null);

    try {
      await supabase.from("chat_messages").delete().eq("group_id", groupId);
      await supabase.from("chat_group_members").delete().eq("group_id", groupId);

      const { error } = await supabase
        .from("chat_groups")
        .delete()
        .eq("id", groupId)
        .eq("created_by", userId);

      if (error) {
        setInfoError(error.message);
        return;
      }

      setInfoOpen(false);
      router.replace("/(tabs)/resenha" as never);
    } finally {
      setDeletingGroup(false);
    }
  }

  async function handleSend() {
    const content = draft.trim();
    if (!content || !groupId || sending || !hasAccess) return;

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

    const tempId = `temp-${Date.now()}`;
    const optimistic: MessageRow = {
      id: tempId,
      group_id: groupId,
      sender_id: uid,
      content,
      created_at: new Date().toISOString(),
      pending: true,
    };

    setDraft("");
    setErrorMsg(null);
    setSending(true);
    setMessages((prev) => [...prev, optimistic]);

    try {
      const { data, error } = await supabase
        .from("chat_messages")
        .insert({
          group_id: groupId,
          sender_id: uid,
          content,
        })
        .select("id, group_id, sender_id, content, created_at")
        .single();

      if (error) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setDraft(content);
        setErrorMsg(error.message);
        return;
      }

      const saved = data as MessageRow;
      setMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== tempId);
        if (filtered.some((m) => m.id === saved.id)) return filtered;
        return [...filtered, saved];
      });
    } finally {
      setSending(false);
    }
  }

  async function handleSendQuickDm() {
    const content = dmDraft.trim();
    if (!content || !sheetProfile || sendingDm) return;

    let uid = userId;
    if (!uid) {
      const { data } = await supabase.auth.getSession();
      uid = data.session?.user?.id ?? null;
      setUserId(uid);
    }

    if (!uid) {
      setSheetProfile(null);
      setAuthVisible(true);
      return;
    }

    setSendingDm(true);
    setDmError(null);
    setDmFeedback(null);

    const { error } = await supabase.from("direct_messages").insert({
      sender_id: uid,
      recipient_id: sheetProfile.id,
      content,
    });

    setSendingDm(false);

    if (error) {
      setDmError(error.message);
      return;
    }

    setDmDraft("");
    setDmFeedback("Mensagem enviada");
  }

  return (
    <SafeAreaView
      edges={["top"]}
      style={[styles.root, { backgroundColor: colors.bg }]}
    >
      {/* Header da sala (clicar expande painel do grupo) */}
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
          onPress={handleOpenInfo}
          disabled={!hasAccess}
          style={styles.headerTrigger}
          accessibilityRole="button"
          accessibilityLabel="Abrir informações do grupo"
        >
          {group.avatar_url && !avatarError ? (
            <Image
              source={{ uri: group.avatar_url }}
              style={styles.headerAvatar}
              onError={() => setAvatarError(true)}
            />
          ) : (
            <View
              style={[
                styles.headerAvatarFallback,
                { backgroundColor: `${colors.primary}20` },
              ]}
            >
              <Text style={[styles.headerInitials, { color: colors.primary }]}>
                {getInitials(group.name)}
              </Text>
            </View>
          )}

          <View style={styles.headerInfo}>
            <Text
              style={[styles.headerTitle, { color: colors.text }]}
              numberOfLines={1}
            >
              {group.name}
            </Text>
            <Text style={[styles.headerSubtitle, { color: colors.muted }]}>
              {hasAccess
                ? `${group.recruits_count} ${group.recruits_count === 1 ? "recruta" : "recrutas"} • Toque para gerenciar`
                : "Acesso restrito a membros"}
            </Text>
          </View>

          {hasAccess && (
            <Ionicons name="chevron-down" size={18} color={colors.muted} />
          )}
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
        ) : !hasAccess ? (
          <View style={styles.center}>
            <Text style={[styles.emptyText, { color: colors.muted }]}>
              {errorMsg ?? "Você não faz parte deste grupo."}
            </Text>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            style={styles.flex}
            data={messages}
            keyExtractor={(item) => item.id}
            keyboardDismissMode="on-drag"
            contentContainerStyle={{
              paddingHorizontal: 14,
              paddingTop: 14,
              paddingBottom: 16,
              gap: 8,
            }}
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Text style={[styles.emptyText, { color: colors.muted }]}>
                  Nenhuma mensagem ainda. Puxe a resenha!
                </Text>
              </View>
            }
            renderItem={({ item, index }) => {
              const isMine = item.sender_id === userId;
              const prevMsg = index > 0 ? messages[index - 1] : null;
              const showAuthor =
                !isMine && prevMsg?.sender_id !== item.sender_id;
              const author = profiles[item.sender_id];

              return (
                <View
                  style={[
                    styles.bubbleRow,
                    isMine ? styles.bubbleRowMine : styles.bubbleRowOther,
                  ]}
                >
                  {showAuthor && (
                    <Pressable

                      onPress={() => {
                        if (author) {
                          setDmFeedback(null);
                          setDmError(null);
                          setProfileTab("profile");
                          setSheetProfile(author);
                        }
                      }}
                      hitSlop={6}
                      style={styles.authorRow}
                      accessibilityRole="button"
                      accessibilityLabel={`Ver perfil de ${author?.label ?? "Recruta"}`}
                    >
                      {author?.avatar_url ? (
                        <Image
                          source={{ uri: author.avatar_url }}
                          style={styles.authorAvatar}
                        />
                      ) : (
                        <View
                          style={[
                            styles.authorAvatarFallback,
                            { backgroundColor: `${colors.primary}20` },
                          ]}
                        >
                          <Text
                            style={[
                              styles.authorAvatarInitials,
                              { color: colors.primary },
                            ]}
                          >
                            {getInitials(author?.label ?? "RX")}
                          </Text>
                        </View>
                      )}

                      <Text style={[styles.authorLabel, { color: colors.muted }]}>
                        {author?.label ?? "Recruta"}
                      </Text>
                    </Pressable>
                  )}

                  {hasAccess && replyTo && (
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
                          Respondendo a {profiles[replyTo.sender_id]?.label ?? "Recruta"}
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
                </View>
              );
            }}
          />
        )}

        {Boolean(errorMsg) && hasAccess && (
          <Text style={styles.errorBanner} numberOfLines={2}>
            {errorMsg}
          </Text>
        )}

        {hasAccess && replyTo && (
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
                Respondendo a {profiles[replyTo.sender_id]?.label ?? "Recruta"}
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
        {hasAccess && (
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
              placeholder="Mandar mensagem na resenha..."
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
                {
                  backgroundColor: canSend ? colors.primary : colors.border,
                },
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

      {/* Painel expandido do grupo */}
      <Modal
        visible={infoOpen}
        animationType="slide"
        transparent
        statusBarTranslucent
        onRequestClose={() => setInfoOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <View
            style={[
              styles.sheetCard,
              {
                flexShrink: 1,
                backgroundColor: colors.card,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 12),
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>
                Detalhes do grupo
              </Text>
              <Pressable onPress={() => setInfoOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.text} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.sheetScroll}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              <View style={styles.photoRow}>
                <Pressable
                  onPress={() => void handlePickGroupAvatar()}
                  disabled={!isOwner || savingGroup}
                  style={styles.photoBtn}
                >
                  {pickedAvatar?.uri || (group.avatar_url && !avatarError) ? (
                    <Image
                      source={{ uri: pickedAvatar?.uri ?? group.avatar_url! }}
                      style={styles.sheetAvatar}
                    />
                  ) : (
                    <View
                      style={[
                        styles.sheetAvatarFallback,
                        { backgroundColor: `${colors.primary}20` },
                      ]}
                    >
                      <Text
                        style={[styles.sheetInitials, { color: colors.primary }]}
                      >
                        {getInitials(editName || group.name)}
                      </Text>
                    </View>
                  )}
                  {isOwner && (
                    <View
                      style={[
                        styles.cameraBadge,
                        { backgroundColor: colors.primary },
                      ]}
                    >
                      <Ionicons
                        name="camera"
                        size={14}
                        color={colors.primaryText}
                      />
                    </View>
                  )}
                </Pressable>

                <View style={styles.flex}>
                  <TextInput
                    value={editName}
                    onChangeText={setEditName}
                    editable={isOwner && !savingGroup}
                    placeholder="Nome do grupo"
                    placeholderTextColor={colors.muted}
                    style={[
                      styles.sheetInput,
                      {
                        backgroundColor: colors.bg,
                        borderColor: colors.border,
                        color: colors.text,
                      },
                    ]}
                  />
                </View>
              </View>

              <TextInput
                value={editDesc}
                onChangeText={setEditDesc}
                editable={isOwner && !savingGroup}
                placeholder="Descrição do grupo"
                placeholderTextColor={colors.muted}
                multiline
                style={[
                  styles.sheetInput,
                  styles.sheetTextarea,
                  {
                    backgroundColor: colors.bg,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
              />

              {isOwner && (
                <Pressable
                  onPress={() => void handleSaveGroup()}
                  disabled={savingGroup}
                  style={[styles.saveBtn, { backgroundColor: colors.primary }]}
                >
                  {savingGroup ? (
                    <ActivityIndicator size="small" color={colors.primaryText} />
                  ) : (
                    <Text
                      style={[styles.saveBtnText, { color: colors.primaryText }]}
                    >
                      Salvar alterações
                    </Text>
                  )}
                </Pressable>
              )}

              {isOwner && (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    Adicionar recrutas
                  </Text>
                  <View
                    style={[
                      styles.searchInputWrap,
                      {
                        backgroundColor: colors.bg,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Ionicons name="search" size={16} color={colors.muted} />
                    <TextInput
                      value={memberSearch}
                      onChangeText={setMemberSearch}
                      placeholder="Buscar por @usuario ou nome..."
                      placeholderTextColor={colors.muted}
                      autoCapitalize="none"
                      style={[styles.flex, { color: colors.text, fontSize: 13 }]}
                    />
                    {searchingMembers && (
                      <ActivityIndicator size="small" color={colors.primary} />
                    )}
                  </View>

                  {searchResults.map((person) => (
                    <View
                      key={person.id}
                      style={[
                        styles.memberRow,
                        {
                          backgroundColor: colors.bg,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.memberLeft}>
                        {person.avatar_url ? (
                          <Image
                            source={{ uri: person.avatar_url }}
                            style={styles.memberAvatar}
                          />
                        ) : (
                          <View
                            style={[
                              styles.memberFallback,
                              { backgroundColor: `${colors.primary}20` },
                            ]}
                          >
                            <Text
                              style={[
                                styles.memberInitials,
                                { color: colors.primary },
                              ]}
                            >
                              {getInitials(person.label)}
                            </Text>
                          </View>
                        )}
                        <Text
                          style={[styles.memberName, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {person.label}
                        </Text>
                      </View>

                      <Pressable
                        onPress={() => void handleAddMember(person.id)}
                        disabled={mutatingMemberId === person.id}
                        style={[
                          styles.addChip,
                          { backgroundColor: colors.primary },
                        ]}
                      >
                        {mutatingMemberId === person.id ? (
                          <ActivityIndicator
                            size="small"
                            color={colors.primaryText}
                          />
                        ) : (
                          <Text
                            style={[
                              styles.addChipText,
                              { color: colors.primaryText },
                            ]}
                          >
                            Adicionar
                          </Text>
                        )}
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}

              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  {`Membros (${memberIds.length})`}
                </Text>

                {memberIds.map((mid) => {
                  const p = profiles[mid];
                  const isCreator = mid === group.created_by;
                  const canRemove = isOwner ? !isCreator : mid === userId;

                  return (
                    <View
                      key={mid}
                      style={[
                        styles.memberRow,
                        {
                          backgroundColor: colors.bg,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.memberLeft}>
                        {p?.avatar_url ? (
                          <Image
                            source={{ uri: p.avatar_url }}
                            style={styles.memberAvatar}
                          />
                        ) : (
                          <View
                            style={[
                              styles.memberFallback,
                              { backgroundColor: `${colors.primary}20` },
                            ]}
                          >
                            <Text
                              style={[
                                styles.memberInitials,
                                { color: colors.primary },
                              ]}
                            >
                              {getInitials(p?.label ?? "RX")}
                            </Text>
                          </View>
                        )}

                        <View style={styles.flex}>
                          <Text
                            style={[styles.memberName, { color: colors.text }]}
                            numberOfLines={1}
                          >
                            {p?.label ?? "Recruta"}
                          </Text>
                          {isCreator && (
                            <Text
                              style={[styles.roleTag, { color: colors.primary }]}
                            >
                              Criador
                            </Text>
                          )}
                        </View>
                      </View>

                      {canRemove && (
                        <Pressable
                          onPress={() => void handleRemoveMember(mid)}
                          disabled={mutatingMemberId === mid}
                          style={styles.removeBtn}
                        >
                          {mutatingMemberId === mid ? (
                            <ActivityIndicator size="small" color="#EF4444" />
                          ) : (
                            <Text style={styles.removeText}>
                              {mid === userId ? "Sair" : "Remover"}
                            </Text>
                          )}
                        </Pressable>
                      )}
                    </View>
                  );
                })}
              </View>

              {Boolean(infoError) && (
                <Text style={styles.errorBanner}>{infoError}</Text>
              )}

              {isOwner && (
                <Pressable
                  onPress={confirmDeleteGroup}
                  disabled={deletingGroup}
                  style={styles.deleteBtn}
                >
                  {deletingGroup ? (
                    <ActivityIndicator size="small" color="#EF4444" />
                  ) : (
                    <>
                      <Ionicons
                        name="trash-outline"
                        size={18}
                        color="#EF4444"
                      />
                      <Text style={styles.deleteText}>Apagar grupo</Text>
                    </>
                  )}
                </Pressable>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(sheetProfile)}
        animationType="slide"
        transparent
        statusBarTranslucent
        onRequestClose={() => setSheetProfile(null)}
      >
        <View style={styles.sheetBackdrop}>
          <View
            style={[
              styles.sheetCard,
              {
                flexShrink: 1,
                backgroundColor: colors.card,
                borderColor: colors.border,
                paddingBottom: keyboardHeight > 0 ? 10 : Math.max(insets.bottom, 16),
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <View style={styles.tabRow}>
                {(["profile", "chat"] as const).map((tab) => {
                  const active = profileTab === tab;
                  return (
                    <Pressable
                      key={tab}
                      onPress={() => setProfileTab(tab)}
                      style={[
                        styles.tabChip,
                        {
                          backgroundColor: active ? colors.primary : colors.bg,
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.tabChipText,
                          { color: active ? colors.primaryText : colors.muted },
                        ]}
                      >
                        {tab === "profile" ? "Perfil" : "Chat"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Pressable onPress={() => setSheetProfile(null)} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.text} />
              </Pressable>
            </View>

            {profileTab === "profile" ? (
              <ScrollView
                contentContainerStyle={styles.profileTabBody}
                keyboardShouldPersistTaps="handled"
              >
                {sheetProfile?.avatar_url ? (
                  <Image
                    source={{ uri: sheetProfile.avatar_url }}
                    style={styles.profileModalAvatar}
                  />
                ) : (
                  <View
                    style={[
                      styles.profileModalFallback,
                      { backgroundColor: `${colors.primary}20` },
                    ]}
                  >
                    <Text
                      style={[styles.profileModalInitials, { color: colors.primary }]}
                    >
                      {getInitials(sheetProfile?.label ?? "RX")}
                    </Text>
                  </View>
                )}

                <Text style={[styles.profileDisplayName, { color: colors.text }]}>
                  {sheetProfile?.display_name || sheetProfile?.label || "Recruta"}
                </Text>

                {sheetProfile?.username && (
                  <Text style={[styles.profileUsername, { color: colors.muted }]}>
                    @{sheetProfile.username}
                  </Text>
                )}

                <Pressable
                  onPress={() => {
                    if (!sheetProfile) return;
                    const targetId = sheetProfile.id;
                    const targetUsername = sheetProfile.username;
                    setSheetProfile(null);
                    router.push({
                      pathname: "/profile/[id]",
                      params: {
                        id: targetId,
                        ...(targetUsername ? { username: targetUsername } : {}),
                      },
                    } as never);
                  }}
                  style={[styles.visitProfileBtn, { backgroundColor: colors.primary }]}
                >
                  <Ionicons
                    name="person-outline"
                    size={16}
                    color={colors.primaryText}
                  />
                  <Text
                    style={[styles.visitProfileText, { color: colors.primaryText }]}
                  >
                    Visitar perfil
                  </Text>
                </Pressable>
              </ScrollView>
            ) : (
              <View style={styles.dmContainer}>
                <ScrollView
                  contentContainerStyle={styles.dmMessages}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="on-drag"
                >
                  <Text style={[styles.emptyText, { color: colors.muted }]}>
                    {`Conversa direta com ${sheetProfile?.label ?? "Recruta"}.`}
                  </Text>

                  {Boolean(dmError) && (
                    <Text style={styles.errorBanner}>{dmError}</Text>
                  )}

                  {Boolean(dmFeedback) && sheetProfile && (
                    <View style={styles.dmFeedbackRow}>
                      <Text style={[styles.dmFeedbackText, { color: colors.primary }]}>
                        {dmFeedback}
                      </Text>
                      <Pressable
                        onPress={() => {
                          const targetId = sheetProfile.id;
                          const targetName = sheetProfile.label;
                          setSheetProfile(null);
                          router.push({
                            pathname: "/dm/[userId]",
                            params: { userId: targetId, name: targetName },
                          } as never);
                        }}
                      >
                        <Text style={[styles.dmOpenLink, { color: colors.text }]}>
                          Abrir conversa
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </ScrollView>

                <View
                  style={[
                    styles.composerWrap,
                    {
                      backgroundColor: colors.card,
                      borderTopColor: colors.border,
                      paddingBottom: 4,
                    },
                  ]}
                >
                  <TextInput
                    value={dmDraft}
                    onChangeText={(text) => {
                      setDmDraft(text);
                      if (dmFeedback) setDmFeedback(null);
                      if (dmError) setDmError(null);
                    }}
                    placeholder={`Mensagem para ${sheetProfile?.label ?? "recruta"}...`}
                    placeholderTextColor={colors.muted}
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
                    onPress={() => void handleSendQuickDm()}
                    disabled={sendingDm || !dmDraft.trim()}
                    style={[
                      styles.sendBtn,
                      {
                        backgroundColor:
                          !sendingDm && dmDraft.trim() ? colors.primary : colors.border,
                      },
                    ]}
                    accessibilityLabel="Enviar mensagem direta"
                  >
                    {sendingDm ? (
                      <ActivityIndicator size="small" color={colors.primaryText} />
                    ) : (
                      <Ionicons
                        name="send"
                        size={18}
                        color={!sendingDm && dmDraft.trim() ? colors.primaryText : colors.muted}
                      />
                    )}
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>

      <MessageArcMenu
        visible={Boolean(arcTarget)}
        anchor={arcTarget?.rect ?? null}
        isMine={arcTarget?.message.sender_id === userId}
        colors={colors}
        messageContent={arcTarget?.message.content ?? ""}
        hasDraftToPaste={Boolean(draft.trim())}
        onClose={() => setArcTarget(null)}
        onSelectEmoji={(emoji) => {
          console.log("Resenha emoji:", arcTarget?.message.id, emoji);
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
        contextLabel="Entrar para participar da resenha"
        colors={colors}
        onClose={() => setAuthVisible(false)}
        onAuthenticated={() => {
          setAuthVisible(false);
          void loadRoom();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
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
  headerTrigger: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerAvatar: { width: 38, height: 38, borderRadius: 12 },
  headerAvatarFallback: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  headerInitials: {
    fontSize: 13,
    fontWeight: "900"
  },
  headerInfo: {
    flex: 1
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "800"
  },
  headerSubtitle: {
    fontSize: 11,
    fontWeight: "600"
  },
  emptyWrap: {
    paddingVertical: 40,
    alignItems: "center"
  },
  emptyText: {
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center"
  },
  bubbleRow: {
    maxWidth: "82%",
    gap: 3
  },
  bubbleRowMine: {
    alignSelf: "flex-end",
    alignItems: "flex-end"
  },
  bubbleRowOther: {
    alignSelf: "flex-start",
    alignItems: "flex-start"
  },
  authorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginLeft: 2,
    marginBottom: 2,
  },
  authorAvatar: {
    width: 20,
    height: 20,
    borderRadius: 999,
  },
  authorAvatarFallback: {
    width: 20,
    height: 20,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  authorAvatarInitials: {
    fontSize: 9,
    fontWeight: "900",
  },
  authorLabel: {
    fontSize: 11,
    fontWeight: "700",
  },
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 9,
    gap: 4,
  },
  messageText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "500"
  },
  metaRow: {
    alignSelf: "flex-end"
  },
  timeText: {
    fontSize: 10,
    fontWeight: "600"
  },
  errorBanner: {
    color: "#EF4444",
    fontSize: 12,
    fontWeight: "700",
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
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
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "flex-end",
  },
  sheetCard: {
    maxHeight: "88%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    paddingTop: 16,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  sheetTitle: { fontSize: 18, fontWeight: "900" },
  sheetScroll: { paddingHorizontal: 18, gap: 14, paddingBottom: 24 },
  photoRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  photoBtn: { position: "relative" },
  sheetAvatar: { width: 64, height: 64, borderRadius: 20 },
  sheetAvatarFallback: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetInitials: { fontSize: 20, fontWeight: "900" },
  cameraBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: "600",
  },
  sheetTextarea: { minHeight: 72, textAlignVertical: "top" },
  saveBtn: {
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: "center",
  },
  saveBtnText: { fontSize: 14, fontWeight: "900" },
  section: { gap: 8 },
  sectionTitle: { fontSize: 14, fontWeight: "800" },
  searchInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 42,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
  },
  memberLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  memberAvatar: { width: 36, height: 36, borderRadius: 12 },
  memberFallback: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  memberInitials: { fontSize: 12, fontWeight: "900" },
  memberName: { fontSize: 13, fontWeight: "700" },
  roleTag: { fontSize: 11, fontWeight: "700" },
  addChip: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  addChipText: { fontSize: 12, fontWeight: "800" },
  removeBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  removeText: { color: "#EF4444", fontSize: 12, fontWeight: "800" },
  deleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.45)",
    backgroundColor: "rgba(239,68,68,0.1)",
    borderRadius: 14,
    paddingVertical: 12,
    marginTop: 4,
  },
  deleteText: { color: "#EF4444", fontSize: 14, fontWeight: "800" },
  tabRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  tabChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  tabChipText: { fontSize: 13, fontWeight: "800" },
  profileTabBody: {
    alignItems: "center",
    paddingHorizontal: 22,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 6,
  },
  dmContainer: { minHeight: 240, maxHeight: 420, justifyContent: "space-between" },
  dmMessages: { paddingHorizontal: 18, paddingVertical: 16, gap: 8 },
  profileModalAvatar: {
    width: 78,
    height: 78,
    borderRadius: 999,
    marginBottom: 6,
  },
  profileModalFallback: {
    width: 78,
    height: 78,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  profileModalInitials: {
    fontSize: 26,
    fontWeight: "900",
  },
  profileDisplayName: {
    fontSize: 18,
    fontWeight: "900",
    textAlign: "center",
  },
  profileUsername: {
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 10,
  },
  visitProfileBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    width: "100%",
    borderRadius: 14,
    paddingVertical: 12,
    marginTop: 6,
  },
  visitProfileText: {
    fontSize: 14,
    fontWeight: "800",
  },
  dmFeedbackRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    marginTop: 6,
  },
  dmFeedbackText: { fontSize: 12, fontWeight: "800" },
  dmOpenLink: { fontSize: 12, fontWeight: "800", textDecorationLine: "underline" },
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
});    