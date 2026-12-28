import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import MapView, { LongPressEvent, Marker, Region } from "react-native-maps";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { AuthModal } from "../../components/AuthModal";
import { supabase } from "../../lib/supabase";
import { useThemePreference } from "../../lib/theme-preference";

const palette = {
  light: {
    bg: "#FFFFFF",
    surface: "rgba(255, 255, 255, 0.96)",
    card: "#F4F8FF",
    border: "#D6E4FF",
    text: "#0B192C",
    muted: "#4B6382",
    primary: "#1D63ED",
    primaryText: "#FFFFFF",
  },
  dark: {
    bg: "#05080F",
    surface: "rgba(12, 20, 36, 0.96)",
    card: "#0C1424",
    border: "#1E3252",
    text: "#F3F7FF",
    muted: "#9BB0CE",
    primary: "#3B82F6",
    primaryText: "#05080F",
  },
};

type PaletteColors = (typeof palette)["light"];

const PG_REGION: Region = {
  latitude: -24.0058,
  longitude: -46.4123,
  latitudeDelta: 0.085,
  longitudeDelta: 0.11,
};

type FilterKey = "all" | "orla" | "bairros" | "agora";

interface PlaceRow {
  id: string;
  name: string;
  description: string | null;
  location: string | null;
  latitude?: number | null;
  longitude?: number | null;
  created_by?: string | null;
}

interface EventRow {
  id: string;
  place_id: string | null;
  title: string;
  created_at: string;
}

function hasValidCoords(
  place: PlaceRow,
): place is PlaceRow & { latitude: number; longitude: number } {
  return (
    typeof place.latitude === "number" &&
    Number.isFinite(place.latitude) &&
    typeof place.longitude === "number" &&
    Number.isFinite(place.longitude)
  );
}

function inferPlaceKind(place: PlaceRow): "orla" | "interior" {
  const text = `${place.name} ${place.location ?? ""}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return /nova mirim|kennedy|bairro|quadra|praca|interior/.test(text)
    ? "interior"
    : "orla";
}

function PlaceMarker({
  place,
  count,
  isSelected,
  colors,
  themeKey,
  onPress,
}: {
  place: PlaceRow & { latitude: number; longitude: number };
  count: number;
  isSelected: boolean;
  colors: PaletteColors;
  themeKey: string;
  onPress: () => void;
}) {
  const [tracksChanges, setTracksChanges] = useState(true);

  useEffect(() => {
    setTracksChanges(true);
    const timer = setTimeout(() => setTracksChanges(false), 500);
    return () => clearTimeout(timer);
  }, [count, isSelected, themeKey]);

  const bgColor = isSelected ? colors.primary : "#FFFFFF";
  const fgColor = isSelected ? colors.primaryText : "#0B192C";

  return (
    <Marker
      identifier={place.id}
      coordinate={{ latitude: place.latitude, longitude: place.longitude }}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracksChanges}
      onPress={onPress}
    >
      <View
        collapsable={false}
        style={[
          styles.pin,
          {
            backgroundColor: bgColor,
            borderColor: colors.primary,
          },
        ]}
      >
        <Ionicons name="location" size={14} color={fgColor} />
        <Text style={[styles.pinCount, { color: fgColor }]}>{count}</Text>
      </View>
    </Marker>
  );
}

export default function ExploreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { resolvedTheme } = useThemePreference();
  const colors = palette[resolvedTheme];

  const [places, setPlaces] = useState<PlaceRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [selectedPlace, setSelectedPlace] = useState<PlaceRow | null>(null);

  // Criação ou reposicionamento via long-press
  const [editingPlaceId, setEditingPlaceId] = useState<string | null>(null);
  const [draftCoord, setDraftCoord] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [savingPosition, setSavingPosition] = useState(false);

  // Modal de criação de novo pin
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [pinName, setPinName] = useState("");
  const [pinLocation, setPinLocation] = useState("Praia Grande, SP");
  const [pinDescription, setPinDescription] = useState("");
  const [savingPin, setSavingPin] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  // Auth
  const [userId, setUserId] = useState<string | null>(null);
  const [authVisible, setAuthVisible] = useState(false);
  const [pendingOpenPinModal, setPendingOpenPinModal] = useState(false);

  const mapRef = useRef<MapView>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [{ data: sessionData }, eventsRes] = await Promise.all([
      supabase.auth.getSession(),
      supabase
        .from("events")
        .select("id, place_id, title, created_at")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    setUserId(sessionData.session?.user?.id ?? null);

    let placesData: PlaceRow[] = [];
    const withOwnerAndCoords = await supabase
      .from("places")
      .select(
        "id, name, description, location, latitude, longitude, created_by",
      );

    if (!withOwnerAndCoords.error) {
      placesData = (withOwnerAndCoords.data as PlaceRow[]) ?? [];
    } else {
      const withCoords = await supabase
        .from("places")
        .select("id, name, description, location, latitude, longitude");
      placesData = (withCoords.data as PlaceRow[]) ?? [];
    }

    setPlaces(placesData);
    setEvents((eventsRes.data as EventRow[]) ?? []);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

  useEffect(() => {
    void loadData();

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setUserId(session?.user?.id ?? null);
      },
    );

    return () => {
      listener.subscription.unsubscribe();
    };
  }, [loadData]);

  const countsByPlace = useMemo(() => {
    const map: Record<string, number> = {};
    for (const ev of events) {
      if (ev.place_id) {
        map[ev.place_id] = (map[ev.place_id] ?? 0) + 1;
      }
    }
    return map;
  }, [events]);

  const filteredPlaces = useMemo(() => {
    const q = query.trim().toLowerCase();
    return places.filter((place): place is PlaceRow & {
      latitude: number;
      longitude: number;
    } => {
      if (!hasValidCoords(place)) return false;

      const matchesQuery =
        !q ||
        place.name.toLowerCase().includes(q) ||
        (place.location ?? "").toLowerCase().includes(q);
      if (!matchesQuery) return false;

      const kind = inferPlaceKind(place);
      if (filter === "orla") return kind === "orla";
      if (filter === "bairros") return kind === "interior";
      if (filter === "agora") return (countsByPlace[place.id] ?? 0) > 0;
      return true;
    });
  }, [countsByPlace, filter, places, query]);

  function handleLongPress(event: LongPressEvent) {
    const { latitude, longitude } = event.nativeEvent.coordinate;
    if (!editingPlaceId) {
      setSelectedPlace(null);
    }
    setDraftCoord({ latitude, longitude });
    setPinError(null);
  }

  function startAdjustPosition(place: PlaceRow) {
    if (!userId || place.created_by !== userId) return;
    setEditingPlaceId(place.id);
    if (hasValidCoords(place)) {
      setDraftCoord({ latitude: place.latitude, longitude: place.longitude });
    }
    Alert.alert(
      "Ajustar posição",
      "Segure o dedo no novo ponto exato do mapa e toque em Salvar posição.",
    );
  }

  async function handleSaveAdjustedPosition() {
    if (!editingPlaceId || !draftCoord || !userId) return;

    setSavingPosition(true);
    try {
      const { error } = await supabase
        .from("places")
        .update({
          latitude: draftCoord.latitude,
          longitude: draftCoord.longitude,
        })
        .eq("id", editingPlaceId)
        .eq("created_by", userId);

      if (error) {
        Alert.alert("Erro ao atualizar", error.message);
        return;
      }

      setPlaces((prev) =>
        prev.map((p) =>
          p.id === editingPlaceId
            ? {
                ...p,
                latitude: draftCoord.latitude,
                longitude: draftCoord.longitude,
              }
            : p,
        ),
      );
      setSelectedPlace((prev) =>
        prev && prev.id === editingPlaceId
          ? {
              ...prev,
              latitude: draftCoord.latitude,
              longitude: draftCoord.longitude,
            }
          : prev,
      );
      setEditingPlaceId(null);
      setDraftCoord(null);
    } finally {
      setSavingPosition(false);
    }
  }

  function handleDeletePin(place: PlaceRow) {
    if (!userId || place.created_by !== userId) return;

    Alert.alert(
      "Excluir pin",
      `Remover "${place.name}" do mapa? Divulgações antigas não serão apagadas.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: () => {
            void (async () => {
              const { error } = await supabase
                .from("places")
                .delete()
                .eq("id", place.id)
                .eq("created_by", userId);

              if (error) {
                Alert.alert("Erro ao excluir", error.message);
                return;
              }

              setPlaces((prev) => prev.filter((p) => p.id !== place.id));
              setSelectedPlace((prev) => (prev?.id === place.id ? null : prev));
              setEditingPlaceId((prev) => (prev === place.id ? null : prev));
              setDraftCoord(null);
            })();
          },
        },
      ],
    );
  }

  async function handleOpenPinModal() {
    if (!draftCoord) return;

    let currentUid = userId;
    if (!currentUid) {
      const { data } = await supabase.auth.getSession();
      currentUid = data.session?.user?.id ?? null;
      setUserId(currentUid);
    }

    if (!currentUid) {
      setPendingOpenPinModal(true);
      setAuthVisible(true);
      return;
    }

    setPinError(null);
    setPinModalVisible(true);
  }

  async function handleSavePin() {
    if (!draftCoord) return;

    const cleanName = pinName.trim();
    if (!cleanName) {
      setPinError("Dê um nome para o local (ex.: Quiosque 12).");
      return;
    }

    let currentUid = userId;
    if (!currentUid) {
      const { data } = await supabase.auth.getSession();
      currentUid = data.session?.user?.id ?? null;
    }

    if (!currentUid) {
      setPinModalVisible(false);
      setPendingOpenPinModal(true);
      setAuthVisible(true);
      return;
    }

    setSavingPin(true);
    setPinError(null);

    try {
      const payload = {
        name: cleanName,
        location: pinLocation.trim() || "Praia Grande, SP",
        description: pinDescription.trim() || "Ponto adicionado pela comunidade",
        image_url: "", // ou a URL pública de um placeholder no bucket
        latitude: draftCoord.latitude,
        longitude: draftCoord.longitude,
        created_by: currentUid,
      };

      const { data, error } = await supabase
        .from("places")
        .insert(payload)
        .select(
          "id, name, description, location, latitude, longitude, created_by",
        )
        .single();

      if (error) {
        setPinError(error.message);
        return;
      }

      const created = data as PlaceRow;
      setPlaces((prev) => [created, ...prev]);
      setSelectedPlace(created);
      setDraftCoord(null);
      setEditingPlaceId(null);
      setPinModalVisible(false);
      setPinName("");
      setPinDescription("");
    } finally {
      setSavingPin(false);
    }
  }

  const bottomOffset = Math.max(insets.bottom, 12) + 84;
  const canManageSelected = Boolean(
    selectedPlace && userId && selectedPlace.created_by === userId,
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={PG_REGION}
        showsUserLocation
        toolbarEnabled={false}
        onLongPress={handleLongPress}
      >
        {filteredPlaces.map((place) => {
          const count = countsByPlace[place.id] ?? 0;
          const isSelected = selectedPlace?.id === place.id;

          return (
            <PlaceMarker
              key={place.id}
              place={place}
              count={count}
              isSelected={isSelected}
              colors={colors}
              themeKey={resolvedTheme}
              onPress={() => {
                setEditingPlaceId(null);
                setDraftCoord(null);
                setSelectedPlace(place);
                mapRef.current?.animateToRegion(
                  {
                    latitude: place.latitude,
                    longitude: place.longitude,
                    latitudeDelta: 0.035,
                    longitudeDelta: 0.04,
                  },
                  350,
                );
              }}
            />
          );
        })}

        {draftCoord && (
          <Marker
            coordinate={draftCoord}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={false}
          >
            <View
              collapsable={false}
              style={[
                styles.draftPin,
                { backgroundColor: colors.primary, borderColor: "#FFFFFF" },
              ]}
            >
              <Ionicons
                name={editingPlaceId ? "location" : "add"}
                size={18}
                color={colors.primaryText}
              />
            </View>
          </Marker>
        )}
      </MapView>

      <SafeAreaView pointerEvents="box-none" style={styles.overlayTop}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar bairro ou ponto em PG..."
            placeholderTextColor={colors.muted}
            style={[styles.input, { color: colors.text }]}
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery("")} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={colors.muted} />
            </Pressable>
          )}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {(
            [
              ["all", "Tudo"],
              ["orla", "Orla"],
              ["bairros", "Bairros"],
              ["agora", "Agora"],
            ] as const
          ).map(([key, label]) => {
            const active = filter === key;
            return (
              <Pressable
                key={key}
                onPress={() => setFilter(key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? colors.primaryText : colors.text },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </SafeAreaView>

      {loading && (
        <View style={styles.loadingPill}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      )}

      {/* Botão flutuante para salvar posição editada ou criar novo pin */}
      {draftCoord && editingPlaceId && (
        <View style={[styles.draftFabWrap, { bottom: bottomOffset }]}>
          <Pressable
            onPress={() => {
              setEditingPlaceId(null);
              setDraftCoord(null);
            }}
            style={[
              styles.draftCancelBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Cancelar ajuste de posição"
          >
            <Ionicons name="close" size={20} color={colors.text} />
          </Pressable>

          <Pressable
            onPress={() => void handleSaveAdjustedPosition()}
            disabled={savingPosition}
            style={[styles.draftAddFab, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
            accessibilityLabel="Salvar nova posição do pin"
          >
            {savingPosition ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <>
                <Ionicons
                  name="checkmark"
                  size={20}
                  color={colors.primaryText}
                />
                <Text
                  style={[styles.draftAddText, { color: colors.primaryText }]}
                >
                  Salvar posição
                </Text>
              </>
            )}
          </Pressable>
        </View>
      )}

      {draftCoord && !editingPlaceId && !selectedPlace && (
        <View style={[styles.draftFabWrap, { bottom: bottomOffset }]}>
          <Pressable
            onPress={() => setDraftCoord(null)}
            style={[
              styles.draftCancelBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Cancelar novo pin"
          >
            <Ionicons name="close" size={20} color={colors.text} />
          </Pressable>

          <Pressable
            onPress={() => void handleOpenPinModal()}
            style={[styles.draftAddFab, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
            accessibilityLabel="Adicionar pin neste local"
          >
            <Ionicons name="add" size={22} color={colors.primaryText} />
            <Text style={[styles.draftAddText, { color: colors.primaryText }]}>
              Colocar pin
            </Text>
          </Pressable>
        </View>
      )}

      {selectedPlace && !editingPlaceId && (
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              bottom: bottomOffset,
            },
          ]}
        >
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>
                {selectedPlace.name}
              </Text>
              <Text style={[styles.sheetSub, { color: colors.muted }]}>
                {selectedPlace.location ?? "Praia Grande, SP"} •{" "}
                {countsByPlace[selectedPlace.id] ?? 0} divulgações
              </Text>
            </View>

            {canManageSelected && (
              <View style={styles.manageRow}>
                <Pressable
                  onPress={() => startAdjustPosition(selectedPlace)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Ajustar posição do pin"
                >
                  <Ionicons name="move" size={20} color={colors.primary} />
                </Pressable>
                <Pressable
                  onPress={() => handleDeletePin(selectedPlace)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Excluir pin"
                >
                  <Ionicons name="trash" size={20} color="#EF4444" />
                </Pressable>
              </View>
            )}

            <Pressable onPress={() => setSelectedPlace(null)} hitSlop={8}>
              <Ionicons name="close" size={20} color={colors.muted} />
            </Pressable>
          </View>

          <Pressable
            onPress={() =>
              router.push({
                pathname: "/publish",
                params: {
                  placeId: selectedPlace.id,
                  placeName: selectedPlace.name,
                },
              })
            }
            style={[styles.ctaBtn, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.ctaText, { color: colors.primaryText }]}>
              Divulgar aqui
            </Text>
          </Pressable>
        </View>
      )}

      {/* Modal de criação do pin */}
      <Modal
        visible={pinModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPinModalVisible(false)}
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
              Novo pin no mapa
            </Text>

            {draftCoord && (
              <Text style={[styles.coordHint, { color: colors.muted }]}>
                {draftCoord.latitude.toFixed(5)},{" "}
                {draftCoord.longitude.toFixed(5)}
              </Text>
            )}

            <TextInput
              value={pinName}
              onChangeText={setPinName}
              placeholder="Nome do local (ex.: Quiosque 12)"
              placeholderTextColor={colors.muted}
              style={[
                styles.modalInput,
                {
                  backgroundColor: colors.bg,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            <TextInput
              value={pinLocation}
              onChangeText={setPinLocation}
              placeholder="Bairro / referência (ex.: Boqueirão, PG)"
              placeholderTextColor={colors.muted}
              style={[
                styles.modalInput,
                {
                  backgroundColor: colors.bg,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            <TextInput
              value={pinDescription}
              onChangeText={setPinDescription}
              placeholder="Descrição curta (opcional)"
              placeholderTextColor={colors.muted}
              multiline
              style={[
                styles.modalInput,
                styles.modalTextarea,
                {
                  backgroundColor: colors.bg,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />

            {pinError && <Text style={styles.errorText}>{pinError}</Text>}

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setPinModalVisible(false)}
                disabled={savingPin}
                style={styles.modalCancel}
              >
                <Text style={[styles.modalCancelText, { color: colors.muted }]}>
                  Cancelar
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handleSavePin()}
                disabled={savingPin}
                style={[styles.modalSave, { backgroundColor: colors.primary }]}
              >
                {savingPin ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text
                    style={[styles.modalSaveText, { color: colors.primaryText }]}
                  >
                    Salvar pin
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <AuthModal
        visible={authVisible}
        contextLabel="Adicionar pin no mapa do Projeto X"
        colors={colors}
        onClose={() => {
          setAuthVisible(false);
          setPendingOpenPinModal(false);
        }}
        onAuthenticated={() => {
          setAuthVisible(false);
          void loadData();
          if (pendingOpenPinModal && draftCoord) {
            setPendingOpenPinModal(false);
            setPinError(null);
            setPinModalVisible(true);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlayTop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 8,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 44,
  },
  input: { flex: 1, fontSize: 14, fontWeight: "600" },
  chipsRow: { gap: 8, paddingRight: 14 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: "800" },
  pin: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    minWidth: 44,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 2,
  },
  pinCount: {
    fontSize: 12,
    fontWeight: "900",
    includeFontPadding: false,
  },
  draftPin: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
  },
  draftFabWrap: {
    position: "absolute",
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  draftCancelBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  draftAddFab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    height: 48,
    borderRadius: 24,
  },
  draftAddText: {
    fontSize: 14,
    fontWeight: "900",
  },
  loadingPill: {
    position: "absolute",
    top: 120,
    alignSelf: "center",
    padding: 8,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheet: {
    position: "absolute",
    left: 14,
    right: 14,
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  manageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  sheetTitle: { fontSize: 17, fontWeight: "900" },
  sheetSub: { fontSize: 12, fontWeight: "600" },
  ctaBtn: {
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: "center",
  },
  ctaText: { fontSize: 14, fontWeight: "900" },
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
  modalTitle: {
    fontSize: 18,
    fontWeight: "900",
  },
  coordHint: {
    fontSize: 12,
    fontWeight: "700",
  },
  modalInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    fontWeight: "600",
  },
  modalTextarea: {
    minHeight: 74,
    textAlignVertical: "top",
  },
  errorText: {
    color: "#EF4444",
    fontSize: 12,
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
    paddingHorizontal: 12,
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
    minWidth: 104,
    alignItems: "center",
  },
  modalSaveText: {
    fontSize: 14,
    fontWeight: "900",
  },
});