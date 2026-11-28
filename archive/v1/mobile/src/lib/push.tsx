/**
 * Alertes sur le téléphone.
 *
 * L'application enregistre son jeton Expo auprès du club après la connexion :
 * à partir de là, chaque annonce de l'organisation, chaque décision
 * d'inscription et chaque score qui attend une validation arrivent en
 * notification, même application fermée. Le journal complet reste dans
 * l'onglet « Notifications » — une alerte effacée trop vite s'y retrouve.
 *
 * Rien ici n'est indispensable : si le joueur refuse l'autorisation, ou si
 * l'appareil ne sait pas recevoir de notification (Expo Go, simulateur),
 * l'application fonctionne à l'identique, seul l'avertissement disparaît.
 */
import { api } from "@/lib/backend";
import { useMutation, useQuery } from "convex/react";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Platform } from "react-native";

export type PushStatus =
  | "pending"
  | "registered"
  | "denied"
  | "unsupported"
  | "error";

type TokenResult =
  | { status: "granted"; token: string }
  | { status: "denied" }
  | { status: "unsupported"; detail: string };

let handlerConfigured = false;

/**
 * Affichage d'une alerte reçue pendant que l'application est ouverte : elle
 * apparaît en haut de l'écran au lieu de passer inaperçue.
 */
export function configureNotifications() {
  if (handlerConfigured) return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** Autorisation du système, puis jeton du service de notification. */
async function fetchToken(): Promise<TokenResult> {
  if (Platform.OS !== "android" && Platform.OS !== "ios") {
    return {
      status: "unsupported",
      detail: "Les alertes concernent les applications iOS et Android.",
    };
  }
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "Tournois du club",
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: "#f2c14e",
      });
    }

    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) {
      permission = await Notifications.requestPermissionsAsync();
    }
    if (!permission.granted) return { status: "denied" };

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;
    const result = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    return { status: "granted", token: result.data };
  } catch (error) {
    return {
      status: "unsupported",
      detail:
        error instanceof Error
          ? error.message
          : "Alertes indisponibles sur cet appareil.",
    };
  }
}

/**
 * Ouvre l'onglet des notifications quand le joueur touche une alerte : il
 * arrive directement sur le message, sans le chercher.
 */
export function onAlertTap(handler: () => void): () => void {
  const subscription = Notifications.addNotificationResponseReceivedListener(
    () => handler(),
  );
  return () => subscription.remove();
}

type PushAlertsValue = {
  status: PushStatus;
  detail: string | null;
  token: string | null;
  /** Alertes actives pour cet appareil, selon le réglage enregistré. */
  enabled: boolean;
  deviceCount: number;
  setEnabled: (value: boolean) => Promise<void>;
  retry: () => Promise<void>;
  /** À appeler avant la déconnexion : le téléphone ne reçoit plus rien. */
  forgetDevice: () => Promise<void>;
};

const PushAlertsContext = createContext<PushAlertsValue | null>(null);

/**
 * À monter une seule fois, dans la partie connectée de l'application : le
 * jeton n'a de sens qu'avec un compte auquel rattacher l'appareil.
 */
export function PushAlertsProvider({
  active = true,
  children,
}: {
  /** `false` tant que le verrou biométrique n'est pas levé. */
  active?: boolean;
  children: ReactNode;
}) {
  const registerDevice = useMutation(api.push.registerDevice);
  const unregisterDevice = useMutation(api.push.unregisterDevice);
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<PushStatus>("pending");
  const [detail, setDetail] = useState<string | null>(null);
  const started = useRef(false);

  // Le jeton permet au serveur de dire si *cet* appareil reçoit les alertes.
  const state = useQuery(api.push.myDevice, token ? { token } : {});

  const connect = useCallback(
    async (wanted?: boolean) => {
      const result = await fetchToken();
      if (result.status !== "granted") {
        setStatus(result.status);
        setDetail("detail" in result ? result.detail : null);
        return;
      }
      setToken(result.token);
      try {
        await registerDevice({
          token: result.token,
          platform: Platform.OS === "ios" ? "ios" : "android",
          ...(wanted === undefined ? {} : { enabled: wanted }),
        });
        setStatus("registered");
        setDetail(null);
      } catch (error) {
        setStatus("error");
        setDetail(
          error instanceof Error
            ? error.message
            : "Enregistrement de l'appareil impossible.",
        );
      }
    },
    [registerDevice],
  );

  // Autorisation demandée une seule fois, au premier lancement connecté, et
  // après le déverrouillage : rien ne s'enregistre tant que le joueur n'a pas
  // prouvé qui il est sur cet appareil. `wanted` absent laisse intact le
  // réglage déjà enregistré.
  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    void connect();
  }, [active, connect]);

  const current = state?.current ?? null;

  const setEnabled = useCallback(
    async (value: boolean) => {
      if (!token) {
        await connect(value);
        return;
      }
      await registerDevice({
        token,
        platform: Platform.OS === "ios" ? "ios" : "android",
        enabled: value,
      });
    },
    [connect, registerDevice, token],
  );

  /**
   * Détache l'appareil du compte avant la déconnexion : un téléphone prêté ou
   * perdu cesse de recevoir les alertes du compte quitté, et le prochain compte
   * qui s'y connecte s'y réinscrit de lui-même.
   */
  const forgetDevice = useCallback(async () => {
    if (!token) return;
    try {
      await unregisterDevice({ token });
    } catch {
      // La session peut déjà être fermée : le jeton expirera de lui-même.
    }
    setToken(null);
    setStatus("pending");
    setDetail(null);
  }, [token, unregisterDevice]);

  return (
    <PushAlertsContext.Provider
      value={{
        status,
        detail,
        token,
        enabled: current ? current.notificationsEnabled : false,
        deviceCount: state?.deviceCount ?? 0,
        setEnabled,
        retry: () => connect(true),
        forgetDevice,
      }}
    >
      {children}
    </PushAlertsContext.Provider>
  );
}

export function usePushAlerts(): PushAlertsValue {
  const value = useContext(PushAlertsContext);
  if (!value) {
    throw new Error(
      "usePushAlerts doit être utilisé dans PushAlertsProvider (session connectée).",
    );
  }
  return value;
}
