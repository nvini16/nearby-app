import { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Animated,
    Easing,
    KeyboardAvoidingView,
    LayoutAnimation,
    Modal,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    UIManager,
    View,
} from "react-native";
import { supabase } from "../lib/supabase";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface AuthModalProps {
  visible: boolean;
  contextLabel?: string;
  onClose: () => void;
  onAuthenticated: () => void;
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

export function AuthModal({
  visible,
  contextLabel,
  onClose,
  onAuthenticated,
  colors,
}: AuthModalProps) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [tabsWidth, setTabsWidth] = useState(0);

  const tabProgress = useRef(new Animated.Value(0)).current;
  const formOpacity = useRef(new Animated.Value(1)).current;
  const formTranslateX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      setFeedback(null);
      setShowPassword(false);
      setMode("login");
      tabProgress.setValue(0);
      formOpacity.setValue(1);
      formTranslateX.setValue(0);
    }
  }, [visible, tabProgress, formOpacity, formTranslateX]);

  function switchMode(nextMode: "login" | "signup") {
    if (nextMode === mode) return;

    const targetValue = nextMode === "login" ? 0 : 1;
    const exitOffset = nextMode === "signup" ? -14 : 14;

    setFeedback(null);

    LayoutAnimation.configureNext(
      LayoutAnimation.create(
        220,
        LayoutAnimation.Types.easeInEaseOut,
        LayoutAnimation.Properties.opacity,
      ),
    );

    Animated.spring(tabProgress, {
      toValue: targetValue,
      useNativeDriver: true,
      tension: 210,
      friction: 22,
    }).start();

    Animated.parallel([
      Animated.timing(formOpacity, {
        toValue: 0,
        duration: 110,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(formTranslateX, {
        toValue: exitOffset,
        duration: 110,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(() => {
      setMode(nextMode);
      formTranslateX.setValue(-exitOffset);

      Animated.parallel([
        Animated.timing(formOpacity, {
          toValue: 1,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(formTranslateX, {
          toValue: 0,
          useNativeDriver: true,
          tension: 220,
          friction: 24,
        }),
      ]).start();
    });
  }

  async function handleSubmit() {
    setFeedback(null);
    const cleanEmail = email.trim();
    const cleanName = displayName.trim();

    if (mode === "signup" && cleanName.length < 2) {
      setFeedback("Informe um nome ou apelido com pelo menos 2 caracteres.");
      return;
    }

    if (!cleanEmail || password.length < 6) {
      setFeedback(
        "Informe um e-mail válido e senha com pelo menos 6 caracteres.",
      );
      return;
    }

    setLoading(true);
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          setFeedback(error.message);
          return;
        }
        onAuthenticated();
        onClose();
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              display_name: cleanName,
            },
          },
        });
        if (error) {
          setFeedback(error.message);
          return;
        }

        if (data.session && data.user) {
          await supabase.from("profiles").upsert(
            {
              id: data.user.id,
              display_name: cleanName,
            },
            { onConflict: "id" },
          );
          onAuthenticated();
          onClose();
        } else {
          setFeedback(
            "Conta criada! Confirme seu e-mail para liberar a publicação.",
          );
        }
      }
    } finally {
      setLoading(false);
    }
  }

  const placeText = contextLabel ?? "este local";
  const innerWidth = Math.max(0, tabsWidth - 8);
  const thumbWidth = innerWidth / 2;
  const thumbTranslateX = tabProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, thumbWidth],
  });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.dismissArea} onPress={onClose} />

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.keyboardWrap}
        >
          <View
            style={[
              styles.sheet,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={[styles.handle, { backgroundColor: colors.border }]} />

            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.text }]}>
                Entre para divulgar
              </Text>
              <Text style={[styles.subtitle, { color: colors.muted }]}>
                Explorar é livre, mas para postar em {placeText} você precisa de
                uma conta.
              </Text>
            </View>

            <View
              onLayout={(e) => setTabsWidth(e.nativeEvent.layout.width)}
              style={[
                styles.tabs,
                { backgroundColor: colors.bg, borderColor: colors.border },
              ]}
            >
              {thumbWidth > 0 && (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.tabThumb,
                    {
                      width: thumbWidth,
                      backgroundColor: colors.primary,
                      transform: [{ translateX: thumbTranslateX }],
                    },
                  ]}
                />
              )}

              <Pressable onPress={() => switchMode("login")} style={styles.tab}>
                <Text
                  style={[
                    styles.tabText,
                    {
                      color:
                        mode === "login" ? colors.primaryText : colors.muted,
                    },
                  ]}
                >
                  Entrar
                </Text>
              </Pressable>

              <Pressable
                onPress={() => switchMode("signup")}
                style={styles.tab}
              >
                <Text
                  style={[
                    styles.tabText,
                    {
                      color:
                        mode === "signup" ? colors.primaryText : colors.muted,
                    },
                  ]}
                >
                  Criar conta
                </Text>
              </Pressable>
            </View>

            <Animated.View
              style={[
                styles.form,
                {
                  opacity: formOpacity,
                  transform: [{ translateX: formTranslateX }],
                },
              ]}
            >
              {mode === "signup" && (
                <TextInput
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder="Nome ou apelido"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="words"
                  style={[
                    styles.input,
                    {
                      color: colors.text,
                      borderColor: colors.border,
                      backgroundColor: colors.bg,
                    },
                  ]}
                />
              )}

              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="seu@email.com"
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                keyboardType="email-address"
                style={[
                  styles.input,
                  {
                    color: colors.text,
                    borderColor: colors.border,
                    backgroundColor: colors.bg,
                  },
                ]}
              />

              <View
                style={[
                  styles.passwordWrap,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.bg,
                  },
                ]}
              >
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Senha (mín. 6 caracteres)"
                  placeholderTextColor={colors.muted}
                  secureTextEntry={!showPassword}
                  style={[styles.passwordInput, { color: colors.text }]}
                />
                <Pressable
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={8}
                  style={styles.eyeBtn}
                >
                  <Text style={[styles.eyeText, { color: colors.primary }]}>
                    {showPassword ? "Ocultar" : "Mostrar"}
                  </Text>
                </Pressable>
              </View>

              {feedback && (
                <Text style={[styles.feedback, { color: colors.primary }]}>
                  {feedback}
                </Text>
              )}

              <Pressable
                onPress={handleSubmit}
                disabled={loading}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: colors.primary },
                  loading && { opacity: 0.7 },
                ]}
              >
                {loading ? (
                  <ActivityIndicator color={colors.primaryText} />
                ) : (
                  <Text
                    style={[styles.primaryText, { color: colors.primaryText }]}
                  >
                    {mode === "login" ? "Entrar" : "Criar conta"}
                  </Text>
                )}
              </Pressable>

              <Pressable onPress={onClose} style={styles.closeBtn}>
                <Text style={[styles.closeText, { color: colors.muted }]}>
                  Continuar explorando
                </Text>
              </Pressable>
            </Animated.View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "flex-end",
  },
  dismissArea: {
    flex: 1,
  },
  keyboardWrap: {
    width: "100%",
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 32 : 24,
    gap: 14,
  },
  handle: {
    alignSelf: "center",
    width: 42,
    height: 4,
    borderRadius: 999,
    marginBottom: 2,
  },
  header: {
    gap: 6,
  },
  title: {
    fontSize: 22,
    fontWeight: "900",
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
  },
  tabs: {
    position: "relative",
    flexDirection: "row",
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    overflow: "hidden",
  },
  tabThumb: {
    position: "absolute",
    top: 4,
    bottom: 4,
    left: 4,
    borderRadius: 10,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
    zIndex: 1,
  },
  tabText: {
    fontSize: 14,
    fontWeight: "800",
  },
  form: {
    gap: 12,
  },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  passwordWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 14,
    paddingLeft: 14,
    paddingRight: 10,
  },
  passwordInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 15,
  },
  eyeBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  eyeText: {
    fontSize: 13,
    fontWeight: "700",
  },
  feedback: {
    fontSize: 13,
    fontWeight: "600",
  },
  primaryBtn: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 2,
  },
  primaryText: {
    fontSize: 15,
    fontWeight: "800",
  },
  closeBtn: {
    alignItems: "center",
    paddingVertical: 6,
  },
  closeText: {
    fontSize: 14,
    fontWeight: "700",
  },
});
