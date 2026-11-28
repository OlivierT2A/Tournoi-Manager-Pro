import { Button, Card } from "@/components/ui";
import { authenticateBiometrics } from "@/lib/biometrics";
import { colors, radius, spacing } from "@/lib/theme";
import { useEffect, useRef, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";

/**
 * Serrure biométrique, affichée au lancement quand le joueur a activé le
 * déverrouillage : la session est bien retrouvée sur l'appareil, mais rien de
 * son contenu n'apparaît avant la reconnaissance de son doigt ou de son visage.
 *
 * La proposition est faite automatiquement une fois à l'ouverture (le geste
 * attendu), puis reste à portée de doigt sur le bouton. Le mot de passe n'est
 * jamais perdu de vue : « Utiliser mon mot de passe » déconnecte et ramène à
 * l'écran de connexion, seul recours si le capteur refuse obstinément.
 */
export function LockScreen({
  label,
  name,
  onUnlock,
  onUsePassword,
}: {
  /** « empreinte digitale », « Face ID »… selon l'appareil. */
  label: string;
  /** Nom du joueur, pour confirmer de quel compte il s'agit. */
  name: string;
  onUnlock: () => void;
  onUsePassword: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Une seule proposition automatique par affichage : si le joueur annule, il
  // garde la main avec le bouton.
  const prompted = useRef(false);

  async function unlock() {
    setBusy(true);
    setMessage(null);
    const ok = await authenticateBiometrics(
      "Déverrouillez votre session CBAB Tournois",
    );
    setBusy(false);
    if (ok) {
      onUnlock();
      return;
    }
    setMessage(
      `Reconnaissance ${label} non aboutie. Réessayez, ou connectez-vous avec votre mot de passe.`,
    );
  }

  useEffect(() => {
    if (prompted.current) return;
    prompted.current = true;
    void unlock();
    // Volontairement une seule fois, à l'affichage de la serrure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.screen}>
      <View style={styles.hero}>
        <Image
          source={require("../../assets/splash-icon.png")}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.title}>Session verrouillée</Text>
        <Text style={styles.subtitle}>
          {name ? `${name}, ` : ""}confirmez votre {label} pour retrouver vos
          matchs et vos scores.
        </Text>
      </View>

      <Card>
        <Text style={styles.cardTitle}>Déverrouillage biométrique</Text>
        <Text style={styles.hint}>
          Votre session est conservée, chiffrée, dans le magasin sécurisé du
          téléphone. La {label} la déverrouille sans ressaisir votre mot de
          passe.
        </Text>
        {message ? <Text style={styles.message}>{message}</Text> : null}
        <View style={styles.actions}>
          <Button
            label={`Déverrouiller avec ${label}`}
            onPress={() => void unlock()}
            busy={busy}
          />
          <Button
            label="Utiliser mon mot de passe"
            variant="ghost"
            onPress={onUsePassword}
            disabled={busy}
          />
        </View>
      </Card>

      <Text style={styles.footer}>
        Vous pouvez désactiver ce verrou à tout moment dans votre profil,
        rubrique Sécurité.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: "center",
    gap: spacing.lg,
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  hero: { alignItems: "center", gap: spacing.sm },
  logo: {
    width: 96,
    height: 96,
    borderRadius: radius.lg,
    backgroundColor: "#000000",
  },
  title: { fontSize: 20, fontWeight: "700", color: colors.ink },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
    textAlign: "center",
  },
  cardTitle: { fontSize: 15, fontWeight: "700", color: colors.ink },
  hint: { fontSize: 12, lineHeight: 18, color: colors.muted, marginTop: spacing.sm },
  message: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.danger,
    marginTop: spacing.sm,
  },
  actions: { gap: spacing.sm, marginTop: spacing.lg },
  footer: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.muted,
    textAlign: "center",
  },
});
