import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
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
    danger: "#DC2626",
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
    danger: "#F87171",
    backdrop: "rgba(0, 0, 0, 0.72)",
    handle: "#334155",
  },
};

const MEDIA_BUCKET = "event-media";
const GRID_COLUMNS = 3;
const GRID_GAP = 4;
const HORIZONTAL_PADDING = 20;

type ProfileTab = "publish" | "events";

interface UserEventItem {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  starts_at: string;
  status: string;
  places?: { name: string } | { name: string }[] | null;
}

function getInitials(name: string, username: string, email: string): string {
  const source = name.trim() || username.trim() || email.trim() || "PX";
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9._]/g, "");
}

function getPlaceLabel(eventItem: UserEventItem): string {
  const label = Array.isArray(eventItem.places)
    ? eventItem.places[0]?.name
    : eventItem.places?.name;
  return label ?? "Praia Grande";
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = globalThis.atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i += 1) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function uploadImageBytes(
  uri: string,
  filePath: string,
  upsert: boolean,
): Promise<string> {
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const bytes = base64ToUint8Array(base64);

  if (bytes.byteLength < 100) {
    throw new Error("Arquivo de imagem inválido ou vazio.");
  }

  const { error: uploadError } = await supabase.storage
    .from(MEDIA_BUCKET)
    .upload(filePath, bytes, {
      contentType: "image/jpeg",
      upsert,
    });

  if (uploadError) {
    throw new Error(`Falha no upload: ${uploadError.message}`);
  }

  const { data } = supabase.storage
    .from(MEDIA_BUCKET)
    .getPublicUrl(filePath);
  if (!data?.publicUrl) {
    throw new Error("Não foi possível gerar a URL pública da imagem.");
  }

  return upsert ? `${data.publicUrl}?v=${Date.now()}` : data.publicUrl;
}

export default function ProfileScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{
    placeId?: string;
    placeName?: string;
    focus?: string;
  }>();

  const scheme = useThemePreference().resolvedTheme === "dark" ? "dark" : "light";
  const colors = palette[scheme];

  const [activeTab, setActiveTab] = useState<ProfileTab>(
    params.focus === "publish" ? "publish" : "events",
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("Morador de PG");
  const [username, setUsername] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [myEvents, setMyEvents] = useState<UserEventItem[]>([]);
  const [recruitersCount, setRecruitersCount] = useState(0);
  const [recruitingCount, setRecruitingCount] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [hasBootstrapped, setHasBootstrapped] = useState(false);

  // Modal de edição de perfil
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftUsername, setDraftUsername] = useState("");
  const [draftAvatarUri, setDraftAvatarUri] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Bottom Sheet + edição de divulgação
  const [selectedEvent, setSelectedEvent] = useState<UserEventItem | null>(
    null,
  );
  const [editingEvent, setEditingEvent] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [draftEventPhotoUri, setDraftEventPhotoUri] = useState<string | null>(
    null,
  );
  const [savingEvent, setSavingEvent] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);

  const tileSize = Math.floor(
    (width - HORIZONTAL_PADDING * 2 - GRID_GAP * (GRID_COLUMNS - 1)) /
      GRID_COLUMNS,
  );

  useEffect(() => {
    if (params.focus === "publish") {
      setActiveTab("publish");
    } else if (params.focus === "events") {
      setActiveTab("events");
    }
  }, [params.focus]);

  const loadProfileData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else if (!hasBootstrapped) {
        setLoading(true);
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user) {
        setLoading(false);
        setRefreshing(false);
        router.replace("/(tabs)");
        return;
      }

      const uid = session.user.id;
      setUserId(uid);
      setEmail(session.user.email ?? "");

      const [
        { data: profile },
        { data: eventsData },
        { count: recruitersTotal },
        { count: recruitingTotal },
      ] = await Promise.all([
        supabase
          .from("profiles")
          .select("display_name, username, avatar_url")
          .eq("id", uid)
          .maybeSingle(),
        supabase
          .from("events")
          .select(
            "id, title, description, image_url, starts_at, status, places(name)",
          )
          .eq("author_id", uid)
          .order("created_at", { ascending: false }),
        supabase
          .from("profile_recruits")
          .select("*", { count: "exact", head: true })
          .eq("target_id", uid),
        supabase
          .from("profile_recruits")
          .select("*", { count: "exact", head: true })
          .eq("recruiter_id", uid),
      ]);

      if (profile) {
        if (profile.display_name) setDisplayName(profile.display_name);
        setUsername(profile.username ?? "");
        setAvatarUrl(profile.avatar_url ?? null);
      }
      if (eventsData) {
        setMyEvents(eventsData as UserEventItem[]);
      }
      setRecruitersCount(recruitersTotal ?? 0);
      setRecruitingCount(recruitingTotal ?? 0);

      setHasBootstrapped(true);
      setLoading(false);
      setRefreshing(false);
    },
    [hasBootstrapped, router],
  );

  useFocusEffect(
    useCallback(() => {
      void loadProfileData(hasBootstrapped);
    }, [hasBootstrapped, loadProfileData]),
  );

  function openProfileEditor() {
    setDraftName(displayName);
    setDraftUsername(username);
    setDraftAvatarUri(null);
    setProfileError(null);
    setEditProfileOpen(true);
  }

  async function pickAvatarImage() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setProfileError("Permita acesso à galeria para escolher uma foto.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]?.uri) {
      setDraftAvatarUri(result.assets[0].uri);
      setProfileError(null);
    }
  }

  async function handleSaveProfile() {
    if (!userId) return;

    const cleanName = draftName.trim();
    const cleanUsername = normalizeUsername(draftUsername);

    if (!cleanName) {
      setProfileError("Informe um nome para o perfil.");
      return;
    }

    setSavingProfile(true);
    setProfileError(null);

    try {
      let nextAvatarUrl = avatarUrl;

      if (draftAvatarUri) {
        nextAvatarUrl = await uploadImageBytes(
          draftAvatarUri,
          `avatars/${userId}/avatar.jpg`,
          true,
        );
      }

      const { error } = await supabase.from("profiles").upsert(
        {
          id: userId,
          display_name: cleanName,
          username: cleanUsername || null,
          avatar_url: nextAvatarUrl,
        },
        { onConflict: "id" },
      );

      if (error) {
        if (error.code === "23505") {
          setProfileError("Esse @nick já está em uso por outra pessoa.");
        } else {
          setProfileError(error.message);
        }
        return;
      }

      setDisplayName(cleanName);
      setUsername(cleanUsername);
      setAvatarUrl(nextAvatarUrl);
      setEditProfileOpen(false);
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : "Erro ao salvar perfil.",
      );
    } finally {
      setSavingProfile(false);
    }
  }

  function openEventSheet(eventItem: UserEventItem) {
    setSelectedEvent(eventItem);
    setEditingEvent(false);
    setDraftTitle(eventItem.title || getPlaceLabel(eventItem));
    setDraftDescription(eventItem.description ?? "");
    setDraftEventPhotoUri(null);
    setEventError(null);
  }

  function closeEventSheet() {
    if (savingEvent) return;
    setSelectedEvent(null);
    setEditingEvent(false);
    setDraftEventPhotoUri(null);
    setEventError(null);
  }

  async function pickEventPhoto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setEventError("Permita acesso à galeria para trocar a foto.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [4, 5],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]?.uri) {
      setDraftEventPhotoUri(result.assets[0].uri);
      setEventError(null);
    }
  }

  async function handleSaveEvent() {
    if (!userId || !selectedEvent) return;

    setSavingEvent(true);
    setEventError(null);

    try {
      let nextImageUrl = selectedEvent.image_url;

      if (draftEventPhotoUri) {
        nextImageUrl = await uploadImageBytes(
          draftEventPhotoUri,
          `${userId}/${Date.now()}.jpg`,
          false,
        );
      }

      const cleanTitle = draftTitle.trim() || "Praia Grande";
      const cleanDesc = draftDescription.trim() || null;

      const { data: updated, error } = await supabase
        .from("events")
        .update({
          title: cleanTitle,
          description: cleanDesc,
          image_url: nextImageUrl,
        })
        .eq("id", selectedEvent.id)
        .eq("author_id", userId)
        .select(
          "id, title, description, image_url, starts_at, status, places(name)",
        )
        .single();

      if (error) {
        setEventError(error.message);
        return;
      }

      const updatedItem = updated as UserEventItem;
      setMyEvents((prev) =>
        prev.map((ev) => (ev.id === updatedItem.id ? updatedItem : ev)),
      );
      setSelectedEvent(updatedItem);
      setEditingEvent(false);
      setDraftEventPhotoUri(null);
    } catch (err) {
      setEventError(
        err instanceof Error ? err.message : "Erro ao atualizar divulgação.",
      );
    } finally {
      setSavingEvent(false);
    }
  }

  function handleDeleteEvent(eventItem: UserEventItem) {
    if (!userId) return;

    Alert.alert(
      "Excluir divulgação",
      `Remover "${eventItem.title}" do radar?`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            setDeletingId(eventItem.id);
            try {
              const { error } = await supabase
                .from("events")
                .delete()
                .eq("id", eventItem.id)
                .eq("author_id", userId);

              if (!error) {
                setMyEvents((prev) =>
                  prev.filter((item) => item.id !== eventItem.id),
                );
                setSelectedEvent((current) =>
                  current?.id === eventItem.id ? null : current,
                );
                setEditingEvent(false);
              }
            } finally {
              setDeletingId(null);
            }
          },
        },
      ],
    );
  }

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.bg }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const placeContext = params.placeName ?? "Praia Grande (PG)";
  const isDeletingSelected =
    selectedEvent !== null && deletingId === selectedEvent.id;

  return (
    <View style={[styles.safe, { backgroundColor: colors.bg }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadProfileData(true)}
            tintColor="#FFFFFF"
          />
        }
      >
        {/* Topo com degradê azul -> transição -> fundo da tela */}
        <LinearGradient
            colors={[
              colors.primary,
              colors.primary,
              scheme === "dark" ? "#0B172C" : "#DCE8FF",
              colors.bg,
            ]}
            locations={[0, 0.48, 0.78, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.heroGradient}
          >
          <SafeAreaView edges={["top"]} style={styles.heroInner}>
            <View style={styles.headerBlock}>
              <View style={styles.headerRow}>
                {avatarUrl ? (
                  <Image
                    source={{ uri: avatarUrl }}
                    style={styles.avatarImage}
                  />
                ) : (
                  <View
                    style={[styles.avatar, { backgroundColor: "#FFFFFF" }]}
                  >
                    <Text
                      style={[styles.avatarText, { color: colors.primary }]}
                    >
                      {getInitials(displayName, username, email)}
                    </Text>
                  </View>
                )}

                <View style={styles.identity}>
                  <Text style={styles.name} numberOfLines={1}>
                    {displayName}
                  </Text>
                  {!!username && (
                    <Text style={styles.handleText} numberOfLines={1}>
                      @{username}
                    </Text>
                  )}
                  {!!email && (
                    <Text style={styles.email} numberOfLines={1}>
                      {email}
                    </Text>
                  )}
                </View>

                <Pressable
                  onPress={openProfileEditor}
                  hitSlop={8}
                  style={styles.editBtn}
                >
                  <Text style={styles.editBtnText}>Editar</Text>
                </Pressable>
              </View>

              <View style={styles.statsRow}>
                <View style={styles.statInline}>
                  <Text style={styles.statValue}>{myEvents.length}</Text>
                  <Text style={styles.statLabel}>
                    {myEvents.length === 1 ? "divulgação" : "divulgações"}
                  </Text>
                </View>

                <View style={styles.statInline}>
                  <Text style={styles.statValue}>{recruitersCount}</Text>
                  <Text style={styles.statLabel}>
                    {recruitersCount === 1 ? "recrutador" : "Recrutações"}
                  </Text>
                </View>

                <View style={styles.statInline}>
                  <Text style={styles.statValue}>{recruitingCount}</Text>
                  <Text style={styles.statLabel}>
                    {recruitingCount === 1 ? "recrutação" : "Recrutas"}
                  </Text>
                </View>
              </View>
            </View>
          </SafeAreaView>
        </LinearGradient>

        {/* Corpo da tela em fundo sólido */}
        <View style={[styles.bodyContainer, { backgroundColor: colors.bg }]}>
          {/* Segmento interno */}
          <View
            style={[
              styles.segmentWrap,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Pressable
              onPress={() => setActiveTab("publish")}
              style={[
                styles.segmentBtn,
                activeTab === "publish" && { backgroundColor: colors.primary },
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  {
                    color:
                      activeTab === "publish"
                        ? colors.primaryText
                        : colors.muted,
                  },
                ]}
              >
                Divulgar
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setActiveTab("events")}
              style={[
                styles.segmentBtn,
                activeTab === "events" && { backgroundColor: colors.primary },
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  {
                    color:
                      activeTab === "events"
                        ? colors.primaryText
                        : colors.muted,
                  },
                ]}
              >
                Meus eventos
              </Text>
            </Pressable>
          </View>

          {/* Conteúdo da aba */}
          {activeTab === "publish" ? (
            <View style={styles.publishCenter}>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/publish",
                    params: {
                      ...(params.placeId ? { placeId: params.placeId } : {}),
                      ...(params.placeName
                        ? { placeName: params.placeName }
                        : {}),
                    },
                  })
                }
                style={({ pressed }) => [
                  styles.addFab,
                  {
                    backgroundColor: colors.primary,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Adicionar divulgação"
              >
                <Text
                  style={[styles.addFabText, { color: colors.primaryText }]}
                >
                  +
                </Text>
              </Pressable>

              <Text style={[styles.publishHint, { color: colors.muted }]}>
                Nova divulgação em{" "}
                <Text style={{ color: colors.text, fontWeight: "700" }}>
                  {placeContext}
                </Text>
              </Text>
            </View>
          ) : (
            <View style={styles.sectionContent}>
              {myEvents.length === 0 ? (
                <View style={styles.emptyState}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    Nenhuma divulgação ainda
                  </Text>
                  <Text style={[styles.sectionBody, { color: colors.muted }]}>
                    Quando você publicar um evento no Projeto X, ele aparecerá
                    aqui em grade com detalhes e opção de edição.
                  </Text>
                </View>
              ) : (
                <View style={styles.grid}>
                  {myEvents.map((ev) => (
                    <Pressable
                      key={ev.id}
                      onPress={() => openEventSheet(ev)}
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
                          onError={(e) => {
                            console.warn(
                              "Erro ao carregar imagem:",
                              ev.image_url,
                              e.nativeEvent,
                            );
                          }}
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
          )}
        </View>
      </ScrollView>

      {/* Modal: Editar Perfil */}
      <Modal
        visible={editProfileOpen}
        transparent
        animationType="fade"
        onRequestClose={() => !savingProfile && setEditProfileOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={[styles.modalBackdrop, { backgroundColor: colors.backdrop }]}
        >
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.bg, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              Editar perfil
            </Text>

            <View style={styles.avatarPickerRow}>
              {draftAvatarUri || avatarUrl ? (
                <Image
                  source={{ uri: draftAvatarUri || avatarUrl || "" }}
                  style={[
                    styles.pickerAvatar,
                    { backgroundColor: colors.card },
                  ]}
                />
              ) : (
                <View
                  style={[
                    styles.pickerAvatar,
                    {
                      backgroundColor: colors.primary,
                      justifyContent: "center",
                      alignItems: "center",
                    },
                  ]}
                >
                  <Text
                    style={[styles.avatarText, { color: colors.primaryText }]}
                  >
                    {getInitials(draftName, draftUsername, email)}
                  </Text>
                </View>
              )}

              <Pressable
                onPress={() => void pickAvatarImage()}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
                  Trocar foto
                </Text>
              </Pressable>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: colors.muted }]}>
                Nome
              </Text>
              <TextInput
                value={draftName}
                onChangeText={setDraftName}
                placeholder="Seu nome"
                placeholderTextColor={colors.muted}
                maxLength={60}
                style={[
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, { color: colors.muted }]}>
                Nick
              </Text>
              <TextInput
                value={draftUsername}
                onChangeText={setDraftUsername}
                placeholder="seu_nick"
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={30}
                style={[
                  styles.input,
                  {
                    color: colors.text,
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}
              />
            </View>

            {!!profileError && (
              <Text style={[styles.errorText, { color: colors.danger }]}>
                {profileError}
              </Text>
            )}

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setEditProfileOpen(false)}
                disabled={savingProfile}
                style={styles.modalCancel}
              >
                <Text style={[styles.modalCancelText, { color: colors.muted }]}>
                  Cancelar
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handleSaveProfile()}
                disabled={savingProfile}
                style={[
                  styles.modalSave,
                  { backgroundColor: colors.primary },
                  savingProfile && { opacity: 0.7 },
                ]}
              >
                {savingProfile ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text
                    style={[
                      styles.modalSaveText,
                      { color: colors.primaryText },
                    ]}
                  >
                    Salvar
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Bottom Sheet: Detalhes e Edição da Divulgação */}
      <Modal
        visible={selectedEvent !== null}
        transparent
        animationType="slide"
        onRequestClose={closeEventSheet}
      >
        <View
          style={[styles.sheetBackdrop, { backgroundColor: colors.backdrop }]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closeEventSheet}
          />

          {selectedEvent && (
            <KeyboardAvoidingView
              behavior={Platform.OS === "ios" ? "padding" : undefined}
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
                <Image
                  source={{
                    uri: draftEventPhotoUri || selectedEvent.image_url || "",
                  }}
                  style={[
                    styles.sheetImage,
                    { backgroundColor: colors.card },
                  ]}
                  resizeMode="cover"
                />

                {editingEvent ? (
                  <>
                    <Pressable
                      onPress={() => void pickEventPhoto()}
                      style={[
                        styles.secondaryBtn,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                          alignSelf: "flex-start",
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.secondaryBtnText,
                          { color: colors.text },
                        ]}
                      >
                        Trocar foto da divulgação
                      </Text>
                    </Pressable>

                    <View style={styles.fieldGroup}>
                      <Text style={[styles.fieldLabel, { color: colors.muted }]}>
                        Lugar (título)
                      </Text>
                      <TextInput
                        value={draftTitle}
                        onChangeText={setDraftTitle}
                        placeholder="Ex.: Canto do Forte"
                        placeholderTextColor={colors.muted}
                        maxLength={90}
                        style={[
                          styles.input,
                          {
                            color: colors.text,
                            backgroundColor: colors.card,
                            borderColor: colors.border,
                          },
                        ]}
                      />
                    </View>

                    <View style={styles.fieldGroup}>
                      <Text style={[styles.fieldLabel, { color: colors.muted }]}>
                        Legenda
                      </Text>
                      <TextInput
                        value={draftDescription}
                        onChangeText={setDraftDescription}
                        placeholder="O que tá rolando?"
                        placeholderTextColor={colors.muted}
                        multiline
                        maxLength={180}
                        style={[
                          styles.input,
                          styles.multilineInput,
                          {
                            color: colors.text,
                            backgroundColor: colors.card,
                            borderColor: colors.border,
                          },
                        ]}
                      />
                    </View>
                  </>
                ) : (
                  <>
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
                      {new Date(selectedEvent.starts_at).toLocaleString(
                        "pt-BR",
                        {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        },
                      )}
                    </Text>
                  </>
                )}

                {!!eventError && (
                  <Text style={[styles.errorText, { color: colors.danger }]}>
                    {eventError}
                  </Text>
                )}
              </ScrollView>

              <View
                style={[
                  styles.sheetActions,
                  { borderTopColor: colors.border },
                ]}
              >
                {editingEvent ? (
                  <>
                    <Pressable
                      onPress={() => {
                        setEditingEvent(false);
                        setDraftEventPhotoUri(null);
                        setEventError(null);
                      }}
                      disabled={savingEvent}
                      style={styles.sheetDeleteBtn}
                    >
                      <Text
                        style={[styles.modalCancelText, { color: colors.muted }]}
                      >
                        Cancelar
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => void handleSaveEvent()}
                      disabled={savingEvent}
                      style={[
                        styles.sheetCloseBtn,
                        { backgroundColor: colors.primary },
                        savingEvent && { opacity: 0.7 },
                      ]}
                    >
                      {savingEvent ? (
                        <ActivityIndicator
                          size="small"
                          color={colors.primaryText}
                        />
                      ) : (
                        <Text
                          style={[
                            styles.sheetCloseText,
                            { color: colors.primaryText },
                          ]}
                        >
                          Salvar alterações
                        </Text>
                      )}
                    </Pressable>
                  </>
                ) : (
                  <>
                    <Pressable
                      onPress={() => handleDeleteEvent(selectedEvent)}
                      disabled={isDeletingSelected}
                      hitSlop={8}
                      style={styles.sheetDeleteBtn}
                    >
                      {isDeletingSelected ? (
                        <ActivityIndicator
                          size="small"
                          color={colors.danger}
                        />
                      ) : (
                        <Text
                          style={[
                            styles.sheetDeleteText,
                            { color: colors.danger },
                          ]}
                        >
                          Excluir
                        </Text>
                      )}
                    </Pressable>

                    <Pressable
                      onPress={() => setEditingEvent(true)}
                      hitSlop={8}
                      style={styles.sheetEditBtn}
                    >
                      <Text
                        style={[styles.sheetEditText, { color: colors.primary }]}
                      >
                        Editar
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={closeEventSheet}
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
                  </>
                )}
              </View>
            </KeyboardAvoidingView>
          )}
        </View>
      </Modal>
    </View>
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
  scrollContent: {
    paddingBottom: 110,
  },
  heroGradient: {
    width: "100%",
  },
  heroInner: {
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingTop: 18,
    paddingBottom: 150,
  },
  bodyContainer: {
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingTop: 0,
    gap: 20,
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
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.7)",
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
    color: "#FFFFFF",
  },
  handleText: {
    fontSize: 13,
    fontWeight: "700",
    color: "rgba(255, 255, 255, 0.92)",
  },
  email: {
    fontSize: 12,
    color: "rgba(255, 255, 255, 0.78)",
  },
  editBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  editBtnText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#FFFFFF",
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
    color: "#FFFFFF",
  },
  statLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "rgba(255, 255, 255, 0.85)",
  },
  segmentWrap: {
    flexDirection: "row",
    borderRadius: 16,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  segmentText: {
    fontSize: 14,
    fontWeight: "800",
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
  modalBackdrop: {
    flex: 1,
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 20,
    gap: 14,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: "900",
  },
  avatarPickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  pickerAvatar: {
    width: 68,
    height: 68,
    borderRadius: 999,
  },
  secondaryBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: "800",
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  multilineInput: {
    minHeight: 82,
    textAlignVertical: "top",
  },
  errorText: {
    fontSize: 13,
    fontWeight: "700",
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 10,
    marginTop: 4,
  },
  modalCancel: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: "700",
  },
  modalSave: {
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  modalSaveText: {
    fontSize: 14,
    fontWeight: "800",
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheetContainer: {
    maxHeight: "88%",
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
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  sheetDeleteBtn: {
    paddingHorizontal: 12,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetDeleteText: {
    fontSize: 14,
    fontWeight: "800",
  },
  sheetEditBtn: {
    paddingHorizontal: 12,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetEditText: {
    fontSize: 14,
    fontWeight: "800",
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
  publishCenter: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 36,
    gap: 14,
  },
  addFab: {
    width: 96,
    height: 96,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  addFabText: {
    fontSize: 48,
    lineHeight: 52,
    fontWeight: "300",
    includeFontPadding: false,
  },
  publishHint: {
    fontSize: 13,
    textAlign: "center",
    paddingTop: 50,
  },
});