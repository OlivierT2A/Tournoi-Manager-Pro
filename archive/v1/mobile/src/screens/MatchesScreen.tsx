import {
  Badge,
  Button,
  Card,
  EmptyState,
  Loading,
  SectionTitle,
} from "@/components/ui";
import { api } from "@/lib/backend";
import { MATCH_STATUS_LABELS, PHASE_LABELS } from "@/lib/labels";
import { colors, radius, spacing } from "@/lib/theme";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

type MyMatch = FunctionReturnType<typeof api.matches.mine>[number];

/* Les scores sont enregistrés dans l'ordre A/B du match : ces helpers les
   remettent dans le sens du joueur, « mon équipe » d'abord. */
const myScore = (match: MyMatch) =>
  match.mySide === "A" ? match.scoreA : match.scoreB;
const opponentScore = (match: MyMatch) =>
  match.mySide === "A" ? match.scoreB : match.scoreA;
const myPendingScore = (match: MyMatch) =>
  match.mySide === "A" ? match.pendingScoreA : match.pendingScoreB;
const opponentPendingScore = (match: MyMatch) =>
  match.mySide === "A" ? match.pendingScoreB : match.pendingScoreA;

/** Saisie du score : il part en validation chez l'adversaire. */
function ScoreSheet({
  match,
  onClose,
}: {
  match: MyMatch;
  onClose: () => void;
}) {
  const submitResult = useMutation(api.matches.submitResult);
  const [mine, setMine] = useState(String(myPendingScore(match) ?? myScore(match) ?? ""));
  const [theirs, setTheirs] = useState(
    String(opponentPendingScore(match) ?? opponentScore(match) ?? ""),
  );
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!mine.trim() || !theirs.trim()) {
      Alert.alert("Score incomplet", "Renseignez les deux scores.");
      return;
    }
    const myValue = Number(mine);
    const theirValue = Number(theirs);
    if (Number.isNaN(myValue) || Number.isNaN(theirValue)) {
      Alert.alert("Score incomplet", "Renseignez les deux scores.");
      return;
    }
    setBusy(true);
    try {
      const result = await submitResult({
        matchId: match._id,
        scoreA: match.mySide === "A" ? myValue : theirValue,
        scoreB: match.mySide === "A" ? theirValue : myValue,
      });
      onClose();
      Alert.alert(
        result.status === "pending" ? "Score transmis" : "Score validé",
        result.status === "pending"
          ? `${match.opponentName ?? "L'équipe adverse"} doit le confirmer pour qu'il compte.`
          : "L'adversaire a annoncé le même score : le match est terminé.",
      );
    } catch (error) {
      Alert.alert(
        "Score refusé",
        error instanceof Error ? error.message : "Réessayez plus tard.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetBackdrop}>
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>{match.tournamentName}</Text>
          <Text style={styles.hint}>
            {match.label} · {PHASE_LABELS[match.phase] ?? match.phase}
          </Text>

          <View style={styles.scoreInputs}>
            <View style={styles.scoreField}>
              <Text style={styles.inputLabel}>{match.myEntryName}</Text>
              <TextInput
                style={styles.input}
                keyboardType="number-pad"
                value={mine}
                onChangeText={setMine}
                placeholder="0"
                placeholderTextColor={colors.muted}
              />
              <Text style={styles.hint}>Vous</Text>
            </View>
            <View style={styles.scoreField}>
              <Text style={styles.inputLabel}>
                {match.opponentName ?? "Adversaire"}
              </Text>
              <TextInput
                style={styles.input}
                keyboardType="number-pad"
                value={theirs}
                onChangeText={setTheirs}
                placeholder="0"
                placeholderTextColor={colors.muted}
              />
              <Text style={styles.hint}>Adversaire</Text>
            </View>
          </View>

          <Text style={styles.notice}>
            Si l'adversaire annonce le même score, le match est validé tout de
            suite. Sinon, il le confirme depuis son téléphone, ou un arbitre
            tranche.
          </Text>

          <View style={styles.sheetActions}>
            <Button
              label="Annuler"
              variant="outline"
              onPress={onClose}
              disabled={busy}
              style={styles.flex}
            />
            <Button
              label="Transmettre"
              onPress={submit}
              busy={busy}
              style={styles.flex}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function MatchCard({
  match,
  onEnterScore,
}: {
  match: MyMatch;
  onEnterScore: (match: MyMatch) => void;
}) {
  const confirmResult = useMutation(api.matches.confirmResult);
  const rejectResult = useMutation(api.matches.rejectResult);
  const [busy, setBusy] = useState(false);

  async function decide(confirm: boolean) {
    setBusy(true);
    try {
      if (confirm) await confirmResult({ matchId: match._id });
      else await rejectResult({ matchId: match._id });
    } catch (error) {
      Alert.alert(
        "Action impossible",
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      setBusy(false);
    }
  }

  const hasPending = match.pendingScoreA !== null;
  const proposer =
    match.pendingSide === match.mySide
      ? "vous"
      : (match.pendingByName ?? "l'équipe adverse");

  return (
    <Card
      style={match.awaitingMyValidation ? styles.cardHighlighted : undefined}
    >
      <View style={styles.cardHeader}>
        <Badge label={match.tournamentName} />
        {match.awaitingMyValidation ? (
          <Badge label="À valider" tone="yellow" />
        ) : (
          <Badge
            label={MATCH_STATUS_LABELS[match.status] ?? match.status}
            tone="muted"
          />
        )}
      </View>

      <Text style={styles.hint}>
        {PHASE_LABELS[match.phase] ?? match.phase} · {match.label}
        {match.court ? ` · terrain ${match.court}` : ""}
      </Text>

      <View style={styles.scoreLine}>
        <View style={styles.scoreSide}>
          <Text style={styles.scoreName} numberOfLines={1}>
            {match.myEntryName}
          </Text>
          <Text style={styles.hint}>Vous</Text>
        </View>
        <Text style={styles.scoreValue}>{myScore(match) ?? "–"}</Text>
        <Text style={styles.scoreSeparator}>·</Text>
        <Text style={styles.scoreValue}>{opponentScore(match) ?? "–"}</Text>
        <View style={[styles.scoreSide, styles.scoreSideRight]}>
          <Text style={styles.scoreName} numberOfLines={1}>
            {match.opponentName ?? "En attente"}
          </Text>
          <Text style={styles.hint}>Adversaire</Text>
        </View>
      </View>

      {hasPending ? (
        <View style={styles.pendingBox}>
          <Text style={styles.pendingText}>
            Score proposé par {proposer} : {myPendingScore(match)} ·{" "}
            {opponentPendingScore(match)}
            {match.pendingSide === match.mySide
              ? " — en attente de la confirmation adverse."
              : " — confirmez-le s'il correspond au match joué."}
          </Text>

          {match.awaitingMyValidation ? (
            <View style={styles.actions}>
              <Button
                label="Confirmer"
                onPress={() => decide(true)}
                busy={busy}
                style={styles.flex}
              />
              <Button
                label="Refuser"
                variant="danger"
                onPress={() => decide(false)}
                disabled={busy}
                style={styles.flex}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {match.status !== "finished" &&
      !hasPending &&
      match.scoreEntry === "players" ? (
        <Button
          label="Saisir le score"
          variant="outline"
          onPress={() => onEnterScore(match)}
          style={styles.cardButton}
        />
      ) : null}

      {match.status !== "finished" &&
      !hasPending &&
      match.scoreEntry !== "players" ? (
        <Text style={styles.notice}>
          Score saisi par l'organisation ou l'arbitre de ce match.
        </Text>
      ) : null}
    </Card>
  );
}

export function MatchesScreen() {
  const matches = useQuery(api.matches.mine);
  const [selected, setSelected] = useState<MyMatch | null>(null);

  if (matches === undefined) {
    return <Loading label="Chargement de vos matchs…" />;
  }

  const awaiting = matches.filter((match) => match.awaitingMyValidation);
  const playing = matches.filter(
    (match) => !match.awaitingMyValidation && match.status !== "finished",
  );
  const finished = matches
    .filter((match) => !match.awaitingMyValidation && match.status === "finished")
    .slice(0, 10);

  return (
    <>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {matches.length === 0 ? (
          <EmptyState
            title="Aucun match pour l'instant"
            description="Vos matchs apparaissent ici dès que vous êtes engagé dans un tournoi et que les équipes sont composées. Vous y saisirez vos scores et validerez ceux de l'adversaire."
          />
        ) : null}

        {awaiting.length > 0 ? (
          <SectionTitle
            title="À valider"
            description={`${awaiting.length} score${awaiting.length > 1 ? "s" : ""} attendent votre confirmation : tant qu'ils ne sont pas validés, ils ne comptent pas au classement.`}
          />
        ) : null}
        {awaiting.map((match) => (
          <MatchCard
            key={match._id}
            match={match}
            onEnterScore={setSelected}
          />
        ))}

        {playing.length > 0 ? (
          <SectionTitle
            title="À jouer"
            description="Vos matchs en cours et à venir."
          />
        ) : null}
        {playing.map((match) => (
          <MatchCard key={match._id} match={match} onEnterScore={setSelected} />
        ))}

        {finished.length > 0 ? (
          <SectionTitle
            title="Terminés"
            description="Vos derniers résultats validés."
          />
        ) : null}
        {finished.map((match) => (
          <MatchCard key={match._id} match={match} onEnterScore={setSelected} />
        ))}

        <Text style={styles.footerHint}>
          Seule une confirmation de l'équipe adverse enregistre un score saisi
          par un joueur. Les tournois réservés aux officiels se saisissent depuis
          le site du club.
        </Text>
      </ScrollView>

      {selected ? (
        <ScoreSheet match={selected} onClose={() => setSelected(null)} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md, paddingBottom: spacing.xl },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  cardHighlighted: { borderColor: colors.yellow, borderWidth: 2 },
  cardButton: { marginTop: spacing.md },
  scoreLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  scoreSide: { flex: 1, minWidth: 0 },
  scoreSideRight: { alignItems: "flex-end" },
  scoreName: { fontSize: 14, fontWeight: "600", color: colors.ink },
  scoreValue: {
    fontSize: 20,
    fontWeight: "700",
    color: colors.blueDark,
    minWidth: 26,
    textAlign: "center",
  },
  scoreSeparator: { color: colors.muted },
  pendingBox: {
    marginTop: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.yellowSoft,
    borderWidth: 1,
    borderColor: colors.yellow,
    padding: spacing.md,
    gap: spacing.sm,
  },
  pendingText: { fontSize: 12, lineHeight: 18, color: colors.blueDeep },
  actions: { flexDirection: "row", gap: spacing.sm },
  flex: { flex: 1 },
  notice: {
    marginTop: spacing.md,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  hint: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  footerHint: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.muted,
    textAlign: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(16,31,82,0.35)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    paddingBottom: spacing.xl + spacing.md,
    gap: spacing.md,
  },
  sheetTitle: { fontSize: 17, fontWeight: "700", color: colors.ink },
  sheetActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  scoreInputs: { flexDirection: "row", gap: spacing.md },
  scoreField: { flex: 1, gap: spacing.xs },
  inputLabel: { fontSize: 12, fontWeight: "600", color: colors.ink },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 18,
    fontWeight: "600",
    color: colors.ink,
    backgroundColor: colors.background,
  },
});
