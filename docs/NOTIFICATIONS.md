# Canaux de notification (v2)

Le club prévient ses joueurs par plusieurs canaux. Ce document fixe lesquels, à quel prix,
et par quel code ils passent. Règle de base : **l'application est la source de vérité**,
les canaux externes ne sont que des copies poussées vers le joueur.

| Canal | Coût | Usage | Lot |
| --- | --- | --- | --- |
| Notification in-app | 0 € | tout : inscription validée, score à confirmer, annonce | P1 |
| E-mail — Brevo | 0 € (300 envois/jour) | convocations, annonces, comptes créés | P3 |
| WhatsApp — lien direct | 0 € | l'organisateur envoie depuis son propre WhatsApp | P3 |
| WhatsApp — Cloud API | ~0,03 €/message (France), 1 000 gratuits/mois | envoi automatique aux joueurs ayant accepté | option P5 |
| Push natif Android — FCM | 0 € | alerte instantanée dans l'application | livré |
| Web Push — PWA | 0 € | alerte instantanée sur téléphone | P5 |

## E-mail : Brevo

**Pourquoi Brevo plutôt que Resend, Loops ou Mailjet.**

| Service | Gratuit | Verdict |
| --- | --- | --- |
| **Brevo** | **300 e-mails/jour, sans expiration, sans carte bancaire** | Retenu : le plus gros quota gratuit, hébergement UE (France/Allemagne), API HTTP simple, vérification d'un simple expéditeur sans domaine. |
| Resend | 3 000/mois mais **100/jour** | Trop bas un jour de tournoi (une annonce à 120 joueurs bloque). |
| Loops | 4 000 envois/30 j, 1 000 contacts | Correct, mais impose un **domaine d'envoi vérifié** et des modèles créés dans son interface. |
| Mailjet | 6 000/mois, 200/jour | Bon second choix ; interface et API plus lourdes. |

Un tournoi de 32 joueurs = 32 e-mails ; 300/jour couvrent largement une journée de club.

### Contrat d'appel

```http
POST https://api.brevo.com/v3/smtp/email
api-key: <BREVO_API_KEY>
content-type: application/json

{
  "sender": { "name": "CBAB Tournois", "email": "tournois@cbab.fr" },
  "to": [{ "email": "joueur@example.com", "name": "Prénom Nom" }],
  "subject": "Convocation — Tournoi du 12 décembre",
  "htmlContent": "<p>…</p>",
  "textContent": "…",
  "tags": ["convocation"]
}
```

Réponse `201` avec `messageId`. Erreurs à traiter : `400` (expéditeur non vérifié ou
charge invalide), `401` (clé), `429` (quota). Le corps `textContent` est toujours fourni —
un client sans HTML reste lisible.

### Variables

| Nom | Où | Contenu |
| --- | --- | --- |
| `BREVO_API_KEY` | secret de site | clé API Brevo (Settings → SMTP & API → API Keys) |
| `MAIL_FROM` | variable de site | adresse expéditrice vérifiée chez Brevo |
| `MAIL_FROM_NAME` | variable de site | « CBAB Tournois » |

Sans `BREVO_API_KEY`, l'application ne casse pas : les messages restent dans
`email_outbox` au statut `skipped`, la page Réglages l'indique et le bouton « relancer »
rejoue la file. C'est le comportement honnête attendu par le club.

### File d'envoi

Pas de cron garanti sur un déploiement Sites :

1. une annonce écrit une ligne `announcements` **et** une ligne `email_outbox` par
   destinataire, dans le même `batch` D1 ;
2. la première requête authentifiée suivante vide la file (max 10 messages) via
   `waitUntil`, pour ne pas retarder la réponse ;
3. le bouton « Relancer les envois » de la page Réglages rejoue les lignes `pending`
   et `failed` (max 3 tentatives, `last_error` conservé).

## WhatsApp

### Choix par défaut : lien direct (gratuit, zéro API)

L'organisateur clique « Prévenir sur WhatsApp » : l'application ouvre WhatsApp avec le
message déjà écrit, il n'a plus qu'à envoyer depuis son propre compte.

```
https://wa.me/33612345678?text=<message encodé>
```

- Aucun compte Meta, aucune validation de modèle, aucun opt-in, **aucun coût**.
- Le message part du numéro de l'organisateur : le joueur peut répondre, et le club garde
  la relation humaine qui fait marcher ses tournois.
- Limites assumées : pas d'accusé de réception, le joueur doit avoir WhatsApp, l'envoi
  reste manuel (un clic par joueur, ou un message de groupe copié).

Le numéro est normalisé en E.164 sans `+` (format attendu par `wa.me`). Un numéro français
`06 12 34 56 78` devient `33612345678`.

### Option payante : WhatsApp Cloud API (officielle)

À activer seulement si le club veut des envois **automatiques** et un suivi de livraison.
Prérequis : compte Meta Business, un numéro dédié, un modèle (template) approuvé, et un
opt-in explicite de chaque joueur.

Tarifs Meta France (barème 2026) : **0,0300 $ par message utility**, service messages
**1 000 gratuits par mois** puis 0,0300 $. Concrètement : une convocation à 32 joueurs
coûte environ 1 $ ; un tournoi complet sur un week-end reste sous 2 $.

```http
POST https://graph.facebook.com/v23.0/<WHATSAPP_PHONE_ID>/messages
Authorization: Bearer <WHATSAPP_TOKEN>
content-type: application/json

{
  "messaging_product": "whatsapp",
  "to": "33612345678",
  "type": "template",
  "template": {
    "name": "convocation_tournoi",
    "language": { "code": "fr" },
    "components": [
      { "type": "body", "parameters": [
        { "type": "text", "text": "Prénom" },
        { "type": "text", "text": "Tournoi du 12 décembre" },
        { "type": "text", "text": "Gymnase des Lilas, 9 h" }
      ] }
    ]
  }
}
```

| Nom | Où | Contenu |
| --- | --- | --- |
| `WHATSAPP_TOKEN` | secret de site | jeton permanent du compte WhatsApp Business |
| `WHATSAPP_PHONE_ID` | variable de site | identifiant du numéro expéditeur |
| `WHATSAPP_TEMPLATE` | variable de site | nom du modèle approuvé (défaut `convocation_tournoi`) |

Hors de la fenêtre de 24 h ouverte par un message du joueur, **seuls des modèles
approuvés** peuvent partir. C'est pour cela que l'option reste derrière un drapeau
`WHATSAPP_API_ENABLED` : sans modèle validé, l'application utilise le lien direct.

### Ce qu'on n'utilise pas

Les passerelles non officielles (CallMeBot, green-api, WAHA, whatsapp-web.js) sont
écartées : elles violent les conditions de WhatsApp et exposent le numéro du club à une
suspension. Un tournoi annulé par un numéro banni coûte plus cher que 1 $ de messages.

## Schéma : ce qui existe déjà et ce qui viendra

- `notifications` : journal in-app, avec `push_status` pour le Web Push.
- `email_outbox` : file Brevo (statuts `pending`, `sent`, `failed`, `skipped`).
- `push_tokens` : jetons FCM des appareils Android (migration `0006_push.sql`), écrits par
  `src/app/api/push/route.ts` et lus par `src/lib/push.ts`.
- `push_devices` : réservé aux abonnements Web Push (PWA) ; inutilisé pour l'instant.

## Push natif Android (FCM)

L'application Android (coque Capacitor) ne peut pas utiliser le Web Push : Android WebView
ne l'implémente pas. Elle passe donc par Firebase Cloud Messaging.

- côté app : `src/components/push-native.tsx` demande l'autorisation, crée le canal
  `cbab_tournois`, enregistre le jeton auprès de `/api/push` ;
- côté serveur : `src/lib/push.ts` signe une assertion JWT avec le compte de service rangé
  dans le secret `FCM_SERVICE_ACCOUNT`, puis appelle l'API HTTP v1 ;
- chaque notification in-app déclenche aussi le push (inscription, décision, annonce,
  match de défi) ; un jeton refusé par FCM (`UNREGISTERED`) est supprimé ;
- sans compte Firebase, le statut est `skipped` et rien ne casse.

Étapes de mise en service : voir [`docs/ANDROID.md`](ANDROID.md#notifications-push-fcm).

La migration `0002` ajoutera, si l'option Cloud API est retenue :

```sql
ALTER TABLE notifications ADD COLUMN whatsapp_status TEXT NOT NULL DEFAULT 'skipped'
  CHECK (whatsapp_status IN ('pending', 'sent', 'failed', 'skipped'));

CREATE TABLE whatsapp_outbox (
  id           TEXT PRIMARY KEY,
  to_phone     TEXT NOT NULL,
  template     TEXT NOT NULL,
  variables    TEXT NOT NULL,  -- JSON
  status       TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  attempts     INTEGER NOT NULL DEFAULT 0,
  last_error   TEXT,
  created_at   INTEGER NOT NULL,
  sent_at      INTEGER
);
```

Aucune table n'est créée tant que l'option n'est pas activée : le schéma ne porte pas de
fonctionnalité fantôme.
