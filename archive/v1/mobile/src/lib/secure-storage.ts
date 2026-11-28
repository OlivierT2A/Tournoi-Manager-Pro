import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

/**
 * Stockage des jetons de session sur le téléphone.
 *
 * La session est gardée dans le **magasin sécurisé** du système (Keychain sur
 * iOS, Keystore sur Android) : elle est chiffrée au repos par l'appareil et
 * n'est pas lisible par une autre application. `AsyncStorage`, lui, écrit un
 * simple fichier en clair : il ne sert plus que de secours quand le magasin
 * sécurisé n'existe pas (par exemple `expo start --web`).
 *
 * Deux précautions :
 *
 *  - un jeton Convex dépasse la taille qu'un magasin sécurisé accepte en une
 *    seule entrée (2048 octets sur Android). La valeur est donc découpée en
 *    morceaux de 1800 caractères, avec un compteur, et recollée à la lecture ;
 *  - les clés acceptées par le magasin sécurisé sont limitées à
 *    `[A-Za-z0-9._-]`, d'où le nettoyage des noms de clés.
 */

const CHUNK_SIZE = 1800;

function storageKeys(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, "_");
}

let secureAvailable: boolean | null = null;

async function useSecureStore(): Promise<boolean> {
  if (secureAvailable !== null) return secureAvailable;
  try {
    secureAvailable = await SecureStore.isAvailableAsync();
  } catch {
    secureAvailable = false;
  }
  return secureAvailable;
}

async function readSecure(key: string): Promise<string | null> {
  const countRaw = await SecureStore.getItemAsync(`${key}.chunks`);
  if (!countRaw) {
    // Ancienne valeur non découpée, ou rien du tout.
    return await SecureStore.getItemAsync(key);
  }
  const count = Number.parseInt(countRaw, 10);
  if (!Number.isFinite(count) || count <= 0) return null;

  let value = "";
  for (let index = 0; index < count; index += 1) {
    const part = await SecureStore.getItemAsync(`${key}.${index}`);
    if (part === null) return null;
    value += part;
  }
  return value;
}

async function writeSecure(key: string, value: string): Promise<void> {
  const previous = await SecureStore.getItemAsync(`${key}.chunks`);
  const chunks: string[] = [];
  for (let index = 0; index < value.length; index += CHUNK_SIZE) {
    chunks.push(value.slice(index, index + CHUNK_SIZE));
  }
  for (const [index, chunk] of chunks.entries()) {
    await SecureStore.setItemAsync(`${key}.${index}`, chunk);
  }
  await SecureStore.setItemAsync(`${key}.chunks`, String(chunks.length));
  // Une valeur plus courte qu'avant : les morceaux restants sont effacés.
  const previousCount = previous ? Number.parseInt(previous, 10) : 0;
  for (let index = chunks.length; index < previousCount; index += 1) {
    await SecureStore.deleteItemAsync(`${key}.${index}`);
  }
}

async function removeSecure(key: string): Promise<void> {
  const countRaw = await SecureStore.getItemAsync(`${key}.chunks`);
  const count = countRaw ? Number.parseInt(countRaw, 10) : 0;
  for (let index = 0; index < count; index += 1) {
    await SecureStore.deleteItemAsync(`${key}.${index}`);
  }
  await SecureStore.deleteItemAsync(`${key}.chunks`);
  await SecureStore.deleteItemAsync(key);
}

/** Adaptateur passé à `ConvexAuthProvider`. */
export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const name = storageKeys(key);
    if (await useSecureStore()) {
      try {
        return await readSecure(name);
      } catch {
        return null;
      }
    }
    return await AsyncStorage.getItem(key);
  },
  async setItem(key: string, value: string): Promise<void> {
    const name = storageKeys(key);
    if (await useSecureStore()) {
      try {
        await writeSecure(name, value);
        return;
      } catch {
        // Magasin sécurisé indisponible sur cet appareil : on continue.
      }
    }
    await AsyncStorage.setItem(key, value);
  },
  async removeItem(key: string): Promise<void> {
    const name = storageKeys(key);
    if (await useSecureStore()) {
      try {
        await removeSecure(name);
      } catch {
        // Rien à effacer.
      }
    }
    await AsyncStorage.removeItem(key);
  },
};
