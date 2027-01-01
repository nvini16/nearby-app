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
import AsyncStorage from "@react-native-async-storage/async-storage";
import { DARK_MAP_STYLE, LIGHT_MAP_STYLE } from "../../constants/map-styles";

type PinPromptKey = "move_tip" | "delete_confirm";

function getPromptStorageKey(key: PinPromptKey, uid: string | null) {
  return `projetox:hide_pin_prompt:${key}:${uid ?? "anon"}`;
}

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

type FilterKey = "all" | "mine" | "orla" | "bairros" | "agora";

interface PlaceRow {
  id: string;
  name: string;
  description: string | null;
  location: string | null;
  latitude?: number | null;
  longitude?: number | null;
  created_by?: string | null;
  is_featured?: boolean | null;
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
  const [moveTipVisible, setMoveTipVisible] = useState(false);

  const [places, setPlaces] = useState<PlaceRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [selectedPlace, setSelectedPlace] = useState<PlaceRow | null>(null);

  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [placeToDelete, setPlaceToDelete] = useState<PlaceRow | null>(null);
  const [deletingPin, setDeletingPin] = useState(false);

  // Criação ou reposicionamento via long-press
  const [editingPositionPlaceId, setEditingPositionPlaceId] = useState<
    string | null
  >(null);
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

  // Modal de edição de pin existente
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editingPlace, setEditingPlace] = useState<PlaceRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [hiddenPrompts, setHiddenPrompts] = useState<
  Record<PinPromptKey, boolean>
>({
  move_tip: false,
  delete_confirm: false,
});
const [dontAskAgain, setDontAskAgain] = useState(false);

  // Auth
  const [userId, setUserId] = useState<string | null>(null);
  const [authVisible, setAuthVisible] = useState(false);
  const [authContextLabel, setAuthContextLabel] = useState(
    "Adicionar pin no mapa do Projeto X",
  );
  const [pendingAction, setPendingAction] = useState<"pin" | "mine" | null>(
    null,
  );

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
        "id, name, description, location, latitude, longitude, created_by, is_featured",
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

      if (filter === "mine") {
        if (!userId || place.created_by !== userId) return false;
      }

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
  }, [countsByPlace, filter, places, query, userId]);

  async function handleSelectFilter(key: FilterKey) {
    if (key === "mine") {
      let currentUid = userId;
      if (!currentUid) {
        const { data } = await supabase.auth.getSession();
        currentUid = data.session?.user?.id ?? null;
        setUserId(currentUid);
      }

      if (!currentUid) {
        setPendingAction("mine");
        setAuthContextLabel("Ver seus pins no mapa do Projeto X");
        setAuthVisible(true);
        return;
      }
    }

    setFilter(key);
  }

  function handleLongPress(event: LongPressEvent) {
    const { latitude, longitude } = event.nativeEvent.coordinate;
    if (!editingPositionPlaceId) {
      setSelectedPlace(null);
    }
    setDraftCoord({ latitude, longitude });
    setPinError(null);
  }

  function startAdjustPosition(place: PlaceRow) {
  if (!userId || place.created_by !== userId) return;
  setEditingPositionPlaceId(place.id);
  if (hasValidCoords(place)) {
    setDraftCoord({ latitude: place.latitude, longitude: place.longitude });
  }
  setMoveTipVisible(true);
}

  async function handleSaveAdjustedPosition() {
    if (!editingPositionPlaceId || !draftCoord || !userId) return;

    setSavingPosition(true);
    try {
      const { data, error } = await supabase
        .from("places")
        .update({
          latitude: draftCoord.latitude,
          longitude: draftCoord.longitude,
        })
        .eq("id", editingPositionPlaceId)
        .eq("created_by", userId)
        .select("id");

      if (error) {
        Alert.alert("Erro ao atualizar", error.message);
        return;
      }

      if (!data || data.length === 0) {
        Alert.alert(
          "Não atualizado",
          "Nenhuma linha foi alterada no banco. Verifique suas permissões (RLS) para este pin.",
        );
        return;
      }

      setPlaces((prev) =>
        prev.map((p) =>
          p.id === editingPositionPlaceId
            ? {
                ...p,
                latitude: draftCoord.latitude,
                longitude: draftCoord.longitude,
              }
            : p,
        ),
      );
      setSelectedPlace((prev) =>
        prev && prev.id === editingPositionPlaceId
          ? {
              ...prev,
              latitude: draftCoord.latitude,
              longitude: draftCoord.longitude,
            }
          : prev,
      );
      setEditingPositionPlaceId(null);
      setDraftCoord(null);
    } finally {
      setSavingPosition(false);
    }
  }

  function openEditModal(place: PlaceRow) {
    if (!userId || place.created_by !== userId) return;
    setEditingPlace(place);
    setEditName(place.name);
    setEditLocation(place.location ?? "Praia Grande, SP");
    setEditDescription(place.description ?? "");
    setEditError(null);
    setEditModalVisible(true);
  }

  async function handleSaveEditPin() {
    if (!editingPlace || !userId) return;

    const cleanName = editName.trim();
    if (!cleanName) {
      setEditError("O nome do local não pode ficar vazio.");
      return;
    }

    setSavingEdit(true);
    setEditError(null);

    try {
      const nextLocation = editLocation.trim() || "Praia Grande, SP";
      const nextDescription =
        editDescription.trim() || "Ponto adicionado pela comunidade";

      const { data, error } = await supabase
        .from("places")
        .update({
          name: cleanName,
          location: nextLocation,
          description: nextDescription,
        })
        .eq("id", editingPlace.id)
        .eq("created_by", userId)
        .select("id, name, location, description");

      if (error) {
        setEditError(error.message);
        return;
      }

      if (!data || data.length === 0) {
        setEditError(
          "Nenhuma linha foi atualizada no banco. Verifique a política RLS de UPDATE.",
        );
        return;
      }

      setPlaces((prev) =>
        prev.map((p) =>
          p.id === editingPlace.id
            ? {
                ...p,
                name: cleanName,
                location: nextLocation,
                description: nextDescription,
              }
            : p,
        ),
      );
      setSelectedPlace((prev) =>
        prev && prev.id === editingPlace.id
          ? {
              ...prev,
              name: cleanName,
              location: nextLocation,
              description: nextDescription,
            }
          : prev,
      );
      setEditModalVisible(false);
      setEditingPlace(null);
    } finally {
      setSavingEdit(false);
    }
  }

  function handleDeletePin(place: PlaceRow) {
  if (!userId || place.created_by !== userId) return;
  setPlaceToDelete(place);
  setDeleteModalVisible(true);
}

async function handleConfirmDeletePin() {
  if (!placeToDelete || !userId) return;

  const target = placeToDelete;
  setDeletingPin(true);

  try {
    const { data, error } = await supabase
      .from("places")
      .delete()
      .eq("id", target.id)
      .eq("created_by", userId)
      .select("id");

    if (error) {
      Alert.alert("Erro ao excluir", error.message);
      return;
    }

    if (!data || data.length === 0) {
      Alert.alert(
        "Não excluído",
        "Nenhuma linha foi removida no banco. Verifique a política RLS de DELETE.",
      );
      return;
    }

    setPlaces((prev) => prev.filter((p) => p.id !== target.id));
    setSelectedPlace((prev) => (prev?.id === target.id ? null : prev));
    setEditingPositionPlaceId((prev) => (prev === target.id ? null : prev));
    setDraftCoord(null);
    setDeleteModalVisible(false);
    setPlaceToDelete(null);
  } finally {
    setDeletingPin(false);
  }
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
      setPendingAction("pin");
      setAuthContextLabel("Adicionar pin no mapa do Projeto X");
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
      setPendingAction("pin");
      setAuthContextLabel("Adicionar pin no mapa do Projeto X");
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
        image_url: "",
        latitude: draftCoord.latitude,
        longitude: draftCoord.longitude,
        created_by: currentUid,
        is_featured: false,
      };

      const { data, error } = await supabase
        .from("places")
        .insert(payload)
        .select(
          "id, name, description, location, latitude, longitude, created_by, is_featured",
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
      setEditingPositionPlaceId(null);
      setPinModalVisible(false);
      setPinName("");
      setPinDescription("");
    } finally {
      setSavingPin(false);
    }
  }

  async function loadHiddenPrompts(uid: string | null) {
  const [moveRaw, deleteRaw] = await Promise.all([
    AsyncStorage.getItem(getPromptStorageKey("move_tip", uid)),
    AsyncStorage.getItem(getPromptStorageKey("delete_confirm", uid)),
  ]);

  setHiddenPrompts({
    move_tip: moveRaw === "1",
    delete_confirm: deleteRaw === "1",
  });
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
  customMapStyle={resolvedTheme === "dark" ? DARK_MAP_STYLE : LIGHT_MAP_STYLE}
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
                setEditingPositionPlaceId(null);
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
                name={editingPositionPlaceId ? "location" : "add"}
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
              ["mine", "Meus pins"],
              ["orla", "Orla"],
              ["bairros", "Bairros"],
              ["agora", "Agora"],
            ] as const
          ).map(([key, label]) => {
            const active = filter === key;
            return (
              <Pressable
                key={key}
                onPress={() => void handleSelectFilter(key)}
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

      {/* Botão flutuante para salvar posição editada */}
      {draftCoord && editingPositionPlaceId && (
        <View style={[styles.draftFabWrap, { bottom: bottomOffset }]}>
          <Pressable
            onPress={() => {
              setEditingPositionPlaceId(null);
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

      {/* Botão flutuante para criar novo pin */}
      {draftCoord && !editingPositionPlaceId && !selectedPlace && (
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

      {selectedPlace && !editingPositionPlaceId && (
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
                  onPress={() => openEditModal(selectedPlace)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Editar dados do pin"
                >
                  <Ionicons name="pencil" size={19} color={colors.primary} />
                </Pressable>
                <Pressable
                  onPress={() => startAdjustPosition(selectedPlace)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Ajustar posição"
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

      {/* Modal de edição do pin */}
      <Modal
        visible={editModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setEditModalVisible(false)}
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
              Editar pin
            </Text>

            <TextInput
              value={editName}
              onChangeText={setEditName}
              placeholder="Nome do local"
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
              value={editLocation}
              onChangeText={setEditLocation}
              placeholder="Bairro / referência"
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
              value={editDescription}
              onChangeText={setEditDescription}
              placeholder="Descrição curta"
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

            {editError && <Text style={styles.errorText}>{editError}</Text>}

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => {
                  setEditModalVisible(false);
                  setEditingPlace(null);
                }}
                disabled={savingEdit}
                style={styles.modalCancel}
              >
                <Text style={[styles.modalCancelText, { color: colors.muted }]}>
                  Cancelar
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handleSaveEditPin()}
                disabled={savingEdit}
                style={[styles.modalSave, { backgroundColor: colors.primary }]}
              >
                {savingEdit ? (
                  <ActivityIndicator size="small" color={colors.primaryText} />
                ) : (
                  <Text
                    style={[styles.modalSaveText, { color: colors.primaryText }]}
                  >
                    Salvar alterações
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
  visible={moveTipVisible}
  transparent
  animationType="fade"
  onRequestClose={() => setMoveTipVisible(false)}
>
  <View style={styles.modalBackdrop}>
    <View
      style={[
        styles.modalCard,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <View style={styles.tipHeader}>
        <View
          style={[
            styles.tipIconBadge,
            { backgroundColor: `${colors.primary}22` },
          ]}
        >
          <Ionicons name="move" size={20} color={colors.primary} />
        </View>
        <Text style={[styles.modalTitle, { color: colors.text }]}>
          Ajustar posição
        </Text>
      </View>

      <Text style={[styles.tipBody, { color: colors.muted }]}>
        Segure o dedo em outro ponto do mapa e toque em{" "}
        <Text style={{ color: colors.text, fontWeight: "800" }}>
          Salvar posição
        </Text>
        .
      </Text>

      <View style={styles.modalActions}>
        <Pressable
          onPress={() => setMoveTipVisible(false)}
          style={[styles.modalSave, { backgroundColor: colors.primary }]}
        >
          <Text style={[styles.modalSaveText, { color: colors.primaryText }]}>
            Entendi
          </Text>
        </Pressable>
      </View>
      <Pressable
  onPress={() => setDontAskAgain((prev) => !prev)}
  style={styles.dontAskRow}
  accessibilityRole="checkbox"
  accessibilityState={{ checked: dontAskAgain }}
>
  <Ionicons
    name={dontAskAgain ? "checkbox" : "square-outline"}
    size={20}
    color={dontAskAgain ? colors.primary : colors.muted}
  />
  <Text style={[styles.dontAskText, { color: colors.muted }]}>
    Não perguntar novamente
  </Text>
</Pressable>
    </View>
  </View>
</Modal>

<Modal
  visible={deleteModalVisible}
  transparent
  animationType="fade"
  onRequestClose={() => {
    if (!deletingPin) {
      setDeleteModalVisible(false);
      setPlaceToDelete(null);
    }
  }}
>
  <View style={styles.modalBackdrop}>
    <View
      style={[
        styles.modalCard,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <View style={styles.tipHeader}>
        <View
          style={[
            styles.tipIconBadge,
            { backgroundColor: "rgba(239, 68, 68, 0)" },
          ]}
        >
          <Ionicons name="trash" size={20} color="#EF4444" />
        </View>
        <Text style={[styles.modalTitle, { color: colors.text }]}>
          Excluir pin
        </Text>
      </View>

      <Text style={[styles.tipBody, { color: colors.muted }]}>
        Remover{" "}
        <Text style={{ color: colors.text, fontWeight: "800" }}>
          "{placeToDelete?.name ?? ""}"
        </Text>{" "}
        do mapa? Divulgações antigas não serão apagadas.
      </Text>

      <View style={styles.modalActions}>
        <Pressable
          onPress={() => {
            setDeleteModalVisible(false);
            setPlaceToDelete(null);
          }}
          disabled={deletingPin}
          style={styles.modalCancel}
        >
          <Text style={[styles.modalCancelText, { color: colors.muted }]}>
            Cancelar
          </Text>
        </Pressable>

        <Pressable
          onPress={() => void handleConfirmDeletePin()}
          disabled={deletingPin}
          style={[styles.modalSave, { backgroundColor: "#EF4444" }]}
        >
          {deletingPin ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={[styles.modalSaveText, { color: "#FFFFFF" }]}>
              Excluir
            </Text>
          )}
        </Pressable>
      </View>
    </View>
  </View>
</Modal>

      <AuthModal
        visible={authVisible}
        contextLabel={authContextLabel}
        colors={colors}
        onClose={() => {
          setAuthVisible(false);
          setPendingAction(null);
        }}
        onAuthenticated={() => {
          const action = pendingAction;
          setAuthVisible(false);
          setPendingAction(null);
          void loadData();
          if (action === "pin" && draftCoord) {
            setPinError(null);
            setPinModalVisible(true);
          } else if (action === "mine") {
            setFilter("mine");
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
  tipHeader: {
  flexDirection: "row",
  alignItems: "center",
  gap: 10,
},
tipIconBadge: {
  width: 36,
  height: 36,
  borderRadius: 12,
  alignItems: "center",
  justifyContent: "center",
},
tipBody: {
  fontSize: 14,
  lineHeight: 20,
  fontWeight: "500",
},
});