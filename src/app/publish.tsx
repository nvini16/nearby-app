import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";
import { useThemePreference } from "../lib/theme-preference";

const palette = {
  light: {
    primary: "#1D63ED",
    primaryText: "#FFFFFF",
  },
  dark: {
    primary: "#3B82F6",
    primaryText: "#05080F",
  },
};

const MEDIA_BUCKET = "event-media";

interface PlaceOption {
  id: string;
  name: string;
}

export default function PublishStoryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    placeId?: string;
    placeName?: string;
  }>();

  const scheme =
    useThemePreference().resolvedTheme === "dark" ? "dark" : "light";
  const colors = palette[scheme];

  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();

  const [facing, setFacing] = useState<"back" | "front">("back");
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);

  // Menu flutuante vertical expansível (centro-direito)
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(menuAnim, {
      toValue: menuOpen ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [menuAnim, menuOpen]);

  function toggleMenu() {
    setMenuOpen((prev) => !prev);
  }

  // Dados da divulgação
  const [caption, setCaption] = useState("");
  const [placeId, setPlaceId] = useState<string | null>(params.placeId ?? null);
  const [placeName, setPlaceName] = useState(params.placeName ?? "");
  const [places, setPlaces] = useState<PlaceOption[]>([]);

  // Modais leves para editar legenda e lugar
  const [editorMode, setEditorMode] = useState<"caption" | "place" | null>(
    null,
  );
  const [draftCaption, setDraftCaption] = useState("");
  const [draftPlaceName, setDraftPlaceName] = useState("");

  const [publishing, setPublishing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Pede acesso à câmera ao entrar na tela
  useEffect(() => {
    if (!permission) return;
    if (!permission.granted && permission.canAskAgain) {
      void requestPermission();
    }
  }, [permission, requestPermission]);

  // Carrega catálogo de lugares para sugestão rápida
  useEffect(() => {
    let active = true;
    async function loadPlaces() {
      const { data } = await supabase
        .from("places")
        .select("id, name")
        .order("created_at", { ascending: true });

      if (!active || !data) return;
      setPlaces(data);

      if (params.placeId) {
        const match = data.find((p) => p.id === params.placeId);
        if (match) {
          setPlaceId(match.id);
          setPlaceName((prev) => prev || match.name);
        }
      } else if (params.placeName) {
        const match = data.find(
          (p) => p.name.toLowerCase() === params.placeName?.toLowerCase(),
        );
        if (match) setPlaceId(match.id);
      }
    }
    void loadPlaces();
    return () => {
      active = false;
    };
  }, [params.placeId, params.placeName]);

  async function handleTakePhoto() {
    if (!cameraRef.current || capturing) return;
    setFeedback(null);
    setCapturing(true);
    try {
      const shot = await cameraRef.current.takePictureAsync({
        quality: 0.78,
        skipProcessing: false,
      });
      if (shot?.uri) {
        setPhotoUri(shot.uri);
      }
    } finally {
      setCapturing(false);
    }
  }

  function openCaptionEditor() {
    setDraftCaption(caption);
    setEditorMode("caption");
  }

  function openPlaceEditor() {
    setDraftPlaceName(placeName);
    setEditorMode("place");
  }

  function saveEditor() {
    if (editorMode === "caption") {
      setCaption(draftCaption.trim());
    } else if (editorMode === "place") {
      const clean = draftPlaceName.trim();
      setPlaceName(clean);
      const matched = places.find(
        (p) => p.name.toLowerCase() === clean.toLowerCase(),
      );
      setPlaceId(matched ? matched.id : null);
    }
    setEditorMode(null);
  }

  function base64ToUint8Array(base64: string): Uint8Array {
    const binaryString = globalThis.atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i += 1) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  }

  async function uploadPhoto(uri: string, userId: string): Promise<string> {
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    const bytes = base64ToUint8Array(base64);
    if (bytes.byteLength < 100) {
      throw new Error("Arquivo de imagem inválido ou vazio ao ler a captura.");
    }

    const filePath = `${userId}/${Date.now()}.jpg`;

    const { error: uploadError } = await supabase.storage
      .from(MEDIA_BUCKET)
      .upload(filePath, bytes, {
        contentType: "image/jpeg",
        upsert: false,
      });

    if (uploadError) {
      throw new Error(`Falha no upload da mídia: ${uploadError.message}`);
    }

    const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(filePath);
    if (!data?.publicUrl) {
      throw new Error("Não foi possível gerar a URL pública da imagem.");
    }

    return data.publicUrl;
  }

  async function handlePublish() {
    setFeedback(null);

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.user) {
      setFeedback("Sessão expirada. Volte ao perfil e entre novamente.");
      return;
    }

    if (!photoUri) {
      setFeedback("Tire uma foto do lugar antes de divulgar.");
      return;
    }

    setPublishing(true);
    try {
      const imageUrl = await uploadPhoto(photoUri, session.user.id);

      const placeLabel = placeName.trim();
      const captionText = caption.trim();

      const payload: Record<string, unknown> = {
        place_id: placeId,
        author_id: session.user.id,
        title: placeLabel || "Praia Grande",
        description: captionText || null,
        starts_at: new Date().toISOString(),
        status: "published",
        image_url: imageUrl,
      };

      const { error } = await supabase.from("events").insert(payload);

      if (error) {
        setFeedback(error.message);
        return;
      }

      router.replace({
        pathname: "/(tabs)/profile",
        params: { focus: "events" },
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erro inesperado ao publicar.";
      setFeedback(message);
    } finally {
      setPublishing(false);
    }
  }

  async function handlePickFromGallery() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        "Permissão necessária",
        "Permita o acesso à galeria para escolher uma foto.",
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [4, 5],
      quality: 0.85,
    });

    if (!result.canceled && result.assets[0]?.uri) {
      setPhotoUri(result.assets[0].uri);
    }
  }

  const actionItemsTranslateX = menuAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [44, 0],
  });

  if (!permission) {
    return (
      <View style={styles.permissionScreen}>
        <ActivityIndicator size="large" color="#FFFFFF" />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.permissionScreen}>
        <Text style={styles.permTitle}>Câmera necessária para divulgar</Text>
        <Text style={styles.permBody}>
          O Projeto X usa a câmera em tela cheia para você registrar sua nova
          divulgação.
        </Text>
        <Pressable
          onPress={() => void requestPermission()}
          style={[styles.permBtn, { backgroundColor: colors.primary }]}
        >
          <Text style={[styles.permBtnText, { color: colors.primaryText }]}>
            Permitir câmera
          </Text>
        </Pressable>
        <Pressable onPress={() => router.back()} style={styles.permGhost}>
          <Text style={styles.permGhostText}>Voltar ao perfil</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.root}>
      {/* Fundo: Câmera ao vivo ou foto capturada */}
      {photoUri ? (
        <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} />
      ) : (
        <CameraView
          ref={cameraRef}
          facing={facing}
          style={StyleSheet.absoluteFill}
        />
      )}

      {/* Barra superior mínima */}
      <SafeAreaView style={styles.topBar} edges={["top"]}>
        <Pressable onPress={() => router.back()} style={styles.glassBtn}>
          <Text style={styles.glassBtnText}>✕</Text>
        </Pressable>

        <View style={styles.placePill}>
          <View style={styles.placePillRow}>
            <Ionicons name="location" size={14} color="#FFFFFF" />
            <Text style={styles.placePillText} numberOfLines={1}>
              {placeName || "Sem lugar definido"}
            </Text>
          </View>
        </View>

        {photoUri ? (
          <Pressable
            onPress={() => setPhotoUri(null)}
            style={styles.glassPillBtn}
          >
            <Text style={styles.glassPillText}>Refazer</Text>
          </Pressable>
        ) : (
          <View style={styles.topSpacer} />
        )}
      </SafeAreaView>

      {/* Menu flutuante vertical expansível (centro-direito) */}
      <View style={styles.floatingDock} pointerEvents="box-none">
        <Animated.View
          style={[
            styles.dockActions,
            {
              opacity: menuAnim,
              transform: [{ translateX: actionItemsTranslateX }],
            },
          ]}
          pointerEvents={menuOpen ? "auto" : "none"}
        >
          <Pressable onPress={openCaptionEditor} style={styles.dockActionBtn}>
            <Text style={styles.dockIcon}>Aa</Text>
          </Pressable>

          <Pressable onPress={openPlaceEditor} style={styles.dockActionBtn}>
            <Ionicons name="location" size={18} color="#FFFFFF" />
          </Pressable>
        </Animated.View>

        <Pressable
          onPress={toggleMenu}
          style={[
            styles.dockToggle,
            {
              backgroundColor: menuOpen
                ? colors.primary
                : "rgba(0,0,0,0.65)",
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Expandir menu de divulgação"
        >
          <Text style={styles.dockToggleText}>{menuOpen ? "›" : "☰"}</Text>
        </Pressable>
      </View>

      {/* Preview discreto da legenda sobre o Story */}
      {!!caption && (
        <Pressable onPress={openCaptionEditor} style={styles.captionOverlay}>
          <Text style={styles.captionOverlayText}>{caption}</Text>
        </Pressable>
      )}

      {/* Rodapé: Capturar ou Publicar */}
      <SafeAreaView style={styles.bottomBar} edges={["bottom"]}>
        {feedback && <Text style={styles.feedbackText}>{feedback}</Text>}

        {!photoUri ? (
          <View style={styles.captureRow}>
            <Pressable
              onPress={() => void handlePickFromGallery()}
              disabled={capturing}
              hitSlop={10}
              style={({ pressed }) => [
                styles.sideControlBtn,
                { opacity: pressed || capturing ? 0.7 : 1 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Escolher foto da galeria"
            >
              <Ionicons name="images-outline" size={24} color="#FFFFFF" />
            </Pressable>

            <Pressable
              onPress={() => void handleTakePhoto()}
              disabled={capturing}
              style={({ pressed }) => [
                styles.shutterOuter,
                { opacity: pressed || capturing ? 0.75 : 1 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Tirar foto"
            >
              {capturing ? (
                <ActivityIndicator color="#05080F" />
              ) : (
                <View style={styles.shutterInner} />
              )}
            </Pressable>

            <Pressable
              onPress={() =>
                setFacing((prev) => (prev === "back" ? "front" : "back"))
              }
              disabled={capturing}
              hitSlop={10}
              style={({ pressed }) => [
                styles.sideControlBtn,
                { opacity: pressed || capturing ? 0.7 : 1 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Alternar câmera frontal e traseira"
            >
              <Ionicons name="camera-reverse-outline" size={24} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={() => void handlePublish()}
            disabled={publishing}
            style={[
              styles.publishBtn,
              { backgroundColor: colors.primary },
              publishing && { opacity: 0.7 },
            ]}
          >
            {publishing ? (
              <ActivityIndicator color={colors.primaryText} />
            ) : (
              <Text
                style={[styles.publishBtnText, { color: colors.primaryText }]}
              >
                Divulgar
              </Text>
            )}
          </Pressable>
        )}
      </SafeAreaView>

      {/* Modal compacto para Legenda / Lugar */}
      <Modal
        visible={editorMode !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEditorMode(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {editorMode === "caption" ? "Criar legenda" : "Nome do lugar"}
            </Text>

            {editorMode === "caption" ? (
              <TextInput
                value={draftCaption}
                onChangeText={setDraftCaption}
                placeholder="O que tá rolando agora?"
                placeholderTextColor="#94A3B8"
                multiline
                autoFocus
                maxLength={180}
                style={styles.modalInput}
              />
            ) : (
              <>
                <TextInput
                  value={draftPlaceName}
                  onChangeText={setDraftPlaceName}
                  placeholder="Ex.: Quiosques do Canto do Forte"
                  placeholderTextColor="#94A3B8"
                  autoFocus
                  style={styles.modalInput}
                />

                {places.length > 0 && (
                  <View style={styles.suggestionsRow}>
                    {places.slice(0, 4).map((item) => (
                      <Pressable
                        key={item.id}
                        onPress={() => {
                          setDraftPlaceName(item.name);
                          setPlaceId(item.id);
                        }}
                        style={styles.suggestionChip}
                      >
                        <Text style={styles.suggestionText} numberOfLines={1}>
                          {item.name}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </>
            )}

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setEditorMode(null)}
                style={styles.modalCancel}
              >
                <Text style={styles.modalCancelText}>Cancelar</Text>
              </Pressable>
              <Pressable
                onPress={saveEditor}
                style={[styles.modalSave, { backgroundColor: colors.primary }]}
              >
                <Text
                  style={[styles.modalSaveText, { color: colors.primaryText }]}
                >
                  Salvar
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#05080F",
  },
  permissionScreen: {
    flex: 1,
    backgroundColor: "#05080F",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
    gap: 14,
  },
  permTitle: {
    color: "#FFFFFF",
    fontSize: 22,
    fontWeight: "900",
    textAlign: "center",
  },
  permBody: {
    color: "#CBD5E1",
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
  },
  permBtn: {
    marginTop: 6,
    borderRadius: 14,
    paddingHorizontal: 22,
    paddingVertical: 14,
  },
  permBtnText: {
    fontSize: 15,
    fontWeight: "800",
  },
  permGhost: {
    paddingVertical: 8,
  },
  permGhostText: {
    color: "#94A3B8",
    fontSize: 14,
    fontWeight: "700",
  },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 10,
  },
  glassBtn: {
    width: 42,
    height: 42,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
  },
  glassBtnText: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "800",
  },
  glassPillBtn: {
    paddingHorizontal: 14,
    height: 42,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
  },
  glassPillText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  placePill: {
    flex: 1,
    maxWidth: 220,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
  },
  placePillRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  placePillText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
    flexShrink: 1,
  },
  floatingDock: {
    position: "absolute",
    right: 14,
    top: "42%",
    zIndex: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dockActions: {
    gap: 10,
    alignItems: "flex-end",
  },
  dockActionBtn: {
    minWidth: 40,
    paddingHorizontal: 10,
    paddingVertical: 10,
    display: "flex",
    alignItems: "center",
    borderRadius: 999,
    backgroundColor: "rgba(5,8,15,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    gap: 2,
  },
  dockIcon: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "900",
    
  },
  dockToggle: {
    width: 54,
    height: 56,
    borderRadius: 999,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  dockToggleText: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "900",
  },
  captionOverlay: {
    position: "absolute",
    left: 24,
    right: 84,
    bottom: 140,
    zIndex: 12,
    backgroundColor: "rgba(0,0,0,0.62)",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  captionOverlayText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 21,
  },
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
    alignItems: "center",
    paddingBottom: 26,
    paddingHorizontal: 20,
    gap: 10,
  },
  feedbackText: {
    color: "#FFFFFF",
    backgroundColor: "rgba(220,38,38,0.85)",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    fontSize: 13,
    fontWeight: "700",
  },
  shutterOuter: {
    width: 78,
    height: 78,
    borderRadius: 999,
    borderWidth: 4,
    borderColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  shutterInner: {
    width: 60,
    height: 60,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
  },
  publishBtn: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 18,
    paddingVertical: 16,
    alignItems: "center",
  },
  publishBtnText: {
    fontSize: 16,
    fontWeight: "900",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.7)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    backgroundColor: "#0C1424",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#1E3252",
    padding: 18,
    gap: 12,
  },
  modalTitle: {
    color: "#F3F7FF",
    fontSize: 18,
    fontWeight: "800",
  },
  modalInput: {
    backgroundColor: "#05080F",
    borderWidth: 1,
    borderColor: "#1E3252",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: "#F3F7FF",
    fontSize: 15,
    minHeight: 50,
  },
  suggestionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  suggestionChip: {
    backgroundColor: "#12203A",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  suggestionText: {
    color: "#E2E8F0",
    fontSize: 12,
    fontWeight: "700",
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 4,
  },
  modalCancel: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  modalCancelText: {
    color: "#9BB0CE",
    fontWeight: "700",
  },
  modalSave: {
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  modalSaveText: {
    fontWeight: "800",
  },
  topSpacer: {
    width: 40,
    height: 40,
  },
  captureRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 32,
  },
  sideControlBtn: {
    width: 48,
    height: 48,
    borderRadius: 999,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
});