import { Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { PlaceItem } from "./PlacesCarousel";

interface PlaceDetailsModalProps {
  place: PlaceItem | null;
  onClose: () => void;
  onPublishHere?: (place: PlaceItem) => void;
  colors: {
    bg: string;
    card: string;
    border: string;
    text: string;
    muted: string;
    primary: string;
    primaryText: string;
  };
}

export function PlaceDetailsModal({
  place,
  onClose,
  onPublishHere,
  colors,
}: PlaceDetailsModalProps) {
  return (
    <Modal
      visible={Boolean(place)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.dismissArea} onPress={onClose} />

        {place && (
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
          >
            <Image source={{ uri: place.image }} style={styles.cover} />

            <View style={styles.content}>
              <Text style={[styles.location, { color: colors.primary }]}>
                {place.location.toUpperCase()}
              </Text>

              <Text style={[styles.title, { color: colors.text }]}>
                {place.name}
              </Text>

              <Text style={[styles.description, { color: colors.muted }]}>
                {place.description}
              </Text>

              <View style={styles.actions}>
                <Pressable
                  onPress={() => {
                    onPublishHere?.(place);
                  }}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    { backgroundColor: colors.primary },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.primaryButtonText,
                      { color: colors.primaryText },
                    ]}
                  >
                    Divulgar neste local
                  </Text>
                </Pressable>

                <Pressable
                  onPress={onClose}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    { borderColor: colors.border },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.secondaryText, { color: colors.text }]}>
                    Fechar
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.55)",
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    overflow: "hidden",
  },
  cover: {
    width: "100%",
    height: 210,
  },
  content: {
    padding: 20,
    gap: 10,
  },
  location: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
  },
  title: {
    fontSize: 24,
    fontWeight: "900",
  },
  description: {
    fontSize: 15,
    lineHeight: 22,
  },
  actions: {
    marginTop: 10,
    gap: 10,
  },
  primaryButton: {
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
  },
  primaryButtonText: {
    fontSize: 15,
    fontWeight: "800",
  },
  secondaryButton: {
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
  },
  secondaryText: {
    fontSize: 14,
    fontWeight: "700",
  },
  pressed: {
    opacity: 0.8,
  },
});
