import { useEffect, useMemo, useRef, useState } from "react";
import {
    Animated,
    Image,
    NativeScrollEvent,
    NativeSyntheticEvent,
    Pressable,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from "react-native";

export interface PlaceItem {
  id: string;
  name: string;
  description: string;
  location: string;
  image: string;
}

interface PlacesCarouselProps {
  places: PlaceItem[];
  colors: {
    bg: string;
    card: string;
    border: string;
    text: string;
    muted: string;
    primary: string;
  };
  autoPlayMs?: number;
  onSelectCenter?: (place: PlaceItem) => void;
}

export function PlacesCarousel({
  places,
  colors,
  autoPlayMs = 3500,
  onSelectCenter,
}: PlacesCarouselProps) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const cardWidth = Math.round(screenWidth * 0.68);
  const cardHeight = Math.round(screenHeight * 0.44);
  const cardSpacing = 12;
  const itemSize = cardWidth + cardSpacing;
  const sideSpacer = (screenWidth - itemSize) / 2;

  const loopedData = useMemo(
    () =>
      [...places, ...places, ...places].map((item, idx) => ({
        ...item,
        uniqueKey: `${item.id}-${idx}`,
      })),
    [places],
  );

  const initialIndex = places.length;
  const flatListRef =
    useRef<Animated.FlatList<PlaceItem & { uniqueKey: string }>>(null);
  const scrollX = useRef(new Animated.Value(initialIndex * itemSize)).current;

  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const currentIndexRef = useRef(initialIndex);
  const isUserInteracting = useRef(false);
  const hasInitialized = useRef(false);

  function setIndex(index: number) {
    currentIndexRef.current = index;
    setCurrentIndex(index);
  }

  function normalizeIndexIfNeeded(index: number) {
    const count = places.length;
    if (count === 0) return index;

    if (index >= count * 2) {
      const target = index - count;
      flatListRef.current?.scrollToOffset({
        offset: target * itemSize,
        animated: false,
      });
      setIndex(target);
      return target;
    }

    if (index < count) {
      const target = index + count;
      flatListRef.current?.scrollToOffset({
        offset: target * itemSize,
        animated: false,
      });
      setIndex(target);
      return target;
    }

    setIndex(index);
    return index;
  }

  // Auto-play sincronizado com o ref
  useEffect(() => {
    if (places.length <= 1) return;

    const interval = setInterval(() => {
      if (isUserInteracting.current) return;

      const baseIndex = normalizeIndexIfNeeded(currentIndexRef.current);
      const nextIndex = baseIndex + 1;

      flatListRef.current?.scrollToOffset({
        offset: nextIndex * itemSize,
        animated: true,
      });
      setIndex(nextIndex);
    }, autoPlayMs);

    return () => clearInterval(interval);
  }, [autoPlayMs, itemSize, places.length]);

  function handleMomentumScrollEnd(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const offsetX = e.nativeEvent.contentOffset.x;
    const rawIndex = Math.round(offsetX / itemSize);
    normalizeIndexIfNeeded(rawIndex);
    isUserInteracting.current = false;
  }

  function handleCardPress(index: number, item: PlaceItem) {
    if (index === currentIndexRef.current) {
      onSelectCenter?.(item);
      return;
    }

    flatListRef.current?.scrollToOffset({
      offset: index * itemSize,
      animated: true,
    });
    setIndex(index);
  }

  return (
    <View style={styles.wrapper}>
      <Animated.FlatList
        ref={flatListRef}
        data={loopedData}
        keyExtractor={(item) => item.uniqueKey}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={itemSize}
        snapToAlignment="start"
        decelerationRate="fast"
        disableIntervalMomentum
        bounces={false}
        contentContainerStyle={{
          paddingHorizontal: sideSpacer,
        }}
        onContentSizeChange={() => {
          if (!hasInitialized.current && places.length > 0) {
            hasInitialized.current = true;
            flatListRef.current?.scrollToOffset({
              offset: initialIndex * itemSize,
              animated: false,
            });
          }
        }}
        getItemLayout={(_, index) => ({
          length: itemSize,
          offset: itemSize * index,
          index,
        })}
        onScrollBeginDrag={() => {
          isUserInteracting.current = true;
        }}
        onMomentumScrollEnd={handleMomentumScrollEnd}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { x: scrollX } } }],
          { useNativeDriver: true },
        )}
        renderItem={({ item, index }) => {
          const inputRange = [
            (index - 1) * itemSize,
            index * itemSize,
            (index + 1) * itemSize,
          ];

          const scale = scrollX.interpolate({
            inputRange,
            outputRange: [0.9, 1.0, 0.9],
            extrapolate: "clamp",
          });

          const opacity = scrollX.interpolate({
            inputRange,
            outputRange: [0.8, 1, 0.8],
            extrapolate: "clamp",
          });

          const isFocused = index === currentIndex;

          return (
            <View
              style={{
                width: itemSize,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Animated.View
                style={[
                  styles.card,
                  {
                    width: cardWidth,
                    height: cardHeight,
                    backgroundColor: colors.card,
                    borderWidth: 0,
                    elevation: 0,
                    shadowOpacity: 0,
                    transform: [{ scale }],
                    opacity,
                  },
                ]}
              >
                <Pressable
                  onPress={() => handleCardPress(index, item)}
                  style={[styles.cardPressable, { height: "100%" }]}
                >
                  <Image
                    source={{ uri: item.image }}
                    style={[
                      styles.image,
                      { height: Math.round(cardHeight * 0.6) },
                    ]}
                  />

                  <View
                    style={[styles.info, { flex: 1, justifyContent: "center" }]}
                  >
                    <Text
                      style={[styles.location, { color: colors.primary }]}
                      numberOfLines={1}
                    >
                      {item.location.toUpperCase()}
                    </Text>

                    <Text
                      style={[styles.name, { color: colors.text }]}
                      numberOfLines={1}
                    >
                      {item.name}
                    </Text>

                    <Text
                      style={[styles.description, { color: colors.muted }]}
                      numberOfLines={2}
                    >
                      {item.description}
                    </Text>
                  </View>
                </Pressable>
              </Animated.View>
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: "100%",
    paddingVertical: 12,
  },
  card: {
    borderRadius: 20,
    overflow: "hidden",
  },
  cardPressable: {
    width: "100%",
  },
  image: {
    width: "100%",
    height: 180,
  },
  info: {
    padding: 16,
    gap: 6,
  },
  location: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
  },
  name: {
    fontSize: 20,
    fontWeight: "800",
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
  },
});
