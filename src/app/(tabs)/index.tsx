import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AuthModal } from "../../components/AuthModal";
import { PlaceDetailsModal } from "../../components/PlaceDetailsModal";
import { PlaceItem, PlacesCarousel } from "../../components/PlacesCarousel";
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
    border: "#1B2E4B",
    text: "#F3F7FF",
    muted: "#8FA6C7",
    primary: "#3B82F6",
    primaryText: "#05080F",
  },
};

const PG_PLACES: PlaceItem[] = [
  {
    id: "canto-do-forte",
    name: "Quiosques do Canto do Forte",
    description: "Resenha de fim de tarde, vista aberta e movimento constante.",
    location: "Canto do Forte, PG",
    image:
      "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQwXgKGITJVZ7AC78pL8boQHNHdUOVCDaBg2ngWJxPaVQ&s=10",
  },
  {
    id: "boqueirao",
    name: "Circuito Boqueirão",
    description:
      "Bares, esquentas e rolês fáceis de encaixar no fim de semana.",
    location: "Boqueirão, PG",
    image:
      "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcR-PSB_W_gSPsZP-5DSWEOiJAe4sdEJic50CkIlC-Effw&s=10",
  },
  {
    id: "guilhermina",
    name: "Orla da Guilhermina",
    description: "Encontros rápidos, calçadão cheio e clima leve pós-praia.",
    location: "Guilhermina, PG",
    image:
      "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcT3vCvjaxnC1AecuZUg28K977i8J4fys4s1cK-48Rs9Vbtv_b38dAGgZE4&s=10",
  },
  {
    id: "nova-mirim",
    name: "Pontos da Nova Mirim",
    description: "Conexões locais, quadras e eventos de bairro no radar.",
    location: "Nova Mirim, PG",
    image:
      "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTlPGpTO-_qgKfdmRhmTAG1COVYeCFDoEXikKdCe5PN5g&s=10",
  },
];

interface ProfileSummary {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
}

interface FeedEventItem {
  id: string;
  author_id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  created_at: string;
  places?: { name: string } | { name: string }[] | null;
}

function getFeedPlaceLabel(item: FeedEventItem): string {
  const placeName = Array.isArray(item.places)
    ? item.places[0]?.name
    : item.places?.name;
  return placeName || item.title || "Praia Grande";
}

function getAuthorInitials(profile?: ProfileSummary): string {
  const source =
    profile?.display_name?.trim() || profile?.username?.trim() || "PX";
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function formatPostDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function HomeScreen() {
  const router = useRouter();
  const mode = useThemePreference().resolvedTheme === "dark" ? "dark" : "light";
  const colors = palette[mode];

  const scrollRef = useRef<ScrollView>(null);

  const [selectedPlace, setSelectedPlace] = useState<PlaceItem | null>(null);

  const [authVisible, setAuthVisible] = useState(false);
  const [pendingPlace, setPendingPlace] = useState<PlaceItem | null>(null);

  const [places, setPlaces] = useState<PlaceItem[]>(PG_PLACES);
  const [feedEvents, setFeedEvents] = useState<FeedEventItem[]>([]);
  const [profilesById, setProfilesById] = useState<
    Record<string, ProfileSummary>
  >({});
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});
  const [recruitedIds, setRecruitedIds] = useState<Record<string, boolean>>({});
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadFeed = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const uid = session?.user?.id ?? null;
    setCurrentUserId(uid);

    const { data: eventsData, error } = await supabase
      .from("events")
      .select(
        "id, author_id, title, description, image_url, created_at, places(name)",
      )
      .order("created_at", { ascending: false })
      .limit(30);

    if (error || !eventsData) {
      return;
    }

    const list = eventsData as FeedEventItem[];
    setFeedEvents(list);

    if (list.length === 0) {
      setProfilesById({});
      setLikeCounts({});
      setLikedIds({});
      setRecruitedIds({});
      return;
    }

    const eventIds = list.map((ev) => ev.id);
    const authorIds = Array.from(
      new Set(list.map((ev) => ev.author_id).filter(Boolean)),
    );

    const [{ data: likesData }, { data: profilesData }, recruitsRes] =
      await Promise.all([
        supabase
          .from("event_likes")
          .select("event_id, user_id")
          .in("event_id", eventIds),
        authorIds.length > 0
          ? supabase
              .from("profiles")
              .select("id, display_name, username, avatar_url")
              .in("id", authorIds)
          : Promise.resolve({ data: [] }),
        uid && authorIds.length > 0
          ? supabase
              .from("profile_recruits")
              .select("target_id")
              .eq("recruiter_id", uid)
              .in("target_id", authorIds)
          : Promise.resolve({ data: [] }),
      ]);

    const profileMap: Record<string, ProfileSummary> = {};
    for (const p of (profilesData ?? []) as ProfileSummary[]) {
      profileMap[p.id] = p;
    }
    setProfilesById(profileMap);

    const counts: Record<string, number> = {};
    const mine: Record<string, boolean> = {};

    for (const row of likesData ?? []) {
      counts[row.event_id] = (counts[row.event_id] ?? 0) + 1;
      if (uid && row.user_id === uid) {
        mine[row.event_id] = true;
      }
    }

    const recruitedMap: Record<string, boolean> = {};
    for (const row of recruitsRes?.data ?? []) {
      if (row?.target_id) {
        recruitedMap[row.target_id] = true;
      }
    }

    setLikeCounts(counts);
    setLikedIds(mine);
    setRecruitedIds(recruitedMap);
  }, []);

  const [searchOpen, setSearchOpen] = useState(false);
const [searchQuery, setSearchQuery] = useState("");
const [searchLoading, setSearchLoading] = useState(false);
const [placeResults, setPlaceResults] = useState<PlaceItem[]>([]);
const [profileResults, setProfileResults] = useState<ProfileSummary[]>([]);

const searchInputRef = useRef<TextInput>(null);

useEffect(() => {
  if (!searchOpen) return;
  const focusTimer = setTimeout(() => searchInputRef.current?.focus(), 120);
  return () => clearTimeout(focusTimer);
}, [searchOpen]);

useEffect(() => {
  if (!searchOpen) return;
  const raw = searchQuery.trim();
  if (!raw) {
    setPlaceResults([]);
    setProfileResults([]);
    setSearchLoading(false);
    return;
  }

  const isHandleOnly = raw.startsWith("@");
  const cleanTerm = isHandleOnly ? raw.slice(1).trim() : raw;
  if (!cleanTerm) {
    setPlaceResults([]);
    setProfileResults([]);
    setSearchLoading(false);
    return;
  }

  const timer = setTimeout(() => {
    void (async () => {
      setSearchLoading(true);
      try {
        const [placesRes, profilesRes] = await Promise.all([
          !isHandleOnly
            ? supabase
                .from("places")
                .select("id, name, description, location, image_url")
                .or(
                  `name.ilike.%${cleanTerm}%,location.ilike.%${cleanTerm}%`,
                )
                .limit(6)
            : Promise.resolve({ data: [] }),
          supabase
            .from("profiles")
            .select("id, display_name, username, avatar_url")
            .or(
              `username.ilike.%${cleanTerm}%,display_name.ilike.%${cleanTerm}%`,
            )
            .limit(6),
        ]);

        const matchedPlaces: PlaceItem[] = (placesRes.data ?? []).map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description,
          location: row.location,
          image: row.image_url,
        }));

        setPlaceResults(matchedPlaces);
        setProfileResults((profilesRes.data ?? []) as ProfileSummary[]);
      } finally {
        setSearchLoading(false);
      }
    })();
  }, 260);

  return () => clearTimeout(timer);
}, [searchOpen, searchQuery]);

function closeSearch() {
  setSearchOpen(false);
  setSearchQuery("");
  setPlaceResults([]);
  setProfileResults([]);
}

  useEffect(() => {
    async function loadPlaces() {
      const { data, error } = await supabase
        .from("places")
        .select("id, name, description, location, image_url")
        .eq("is_featured", true)
        .order("created_at", { ascending: true });

      if (error || !data || data.length === 0) {
        return;
      }

      setPlaces(
        data.map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description,
          location: row.location,
          image: row.image_url,
        })),
      );
    }

    void loadPlaces();
    void loadFeed();
  }, [loadFeed]);

  useFocusEffect(
    useCallback(() => {
      void loadFeed();
    }, [loadFeed]),
  );

  function goToProfilePublish(place: PlaceItem | null) {
    router.push({
      pathname: "/profile",
      params: {
        focus: "publish",
        ...(place?.id ? { placeId: place.id } : {}),
        ...(place?.name ? { placeName: place.name } : {}),
      },
    });
  }

  function handleOpenAuthorProfile(authorId: string) {
    if (!authorId) return;

    if (currentUserId && authorId === currentUserId) {
      router.push({
        pathname: "/profile",
        params: { focus: "events" },
      });
      return;
    }

    router.push({
      pathname: "/user/[id]",
      params: { id: authorId },
    });
  }

  async function runProtectedPublish(place: PlaceItem | null) {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setPendingPlace(place);
      setAuthVisible(true);
      return;
    }

    goToProfilePublish(place);
  }

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await loadFeed();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleToggleLike(eventId: string) {
    let uid = currentUserId;
    if (!uid) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      uid = session?.user?.id ?? null;
      setCurrentUserId(uid);
    }

    if (!uid) {
      setPendingPlace(null);
      setAuthVisible(true);
      return;
    }

    const currentlyLiked = Boolean(likedIds[eventId]);
    const prevCount = likeCounts[eventId] ?? 0;

    setLikedIds((prev) => ({ ...prev, [eventId]: !currentlyLiked }));
    setLikeCounts((prev) => ({
      ...prev,
      [eventId]: Math.max(0, prevCount + (currentlyLiked ? -1 : 1)),
    }));

    const { error } = currentlyLiked
      ? await supabase
          .from("event_likes")
          .delete()
          .eq("event_id", eventId)
          .eq("user_id", uid)
      : await supabase
          .from("event_likes")
          .insert({ event_id: eventId, user_id: uid });

    if (error) {
      setLikedIds((prev) => ({ ...prev, [eventId]: currentlyLiked }));
      setLikeCounts((prev) => ({ ...prev, [eventId]: prevCount }));
    }
  }

  async function handleToggleRecruit(targetId: string) {
    if (!targetId) return;

    let uid = currentUserId;
    if (!uid) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      uid = session?.user?.id ?? null;
      setCurrentUserId(uid);
    }

    if (!uid) {
      setPendingPlace(null);
      setAuthVisible(true);
      return;
    }

    if (uid === targetId) return;

    const currentlyRecruited = Boolean(recruitedIds[targetId]);
    setRecruitedIds((prev) => ({ ...prev, [targetId]: !currentlyRecruited }));

    const { error } = currentlyRecruited
      ? await supabase
          .from("profile_recruits")
          .delete()
          .eq("recruiter_id", uid)
          .eq("target_id", targetId)
      : await supabase
          .from("profile_recruits")
          .insert({ recruiter_id: uid, target_id: targetId });

    if (error) {
      setRecruitedIds((prev) => ({ ...prev, [targetId]: currentlyRecruited }));
    }
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />

      <SafeAreaView
  edges={["top"]}
  style={[
    styles.headerSafe,
    { backgroundColor: colors.bg, borderBottomColor: colors.border },
  ]}
>
  {!searchOpen ? (
    <View style={styles.headerRow}>
      {/* Espaçador para manter a logo exatamente centralizada */}
      <View style={styles.headerSide} />

      <Text style={[styles.headerLogo, { color: colors.text }]}>
        PROJETO X
      </Text>
      {/* <Image 120, 28 height: resizeMode="contain" source="{...}" style="{{" width: }}/> */}

      <Pressable
        onPress={() => setSearchOpen(true)}
        hitSlop={10}
        style={[styles.headerSide, styles.headerRight]}
        accessibilityRole="button"
        accessibilityLabel="Buscar lugares ou usuários"
      >
        <Ionicons name="search" size={22} color={colors.text} />
      </Pressable>
    </View>
  ) : (
    <View style={styles.searchHeaderRow}>
      <View
        style={[
          styles.searchBar,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput
          ref={searchInputRef}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Buscar lugar ou @usuario..."
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={[styles.searchInput, { color: colors.text }]}
        />
        {searchQuery.length > 0 && (
          <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        )}
      </View>

      <Pressable
        onPress={closeSearch}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Fechar busca"
      >
        <Text style={[styles.searchCancelText, { color: colors.primary }]}>
          Fechar
        </Text>
      </Pressable>
    </View>
  )}
</SafeAreaView>

{searchOpen && searchQuery.trim().length > 0 && (
  <View
    style={[
      styles.searchResultsPanel,
      { backgroundColor: colors.card, borderColor: colors.border },
    ]}
  >
    {searchLoading ? (
      <View style={styles.searchEmptyState}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    ) : placeResults.length === 0 && profileResults.length === 0 ? (
      <View style={styles.searchEmptyState}>
        <Text style={[styles.searchEmptyText, { color: colors.muted }]}>
          Nenhum lugar ou @ encontrado.
        </Text>
      </View>
    ) : (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: 320 }}
      >
        {profileResults.length > 0 && (
          <View style={styles.resultGroup}>
            <Text style={[styles.resultGroupTitle, { color: colors.muted }]}>
              Pessoas
            </Text>
            {profileResults.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => {
                  closeSearch();
                  handleOpenAuthorProfile(p.id);
                }}
                style={styles.resultItem}
              >
                {p.avatar_url ? (
                  <Image
                    source={{ uri: p.avatar_url }}
                    style={styles.resultAvatar}
                  />
                ) : (
                  <View
                    style={[
                      styles.resultAvatarFallback,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <Text
                      style={[
                        styles.resultAvatarText,
                        { color: colors.primaryText },
                      ]}
                    >
                      {getAuthorInitials(p)}
                    </Text>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text
                    style={[styles.resultTitle, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {p.username ? `@${p.username}` : p.display_name || "morador"}
                  </Text>
                  {!!p.display_name && !!p.username && (
                    <Text
                      style={[styles.resultSub, { color: colors.muted }]}
                      numberOfLines={1}
                    >
                      {p.display_name}
                    </Text>
                  )}
                </View>
              </Pressable>
            ))}
          </View>
        )}

        {placeResults.length > 0 && (
          <View style={styles.resultGroup}>
            <Text style={[styles.resultGroupTitle, { color: colors.muted }]}>
              Lugares
            </Text>
            {placeResults.map((place) => (
              <Pressable
                key={place.id}
                onPress={() => {
                  closeSearch();
                  setSelectedPlace(place);
                }}
                style={styles.resultItem}
              >
                <View
                  style={[
                    styles.resultPlaceIcon,
                    { backgroundColor: `${colors.primary}20` },
                  ]}
                >
                  <Ionicons name="location" size={16} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[styles.resultTitle, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {place.name}
                  </Text>
                  <Text
                    style={[styles.resultSub, { color: colors.muted }]}
                    numberOfLines={1}
                  >
                    {place.location || "Praia Grande, SP"}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    )}
  </View>
)}

      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.primary}
          />
        }
      >
        {/* Seção 1 (no lugar da Hero): Destaques */}
        <SafeAreaView
          edges={["top"]}
          style={[styles.highlightsSection, { backgroundColor: colors.bg }]}
        >
          <View style={styles.sectionHeader}>
            <Text style={[styles.placeholderTitle, { color: colors.text }]}>
              Destaques
            </Text>
            <Text style={[styles.placeholderText, { color: colors.muted }]}>
              Toque em um card para centralizar ou abrir.
            </Text>
          </View>

          <PlacesCarousel
            places={places}
            colors={colors}
            onSelectCenter={(place) => {
              setSelectedPlace(place);
            }}
          />
        </SafeAreaView>

        {/* Seção 2: Feed vertical de divulgações */}
        <View style={styles.feedSection}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.placeholderTitle, { color: colors.text }]}>
              Rolês da galera
            </Text>
            <Text style={[styles.placeholderText, { color: colors.muted }]}>
              Divulgações recentes publicadas em PG.
            </Text>
          </View>

          {feedEvents.length === 0 ? (
            <View
              style={[
                styles.emptyFeedCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.emptyFeedText, { color: colors.muted }]}>
                Nenhuma divulgação por aqui ainda. Seja o primeiro a postar!
              </Text>
            </View>
          ) : (
            feedEvents.map((ev) => {
              const isLiked = Boolean(likedIds[ev.id]);
              const count = likeCounts[ev.id] ?? 0;
              const caption = ev.description?.trim();
              const author =
                ev.author_id && profilesById
                  ? profilesById[ev.author_id]
                  : undefined;
              const handleLabel = author?.username
                ? `@${author.username}`
                : author?.display_name || "morador";
              const isOwnPost = Boolean(
                currentUserId && ev.author_id === currentUserId,
              );
              const isRecruited = Boolean(recruitedIds[ev.author_id]);

              return (
                <View
                  key={ev.id}
                  style={[
                    styles.feedCard,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  {/* Cabeçalho do post: foto + @ do autor + link Recrutar */}
                  <View style={styles.feedHeader}>
                    <View style={styles.feedHeaderLeft}>
                      {author?.avatar_url ? (
                        <Image
                          source={{ uri: author.avatar_url }}
                          style={[
                            styles.feedAvatar,
                            { backgroundColor: colors.border },
                          ]}
                        />
                      ) : (
                        <View
                          style={[
                            styles.feedAvatarFallback,
                            { backgroundColor: colors.primary },
                          ]}
                        >
                          <Text
                            style={[
                              styles.feedAvatarInitials,
                              { color: colors.primaryText },
                            ]}
                          >
                            {getAuthorInitials(author)}
                          </Text>
                        </View>
                      )}

                      <Pressable
                        onPress={() => handleOpenAuthorProfile(ev.author_id)}
                        hitSlop={6}
                        style={({ pressed }) => [
                          styles.feedAuthorLink,
                          pressed && { opacity: 0.7 },
                        ]}
                        accessibilityRole="link"
                        accessibilityLabel={`Ver perfil de ${handleLabel}`}
                      >
                        <Text
                          style={[
                            styles.feedAuthorHandle,
                            {
                              color: colors.primary,
                              textDecorationLine: "underline",
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {handleLabel}
                        </Text>
                      </Pressable>
                    </View>

                    {!isOwnPost && !!ev.author_id && (
                      <Pressable
                        onPress={() => void handleToggleRecruit(ev.author_id)}
                        hitSlop={6}
                        style={({ pressed }) => [
                          styles.recruitLinkBtn,
                          pressed && { opacity: 0.7 },
                        ]}
                        accessibilityRole="link"
                        accessibilityLabel={
                          isRecruited
                            ? `Cancelar recrutamento de ${handleLabel}`
                            : `Recrutar ${handleLabel}`
                        }
                      >
                        <Text
                          style={[
                            styles.recruitLinkText,
                            {
                              color: isRecruited
                                ? colors.muted
                                : colors.primary,
                              textDecorationLine: isRecruited
                                ? "none"
                                : "underline",
                            },
                          ]}
                        >
                          {isRecruited ? "Recrutado" : "Recrutar"}
                        </Text>
                      </Pressable>
                    )}
                  </View>

                  <View style={styles.feedMediaWrap}>
                    {ev.image_url ? (
                      <Image
                        source={{ uri: ev.image_url }}
                        style={styles.feedImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={styles.feedFallback}>
                        <Text style={{ color: colors.muted, fontWeight: "700" }}>
                          {ev.title}
                        </Text>
                      </View>
                    )}

                    {/* Degradê escuro no topo + lugar/título */}
                    <LinearGradient
                      colors={[
                        "rgba(0,0,0,0.82)",
                        "rgba(0,0,0,0.35)",
                        "transparent",
                      ]}
                      locations={[0, 0.55, 1]}
                      pointerEvents="none"
                      style={styles.feedTopGradient}
                    >
                      <View style={styles.feedPlaceRow}>
                        <Ionicons name="location" size={15} color="#FFFFFF" />
                        <Text style={styles.feedPlaceText} numberOfLines={1}>
                          {getFeedPlaceLabel(ev)}
                        </Text>
                      </View>
                    </LinearGradient>

                    {/* Degradê escuro na base + legenda (ou fallback discreto) */}
                    <LinearGradient
                      colors={[
                        "rgba(0,0,0,0)",
                        "rgba(0,0,0,0.55)",
                        "rgba(0,0,0,0.9)",
                      ]}
                      locations={[0, 0.5, 1]}
                      start={{ x: 0.5, y: 0 }}
                      end={{ x: 0.5, y: 1 }}
                      pointerEvents="none"
                      style={styles.feedBottomGradient}
                    >
                      <Text style={styles.feedCaptionText} numberOfLines={3}>
                        {caption || "Sem legenda"}
                      </Text>
                    </LinearGradient>
                  </View>

                  {/* Barra de curtir à esquerda + data e hora à direita */}
                  <View style={styles.feedFooter}>
                    <Pressable
                      onPress={() => void handleToggleLike(ev.id)}
                      hitSlop={8}
                      style={styles.likeBtn}
                      accessibilityRole="button"
                      accessibilityLabel="Curtir divulgação"
                    >
                      <Text
                        style={[
                          styles.heartIcon,
                          { color: isLiked ? colors.primary : colors.muted },
                        ]}
                      >
                        {isLiked ? "♥" : "♡"}
                      </Text>
                      <Text style={[styles.likeCount, { color: colors.text }]}>
                        {count}
                      </Text>
                    </Pressable>

                    <Text style={[styles.feedTimestamp, { color: colors.muted }]}>
                      {formatPostDateTime(ev.created_at)}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </View>

      </ScrollView>

      <PlaceDetailsModal
        place={selectedPlace}
        colors={colors}
        onClose={() => setSelectedPlace(null)}
        onPublishHere={(place) => {
          setSelectedPlace(null);
          void runProtectedPublish(place);
        }}
      />

      <AuthModal
        visible={authVisible}
        contextLabel={pendingPlace?.name}
        colors={colors}
        onClose={() => {
          setAuthVisible(false);
          setPendingPlace(null);
        }}
        onAuthenticated={() => {
          const target = pendingPlace;
          setPendingPlace(null);
          void loadFeed();
          goToProfilePublish(target);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  highlightsSection: {
    width: "100%",
    paddingTop: 12,
    paddingBottom: 16,
    gap: 10,
  },
  placeholderTitle: {
    fontSize: 24,
    fontWeight: "800",
    textAlign: "center",
  },
  placeholderText: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
    maxWidth: 340,
  },
  sectionHeader: {
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: 20,
    marginBottom: 8,
    gap: 6,
  },
  feedSection: {
    width: "100%",
    paddingTop: 20,
    paddingBottom: 104,
    gap: 18,
  },
  emptyFeedCard: {
    marginHorizontal: 20,
    borderRadius: 18,
    borderWidth: 1,
    padding: 20,
    alignItems: "center",
  },
  emptyFeedText: {
    fontSize: 14,
    fontWeight: "600",
    textAlign: "center",
  },
  feedCard: {
    marginHorizontal: 20,
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
  },
  feedHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  feedHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  feedAvatar: {
    width: 34,
    height: 34,
    borderRadius: 999,
  },
  feedAvatarFallback: {
    width: 34,
    height: 34,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  feedAvatarInitials: {
    fontSize: 12,
    fontWeight: "900",
  },
  feedAuthorLink: {
    flexShrink: 1,
    paddingVertical: 2,
  },
  feedAuthorHandle: {
    fontSize: 14,
    fontWeight: "800",
  },
  recruitLinkBtn: {
    paddingVertical: 2,
    paddingLeft: 4,
  },
  recruitLinkText: {
    fontSize: 13,
    fontWeight: "800",
  },
  feedMediaWrap: {
    width: "100%",
    height: 390,
    position: "relative",
    overflow: "hidden",
  },
  feedImage: {
    ...StyleSheet.absoluteFillObject,
    width: "100%",
    height: "100%",
    zIndex: 0,
  },
  feedFallback: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  feedTopGradient: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 2,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 34,
  },
  feedBottomGradient: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 2,
    paddingHorizontal: 14,
    paddingTop: 42,
    paddingBottom: 14,
  },
  feedPlaceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    zIndex: 2,
  },
  feedPlaceText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
    flexShrink: 1,
  },
  feedCaptionText: {
    color: "#FFFFFF",
    fontSize: 15,
    lineHeight: 21,
    fontWeight: "600",
    zIndex: 2,
  },
  feedFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  likeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  heartIcon: {
    fontSize: 22,
    lineHeight: 24,
    fontWeight: "800",
  },
  likeCount: {
    fontSize: 15,
    fontWeight: "800",
  },
  feedTimestamp: {
    fontSize: 12,
    fontWeight: "600",
  },
  headerSafe: {
  borderBottomWidth: StyleSheet.hairlineWidth,
  zIndex: 25,
},
headerRow: {
  height: 52,
  paddingHorizontal: 18,
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
},
headerSide: {
  width: 36,
  justifyContent: "center",
},
headerRight: {
  alignItems: "flex-end",
},
headerLogo: {
  fontSize: 17,
  fontWeight: "900",
  letterSpacing: 2.2,
},
searchHeaderRow: {
  height: 52,
  paddingHorizontal: 16,
  flexDirection: "row",
  alignItems: "center",
  gap: 10,
},
searchBar: {
  flex: 1,
  height: 38,
  borderRadius: 999,
  borderWidth: 1,
  paddingHorizontal: 12,
  flexDirection: "row",
  alignItems: "center",
  gap: 8,
},
searchInput: {
  flex: 1,
  fontSize: 14,
  fontWeight: "600",
  paddingVertical: 0,
},
searchCancelText: {
  fontSize: 14,
  fontWeight: "800",
},
searchResultsPanel: {
  marginHorizontal: 16,
  marginTop: 6,
  borderRadius: 18,
  borderWidth: 1,
  overflow: "hidden",
  zIndex: 20,
},
searchEmptyState: {
  paddingVertical: 18,
  paddingHorizontal: 16,
  alignItems: "center",
},
searchEmptyText: {
  fontSize: 13,
  fontWeight: "600",
},
resultGroup: {
  paddingVertical: 8,
},
resultGroupTitle: {
  fontSize: 11,
  fontWeight: "800",
  textTransform: "uppercase",
  letterSpacing: 0.8,
  paddingHorizontal: 14,
  paddingBottom: 6,
},
resultItem: {
  flexDirection: "row",
  alignItems: "center",
  gap: 10,
  paddingHorizontal: 14,
  paddingVertical: 9,
},
resultAvatar: {
  width: 34,
  height: 34,
  borderRadius: 999,
},
resultAvatarFallback: {
  width: 34,
  height: 34,
  borderRadius: 999,
  alignItems: "center",
  justifyContent: "center",
},
resultAvatarText: {
  fontSize: 12,
  fontWeight: "900",
},
resultPlaceIcon: {
  width: 34,
  height: 34,
  borderRadius: 999,
  alignItems: "center",
  justifyContent: "center",
},
resultTitle: {
  fontSize: 14,
  fontWeight: "800",
},
resultSub: {
  fontSize: 12,
  fontWeight: "600",
},
});