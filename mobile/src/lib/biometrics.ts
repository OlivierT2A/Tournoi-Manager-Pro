import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Déverrouillage biométrique de la session.
 *
 * Le principe : la session Convex reste dans le magasin sécurisé du téléphone
 * (voir `secure-storage.ts`), et la biométrie sert de **serrure à l'ouverture**.
 * Tant que le joueur n'a pas posé son doigt (ou son visage), l'application
 * n'affiche ni ses matchs, ni son profil, ni les scores — même si quelqu'un
 * d'autre allume le téléphone.
 *
 * La préférence est **locale à l'appareil** : elle est rangée dans le magasin
 * sécurisé, pas sur le serveur. Activer la biométrie sur son téléphone ne
 * change donc rien pour la même personne connectée depuis un ordinateur, ce qui
 * est le comportement attendu — le capteur n'existe que sur le téléphone.
 */

const ENABLED_KEY = "cbab.biometric.enabled";
const PROPOSED_KEY = "cbab.biometric.proposalSeen";

/** Capacités biométriques de l'appareil. */
export type BiometricSupport = {
  /** L'appareil possède un capteur (empreinte, visage, iris). */
  available: boolean;
  /** Un doigt ou un visage est déjà enregistré dans les réglages. */
  enrolled: boolean;
  /** « Face ID », « empreinte digitale »… pour les textes de l'interface. */
  label: string;
};

const NOTHING: BiometricSupport = {
  available: false,
  enrolled: false,
  label: "biométrie",
};

async function secureAvailable(): Promise<boolean> {
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

async function readPreference(key: string): Promise<string | null> {
  if (await secureAvailable()) {
    try {
      return await SecureStore.getItemAsync(key);
    } catch {
      // On retombe sur le stockage ordinaire.
    }
  }
  return await AsyncStorage.getItem(key);
}

async function writePreference(key: string, value: string): Promise<void> {
  if (await secureAvailable()) {
    try {
      await SecureStore.setItemAsync(key, value);
      return;
    } catch {
      // On retombe sur le stockage ordinaire.
    }
  }
  await AsyncStorage.setItem(key, value);
}

/**
 * Ce que l'appareil sait faire. On ne se contente pas de la présence du
 * capteur : sans empreinte ni visage enregistré, la serrure serait impossible
 * à ouvrir, donc on ne la propose pas.
 */
export async function biometricSupport(): Promise<BiometricSupport> {
  try {
    const available = await LocalAuthentication.hasHardwareAsync();
    if (!available) return NOTHING;

    const enrolled = await LocalAuthentication.isEnrolledAsync();
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    const hasFace = types.includes(
      LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION,
    );
    const hasFingerprint = types.includes(
      LocalAuthentication.AuthenticationType.FINGERPRINT,
    );

    const label = hasFace
      ? Platform.OS === "ios"
        ? "Face ID"
        : "reconnaissance faciale"
      : hasFingerprint
        ? "empreinte digitale"
        : "biométrie";

    return { available, enrolled, label };
  } catch {
    return NOTHING;
  }
}

/** La serrure biométrique est-elle active sur cet appareil ? */
export async function isBiometricEnabled(): Promise<boolean> {
  return (await readPreference(ENABLED_KEY)) === "true";
}

/** Active ou désactive la serrure. Vérifiez d'abord `biometricSupport()`. */
export async function setBiometricEnabled(enabled: boolean): Promise<void> {
  await writePreference(ENABLED_KEY, enabled ? "true" : "false");
}

/**
 * La proposition d'activation a-t-elle déjà été faite ? Elle n'apparaît qu'une
 * fois : après un refus, la biométrie reste accessible depuis le profil, sans
 * relancer le joueur à chaque connexion.
 */
export async function wasBiometricProposalSeen(): Promise<boolean> {
  return (await readPreference(PROPOSED_KEY)) === "true";
}

export async function markBiometricProposalSeen(): Promise<void> {
  await writePreference(PROPOSED_KEY, "true");
}

/**
 * Demande au système de reconnaître le joueur. Renvoie `true` seulement si
 * l'authentification a réussi : un échec, une annulation ou l'absence de
 * capteur laissent la session verrouillée.
 */
export async function authenticateBiometrics(reason: string): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: "Annuler",
      // Le code du téléphone reste proposé : sans lui, un doigt mouillé au
      // gymnase enfermerait le joueur hors de son compte.
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}
