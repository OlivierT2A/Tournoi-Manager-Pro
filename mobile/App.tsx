import { api, convex, convexUrl } from "@/lib/backend";
import {
  biometricSupport,
  isBiometricEnabled,
} from "@/lib/biometrics";
import {
  configureNotifications,
  onAlertTap,
  PushAlertsProvider,
  usePushAlerts,
} from "@/lib/push";
import { secureStorage } from "@/lib/secure-storage";
import { colors, spacing } from "@/lib/theme";
import { AccountScreen } from "@/screens/AccountScreen";
import { LockScreen } from "@/screens/LockScreen";
import { NotificationsScreen } from "@/screens/NotificationsScreen";
import { MatchesScreen } from "@/screens/MatchesScreen";
import { SignInScreen } from "@/screens/SignInScreen";
import { TournamentsScreen } from "@/screens/TournamentsScreen";
import { ConvexAuthProvider, useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

/**
 * CBAB Tournament Manager sur Android et iOS.
 *
 * L'application parle au même back-end Convex que le site du club : mêmes
 * tournois, mêmes matchs, mêmes classements, en temps réel. Le geste du bord du
 * terrain, c'est « Mes matchs » : saisir son score et confirmer celui de
 * l'adversaire. Les alertes du club — annonces, décisions d'inscription, scores
 * à valider — sonnent sur le téléphone et se retrouvent toutes, lues comprises,
 * dans l'onglet Notifications.
 */

const TABS = [
  { key: "matches", label: "Mes matchs", Screen: MatchesScreen },
  { key: "tournaments", label: "Tournois", Screen: TournamentsScreen },
  { key: "notifications", label: "Notifications", Screen: NotificationsScreen },
  { key: "account", label: "Profil", Screen: AccountScreen },
] as const;

type TabKey = (typeof TABS)[number]["key"];

function MissingConfiguration() {
  return (
    <View style={styles.center}>
      <Text style={styles.brand}>CBAB</Text>
      <Text style={styles.missingTitle}>Déploiement Convex introuvable</Text>
      <Text style={styles.missingText}>
        Renseignez EXPO_PUBLIC_CONVEX_URL dans mobile/.env avec l'adresse du
        déploiement Convex du club (l'URL en .convex.cloud), puis relancez
        l'application.
      </Text>
    </View>
  );
}

function Shell() {
  const user = useQuery(api.users.currentUser);
  const matches = useQuery(api.matches.mine);
  const history = useQuery(api.notifications.history, {});
  const [tab, setTab] = useState<TabKey>("matches");
  const pendingCount =
    matches?.filter((match) => match.awaitingMyValidation).length ?? 0;
  const unreadCount = history?.unreadCount ?? 0;
  const active = TABS.find((item) => item.key === tab) ?? TABS[0];
  const Screen = active.Screen;

  // Toucher une alerte ouvre l'onglet des notifications : le joueur arrive
  // directement sur le message qui vient de l'interpeller.
  useEffect(() => onAlertTap(() => setTab("notifications")), []);

  return (
    <View style={styles.shell}>
      <View style={styles.topbar}>
        <View style={styles.brandRow}>
          <Image
            source={require("./assets/splash-icon.png")}
            style={styles.brandLogo}
            resizeMode="contain"
          />
          <View>
            <Text style={styles.brand}>CBAB</Text>
            <Text style={styles.brandSub}>Tournament Manager</Text>
          </View>
        </View>
        <Text style={styles.user} numberOfLines={1}>
          {user?.name ?? user?.email ?? ""}
        </Text>
      </View>

      <View style={styles.body}>
        <Screen />
      </View>

      <View style={styles.tabbar}>
        {TABS.map((item) => (
          <Pressable
            key={item.key}
            style={styles.tab}
            onPress={() => setTab(item.key)}
          >
            <Text
              style={[
                styles.tabLabel,
                tab === item.key ? styles.tabLabelActive : null,
              ]}
            >
              {item.label}
            </Text>
            {item.key === "matches" && pendingCount > 0 ? (
              <View style={styles.dot}>
                <Text style={styles.dotText}>{pendingCount}</Text>
              </View>
            ) : null}
            {item.key === "notifications" && unreadCount > 0 ? (
              <View style={styles.dot}>
                <Text style={styles.dotText}>{unreadCount}</Text>
              </View>
            ) : null}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Root() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const syncSession = useMutation(api.accounts.syncSession);
  const { signOut } = useAuthActions();
  const user = useQuery(api.users.currentUser);
  const synced = useRef(false);

  /**
   * Serrure biométrique, évaluée une seule fois au lancement.
   *
   * Une session retrouvée sur l'appareil est verrouillée ; une connexion faite
   * à l'instant avec le mot de passe ne l'est pas — le joueur vient justement
   * de prouver qui il est. C'est pourquoi l'évaluation est figée : elle ne
   * réagit pas aux connexions et déconnexions de la session en cours.
   */
  const [gate, setGate] = useState<"pending" | "open" | "locked">("pending");
  const [label, setLabel] = useState("biométrie");
  const evaluated = useRef(false);

  // Première connexion : on rattache le compte au club (rôle, dernière visite).
  useEffect(() => {
    if (!isAuthenticated) {
      synced.current = false;
      return;
    }
    if (synced.current) return;
    synced.current = true;
    void syncSession().catch(() => undefined);
  }, [isAuthenticated, syncSession]);

  useEffect(() => {
    if (evaluated.current || isLoading) return;
    evaluated.current = true;
    if (!isAuthenticated) {
      setGate("open");
      return;
    }
    void (async () => {
      const [enabled, support] = await Promise.all([
        isBiometricEnabled(),
        biometricSupport(),
      ]);
      if (enabled && support.available && support.enrolled) {
        setLabel(support.label);
        setGate("locked");
      } else {
        setGate("open");
      }
    })();
  }, [isAuthenticated, isLoading]);

  if (isLoading || gate === "pending") {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.blue} />
      </View>
    );
  }
  if (!isAuthenticated) return <SignInScreen />;

  // Les alertes ne se rattachent à un compte qu'une fois la session ouverte :
  // le fournisseur n'enveloppe donc que la partie connectée de l'application,
  // et ne s'active qu'après le déverrouillage biométrique.
  return (
    <PushAlertsProvider active={gate === "open"}>
      {gate === "locked" ? (
        <LockedApp
          label={label}
          name={user?.name ?? ""}
          onUnlock={() => setGate("open")}
          onUsePassword={() => {
            setGate("open");
            void signOut();
          }}
        />
      ) : (
        <Shell />
      )}
    </PushAlertsProvider>
  );
}

/**
 * Session retrouvée mais encore verrouillée. Le bouton de secours (« utiliser
 * mon mot de passe ») ferme la session : il retire au passage cet appareil du
 * registre des alertes, pour qu'un téléphone prêté cesse de sonner.
 */
function LockedApp({
  label,
  name,
  onUnlock,
  onUsePassword,
}: {
  label: string;
  name: string;
  onUnlock: () => void;
  onUsePassword: () => void;
}) {
  const { forgetDevice } = usePushAlerts();

  return (
    <LockScreen
      label={label}
      name={name}
      onUnlock={onUnlock}
      onUsePassword={() => {
        void forgetDevice().finally(onUsePassword);
      }}
    />
  );
}

export default function App() {
  useEffect(() => {
    configureNotifications();
  }, []);

  if (!convexUrl) return <MissingConfiguration />;

  return (
    // La session est chiffrée au repos par le magasin sécurisé du système
    // (Keychain / Keystore), découpée en morceaux pour passer la limite de
    // taille d'une entrée.
    <ConvexAuthProvider client={convex} storage={secureStorage}>
      <StatusBar style="dark" />
      <View style={styles.app}>
        <Root />
      </View>
    </ConvexAuthProvider>
  );
}

const styles = StyleSheet.create({
  app: {
    flex: 1,
    backgroundColor: colors.background,
    paddingTop: Platform.OS === "android" ? 28 : 48,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  missingTitle: { fontSize: 16, fontWeight: "700", color: colors.ink },
  missingText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
    textAlign: "center",
  },
  shell: { flex: 1 },
  topbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  brandLogo: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#000000",
  },
  brand: { fontSize: 17, fontWeight: "700", color: colors.blue },
  brandSub: {
    fontSize: 9,
    fontWeight: "600",
    letterSpacing: 1.4,
    textTransform: "uppercase",
    color: colors.muted,
  },
  user: { flexShrink: 1, fontSize: 12, color: colors.muted },
  body: { flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  tabbar: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.card,
    paddingVertical: spacing.sm,
  },
  tab: { flex: 1, alignItems: "center", gap: 2 },
  tabLabel: { fontSize: 12, fontWeight: "600", color: colors.muted },
  tabLabelActive: { color: colors.blue },
  dot: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: colors.yellow,
    alignItems: "center",
    justifyContent: "center",
  },
  dotText: { fontSize: 11, fontWeight: "700", color: colors.blueDeep },
});
