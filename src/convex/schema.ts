import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { Infer, v } from "convex/values";

/**
 * Application roles, du plus large au plus restreint :
 *   `admin`     : tout, sur tous les clubs ;
 *   `organizer` : les mêmes droits que l'administrateur, mais seulement sur les
 *                 tournois de son club, et sans jamais pouvoir distribuer un
 *                 rôle supérieur ou égal au sien ;
 *   `referee`   : saisie des scores des matchs qui lui sont confiés ;
 *   `user`      : joueur.
 */
export const ROLES = {
  ADMIN: "admin",
  ORGANIZER: "organizer",
  REFEREE: "referee",
  USER: "user",
} as const;

export const roleValidator = v.union(
  v.literal(ROLES.ADMIN),
  v.literal(ROLES.ORGANIZER),
  v.literal(ROLES.REFEREE),
  v.literal(ROLES.USER),
);
export type Role = Infer<typeof roleValidator>;

/** Libellés des rôles, côté serveur (journal, messages d'erreur). */
export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrateur",
  organizer: "Organisateur de tournois",
  referee: "Arbitre",
  user: "Joueur",
};

/**
 * Statut du joueur vis-à-vis de la fédération. Il détermine si le poids de jeu
 * vient du classement officiel ou du niveau estimé.
 */
export const LICENCES = {
  LICENSED: "licensed",
  NON_LICENSED: "non_licensed",
  LEISURE: "leisure",
} as const;

export const licenceValidator = v.union(
  v.literal(LICENCES.LICENSED),
  v.literal(LICENCES.NON_LICENSED),
  v.literal(LICENCES.LEISURE),
);
export type Licence = Infer<typeof licenceValidator>;

/**
 * Provenance of an account. Everything created here is `local`. `external`
 * marks an account that has been migrated to the club's central sign-in
 * referential, for the day authentication is delegated to it.
 */
export const ACCOUNT_SOURCES = {
  LOCAL: "local",
  EXTERNAL: "external",
} as const;

export const accountSourceValidator = v.union(
  v.literal(ACCOUNT_SOURCES.LOCAL),
  v.literal(ACCOUNT_SOURCES.EXTERNAL),
);
export type AccountSource = Infer<typeof accountSourceValidator>;

/**
 * Nature d'une notification. Elle sert à regrouper l'historique du joueur dans
 * l'application mobile : `announcement` pour un message de l'organisation,
 * `registration` pour la décision prise sur son inscription, `match` pour un
 * score qui l'attend, `system` pour le reste.
 */
export const NOTIFICATION_KINDS = {
  ANNOUNCEMENT: "announcement",
  REGISTRATION: "registration",
  MATCH: "match",
  SYSTEM: "system",
} as const;

export const notificationKindValidator = v.union(
  v.literal(NOTIFICATION_KINDS.ANNOUNCEMENT),
  v.literal(NOTIFICATION_KINDS.REGISTRATION),
  v.literal(NOTIFICATION_KINDS.MATCH),
  v.literal(NOTIFICATION_KINDS.SYSTEM),
);
export type NotificationKind = Infer<typeof notificationKindValidator>;

/** Résultat de l'envoi d'une notification sur le téléphone du joueur. */
export const pushStatusValidator = v.union(
  v.literal("pending"),
  v.literal("sent"),
  v.literal("skipped"),
  v.literal("failed"),
);
export type PushStatus = Infer<typeof pushStatusValidator>;

/* -------------------------------------------------------------------------- */
/*                              Tournois                                      */
/* -------------------------------------------------------------------------- */

/**
 * Modalities of a tournament: everything an administrator fixes when creating
 * (or editing) it, in one object so the entire "paramétrage" is validated and
 * saved as a unit.
 */
export const tournamentSettingsValidator = v.object({
  /**
   * `classic` : poules et/ou élimination directe.
   * `timed` : ronde continue, les joueurs entrent et sortent au fil du créneau.
   * `interclub` : rencontre par équipes, N matchs SH/SD/DH/DD/MX.
   * `championship` : championnat à l'année, un tableau simple et/ou un tableau
   *                  double, matchs au fil de l'eau et classement mis à jour à
   *                  chaque rencontre.
   */
  format: v.union(
    v.literal("classic"),
    v.literal("timed"),
    v.literal("interclub"),
    v.literal("championship"),
  ),
  /**
   * Championnat : les tableaux ouverts en même temps (`singles`, `doubles`).
   * Un championnat peut n'avoir qu'un tableau, ou les deux.
   */
  leagueDisciplines: v.array(v.string()),
  /** Classic tournaments only: start with round-robin pools, then a bracket. */
  hasPools: v.boolean(),
  poolCount: v.number(),
  qualifiersPerPool: v.number(),
  /** `singles`, `doubles`, `mixed_doubles` or `team`. */
  discipline: v.union(
    v.literal("singles"),
    v.literal("doubles"),
    v.literal("mixed_doubles"),
    v.literal("team"),
  ),
  /** How doubles/team partners are decided. */
  teamFormation: v.union(v.literal("auto"), v.literal("player_choice")),
  /**
   * Comment les paires automatiques sont équilibrées : `balanced` associe le
   * plus fort au plus faible, `homogeneous` regroupe les niveaux proches.
   */
  pairingMode: v.union(v.literal("balanced"), v.literal("homogeneous")),
  /** Ronde continue : mêmes paires tout du long, ou brassées à chaque ronde. */
  pairsRotation: v.union(v.literal("fixed"), v.literal("rotating")),
  /** Ronde continue : nombre de rondes enchaînées sur le créneau. */
  roundCount: v.number(),
  teamSize: v.number(),
  /** Seeded players, spread across the pools. */
  seedingEnabled: v.boolean(),
  seedCount: v.number(),
  /** `points`: barème points/matches. `federal`: ranking converted by grid. */
  scoringMode: v.union(v.literal("points"), v.literal("federal")),
  pointsWin: v.number(),
  pointsDraw: v.number(),
  pointsLoss: v.number(),
  /** Configurable conversion grid: federal ranking label -> points. */
  federalGrid: v.array(
    v.object({
      label: v.string(),
      points: v.number(),
    }),
  ),
  setsToWin: v.number(),
  pointsPerSet: v.number(),
  /** Timed tournaments only: players may join between two matches (jokers). */
  allowJokers: v.boolean(),
  /**
   * Qui saisit les scores des matchs.
   *   `officials` : seuls les arbitres et les administrateurs saisissent ;
   *   `players`   : les joueurs du match saisissent leur score, mais il faut la
   *                 confirmation de l'équipe (ou du joueur) adverse pour qu'il
   *                 soit pris en compte.
   */
  scoreEntry: v.union(v.literal("officials"), v.literal("players")),
  /**
   * Les inscriptions passent par une validation : un organisateur du club du
   * tournoi (ou un administrateur) confirme ou refuse chaque demande avant
   * qu'elle ne compte.
   */
  registrationApproval: v.boolean(),
  courtCount: v.number(),
  /** Timed tournaments only: an upper bound on how long one match lasts. */
  matchDurationMinutes: v.number(),
  /** Interéquipes : les matchs qui composent chaque rencontre. */
  interclubDisciplines: v.array(v.string()),
  /** Interéquipes : points de rencontre pour une victoire, un nul, une défaite. */
  interclubWin: v.number(),
  interclubDraw: v.number(),
  interclubLoss: v.number(),
});

/**
 * Grille de conversion des classements : c'est le seul barème de l'application.
 * Elle associe à chaque classement (N1…NC) un poids de jeu sur l'échelle 1-10,
 * la même que le niveau estimé d'un joueur non licencié.
 */
export const levelGridValidator = v.array(
  v.object({ label: v.string(), weight: v.number() }),
);

export const tournamentStatusValidator = v.union(
  v.literal("draft"),
  v.literal("open"),
  v.literal("running"),
  v.literal("finished"),
);
export type TournamentStatus = Infer<typeof tournamentStatusValidator>;

export const registrationStatusValidator = v.union(
  /** En attente de validation par un organisateur (validation activée). */
  v.literal("pending"),
  v.literal("confirmed"),
  v.literal("waitlist"),
  v.literal("cancelled"),
);
export type RegistrationStatus = Infer<typeof registrationStatusValidator>;

export const matchPhaseValidator = v.union(
  v.literal("pool"),
  v.literal("bracket"),
  v.literal("timed"),
  v.literal("interclub"),
  /** Championnat : un match au fil de l'eau entre deux équipes éphémères. */
  v.literal("league"),
);
export type MatchPhase = Infer<typeof matchPhaseValidator>;

const schema = defineSchema(
  {
    // default auth tables using convex auth.
    ...authTables, // do not remove or modify

    // the users table is the default users table that is brought in by the authTables
    users: defineTable({
      name: v.optional(v.string()), // name of the user. do not remove
      image: v.optional(v.string()), // image of the user. do not remove
      email: v.optional(v.string()), // email of the user. do not remove
      emailVerificationTime: v.optional(v.number()), // email verification time. do not remove
      isAnonymous: v.optional(v.boolean()), // is the user anonymous. do not remove

      role: v.optional(roleValidator), // role of the user. do not remove

      // profile collected at sign up (or copied when an account is migrated)
      phone: v.optional(v.string()),
      club: v.optional(v.string()),
      /** Used to balance mixed doubles teams. */
      gender: v.optional(v.union(v.literal("female"), v.literal("male"))),

      /* ---- Profil sportif : classement, poids de jeu et équilibrage ---- */
      /** Statut fédéral : licencié FFBad, non licencié ou loisir. */
      licence: v.optional(licenceValidator),
      /** Classement officiel saisi par le joueur (N1, R5, D9, NC…). */
      level: v.optional(v.string()),
      /** Points CPPH officiels, conservés à titre indicatif. */
      cpph: v.optional(v.number()),
      /**
       * Niveau estimé (1 à 10) pour les joueurs sans classement : converti en
       * poids de jeu par la même grille que les classements officiels.
       */
      weightEstimate: v.optional(v.number()),
      /** Dernière correction par un administrateur (surcharge des profils). */
      sportsUpdatedBy: v.optional(v.id("users")),
      sportsUpdatedAt: v.optional(v.number()),
      source: v.optional(accountSourceValidator),
      /**
       * Identifier of this account in the central referential (the `sub` of its
       * token), and when it was attached — the two hooks a migration needs.
       */
      externalId: v.optional(v.string()),
      importedAt: v.optional(v.number()),
      /** Last time the account was seen signed in. */
      lastSeenAt: v.optional(v.number()),
      /**
       * Alias du joueur : surnom ou raccourci (« Méhdi », « Doudou », le nom
       * du gymnase quand un joueur est connu par là…) choisi par le club pour
       * le retrouver vite dans les recherches et les autocomplétions.
       */
      alias: v.optional(v.string()),
      /**
       * Compte fictif créé par les données de démonstration : il n'a pas de
       * moyen de connexion et se supprime en un clic depuis les réglages.
       */
      demo: v.optional(v.boolean()),
      /**
       * Effacement des données personnelles. `anonymizedAt` marque un compte
       * dont l'identité a été remplacée par un libellé neutre (le joueur garde
       * son historique sportif) ; `deletedAt` marque un compte dont les moyens
       * de connexion ont été supprimés, y compris les comptes d'authentification
       * qui portaient l'e-mail et le mot de passe.
       */
      anonymizedAt: v.optional(v.number()),
      anonymizedBy: v.optional(v.id("users")),
      deletedAt: v.optional(v.number()),
    })
      .index("email", ["email"]) // index for the email. do not remove or modify
      .index("by_role", ["role"]),

    /**
     * Réglages du club, en un seul document par clé. Il porte aujourd'hui la
     * grille des classements, que les administrateurs ajustent librement.
     */
    appSettings: defineTable({
      key: v.string(),
      levelGrid: levelGridValidator,
      updatedBy: v.optional(v.id("users")),
      updatedAt: v.optional(v.number()),
    }).index("by_key", ["key"]),

    /** Gymnases: where the tournaments take place, with their contact details. */
    venues: defineTable({
      name: v.string(),
      address: v.optional(v.string()),
      city: v.optional(v.string()),
      postalCode: v.optional(v.string()),
      phone: v.optional(v.string()),
      email: v.optional(v.string()),
      notes: v.optional(v.string()),
      isActive: v.optional(v.boolean()),
      createdBy: v.optional(v.id("users")),
      /** Gymnase fictif des données de démonstration. */
      demo: v.optional(v.boolean()),
    }).index("by_name", ["name"]),

    tournaments: defineTable({
      name: v.string(),
      description: v.optional(v.string()),
      /**
       * Club organisateur, obligatoire à la création. C'est lui qui détermine
       * quels organisateurs ont la main : un organisateur n'agit que sur les
       * tournois de son club, un administrateur sur tous.
       */
      club: v.optional(v.string()),
      venueId: v.optional(v.id("venues")),
      startDate: v.optional(v.number()),
      endDate: v.optional(v.number()),
      status: tournamentStatusValidator,
      /** Number of courts/table available for this tournament. */
      settings: tournamentSettingsValidator,
      maxParticipants: v.optional(v.number()),
      structureGenerated: v.optional(v.boolean()),
      createdBy: v.optional(v.id("users")),
      /** Tournoi fictif des données de démonstration. */
      demo: v.optional(v.boolean()),
    })
      .index("by_status", ["status"])
      .index("by_start", ["startDate"])
      .index("by_venue", ["venueId"]),

    /**
     * A player's registration to a tournament. Une inscription vise toujours un
     * compte du club : `userId` reste optionnel pour les inscriptions héritées
     * créées avant cette règle, que l'organisation peut rattacher à un compte.
     */
    registrations: defineTable({
      tournamentId: v.id("tournaments"),
      userId: v.optional(v.id("users")),
      /** Nom affiché, repris du compte du joueur. */
      playerName: v.string(),
      status: registrationStatusValidator,
      /** Tête de série. */
      isSeed: v.optional(v.boolean()),
      seedRank: v.optional(v.number()),
      /** Freedom to ask for a partner in doubles/team tournaments. */
      partnerId: v.optional(v.id("users")),
      /** Federal ranking label, when the tournament scores on the federal grid. */
      federalRanking: v.optional(v.string()),
      isJoker: v.optional(v.boolean()),
      registeredBy: v.optional(v.id("users")),
      /** Dernière décision de validation d'une inscription en attente. */
      reviewedBy: v.optional(v.id("users")),
      reviewedAt: v.optional(v.number()),
    })
      .index("by_tournament", ["tournamentId"])
      .index("by_tournament_and_user", ["tournamentId", "userId"])
      .index("by_user", ["userId"]),

    /**
     * An engaged entry: one player in singles, a pair in doubles, a team
     * otherwise. Members are registrations, so a player inscrit au comptoir
     * entre deux matchs fait partie d'une équipe comme n'importe quel membre.
     *
     * Championnat : une entrée est une **équipe éphémère**, formée par les
     * joueurs pour un match puis dissoute. Ses champs `league*` la distinguent
     * d'une équipe engagée pour tout le tournoi.
     */
    entries: defineTable({
      tournamentId: v.id("tournaments"),
      name: v.string(),
      members: v.array(v.id("registrations")),
      /** Pool this entry plays in (classic tournaments with pools). */
      poolIndex: v.optional(v.number()),
      seedRank: v.optional(v.number()),
      isJoker: v.optional(v.boolean()),
      /**
       * Ronde continue : ronde pour laquelle cette paire a été composée. Reste
       * vide pour les formats classiques et interéquipes, où la paire est
       * engagée pour tout le tournoi.
       */
      roundIndex: v.optional(v.number()),
      /** Championnat : tableau dans lequel joue cette équipe éphémère. */
      leagueDiscipline: v.optional(
        v.union(v.literal("singles"), v.literal("doubles")),
      ),
      /**
       * Championnat : état de l'équipe éphémère. `waiting` elle cherche un
       * adversaire, `challenged` un défi l'engage, `playing` son match est en
       * cours, `closed` elle est dissoute après son match.
       */
      leagueStatus: v.optional(
        v.union(
          v.literal("waiting"),
          v.literal("challenged"),
          v.literal("playing"),
          v.literal("closed"),
        ),
      ),
      /** Championnat : joueur qui a formé l'équipe. */
      createdBy: v.optional(v.id("users")),
      createdAt: v.optional(v.number()),
    })
      .index("by_tournament", ["tournamentId"])
      .index("by_tournament_and_league", ["tournamentId", "leagueDiscipline"]),

    /**
     * Journal des actions d'administration : qui a modifié quoi, et quand. Il
     * ne sert qu'à la traçabilité — aucune donnée du tournoi n'en dépend — et
     * n'est lisible que par les administrateurs.
     */
    auditLogs: defineTable({
      /** Auteur de l'action. Vide pour une action déclenchée par le système. */
      actorId: v.optional(v.id("users")),
      /** Nom de l'auteur au moment de l'action (copie, pour la lecture). */
      actorName: v.string(),
      /** Code de l'action, voir `src/lib/audit.ts`. */
      action: v.string(),
      /** Nature et identifiant de l'objet visé (tournoi, compte, match…). */
      targetType: v.optional(v.string()),
      targetId: v.optional(v.string()),
      targetLabel: v.optional(v.string()),
      /** Phrase lisible qui résume l'action. */
      summary: v.string(),
      /** Détails facultatifs, affichés en second plan dans le journal. */
      details: v.optional(
        v.array(v.object({ label: v.string(), value: v.string() })),
      ),
      createdAt: v.number(),
    })
      .index("by_created", ["createdAt"])
      .index("by_action", ["action"])
      .index("by_actor", ["actorId"])
      .index("by_target", ["targetId"]),

    /**
     * Message d'un organisateur aux joueurs engagés dans un tournoi. Il est
     * publié dans l'application (chaque joueur le retrouve sur la page du
     * tournoi) et envoyé par e-mail aux inscrits qui ont une adresse.
     */
    announcements: defineTable({
      tournamentId: v.id("tournaments"),
      /** Nom du tournoi au moment de l'envoi (copie, pour la lecture). */
      tournamentName: v.string(),
      title: v.string(),
      body: v.string(),
      createdBy: v.optional(v.id("users")),
      createdByName: v.string(),
      createdAt: v.number(),
      /** Joueurs engagés visés par l'envoi (inscriptions confirmées). */
      recipientCount: v.number(),
      /**
       * Résultat de la notification par e-mail : `sent`, `skipped` quand aucun
       * service d'envoi n'est configuré, `failed` sinon.
       */
      emailStatus: v.union(
        v.literal("pending"),
        v.literal("sent"),
        v.literal("skipped"),
        v.literal("failed"),
      ),
      emailDetail: v.optional(v.string()),
      emailSentAt: v.optional(v.number()),
      /** Joueurs qui ont lu l'annonce dans l'application. */
      readBy: v.array(v.id("users")),
    })
      .index("by_tournament", ["tournamentId"])
      .index("by_created", ["createdAt"]),

    /**
     * Appareils sur lesquels un joueur accepte d'être prévenu : un jeton Expo
     * par installation de l'application mobile. Un joueur peut en avoir
     * plusieurs (téléphone et tablette) et couper les alertes pour l'un sans
     * toucher aux autres. `notificationsEnabled` retient son choix ; le jeton,
     * lui, ne dit rien de personnel — il identifie l'appareil auprès du service
     * de notification.
     */
    pushTokens: defineTable({
      userId: v.id("users"),
      token: v.string(),
      platform: v.union(v.literal("ios"), v.literal("android")),
      notificationsEnabled: v.boolean(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_token", ["token"]),

    /**
     * Journal des notifications d'un joueur. C'est ce que l'application mobile
     * affiche dans son onglet, messages lus compris : un joueur qui a parcouru
     * une note trop vite doit pouvoir la retrouver plus tard. Chaque ligne
     * garde le résultat de l'envoi sur le téléphone (`pushStatus`).
     */
    notifications: defineTable({
      userId: v.id("users"),
      kind: notificationKindValidator,
      title: v.string(),
      body: v.string(),
      /** Tournoi concerné, pour ouvrir le bon écran depuis l'alerte. */
      tournamentId: v.optional(v.id("tournaments")),
      tournamentName: v.optional(v.string()),
      /** Annonce d'origine, pour la marquer lue en même temps. */
      announcementId: v.optional(v.id("announcements")),
      authorName: v.optional(v.string()),
      createdAt: v.number(),
      /** Date de lecture : absente tant que le joueur ne l'a pas confirmée. */
      readAt: v.optional(v.number()),
      pushStatus: pushStatusValidator,
      pushDetail: v.optional(v.string()),
    })
      .index("by_user_and_created", ["userId", "createdAt"])
      .index("by_announcement", ["announcementId"])
      .index("by_tournament", ["tournamentId"]),

    /**
     * Championnat : un défi lancé par une équipe éphémère à une autre. Les deux
     * équipes doivent être formées ; l'équipe défiée accepte ou refuse. Une fois
     * accepté, le défi porte le match qui en découle.
     */
    leagueChallenges: defineTable({
      tournamentId: v.id("tournaments"),
      discipline: v.union(v.literal("singles"), v.literal("doubles")),
      /** Équipe qui défie. */
      challengerEntry: v.id("entries"),
      /** Équipe défiée, déjà formée au moment du défi. */
      opponentEntry: v.id("entries"),
      message: v.optional(v.string()),
      status: v.union(
        v.literal("pending"),
        v.literal("accepted"),
        v.literal("declined"),
        v.literal("cancelled"),
      ),
      /** Match créé à l'acceptation du défi. */
      matchId: v.optional(v.id("matches")),
      createdBy: v.id("users"),
      createdAt: v.number(),
      respondedBy: v.optional(v.id("users")),
      respondedAt: v.optional(v.number()),
    })
      .index("by_tournament", ["tournamentId"])
      .index("by_tournament_and_status", ["tournamentId", "status"])
      .index("by_challenger", ["challengerEntry"])
      .index("by_opponent", ["opponentEntry"]),

    matches: defineTable({
      tournamentId: v.id("tournaments"),
      /** Display order, also used for the "enchaînement des matchs" list. */
      order: v.number(),
      phase: matchPhaseValidator,
      poolIndex: v.optional(v.number()),
      /** 1 = first round (or first day of a timed tournament). */
      round: v.number(),
      label: v.string(),
      entryA: v.optional(v.id("entries")),
      entryB: v.optional(v.id("entries")),
      scoreA: v.optional(v.number()),
      scoreB: v.optional(v.number()),
      status: v.union(
        v.literal("scheduled"),
        v.literal("running"),
        v.literal("finished"),
      ),
      winner: v.optional(v.id("entries")),
      /** Where the winner goes in the bracket (arbre des matchs). */
      nextMatchId: v.optional(v.id("matches")),
      nextSlot: v.optional(v.union(v.literal("A"), v.literal("B"))),
      refereeId: v.optional(v.id("users")),
      scheduledAt: v.optional(v.number()),
      /** Terrain attribué (1 à settings.courtCount), ronde continue. */
      court: v.optional(v.number()),
      /** Début réel du match, pour le chrono affiché. */
      startedAt: v.optional(v.number()),
      /** Interéquipes : code du match dans la rencontre (SH, SD, DH, DD, MX). */
      discipline: v.optional(v.string()),
      /** Interéquipes : rencontre à laquelle appartient ce match. */
      encounterIndex: v.optional(v.number()),
      resultEnteredBy: v.optional(v.id("users")),
      /**
       * Saisie par les joueurs (settings.scoreEntry = "players") : le score
       * proposé reste en attente jusqu'à ce que l'autre côté du filet le
       * confirme (ou le refuse). Il n'est jamais pris en compte avant.
       */
      pendingScoreA: v.optional(v.number()),
      pendingScoreB: v.optional(v.number()),
      /** Côté qui a proposé le score : "A" ou "B". */
      pendingSide: v.optional(v.union(v.literal("A"), v.literal("B"))),
      pendingBy: v.optional(v.id("users")),
      pendingAt: v.optional(v.number()),
      updatedAt: v.optional(v.number()),
    })
      .index("by_tournament", ["tournamentId"])
      .index("by_tournament_and_order", ["tournamentId", "order"]),
  },
  {
    schemaValidation: false,
  },
);

export default schema;
