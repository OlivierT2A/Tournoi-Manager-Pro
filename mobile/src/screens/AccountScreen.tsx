import { Badge, Button, Card, InfoRow, Loading, SectionTitle } from "@/components/ui";
import { api } from "@/lib/backend";
import { effectiveWeight, formatWeight } from "@/lib/badminton";
import {
  authenticateBiometrics,
  biometricSupport,
  isBiometricEnabled,
  markBiometricProposalSeen,
  setBiometricEnabled,
  type BiometricSupport,
} from "@/lib/biometrics";
import { ROLE_LABELS } from "@/lib/labels";
import { usePushAlerts } from "@/lib/push";
import { colors, formatDate, spacing } from "@/lib/theme";
import { useAuthActions } from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from "react-native";

/**
 * Mon profil : identité du club, rôle et poids de jeu. Le poids est calculé avec
 * la grille des classements du club, celle que les administrateurs règlent
 * depuis le site — donc une paires équilibrées identiques sur mobile et sur web.
 */
export function AccountScreen() {
  const { signOut } = useAuthActions();
  const user = useQuery(api.users.currentUser);
  const gridQuery = useQuery(api.settings.levelGrid);

  // Sécurité : capacités de l'appareil et état du verrou biométrique. Les
  // crochets restent en tête de composant, avant tout retour anticipé.
  const [support, setSupport] = useState<BiometricSupport | null>(null);
  const [biometricsOn, setBiometricsOn] = useState(false);
  const [switching, setSwitching] = useState(false);

  // Alertes du téléphone : l'état vient du réglage enregistré côté club, donc
  // il reste juste même si le joueur change d'appareil ou réinstalle l'appli.
  const push = usePushAlerts();
  const [pushSwitching, setPushSwitching] = useState(false);

  useEffect(() => {
    void (async () => {
      const [capabilities, enabled] = await Promise.all([
        biometricSupport(),
        isBiometricEnabled(),
      ]);
      setSupport(capabilities);
      setBiometricsOn(enabled);
    })();
  }, []);

  /**
   * Activer demande une reconnaissance immédiate : on ne pose pas une serrure
   * dont le joueur ignore s'il saura l'ouvrir. Désactiver est immédiat, et
   * note la proposition comme vue pour ne pas la relancer à la reconnexion.
   */
  async function toggleBiometrics(next: boolean) {
    if (!support) return;
    setSwitching(true);
    try {
      if (next) {
        const confirmed = await authenticateBiometrics(
          `Confirmez votre ${support.label} pour activer le verrou`,
        );
        if (!confirmed) {
          Alert.alert(
            "Verrou biométrique non activé",
            `La reconnaissance ${support.label} n'a pas abouti. Réessayez quand vous voulez.`,
          );
          return;
        }
        await setBiometricEnabled(true);
        setBiometricsOn(true);
        return;
      }
      await setBiometricEnabled(false);
      await markBiometricProposalSeen();
      setBiometricsOn(false);
    } finally {
      setSwitching(false);
    }
  }

  const biometricsAvailable = Boolean(
    support?.available && support.enrolled,
  );
  const biometricsHint = !support
    ? "Vérification des capacités de l'appareil…"
    : !support.available
      ? "Cet appareil n'a ni lecteur d'empreintes ni reconnaissance faciale : le verrou n'est pas disponible ici."
      : !support.enrolled
        ? "Aucune empreinte ni visage n'est enregistré dans les réglages du téléphone. Enregistrez-en un, puis revenez ici."
        : biometricsOn
          ? `Votre ${support.label} déverrouille la session à chaque ouverture de l'application.`
          : `Activez le verrou : votre ${support.label} remplacera la ressaisie du mot de passe à l'ouverture.`;

  if (user === undefined || gridQuery === undefined) {
    return <Loading label="Chargement de votre profil…" />;
  }
  if (user === null) {
    return (
      <Loading label="Profil indisponible : reconnectez-vous pour le retrouver." />
    );
  }

  const grid = gridQuery.grid;
  const weight = effectiveWeight(user, grid);
  const role = user.role ?? "user";

  /** État des alertes, dit simplement : ce que le joueur doit savoir. */
  const pushHint =
    push.status === "registered"
      ? push.enabled
        ? `Annonces, décisions d'inscription et scores à valider arrivent ici en notification.${
            push.deviceCount > 1
              ? ` ${push.deviceCount} appareils sont enregistrés sur votre compte.`
              : ""
          }`
        : "Alertes coupées pour cet appareil : le journal reste lisible dans l'onglet Notifications."
      : push.status === "denied"
        ? "Autorisation refusée. Autorisez les notifications pour CBAB Tournois dans les réglages du téléphone, puis réessayez."
        : push.status === "unsupported"
          ? (push.detail ?? "Cet appareil ne peut pas recevoir d'alertes.")
          : push.status === "error"
            ? (push.detail ?? "L'enregistrement de cet appareil a échoué.")
            : "Activation en cours…";

  /**
   * Déconnexion : l'appareil quitte d'abord le registre des alertes. Sans cela,
   * un téléphone prêté continuerait de recevoir les notifications du compte
   * quitté jusqu'à la prochaine connexion.
   */
  async function signOutForGood() {
    await push.forgetDevice();
    await signOut();
  }

  async function togglePush(next: boolean) {
    setPushSwitching(true);
    try {
      await push.setEnabled(next);
    } catch (error) {
      Alert.alert(
        "Réglage impossible",
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      setPushSwitching(false);
    }
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <SectionTitle
        title={user.name ?? "Membre du club"}
        description={user.email ?? "Compte invité"}
      />

      <Card>
        <View style={styles.badges}>
          <Badge label={ROLE_LABELS[role] ?? role} tone="yellow" />
          <Badge
            label={user.source === "external" ? "Référentiel central" : "Compte local"}
            tone="muted"
          />
        </View>

        <View style={styles.rows}>
          <InfoRow label="Poids de jeu" value={formatWeight(weight)} />
          <InfoRow label="Classement fédéral" value={user.level ?? "Non classé"} />
          <InfoRow
            label="Niveau estimé"
            value={user.weightEstimate ? `${user.weightEstimate} / 10` : "Non renseigné"}
          />
          <InfoRow label="Points CPPH" value={user.cpph ? String(user.cpph) : "—"} />
          <InfoRow label="Téléphone" value={user.phone ?? "—"} />
          <InfoRow label="Membre depuis" value={formatDate(user._creationTime)} />
        </View>
      </Card>

      <Card>
        <Text style={styles.cardTitle}>Ce que vous pouvez faire</Text>
        <Text style={styles.hint}>
          {role === "admin"
            ? "Vous gérez tous les tournois, tous les clubs, les gymnases, les équipes et les rôles, et vous tranchez les scores proposés par les joueurs."
            : role === "organizer"
              ? "Vous gérez les tournois de votre club : inscriptions, équipes, tableaux, scores et annonces. La gestion des comptes et des gymnases se fait depuis le site du club."
              : role === "referee"
                ? "Vous saisissez et validez les scores des matchs qui vous sont confiés, et vous accueillez les arrivées au gymnase."
                : "Vous vous inscrivez aux tournois, saisissez vos scores — l'équipe adverse les confirme — et suivez votre classement."}
        </Text>
        {user.level ? null : (
          <Text style={styles.warning}>
            Renseignez votre classement fédéral ou votre niveau estimé depuis le
            site du club : il sert à équilibrer les paires et les poules.
          </Text>
        )}
      </Card>

      <Card>
        <Text style={styles.cardTitle}>Sécurité</Text>
        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={styles.switchLabel}>
              Déverrouillage biométrique
            </Text>
            <Text style={styles.hint}>{biometricsHint}</Text>
          </View>
          <Switch
            value={biometricsOn}
            onValueChange={(next) => void toggleBiometrics(next)}
            disabled={switching || !biometricsAvailable}
            trackColor={{ true: colors.blue, false: colors.border }}
            thumbColor="#ffffff"
          />
        </View>
        <Text style={styles.hint}>
          Votre session est rangée dans le magasin sécurisé du téléphone
          (Keychain sur iOS, Keystore sur Android) : elle y est chiffrée. La
          biométrie ajoute un verrou à l'ouverture — elle reste désactivable et
          réactivable ici, à tout moment.
        </Text>
      </Card>

      <Card>
        <Text style={styles.cardTitle}>Alertes sur ce téléphone</Text>
        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={styles.switchLabel}>Notifications</Text>
            <Text style={styles.hint}>{pushHint}</Text>
          </View>
          <Switch
            value={push.enabled}
            onValueChange={(next) => void togglePush(next)}
            disabled={
              pushSwitching ||
              push.status === "unsupported" ||
              push.status === "pending"
            }
            trackColor={{ true: colors.blue, false: colors.border }}
            thumbColor="#ffffff"
          />
        </View>
        {push.status === "denied" || push.status === "error" ? (
          <Button
            label="Réessayer"
            variant="outline"
            onPress={() => void push.retry()}
            style={styles.pushRetry}
          />
        ) : null}
        <Text style={styles.hint}>
          Une alerte s'efface trop vite ? Tout est conservé dans l'onglet
          Notifications, messages lus compris.
        </Text>
      </Card>

      <Button
        label="Se déconnecter"
        variant="outline"
        onPress={() => void signOutForGood()}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md, paddingBottom: spacing.xl },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  rows: { marginTop: spacing.md },
  cardTitle: { fontSize: 15, fontWeight: "700", color: colors.ink },
  pushRetry: { marginTop: spacing.md },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginTop: spacing.md,
  },
  switchLabelWrap: { flex: 1 },
  switchLabel: { fontSize: 14, fontWeight: "600", color: colors.ink },
  hint: { fontSize: 12, lineHeight: 18, color: colors.muted, marginTop: spacing.sm },
  warning: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.blueDeep,
    marginTop: spacing.sm,
    backgroundColor: colors.blueSoft,
    padding: spacing.md,
    borderRadius: 10,
  },
});
