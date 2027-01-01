import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

export interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ArcMenuMode = "root" | "reactions" | "clipboard";

export interface ArcPalette {
  bg: string;
  card: string;
  border: string;
  text: string;
  muted: string;
  primary: string;
  primaryText: string;
}

interface MessageArcMenuProps {
  visible: boolean;
  anchor: AnchorRect | null;
  isMine: boolean;
  colors: ArcPalette;
  messageContent: string;
  hasDraftToPaste?: boolean;
  onClose: () => void;
  onSelectEmoji: (emoji: string) => void;
  onCopySuccess?: (text: string) => void;
  onPasteToDraft?: (text: string) => void;
  onReply?: () => void;
  onDelete?: () => void;
}

const EMOJIS = ["👍", "😂", "❤️", "🔥", "😮", "🙏"] as const;

interface RootOption {
  key: "reactions" | "clipboard" | "reply" | "delete";
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  danger?: boolean;
}

function polarOffset(index: number, total: number, radius: number, flipDown: boolean) {
  if (total <= 1) {
    return { x: 0, y: flipDown ? radius : -radius };
  }
  // Arco de -155° a -25° (cima) ou +25° a +155° (baixo)
  const startDeg = flipDown ? 24 : -156;
  const endDeg = flipDown ? 156 : -24;
  const deg = startDeg + ((endDeg - startDeg) * index) / (total - 1);
  const rad = (deg * Math.PI) / 180;
  return {
    x: Math.cos(rad) * radius,
    y: Math.sin(rad) * radius,
  };
}

async function copyToClipboardSafe(text: string): Promise<boolean> {
  try {
    const mod = await import("expo-clipboard");
    if (typeof mod.setStringAsync === "function") {
      await mod.setStringAsync(text);
      return true;
    }
  } catch {
    // Fallback silencioso se expo-clipboard não estiver no bundle
  }
  return false;
}

export function MessageArcMenu({
  visible,
  anchor,
  isMine,
  colors,
  messageContent,
  hasDraftToPaste = false,
  onClose,
  onSelectEmoji,
  onCopySuccess,
  onPasteToDraft,
  onReply,
  onDelete,
}: MessageArcMenuProps) {
  const { width: screenW, height: screenH } = useWindowDimensions();
  const [mode, setMode] = useState<ArcMenuMode>("root");
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const morphAnim = useRef(new Animated.Value(0)).current;
  const popAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      setMode("root");
      setStatusNote(null);
      popAnim.setValue(0);
      return;
    }

    popAnim.setValue(0.65);
    Animated.spring(popAnim, {
      toValue: 1,
      friction: 7,
      tension: 160,
      useNativeDriver: true,
    }).start();
  }, [visible, popAnim]);

  useEffect(() => {
    if (!visible) return;
    morphAnim.setValue(0.35);
    Animated.timing(morphAnim, {
      toValue: 1,
      duration: 160,
      useNativeDriver: true,
    }).start();
  }, [mode, visible, morphAnim]);

  const rootOptions = useMemo<RootOption[]>(() => {
    const list: RootOption[] = [
      { key: "reactions", label: "Emojis", icon: "happy-outline" },
      { key: "clipboard", label: "Copiar/Colar", icon: "copy-outline" },
    ];
    if (onReply) {
      list.push({ key: "reply", label: "Responder", icon: "arrow-undo-outline" });
    }
    if (isMine && onDelete) {
      list.push({
        key: "delete",
        label: "Apagar",
        icon: "trash-outline",
        danger: true,
      });
    }
    return list;
  }, [isMine, onDelete, onReply]);

  const center = useMemo(() => {
    const radius = mode === "reactions" ? 112 : 102;
    const rawX = anchor ? anchor.x + anchor.width / 2 : screenW / 2;
    const rawY = anchor ? anchor.y + anchor.height / 2 : screenH / 2;

    const marginX = radius + 34;
    const cx = Math.min(Math.max(rawX, marginX), screenW - marginX);

    const flipDown = rawY < radius + 86;
    const minY = flipDown ? 72 : radius + 68;
    const maxY = flipDown ? screenH - radius - 86 : screenH - 72;
    const cy = Math.min(Math.max(rawY, minY), Math.max(minY, maxY));

    return { cx, cy, radius, flipDown };
  }, [anchor, mode, screenH, screenW]);

  if (!visible) return null;

  async function handleCopy() {
    await copyToClipboardSafe(messageContent);
    setStatusNote("Copiado");
    onCopySuccess?.(messageContent);
    setTimeout(() => {
      onClose();
    }, 280);
  }

  function handlePaste() {
    onPasteToDraft?.(messageContent);
    onClose();
  }

  function handleBackdropPress() {
    if (mode !== "root") {
      setStatusNote(null);
      setMode("root");
      return;
    }
    onClose();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleBackdropPress}
    >
      <Pressable style={styles.backdrop} onPress={handleBackdropPress}>
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.stage,
            {
              left: center.cx,
              top: center.cy,
              transform: [{ scale: popAnim }],
            },
          ]}
        >
          {/* Centro do arco: indicador do modo atual ou voltar */}
          <Pressable
            onPress={() => {
              setStatusNote(null);
              if (mode === "root") {
                onClose();
              } else {
                setMode("root");
              }
            }}
            style={[
              styles.hubBtn,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
            accessibilityRole="button"
            accessibilityLabel={mode === "root" ? "Fechar menu" : "Voltar ao menu"}
          >
            <Ionicons
              name={mode === "root" ? "close" : "arrow-back"}
              size={18}
              color={colors.text}
            />
            <Text style={[styles.hubLabel, { color: colors.muted }]}>
              {statusNote
                ? statusNote
                : mode === "root"
                  ? "Opções"
                  : mode === "reactions"
                    ? "Emojis"
                    : "Texto"}
            </Text>
          </Pressable>

          {/* Modo 1: Menu principal em arco (ordem de prioridade) */}
          {mode === "root" &&
            rootOptions.map((opt, idx) => {
              const pos = polarOffset(
                idx,
                rootOptions.length,
                center.radius,
                center.flipDown,
              );
              return (
                <Animated.View
                  key={opt.key}
                  style={[
                    styles.nodeWrap,
                    {
                      opacity: morphAnim,
                      transform: [{ translateX: pos.x }, { translateY: pos.y }],
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => {
                      setStatusNote(null);
                      if (opt.key === "reactions") {
                        setMode("reactions");
                        return;
                      }
                      if (opt.key === "clipboard") {
                        setMode("clipboard");
                        return;
                      }
                      if (opt.key === "reply") {
                        onReply?.();
                        onClose();
                        return;
                      }
                      if (opt.key === "delete") {
                        onDelete?.();
                        onClose();
                      }
                    }}
                    style={[
                      styles.actionNode,
                      {
                        backgroundColor: opt.danger ? "#2A1116" : colors.card,
                        borderColor: opt.danger ? "#EF4444" : colors.border,
                      },
                    ]}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={18}
                      color={opt.danger ? "#EF4444" : colors.primary}
                    />
                    <Text
                      style={[
                        styles.nodeText,
                        { color: opt.danger ? "#FCA5A5" : colors.text },
                      ]}
                      numberOfLines={1}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                </Animated.View>
              );
            })}

          {/* Modo 2: Sub-arco de emojis */}
          {mode === "reactions" &&
            EMOJIS.map((emoji, idx) => {
              const pos = polarOffset(
                idx,
                EMOJIS.length,
                center.radius,
                center.flipDown,
              );
              return (
                <Animated.View
                  key={emoji}
                  style={[
                    styles.nodeWrap,
                    {
                      opacity: morphAnim,
                      transform: [{ translateX: pos.x }, { translateY: pos.y }],
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => {
                      onSelectEmoji(emoji);
                      onClose();
                    }}
                    style={[
                      styles.emojiNode,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Reagir com ${emoji}`}
                  >
                    <Text style={styles.emojiText}>{emoji}</Text>
                  </Pressable>
                </Animated.View>
              );
            })}

          {/* Modo 3: Sub-arco de Copiar / Colar */}
          {mode === "clipboard" && (
            <>
              <Animated.View
                style={[
                  styles.nodeWrap,
                  {
                    opacity: morphAnim,
                    transform: [
                      { translateX: -center.radius * 0.72 },
                      { translateY: center.flipDown ? 64 : -64 },
                    ],
                  },
                ]}
              >
                <Pressable
                  onPress={() => void handleCopy()}
                  style={[
                    styles.actionNode,
                    { backgroundColor: colors.primary, borderColor: colors.primary },
                  ]}
                >
                  <Ionicons name="copy-outline" size={18} color={colors.primaryText} />
                  <Text style={[styles.nodeText, { color: colors.primaryText }]}>
                    Copiar
                  </Text>
                </Pressable>
              </Animated.View>

              {onPasteToDraft && (
                <Animated.View
                  style={[
                    styles.nodeWrap,
                    {
                      opacity: morphAnim,
                      transform: [
                        { translateX: center.radius * 0.72 },
                        { translateY: center.flipDown ? 64 : -64 },
                      ],
                    },
                  ]}
                >
                  <Pressable
                    onPress={handlePaste}
                    style={[
                      styles.actionNode,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    <Ionicons
                      name="clipboard-outline"
                      size={18}
                      color={colors.primary}
                    />
                    <Text style={[styles.nodeText, { color: colors.text }]}>
                      {hasDraftToPaste ? "Anexar" : "Colar"}
                    </Text>
                  </Pressable>
                </Animated.View>
              )}
            </>
          )}
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.52)",
  },
  stage: {
    position: "absolute",
    width: 0,
    height: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  hubBtn: {
    position: "absolute",
    width: 68,
    height: 68,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  hubLabel: {
    fontSize: 10,
    fontWeight: "800",
  },
  nodeWrap: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  actionNode: {
    minWidth: 84,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  nodeText: {
    fontSize: 12,
    fontWeight: "800",
  },
  emojiNode: {
    width: 52,
    height: 52,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  emojiText: {
    fontSize: 24,
  },
});