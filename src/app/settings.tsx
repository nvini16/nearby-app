import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";
import {
  ThemePreference,
  useThemePreference,
} from "../lib/theme-preference";

const palette = {
  light: {
    bg: "#FFFFFF",
    text: "#0B192C",
    muted: "#4B6382",
    primary: "#1D63ED",
    primaryText: "#FFFFFF",
    danger: "#DC2626",
  },
  dark: {
    bg: "#05080F",
    text: "#F3F7FF",
    muted: "#9BB0CE",
    primary: "#3B82F6",
    primaryText: "#05080F",
    danger: "#F87171",
  },
};

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "Sistema" },
  { value: "light", label: "Claro" },
  { value: "dark", label: "Escuro" },
];

export default function SettingsScreen() {
  const router = useRouter();
  const { preference, resolvedTheme, setThemePreference } = useThemePreference();
  const colors = palette[resolvedTheme];

  const [email, setEmail] = useState<string | null>(null);
  const [sendingReset, setSendingReset] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user?.email ?? null);
    });
  }, []);

  async function handleSendPasswordReset() {
    if (!email || sendingReset) return;
    setSendingReset(true);
    setFeedback(null);

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      if (error) {
        setFeedback(error.message);
      } else {
        setFeedback(`Link de redefinição enviado para ${email}.`);
      }
    } finally {
      setSendingReset(false);
    }
  }

  function handleSignOut() {
    if (signingOut) return;
    Alert.alert("Sair da conta", "Deseja encerrar a sessão atual?", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Sair",
        style: "destructive",
        onPress: async () => {
          setSigningOut(true);
          try {
            await supabase.auth.signOut();
            router.replace("/(tabs)");
          } finally {
            setSigningOut(false);
          }
        },
      },
    ]);
  }

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.bg }]}
      edges={["top"]}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.topBar}>
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Text style={[styles.backText, { color: colors.primary }]}>
              ← Voltar
            </Text>
          </Pressable>
          <Text style={[styles.title, { color: colors.text }]}>
            Configurações
          </Text>
        </View>

        {/* Aparência */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Aparência
          </Text>
          <Text style={[styles.sectionSub, { color: colors.muted }]}>
            Preferência salva localmente no dispositivo.
          </Text>

          <View style={styles.segmentRow}>
            {THEME_OPTIONS.map((opt) => {
              const active = preference === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => void setThemePreference(opt.value)}
                  style={[
                    styles.segmentBtn,
                    active && { backgroundColor: colors.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? colors.primaryText : colors.muted },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Conta e Segurança */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Conta e segurança
          </Text>
          <Text style={[styles.sectionSub, { color: colors.muted }]}>
            {email ? `Sessão ativa: ${email}` : "Nenhuma sessão ativa."}
          </Text>

          {!!email && (
            <Pressable
              onPress={() => void handleSendPasswordReset()}
              disabled={sendingReset}
              style={styles.actionRow}
            >
              <Text style={[styles.actionLabel, { color: colors.primary }]}>
                Enviar link de redefinição de senha
              </Text>
              {sendingReset && (
                <ActivityIndicator size="small" color={colors.primary} />
              )}
            </Pressable>
          )}

          {!!feedback && (
            <Text style={[styles.feedback, { color: colors.muted }]}>
              {feedback}
            </Text>
          )}

          {!!email && (
            <Pressable
              onPress={handleSignOut}
              disabled={signingOut}
              style={styles.actionRow}
            >
              <Text style={[styles.actionLabel, { color: colors.danger }]}>
                {signingOut ? "Saindo..." : "Sair"}
              </Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  container: {
    padding: 20,
    paddingBottom: 120,
    gap: 28,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  backText: {
    fontSize: 14,
    fontWeight: "800",
  },
  title: {
    fontSize: 22,
    fontWeight: "900",
  },
  section: {
    gap: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "800",
  },
  sectionSub: {
    fontSize: 13,
    lineHeight: 18,
  },
  segmentRow: {
    flexDirection: "row",
    gap: 8,
  },
  segmentBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  segmentText: {
    fontSize: 13,
    fontWeight: "800",
  },
  actionRow: {
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  actionLabel: {
    fontSize: 14,
    fontWeight: "800",
  },
  feedback: {
    fontSize: 13,
    fontWeight: "600",
  },
});