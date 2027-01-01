import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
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

interface GroupRow {
  id: string;
  name: string;
  description: string | null;
  avatar_url: string | null;
  created_by: string | null;
  created_at: string;
  recruits_count: number;
}

interface PickedAvatar {
  uri: string;
  mimeType: string;
  ext: string;
  base64?: string | null;
}

function base64ToBytes(base64: string) {
  const binary = globalThis.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getGroupInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "RX";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function ResenhaScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { resolvedTheme } = useThemePreference();
  const colors = palette[resolvedTheme];

  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [authVisible, setAuthVisible] = useState(false);

  // Modal de criar grupo
  const [createVisible, setCreateVisible] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [pickedAvatar, setPickedAvatar] = useState<PickedAvatar | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadGroups = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const [{ data: sessionData }, groupsRes, membersRes] = await Promise.all([
        supabase.auth.getSession(),
        supabase
          .from("chat_groups")
          .select("id, name, description, avatar_url, created_by, created_at")
          .order("created_at", { ascending: false }),
        supabase.from("chat_group_members").select("group_id"),
      ]);

      setUserId(sessionData.session?.user?.id ?? null);

      const counts: Record<string, number> = {};
      for (const row of (membersRes.data as Array<{ group_id: string }>) ?? []) {
        counts[row.group_id] = (counts[row.group_id] ?? 0) + 1;
      }

      const rawGroups =
        (groupsRes.data as Array<{
          id: string;
          name: string;
          description: string | null;
          avatar_url?: string | null;
          created_by: string | null;
          created_at: string;
        }>) ?? [];

      setGroups(
        rawGroups.map((g) => ({
          id: g.id,
          name: g.name,
          description: g.description,
          avatar_url: g.avatar_url ?? null,
          created_by: g.created_by,
          created_at: g.created_at,
          recruits_count: counts[g.id] ?? 0,
        })),
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadGroups(false);
    }, [loadGroups]),
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.description ?? "").toLowerCase().includes(q),
    );
  }, [groups, searchQuery]);

  async function handleOpenCreate() {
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

    setErrorMsg(null);
    setCreateVisible(true);
  }

  function handleCloseCreate() {
    if (saving) return;
    setErrorMsg(null);
    setCreateVisible(false);
  }

  async function handlePickAvatar() {
    setErrorMsg(null);

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setErrorMsg("Permita o acesso à galeria para escolher a foto do grupo.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (result.canceled || !result.assets[0]) return;

    const asset = result.assets[0];
    const mimeType = asset.mimeType ?? "image/jpeg";
    const extFromMime = mimeType.split("/")[1]?.replace("jpeg", "jpg");
    const extFromUri = asset.uri.split(".").pop()?.split("?")[0]?.toLowerCase();
    const ext = extFromMime || extFromUri || "jpg";

    setPickedAvatar({
      uri: asset.uri,
      mimeType,
      ext,
    });
  }

  async function uploadGroupAvatar(uid: string) {
    if (!pickedAvatar) return null;

    const response = await fetch(pickedAvatar.uri);
    const arrayBuffer = await response.arrayBuffer();
    const filePath = `${uid}/${Date.now()}.${pickedAvatar.ext}`;

    const { error: uploadError } = await supabase.storage
      .from("group-avatars")
      .upload(filePath, arrayBuffer, {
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

  async function handleCreateGroup() {
    const cleanName = groupName.trim();
    if (!cleanName) {
      setErrorMsg("Informe o nome do grupo.");
      return;
    }
    if (!userId) return;

    setSaving(true);
    setErrorMsg(null);

    try {
      const avatarUrl = await uploadGroupAvatar(userId);

      const payload: Record<string, unknown> = {
        name: cleanName,
        description: groupDesc.trim() || null,
        created_by: userId,
      };
      if (avatarUrl) {
        payload.avatar_url = avatarUrl;
      }

      const { data, error } = await supabase
        .from("chat_groups")
        .insert(payload)
        .select("id, name, description, avatar_url, created_by, created_at")
        .single();

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      await supabase
        .from("chat_group_members")
        .insert({ group_id: data.id, user_id: userId });

      const created: GroupRow = {
        id: data.id,
        name: data.name,
        description: data.description,
        avatar_url: data.avatar_url ?? null,
        created_by: data.created_by,
        created_at: data.created_at,
        recruits_count: 1,
      };

      setGroups((prev) => [created, ...prev]);
      setGroupName("");
      setGroupDesc("");
      setPickedAvatar(null);
      setCreateVisible(false);

      router.push({
        pathname: "/resenha/[id]" as never,
        params: { id: created.id, name: created.name },
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Não foi possível criar o grupo.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handlePickAvatar() {
  setErrorMsg(null);

  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    setErrorMsg("Permita o acesso à galeria para escolher a foto do grupo.");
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
  const ext = extFromMime || extFromUri || "jpg";

  setPickedAvatar({
    uri: asset.uri,
    mimeType,
    ext,
    base64: asset.base64,
  });
}

async function uploadGroupAvatar(uid: string) {
  if (!pickedAvatar) return null;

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

  function handleOpenGroup(group: GroupRow) {
    if (!userId) {
      setAuthVisible(true);
      return;
    }

    router.push({
      pathname: "/resenha/[id]" as never,
      params: { id: group.id, name: group.name },
    });
  }

  return (
    <SafeAreaView
      edges={["top"]}
      style={[styles.root, { backgroundColor: colors.bg }]}
    >
      {/* Header: título + botão DM + botão criar grupo + campo de pesquisa */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View style={styles.headerTop}>
          <Text style={[styles.title, { color: colors.text }]}>Resenha</Text>

          <View style={styles.headerActions}>
            <Pressable
              onPress={() => router.push("/dm" as never)}
              hitSlop={10}
              style={[
                styles.dmBtn,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Abrir mensagens diretas"
            >
              <Ionicons
                name="chatbubbles-outline"
                size={20}
                color={colors.text}
              />
            </Pressable>

            <Pressable
              onPress={() => void handleOpenCreate()}
              style={[styles.createBtn, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
              accessibilityLabel="Criar grupo"
            >
              <Ionicons name="add" size={20} color={colors.primaryText} />
            </Pressable>
          </View>
        </View>

        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Ionicons name="search" size={17} color={colors.muted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Pesquisar grupos ou resenhas..."
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            allowFontScaling={false}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
              <Ionicons name="close-circle" size={17} color={colors.muted} />
            </Pressable>
          )}
        </View>
      </View>

      {/* Chats / grupos empilhados */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filteredGroups}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadGroups(true)}
              tintColor={colors.primary}
            />
          }
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 14,
            paddingBottom: Math.max(insets.bottom, 12) + 96,
            gap: 10,
          }}
          ListEmptyComponent={
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Ionicons
                name="chatbubbles-outline"
                size={28}
                color={colors.muted}
              />
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                {searchQuery.trim()
                  ? "Nenhum grupo encontrado para essa busca."
                  : "Nenhum grupo criado ainda."}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => handleOpenGroup(item)}
              style={({ pressed }) => [
                styles.groupCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: pressed ? 0.92 : 1,
                },
              ]}
            >
              {item.avatar_url ? (
                <Image
                  source={{ uri: item.avatar_url }}
                  style={styles.avatar}
                  onError={(e) =>
                    console.log("GROUP AVATAR ERROR:", item.id, e.nativeEvent.error)
                  }
                />
              ) : (
                <View
                  style={[
                    styles.avatarFallback,
                    { backgroundColor: `${colors.primary}20` },
                  ]}
                >
                  <Text
                    style={[styles.avatarInitials, { color: colors.primary }]}
                  >
                    {getGroupInitials(item.name)}
                  </Text>
                </View>
              )}

              <View style={styles.groupInfo}>
                <Text
                  style={[styles.groupName, { color: colors.text }]}
                  numberOfLines={1}
                >
                  {item.name}
                </Text>

                <View style={styles.metaRow}>
                  <Ionicons name="people" size={13} color={colors.primary} />
                  <Text style={[styles.recruitsText, { color: colors.muted }]}>
                    {item.recruits_count}{" "}
                    {item.recruits_count === 1 ? "recruta" : "recrutas"}
                  </Text>
                </View>

                {!!item.description && (
                  <Text
                    style={[styles.groupDesc, { color: colors.muted }]}
                    numberOfLines={1}
                  >
                    {item.description}
                  </Text>
                )}
              </View>

              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.muted}
              />
            </Pressable>
          )}
        />
      )}

      {/* Modal de criar grupo */}
      <Modal
        visible={createVisible}
        transparent
        animationType="fade"
        onRequestClose={handleCloseCreate}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              Criar grupo
            </Text>

            <TextInput
              value={groupName}
              onChangeText={setGroupName}
              placeholder="Nome do grupo"
              placeholderTextColor={colors.muted}
              style={[
                styles.input,
                {
                  backgroundColor: colors.bg,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            <View style={styles.pickerRow}>
              <Pressable
                onPress={() => void handlePickAvatar()}
                disabled={saving}
                style={[
                  styles.galleryBtn,
                  { backgroundColor: colors.bg, borderColor: colors.border },
                ]}
              >
                {pickedAvatar ? (
                  <Image
                    source={{ uri: pickedAvatar.uri }}
                    style={styles.previewAvatar}
                  />
                ) : (
                  <View
                    style={[
                      styles.previewPlaceholder,
                      { backgroundColor: `${colors.primary}20` },
                    ]}
                  >
                    <Ionicons
                      name="images-outline"
                      size={22}
                      color={colors.primary}
                    />
                  </View>
                )}

                <View style={styles.galleryTextWrap}>
                  <Text style={[styles.galleryTitle, { color: colors.text }]}>
                    {pickedAvatar
                      ? "Trocar foto da galeria"
                      : "Escolher foto da galeria"}
                  </Text>
                  <Text style={[styles.galleryHint, { color: colors.muted }]}>
                    Quadrada (1:1) • Opcional
                  </Text>
                </View>
              </Pressable>

              {pickedAvatar && (
                <Pressable
                  onPress={() => setPickedAvatar(null)}
                  disabled={saving}
                  hitSlop={8}
                  accessibilityLabel="Remover foto selecionada"
                >
                  <Ionicons name="trash-outline" size={20} color="#EF4444" />
                </Pressable>
              )}
            </View>

            <TextInput
              value={groupDesc}
              onChangeText={setGroupDesc}
              placeholder="Descrição curta (opcional)"
              placeholderTextColor={colors.muted}
              multiline
              style={[
                styles.input,
                styles.textarea,
                {
                  backgroundColor: colors.bg,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}

            <View style={styles.modalActions}>
              <Pressable
                onPress={handleCloseCreate}
                disabled={saving}
                style={styles.cancelBtn}
              >
                <Text style={[styles.cancelText, { color: colors.muted }]}>
                  Cancelar
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handleCreateGroup()}
                disabled={saving}
                style={[styles.saveBtn, { backgroundColor: colors.primary }]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text
                    style={[styles.saveText, { color: colors.primaryText }]}
                  >
                    Criar
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <AuthModal
        visible={authVisible}
        contextLabel="Entrar na Resenha do Projeto X"
        colors={colors}
        onClose={() => setAuthVisible(false)}
        onAuthenticated={() => {
          setAuthVisible(false);
          void loadGroups(false);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  title: { fontSize: 24, fontWeight: "900" },
  createBtn: {
    width: 40,
    height: 40,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBox: {
    height: 44,
    minHeight: 44,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    height: "100%",
    fontSize: 14,
    fontWeight: "600",
    textAlignVertical: "center",
    includeFontPadding: false,
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
    gap: 8,
    marginTop: 16,
  },
  emptyText: { fontSize: 14, fontWeight: "600", textAlign: "center" },
  groupCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 16,
  },
  avatarFallback: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: {
    fontSize: 16,
    fontWeight: "900",
  },
  groupInfo: { flex: 1, gap: 2 },
  groupName: { fontSize: 15, fontWeight: "800" },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  recruitsText: { fontSize: 12, fontWeight: "700" },
  groupDesc: { fontSize: 12, fontWeight: "600" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: "900" },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    fontWeight: "600",
  },
  pickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  galleryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
  },
  previewAvatar: {
    width: 46,
    height: 46,
    borderRadius: 14,
  },
  previewPlaceholder: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  galleryTextWrap: { flex: 1, gap: 2 },
  galleryTitle: { fontSize: 13, fontWeight: "800" },
  galleryHint: { fontSize: 11, fontWeight: "600" },
  textarea: { minHeight: 74, textAlignVertical: "top" },
  errorText: { color: "#EF4444", fontSize: 12, fontWeight: "700" },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 10,
    marginTop: 4,
  },
  cancelBtn: { paddingHorizontal: 12, paddingVertical: 10 },
  cancelText: { fontSize: 14, fontWeight: "700" },
  saveBtn: {
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 11,
    minWidth: 96,
    alignItems: "center",
  },
  saveText: { fontSize: 14, fontWeight: "900" },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dmBtn: {
    width: 40,
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});