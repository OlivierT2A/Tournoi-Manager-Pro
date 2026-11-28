import {
  Badge,
  Button,
  Card,
  EmptyState,
  InfoRow,
  Loading,
  SectionTitle,
} from "@/components/ui";
import { api } from "@/lib/backend";
import {
  DISCIPLINE_LABELS,
  FORMAT_LABELS,
  MATCH_STATUS_LABELS,
  REGISTRATION_STATUS_LABELS,
  SCORE_ENTRY_LABELS,
  STATUS_LABELS,
} from "@/lib/labels";
import { colors, formatDate, formatDateTime, spacing } from "@/lib/theme";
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

type TournamentRow = FunctionReturnType<typeof api.tournaments.list>[number];
type TournamentId = TournamentRow["_id"];
type Announcement =
  NonNullable<FunctionReturnType<typeof api.notifications.list>>[number];

const STATUS_TONES: Record<string, "blue" | "yellow" | "muted"> = {
  open: "yellow",
  running: "blue",
  finished: "muted",
  draft: "muted",
};

function TournamentCard({
  tournament,
  onOpen,
}: {
  tournament: TournamentRow;
  onOpen: () => void;
}) {
  const settings = tournament.settings;
  return (
    <Pressable onPress={onOpen}>
      <Card>
        <View style={styles.cardHeader}>
          <Badge label={FORMAT_LABELS[settings.format] ?? settings.format} />
          <Badge
            label={STATUS_LABELS[tournament.status] ?? tournament.status}
            tone={STATUS_TONES[tournament.status] ?? "muted"}
          />
        </View>
        <Text style={styles.cardTitle}>{tournament.name}</Text>
        <Text style={styles.hint}>
          {DISCIPLINE_LABELS[settings.discipline] ?? settings.discipline} ·{" "}
          {formatDate(tournament.startDate)}
          {tournament.venueName ? ` · ${tournament.venueName}` : ""}
        </Text>
        <Text style={styles.hint}>
          {tournament.confirmedCount} inscrit
          {tournament.confirmedCount > 1 ? "s" : ""} ·{" "}
          {tournament.entryCount} équipe{tournament.entryCount > 1 ? "s" : ""} ·{" "}
          {settings.courtCount} terrain{settings.courtCount > 1 ? "s" : ""}
        </Text>
      </Card>
    </Pressable>
  );
}

function TournamentDetailScreen({
  tournamentId,
  onBack,
}: {
  tournamentId: TournamentId;
  onBack: () => void;
}) {
  const data = useQuery(api.tournaments.get, { tournamentId });
  const standings = useQuery(api.matches.standings, { tournamentId });
  const matches = useQuery(api.matches.list, { tournamentId });
  const announcements = useQuery(api.notifications.list, { tournamentId });
  const markRead = useMutation(api.notifications.markRead);
  const register = useMutation(api.tournaments.register);
  const cancelOwn = useMutation(api.tournaments.cancelOwnRegistration);
  const [busy, setBusy] = useState(false);
  const [busyAnnouncement, setBusyAnnouncement] = useState<string | null>(null);

  if (data === undefined) return <Loading label="Chargement du tournoi…" />;
  if (data === null) {
    return (
      <EmptyState
        title="Tournoi introuvable"
        description="Ce tournoi n'existe plus ou a été supprimé."
      />
    );
  }

  const { tournament } = data;
  const settings = tournament.settings;
  const myStatus = data.myRegistrationStatus;
  const registered = Boolean(myStatus) && myStatus !== "cancelled";
  const awaitingReview = myStatus === "pending";

  async function toggleRegistration() {
    setBusy(true);
    try {
      if (registered) {
        await cancelOwn({ tournamentId });
        Alert.alert(
          awaitingReview ? "Demande retirée" : "Inscription annulée",
          awaitingReview
            ? "Votre demande d'inscription a été retirée avant validation."
            : undefined,
        );
      } else {
        const result = await register({ tournamentId });
        Alert.alert(
          result.status === "pending"
            ? "Demande envoyée"
            : result.status === "waitlist"
              ? "Liste d'attente"
              : "Inscription confirmée",
          result.status === "pending"
            ? "L'organisation doit valider votre inscription : vous recevrez une annonce dès qu'elle sera traitée."
            : result.status === "waitlist"
              ? "Le tournoi est complet : vous êtes sur la liste d'attente."
              : "Vous êtes engagé. Les équipes apparaîtront ici une fois composées.",
        );
      }
    } catch (error) {
      Alert.alert(
        "Inscription impossible",
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      setBusy(false);
    }
  }

  async function acknowledge(announcementId: Announcement["_id"]) {
    setBusyAnnouncement(announcementId);
    try {
      await markRead({ announcementId });
    } catch (error) {
      Alert.alert(
        "Impossible de marquer comme lue",
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      setBusyAnnouncement(null);
    }
  }

  const ranked = standings?.overall ?? [];
  const ordered = [...(matches ?? [])].sort((a, b) => a.order - b.order);

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Button label="← Tous les tournois" variant="ghost" onPress={onBack} />

      <SectionTitle
        title={tournament.name}
        description={
          tournament.description ??
          `${FORMAT_LABELS[settings.format]} · ${DISCIPLINE_LABELS[settings.discipline]}`
        }
      />

      <Card>
        <View style={styles.badges}>
          <Badge
            label={STATUS_LABELS[tournament.status] ?? tournament.status}
            tone={STATUS_TONES[tournament.status] ?? "muted"}
          />
          <Badge label={SCORE_ENTRY_LABELS[settings.scoreEntry] ?? "—"} tone="muted" />
        </View>
        <View style={styles.rows}>
          <InfoRow label="Date" value={formatDate(tournament.startDate)} />
          <InfoRow
            label="Gymnase"
            value={
              data.venue
                ? `${data.venue.name}${data.venue.city ? ` · ${data.venue.city}` : ""}`
                : "Non associé"
            }
          />
          <InfoRow
            label="Format"
            value={
              settings.format === "timed"
                ? `${settings.roundCount} rondes · ${settings.matchDurationMinutes} min`
                : settings.format === "interclub"
                  ? `${settings.interclubDisciplines.join(", ")} par rencontre`
                  : settings.hasPools
                    ? `${settings.poolCount} poules · ${settings.qualifiersPerPool} qualifiés`
                    : "Élimination directe"
            }
          />
          <InfoRow label="Terrains" value={String(settings.courtCount)} />
          <InfoRow label="Joueurs confirmés" value={String(data.counts.confirmed)} />
          <InfoRow label="Liste d'attente" value={String(data.counts.waitlist)} />
          {data.canManage && data.counts.pending > 0 ? (
            <InfoRow
              label="Demandes à valider"
              value={String(data.counts.pending)}
            />
          ) : null}
          {registered ? (
            <InfoRow
              label="Votre inscription"
              value={
                REGISTRATION_STATUS_LABELS[myStatus ?? ""] ?? myStatus ?? "—"
              }
            />
          ) : null}
        </View>

        {awaitingReview ? (
          <Text style={styles.notice}>
            Votre demande attend la validation de l'organisation. Tant qu'elle
            n'est pas validée, elle ne vous réserve pas de place : vous pouvez la
            retirer à tout moment.
          </Text>
        ) : null}

        {!registered && settings.registrationApproval && tournament.status === "open" ? (
          <Text style={styles.notice}>
            Les inscriptions à ce tournoi sont validées par l'organisation :
            votre demande part en attente avant d'être confirmée.
          </Text>
        ) : null}

        {registered ? (
          <Button
            label={awaitingReview ? "Retirer ma demande" : "Se désinscrire"}
            variant="outline"
            onPress={toggleRegistration}
            busy={busy}
            style={styles.cardButton}
          />
        ) : tournament.status === "open" ? (
          <Button
            label="M'inscrire au tournoi"
            onPress={toggleRegistration}
            busy={busy}
            style={styles.cardButton}
          />
        ) : (
          <Text style={styles.hint}>
            Les inscriptions ne sont pas ouvertes pour ce tournoi.
          </Text>
        )}
      </Card>

      {announcements && announcements.length > 0 ? (
        <>
          <SectionTitle
            title="Annonces"
            description="Les messages de l'organisation, visibles par les joueurs engagés."
          />
          {announcements.slice(0, 5).map((row) => (
            <Card
              key={row._id}
              style={row.readByMe ? undefined : styles.announcementCard}
            >
              <View style={styles.badges}>
                <Text style={styles.announcementTitle}>{row.title}</Text>
                {row.readByMe ? null : <Badge label="Nouveau" tone="yellow" />}
              </View>
              <Text style={styles.hint}>
                {row.authorName} · {formatDateTime(row.createdAt)}
              </Text>
              <Text style={styles.announcementBody}>{row.body}</Text>
              {row.readByMe ? null : (
                <Button
                  label="J'ai lu"
                  variant="outline"
                  onPress={() => acknowledge(row._id)}
                  busy={busyAnnouncement === row._id}
                  style={styles.cardButton}
                />
              )}
            </Card>
          ))}
        </>
      ) : null}

      {ranked.length > 0 ? (
        <>
          <SectionTitle
            title="Classement"
            description="Compté sur les scores validés."
          />
          <Card>
            {ranked.slice(0, 12).map((row) => (
              <View key={row.entryId} style={styles.standingRow}>
                <Text style={styles.rank}>{row.rank}</Text>
                <Text style={styles.standingName} numberOfLines={1}>
                  {row.name}
                </Text>
                <Text style={styles.hint}>
                  {row.played} J · {row.wins} V
                </Text>
                <Text style={styles.points}>{row.points} pts</Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {ordered.length > 0 ? (
        <>
          <SectionTitle
            title="Matchs"
            description="L'enchaînement du tournoi, scores validés compris."
          />
          <Card>
            {ordered.slice(0, 20).map((match) => (
              <View key={match._id} style={styles.matchRow}>
                <View style={styles.matchTeams}>
                  <Text style={styles.matchTeam} numberOfLines={1}>
                    {match.entryAName ?? "En attente"}
                  </Text>
                  <Text style={styles.hint} numberOfLines={1}>
                    {match.entryBName ?? "En attente"}
                  </Text>
                </View>
                <Text style={styles.matchScore}>
                  {match.scoreA ?? "–"} · {match.scoreB ?? "–"}
                </Text>
                <Badge
                  label={
                    match.pendingScoreA !== null
                      ? "À valider"
                      : (MATCH_STATUS_LABELS[match.status] ?? match.status)
                  }
                  tone={match.pendingScoreA !== null ? "yellow" : "muted"}
                />
              </View>
            ))}
            {ordered.length > 20 ? (
              <Text style={styles.hint}>
                … et {ordered.length - 20} autre
                {ordered.length - 20 > 1 ? "s" : ""} match
                {ordered.length - 20 > 1 ? "s" : ""}, à consulter sur le site.
              </Text>
            ) : null}
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}

export function TournamentsScreen() {
  const tournaments = useQuery(api.tournaments.list, {});
  const [openId, setOpenId] = useState<TournamentId | null>(null);

  if (openId) {
    return (
      <TournamentDetailScreen
        tournamentId={openId}
        onBack={() => setOpenId(null)}
      />
    );
  }

  if (tournaments === undefined) {
    return <Loading label="Chargement des tournois…" />;
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {tournaments.length === 0 ? (
        <EmptyState
          title="Aucun tournoi"
          description="Les tournois du club apparaîtront ici dès qu'un administrateur les aura créés."
        />
      ) : (
        tournaments.map((tournament) => (
          <TournamentCard
            key={tournament._id}
            tournament={tournament}
            onOpen={() => setOpenId(tournament._id)}
          />
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md, paddingBottom: spacing.xl },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.ink,
    marginTop: spacing.sm,
  },
  hint: { fontSize: 12, lineHeight: 17, color: colors.muted, marginTop: 2 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  rows: { marginTop: spacing.md },
  cardButton: { marginTop: spacing.md },
  standingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  announcementCard: {
    borderColor: colors.yellow,
    borderWidth: 2,
    backgroundColor: colors.yellowSoft,
  },
  announcementTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: "700",
    color: colors.ink,
  },
  announcementBody: {
    marginTop: spacing.sm,
    fontSize: 13,
    lineHeight: 20,
    color: colors.ink,
  },
  notice: {
    marginTop: spacing.md,
    fontSize: 12,
    lineHeight: 17,
    color: colors.blueDeep,
  },
  rank: {
    width: 20,
    fontSize: 13,
    fontWeight: "700",
    color: colors.blueDark,
  },
  standingName: { flex: 1, fontSize: 13, color: colors.ink },
  points: { fontSize: 13, fontWeight: "700", color: colors.ink, width: 54, textAlign: "right" },
  matchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  matchTeams: { flex: 1, minWidth: 0 },
  matchTeam: { fontSize: 13, color: colors.ink },
  matchScore: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.blueDark,
    width: 56,
    textAlign: "center",
  },
});
