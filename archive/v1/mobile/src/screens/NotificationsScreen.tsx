import { Badge, Button, Card, EmptyState, Loading } from "@/components/ui";
import { api } from "@/lib/backend";
import { NOTIFICATION_KIND_LABELS } from "@/lib/labels";
import { colors, formatDateTime, spacing } from "@/lib/theme";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

type Notification = FunctionReturnType<
  typeof api.notifications.history
>["items"][number];

/**
 * Tout ce que le club a signalé au joueur, et pas seulement ce qu'il n'a pas
 * encore lu : une note parcourue trop vite entre deux matchs se retrouve ici,
 * avec sa date, son auteur et le tournoi concerné. Les alertes reçues sur le
 * téléphone sont les mêmes messages — l'onglet en est l'historique complet.
 */
function NotificationCard({ notification }: { notification: Notification }) {
  const markRead = useMutation(api.notifications.markNotificationRead);
  const [busy, setBusy] = useState(false);

  async function acknowledge() {
    setBusy(true);
    try {
      await markRead({ notificationId: notification._id });
    } catch (error) {
      Alert.alert(
        "Impossible de marquer comme lue",
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card style={notification.readAt ? undefined : styles.unreadCard}>
      <View style={styles.header}>
        <View style={styles.tags}>
          <Badge
            label={NOTIFICATION_KIND_LABELS[notification.kind] ?? "Notification"}
            tone={notification.kind === "announcement" ? "blue" : "muted"}
          />
          {notification.tournamentName ? (
            <Text style={styles.tournament} numberOfLines={1}>
              {notification.tournamentName}
            </Text>
          ) : null}
        </View>
        {notification.readAt ? null : <Badge label="Nouveau" tone="yellow" />}
      </View>

      <Text style={styles.title}>{notification.title}</Text>
      <Text style={styles.meta}>
        {[notification.authorName, formatDateTime(notification.createdAt)]
          .filter(Boolean)
          .join(" · ")}
      </Text>

      <Text style={styles.body}>{notification.body}</Text>

      {notification.readAt ? (
        <Text style={styles.readHint}>
          Lu le {formatDateTime(notification.readAt)}
        </Text>
      ) : (
        <Button
          label="J'ai lu"
          variant="outline"
          onPress={acknowledge}
          busy={busy}
          style={styles.action}
        />
      )}
    </Card>
  );
}

export function NotificationsScreen() {
  const history = useQuery(api.notifications.history, {});
  const markAllRead = useMutation(api.notifications.markAllRead);
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [busy, setBusy] = useState(false);

  if (history === undefined) {
    return <Loading label="Chargement des notifications…" />;
  }

  const unreadCount = history.unreadCount;
  const items = showUnreadOnly
    ? history.items.filter((item) => !item.readAt)
    : history.items;

  async function readEverything() {
    setBusy(true);
    try {
      await markAllRead({});
      setShowUnreadOnly(false);
    } catch (error) {
      Alert.alert(
        "Impossible de tout marquer comme lu",
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      setBusy(false);
    }
  }

  if (history.total === 0) {
    return (
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <EmptyState
          title="Aucune notification"
          description="Les annonces de l'organisation, les décisions prises sur vos inscriptions et les scores qui attendent votre validation apparaîtront ici — et sur votre téléphone si vous l'autorisez."
        />
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.filters}>
        <Pressable
          onPress={() => setShowUnreadOnly(false)}
          style={[styles.filter, showUnreadOnly ? null : styles.filterActive]}
        >
          <Text
            style={[
              styles.filterLabel,
              showUnreadOnly ? null : styles.filterLabelActive,
            ]}
          >
            Historique
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setShowUnreadOnly(true)}
          style={[styles.filter, showUnreadOnly ? styles.filterActive : null]}
        >
          <Text
            style={[
              styles.filterLabel,
              showUnreadOnly ? styles.filterLabelActive : null,
            ]}
          >
            {unreadCount > 0 ? `Non lues (${unreadCount})` : "Non lues"}
          </Text>
        </Pressable>
      </View>

      {unreadCount > 0 ? (
        <Button
          label="Tout marquer comme lu"
          variant="outline"
          onPress={() => void readEverything()}
          busy={busy}
        />
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          title="Tout est lu"
          description="Vous avez confirmé la lecture de toutes les notifications. Elles restent dans l'historique si vous voulez les relire."
        />
      ) : (
        items.map((notification) => (
          <NotificationCard
            key={notification._id}
            notification={notification}
          />
        ))
      )}

      <Text style={styles.footerHint}>
        Vous ne perdez rien : chaque notification reste dans cet historique.
        Vous pouvez couper les alertes du téléphone depuis l'onglet Profil.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md, paddingBottom: spacing.xl },
  filters: { flexDirection: "row", gap: spacing.sm },
  filter: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    alignItems: "center",
  },
  filterActive: { backgroundColor: colors.blue, borderColor: colors.blue },
  filterLabel: { fontSize: 13, fontWeight: "600", color: colors.muted },
  filterLabelActive: { color: "#ffffff" },
  unreadCard: {
    borderColor: colors.yellow,
    borderWidth: 2,
    backgroundColor: colors.yellowSoft,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  tags: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  tournament: { flexShrink: 1, fontSize: 11, color: colors.muted },
  title: {
    marginTop: spacing.md,
    fontSize: 15,
    fontWeight: "700",
    color: colors.ink,
  },
  meta: { marginTop: 2, fontSize: 12, color: colors.muted },
  body: {
    marginTop: spacing.md,
    fontSize: 13,
    lineHeight: 20,
    color: colors.ink,
  },
  readHint: {
    marginTop: spacing.md,
    fontSize: 12,
    color: colors.muted,
  },
  action: { marginTop: spacing.md, alignSelf: "flex-start" },
  footerHint: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.muted,
    textAlign: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
});
