import { Button, Card } from "@/components/ui";
import {
  authenticateBiometrics,
  biometricSupport,
  isBiometricEnabled,
  markBiometricProposalSeen,
  setBiometricEnabled,
  wasBiometricProposalSeen,
} from "@/lib/biometrics";
import { colors, radius, spacing } from "@/lib/theme";
import { useAuthActions } from "@convex-dev/auth/react";
import { useState } from "react";
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

/**
 * Connexion au club : mêmes comptes que le site, e-mail et mot de passe. Un
 * joueur qui s'inscrit ici est immédiatement reconnu par la fédération, les
 * tournois et ses matchs.
 */
export function SignInScreen() {
  const { signIn } = useAuthActions();
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Après une connexion par mot de passe, on propose la biométrie — **une seule
   * fois**. L'idée : le joueur vient de taper son mot de passe, c'est le moment
   * où le geste « la prochaine fois, un doigt suffira » a du sens. S'il refuse,
   * on n'y revient pas à chaque connexion : l'interrupteur du profil reste là.
   */
  async function proposeBiometrics() {
    const [support, enabled, alreadySeen] = await Promise.all([
      biometricSupport(),
      isBiometricEnabled(),
      wasBiometricProposalSeen(),
    ]);
    if (!support.available || !support.enrolled || enabled || alreadySeen) return;
    await markBiometricProposalSeen();

    Alert.alert(
      `Déverrouiller avec votre ${support.label} ?`,
      `CBAB Tournois pourra s'ouvrir avec votre ${support.label}, sans retaper votre mot de passe. Votre session reste chiffrée sur le téléphone, et vous pouvez désactiver ce verrou à tout moment dans votre profil, rubrique Sécurité.`,
      [
        { text: "Plus tard", style: "cancel" },
        {
          text: "Activer",
          onPress: () => {
            void enableBiometrics(support.label);
          },
        },
      ],
      { cancelable: true },
    );
  }

  async function enableBiometrics(label: string) {
    const confirmed = await authenticateBiometrics(
      `Confirmez votre ${label} pour activer le verrou`,
    );
    if (!confirmed) {
      Alert.alert(
        "Verrou biométrique non activé",
        `La reconnaissance ${label} n'a pas abouti. Vous pouvez réessayer depuis votre profil, rubrique Sécurité.`,
      );
      return;
    }
    await setBiometricEnabled(true);
    Alert.alert(
      "Verrou biométrique activé",
      `À la prochaine ouverture, votre ${label} suffira pour déverrouiller votre session.`,
    );
  }

  async function submit(flow: "signIn" | "signUp") {
    if (!email.trim() || password.length < 4) {
      setError("Renseignez votre e-mail et un mot de passe d'au moins 4 caractères.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn("password", { email: email.trim(), password, flow });
      void proposeBiometrics();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Connexion impossible. Vérifiez vos identifiants.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Image
            source={require("../../assets/splash-icon.png")}
            style={styles.mark}
            resizeMode="contain"
          />
          <Text style={styles.title}>CBAB Tournament Manager</Text>
          <Text style={styles.subtitle}>
            Vos tournois, vos scores et vos classements, dans la poche — au bord
            du terrain comme à la maison.
          </Text>
        </View>

        <Card>
          <View style={styles.tabs}>
            {(["signIn", "signUp"] as const).map((value) => (
              <Text
                key={value}
                onPress={() => {
                  setMode(value);
                  setError(null);
                }}
                style={[styles.tab, mode === value ? styles.tabActive : null]}
              >
                {value === "signIn" ? "Se connecter" : "Créer un compte"}
              </Text>
            ))}
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>E-mail</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              placeholder="vous@club.fr"
              placeholderTextColor={colors.muted}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Mot de passe</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="•••••••"
              placeholderTextColor={colors.muted}
            />
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Button
            label={mode === "signIn" ? "Se connecter" : "Créer mon compte"}
            onPress={() => submit(mode)}
            busy={busy}
            style={styles.submit}
          />

          <Text style={styles.hint}>
            {mode === "signIn"
              ? "Pas encore de compte ? Créez-le en un instant, votre classement et votre niveau estimé se renseignent ensuite dans votre profil."
              : "Le premier compte du club devient administrateur ; les suivants arrivent comme joueurs et peuvent être promus arbitres ou administrateurs."}
          </Text>
        </Card>

        <Button
          label="Continuer en invité"
          variant="ghost"
          onPress={() => signIn("anonymous")}
          disabled={busy}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.xl, gap: spacing.lg },
  hero: { alignItems: "center", gap: spacing.sm, marginTop: spacing.xl },
  mark: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: "#000000",
  },
  title: { fontSize: 20, fontWeight: "700", color: colors.ink },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
    textAlign: "center",
    paddingHorizontal: spacing.lg,
  },
  tabs: {
    flexDirection: "row",
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: 4,
    marginBottom: spacing.lg,
  },
  tab: {
    flex: 1,
    textAlign: "center",
    paddingVertical: 8,
    fontSize: 13,
    fontWeight: "600",
    color: colors.muted,
    borderRadius: radius.sm,
  },
  tabActive: { backgroundColor: colors.card, color: colors.blueDark },
  field: { gap: spacing.xs, marginBottom: spacing.md },
  label: { fontSize: 12, fontWeight: "600", color: colors.ink },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.ink,
    backgroundColor: colors.background,
  },
  error: { fontSize: 12, color: colors.danger, marginBottom: spacing.sm },
  submit: { marginTop: spacing.xs },
  hint: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.muted,
    marginTop: spacing.md,
  },
});
