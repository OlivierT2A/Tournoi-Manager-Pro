import { Brand } from "@/components/brand";
import { Badge } from "@/components/ui/badge";
import { InstallAppButton } from "@/components/install-app";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useAuth } from "@/hooks/use-auth";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Building2,
  ClipboardList,
  GitBranch,
  LayoutDashboard,
  ListChecks,
  LogIn,
  Megaphone,
  Menu,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Swords,
  Timer,
  TrendingUp,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { useNavigate } from "react-router";

const NAV_LINKS = [
  { label: "Fonctionnalités", href: "#fonctionnalites" },
  { label: "Modalités", href: "#modalites" },
  { label: "Rôles", href: "#roles" },
  { label: "Comptes", href: "#comptes" },
];

const fadeUp = {
  initial: { opacity: 0, y: 18 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-80px" },
};

function SiteHeader() {
  const { isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="cursor-pointer"
          aria-label="CBAB Tournament Manager, accueil"
        >
          <Brand />
        </button>

        <nav className="hidden items-center gap-1 lg:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <InstallAppButton className="gap-2" />
          {isAuthenticated ? (
            <Button
              className="gap-2"
              onClick={() => navigate("/dashboard")}
              disabled={isLoading}
            >
              <LayoutDashboard className="size-4" />
              Tableau de bord
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                onClick={() => navigate("/auth")}
                disabled={isLoading}
              >
                Se connecter
              </Button>
              <Button
                className="gap-2"
                onClick={() => navigate("/auth?tab=signup")}
                disabled={isLoading}
              >
                Créer un compte
                <ArrowRight className="size-4" />
              </Button>
            </>
          )}
        </div>

        <Sheet>
          <SheetTrigger asChild className="lg:hidden">
            <Button variant="outline" size="icon" aria-label="Ouvrir le menu">
              <Menu className="size-4" />
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-72">
            <SheetHeader>
              <SheetTitle className="text-left">
                <Brand />
              </SheetTitle>
            </SheetHeader>
            <div className="flex flex-col gap-1 px-4">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="rounded-md px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  {link.label}
                </a>
              ))}
            </div>
            <div className="mt-4 flex flex-col gap-2 px-4">
              {isAuthenticated ? (
                <Button className="w-full" onClick={() => navigate("/dashboard")}>
                  Tableau de bord
                </Button>
              ) : (
                <>
                  <Button
                    className="w-full gap-2"
                    onClick={() => navigate("/auth?tab=signup")}
                  >
                    Créer un compte
                    <ArrowRight className="size-4" />
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => navigate("/auth")}
                  >
                    Se connecter
                  </Button>
                </>
              )}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}

function BracketMock() {
  const firstRound = [
    { a: "Awa K.", b: "Thomas B.", sa: 2, sb: 1 },
    { a: "Léa M.", b: "Karim D.", sa: 0, sb: 2 },
  ];

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <GitBranch className="size-4 text-primary" />
          Arbre des matchs
        </p>
        <Badge className="bg-highlight text-highlight-foreground">Finale</Badge>
      </div>

      <div className="mt-4 flex items-center gap-6">
        <div className="flex flex-1 flex-col justify-around gap-3">
          {firstRound.map((match, index) => (
            <motion.div
              key={match.a}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.35 + index * 0.1, duration: 0.35 }}
              className="rounded-lg border border-border bg-background p-2"
            >
              <p className="flex items-center justify-between text-xs">
                <span className="font-medium">{match.a}</span>
                <span className="font-bold">{match.sa}</span>
              </p>
              <p className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>{match.b}</span>
                <span>{match.sb}</span>
              </p>
            </motion.div>
          ))}
        </div>
        <span className="h-px w-6 bg-border" />
        <div className="w-36">
          <div className="rounded-lg border border-highlight/80 bg-highlight/12 p-2">
            <p className="flex items-center justify-between text-xs">
              <span className="font-semibold">Awa K.</span>
              <span className="font-bold">2</span>
            </p>
            <p className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>Karim D.</span>
              <span>1</span>
            </p>
          </div>
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        Des poules à la finale, match après match.
      </p>
    </div>
  );
}

function PodiumMock() {
  const steps = [
    { place: "2", initials: "TB", height: "h-16", className: "bg-brand-soft" },
    { place: "1", initials: "AK", height: "h-24", className: "bg-highlight" },
    { place: "3", initials: "LM", height: "h-12", className: "bg-brand-tint" },
  ];

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Trophy className="size-4 text-primary" />
          Classement
        </p>
        <span className="text-xs text-muted-foreground">Barème du club</span>
      </div>
      <div className="mt-5 grid grid-cols-3 items-end gap-3">
        {steps.map((step, index) => (
          <motion.div
            key={step.place}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            transition={{ delay: 0.5 + index * 0.12, duration: 0.45 }}
            className="flex flex-col items-center gap-2"
          >
            <span className="flex size-8 items-center justify-center rounded-full border border-border bg-background text-[11px] font-semibold">
              {step.initials}
            </span>
            <div
              className={`flex w-full items-start justify-center rounded-t-lg pt-2 ${step.height} ${step.className}`}
            >
              <span className="font-display text-lg font-bold">
                {step.place}
              </span>
            </div>
          </motion.div>
        ))}
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        Points ou classement fédéral converti par la grille du tournoi.
      </p>
    </div>
  );
}

function Hero() {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  return (
    <section className="relative overflow-hidden border-b border-border/70">
      <div className="bg-halo-blue pointer-events-none absolute inset-0" />
      <div className="bg-grid-blue pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" />

      <div className="relative mx-auto grid w-full max-w-6xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:py-24">
        <div>
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground"
          >
            <span className="size-2 rounded-full bg-highlight" />
            Gestion des tournois internes du club
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.05 }}
            className="mt-5 text-4xl leading-[1.05] font-bold tracking-tight text-balance sm:text-5xl lg:text-6xl"
          >
            Les tournois du club,
            <br />
            <span className="relative inline-block">
              <span className="relative z-10">
                du premier match à la finale.
              </span>
              <span className="absolute inset-x-0 bottom-1 z-0 h-3 bg-highlight/70" />
            </span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.12 }}
            className="mt-6 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg"
          >
            CBAB Tournament Manager prend en charge les inscriptions, les poules,
            les tableaux, les scores et le classement. Tournoi classique ou au
            temps, simple, double ou par équipes : chaque modalité a son
            paramétrage, fixé par les administrateurs.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.18 }}
            className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap"
          >
            <Button
              size="lg"
              className="gap-2"
              onClick={() =>
                navigate(isAuthenticated ? "/dashboard" : "/auth?tab=signup")
              }
            >
              {isAuthenticated ? "Ouvrir mon espace" : "Créer mon compte"}
              <ArrowRight className="size-4" />
            </Button>
            {!isAuthenticated && (
              <Button
                size="lg"
                variant="outline"
                className="gap-2"
                onClick={() => navigate("/auth")}
              >
                <LogIn className="size-4" />
                Se connecter
              </Button>
            )}
            <Button size="lg" variant="outline" className="gap-2" asChild>
              <a href="#modalites">
                <ListChecks className="size-4" />
                Voir les modalités
              </a>
            </Button>
          </motion.div>

          <motion.dl
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="mt-10 grid max-w-lg grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3"
          >
            {[
              { value: "4", label: "modalités de tournoi" },
              {
              value: "4",
              label: "rôles : admin, organisateur, arbitre, joueur",
            },
              { value: "∞", label: "tournois et gymnases" },
            ].map((item) => (
              <div key={item.label} className="border-l-2 border-highlight pl-3">
                <dt className="font-display text-2xl font-bold">{item.value}</dt>
                <dd className="text-xs leading-5 text-muted-foreground">
                  {item.label}
                </dd>
              </div>
            ))}
          </motion.dl>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.15 }}
          className="flex flex-col gap-4"
        >
          <BracketMock />
          <PodiumMock />
        </motion.div>
      </div>
    </section>
  );
}

function Features() {
  const features = [
    {
      icon: SlidersHorizontal,
      title: "Trois façons de jouer",
      description:
        "Tournoi classique avec poules, ronde continue sur un créneau, ou rencontre interéquipes : le paramétrage décide de tout.",
    },
    {
      icon: GitBranch,
      title: "Poules et tableau final",
      description:
        "Répartition automatique des têtes de série dans les poules, puis arbre des matchs jusqu'à la finale.",
      highlight: true,
    },
    {
      icon: Timer,
      title: "Ronde continue, terrains priorisés",
      description:
        "Une ronde à la fois, un match par terrain : les matchs en retard passent toujours avant la ronde suivante.",
    },
    {
      icon: Users,
      title: "Paires équilibrées et jokers",
      description:
        "Le plus fort associé au plus faible, ou les niveaux proches ; le joueur en trop complète une paire en joker, sans marquer de points.",
    },
    {
      icon: ClipboardList,
      title: "Arbitres et scores",
      description:
        "Confiez un match à un arbitre : il saisit le score, le tableau et le classement se mettent à jour.",
    },
    {
      icon: Building2,
      title: "Gymnases et coordonnées",
      description:
        "Créez vos lieux de tournoi, leurs adresses et contacts, et rattachez-les à chaque compétition.",
    },
    {
      icon: TrendingUp,
      title: "Une seule grille de classements",
      description:
        "Chaque classement devient un poids de jeu : équilibrage des paires, classements et barème fédéral, sans coefficient caché.",
    },
    {
      icon: Swords,
      title: "Rencontres interéquipes",
      description:
        "SH, SD, DH, DD et MX entre deux équipes, un point par match gagné et des points de rencontre au classement.",
    },
    {
      icon: ShieldCheck,
      title: "Organisateurs par club",
      description:
        "Un organisateur pilote les tournois de son club, un administrateur tous les clubs : chacun gère ses compétitions sans marcher sur celles des autres.",
    },
    {
      icon: ListChecks,
      title: "Inscriptions sur validation",
      description:
        "Inscription immédiate, ou demandes retenues en attente que l'organisation du club les confirme ou les refuse d'un clic.",
    },
    {
      icon: Megaphone,
      title: "Annonces aux joueurs",
      description:
        "Prévenez tous les joueurs engagés d'un tournoi : notification dans l'application et e-mail, sans jamais dévoiler leurs adresses.",
    },
    {
      icon: Smartphone,
      title: "Installable sur mobile",
      description:
        "Ajoutez l'application à l'écran d'accueil : elle s'ouvre comme une application, même avec un réseau capricieux au gymnase.",
    },
  ];

  return (
    <section
      id="fonctionnalites"
      className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:py-24"
    >
      <motion.div {...fadeUp} transition={{ duration: 0.45 }}>
        <span className="text-xs font-semibold tracking-widest text-primary uppercase">
          Fonctionnalités
        </span>
        <h2 className="mt-3 max-w-2xl text-3xl font-bold tracking-tight text-balance sm:text-4xl">
          Tout ce qu'il faut pour organiser un tournoi de club.
        </h2>
        <p className="mt-4 max-w-2xl text-muted-foreground">
          Du registre des joueurs au classement final : inscriptions, paires
          équilibrées, rondes, tableaux, arbitres et gymnases, au même endroit.
        </p>
      </motion.div>

      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((feature, index) => (
          <motion.article
            key={feature.title}
            {...fadeUp}
            transition={{ duration: 0.45, delay: index * 0.05 }}
            className={`rounded-2xl border p-5 ${
              feature.highlight
                ? "border-highlight/70 bg-highlight/12"
                : "border-border bg-card"
            }`}
          >
            <span
              className={`flex size-10 items-center justify-center rounded-xl ${
                feature.highlight
                  ? "bg-highlight text-highlight-foreground"
                  : "bg-brand-soft text-primary"
              }`}
            >
              <feature.icon className="size-5" />
            </span>
            <h3 className="mt-4 text-base font-bold tracking-tight">
              {feature.title}
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {feature.description}
            </p>
          </motion.article>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    {
      icon: SlidersHorizontal,
      title: "Paramétrez le tournoi",
      description:
        "Modalité, discipline, poules, têtes de série, barème et gymnase : tout est fixé à la création.",
    },
    {
      icon: UserPlus,
      title: "Ouvrez les inscriptions",
      description:
        "Les joueurs s'inscrivent depuis leur espace en quelques secondes, avec un profil repris automatiquement à chaque tournoi.",
    },
    {
      icon: ClipboardList,
      title: "Lancez les matchs",
      description:
        "Les arbitres saisissent les scores, les tableaux avancent et le classement se met à jour.",
    },
  ];

  return (
    <section className="border-y border-border/70 bg-brand-soft/40">
      <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <motion.h2
          {...fadeUp}
          transition={{ duration: 0.45 }}
          className="text-3xl font-bold tracking-tight sm:text-4xl"
        >
          Trois étapes, un tournoi complet.
        </motion.h2>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {steps.map((step, index) => (
            <motion.div
              key={step.title}
              {...fadeUp}
              transition={{ duration: 0.45, delay: index * 0.08 }}
            >
              <span className="font-display text-5xl font-bold text-primary/15">
                0{index + 1}
              </span>
              <div className="-mt-4 flex items-center gap-2">
                <step.icon className="size-5 text-primary" />
                <h3 className="text-base font-bold tracking-tight">
                  {step.title}
                </h3>
              </div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {step.description}
              </p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Modalities() {
  const cards = [
    {
      title: "Tournoi classique avec poules",
      icon: ListChecks,
      points: [
        "Répartition des têtes de série dans les poules",
        "Matchs aller simple et tableau des poules en direct",
        "Qualification automatique vers l'arbre des matchs",
      ],
    },
    {
      title: "Élimination directe",
      icon: GitBranch,
      points: [
        "Tableau complet généré dès l'ouverture",
        "Placement des têtes de série selon le tirage standard",
        "Enchaînement des tours jusqu'à la finale",
      ],
    },
    {
      title: "Ronde continue",
      icon: Timer,
      points: [
        "Paires brassées à chaque ronde, équilibrées par la grille",
        "Arrivées intégrées entre deux rondes, joker sans points",
        "Terrains attribués automatiquement, retards prioritaires",
      ],
    },
    {
      title: "Rencontre interéquipes",
      icon: Swords,
      points: [
        "SH, SD, DH, DD et MX dans une même rencontre",
        "Un point par match gagné, des points de rencontre au classement",
        "Classement par équipes mis à jour à chaque rencontre",
      ],
    },
  ];

  return (
    <section
      id="modalites"
      className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:py-24"
    >
      <motion.div {...fadeUp} transition={{ duration: 0.45 }}>
        <span className="text-xs font-semibold tracking-widest text-primary uppercase">
          Modalités
        </span>
        <h2 className="mt-3 max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
          Plusieurs façons de jouer, un seul outil.
        </h2>
      </motion.div>

      <div className="mt-10 grid gap-4 lg:grid-cols-3">
        {cards.map((card, index) => (
          <motion.article
            key={card.title}
            {...fadeUp}
            transition={{ duration: 0.45, delay: index * 0.07 }}
            className="rounded-2xl border border-border bg-card p-5"
          >
            <span className="flex size-10 items-center justify-center rounded-xl bg-brand-soft text-primary">
              <card.icon className="size-5" />
            </span>
            <h3 className="mt-4 text-base font-bold tracking-tight">
              {card.title}
            </h3>
            <ul className="mt-3 space-y-2.5">
              {card.points.map((point) => (
                <li key={point} className="flex items-start gap-2.5 text-sm">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-highlight" />
                  <span className="text-muted-foreground">{point}</span>
                </li>
              ))}
            </ul>
          </motion.article>
        ))}
      </div>
    </section>
  );
}

function Roles() {
  const cards = [
    {
      role: "Administrateur",
      icon: ShieldCheck,
      badge: "Tous droits",
      highlight: true,
      perks: [
        "Créer les tournois et fixer leurs modalités",
        "Gérer les gymnases, les équipes et les tableaux",
        "Lancer les rondes et régler la grille des classements",
        "Attribuer les rôles et corriger les scores",
      ],
    },
    {
      role: "Organisateur de tournois",
      icon: Megaphone,
      badge: "Les tournois de son club",
      highlight: false,
      perks: [
        "Créer et piloter les tournois de son club",
        "Valider les inscriptions et générer les tableaux",
        "Créer des profils joueurs, club ou hors club",
        "Publier les annonces et gérer les gymnases",
      ],
    },
    {
      role: "Arbitre",
      icon: ClipboardList,
      badge: "Saisie des scores",
      highlight: false,
      perks: [
        "Saisir les scores des matchs assignés",
        "Lancer les matchs sur les terrains libres",
        "Accueillir les joueurs au gymnase",
        "Consulter les tableaux et le classement",
      ],
    },
    {
      role: "Joueur",
      icon: Trophy,
      badge: "Accès standard",
      highlight: false,
      perks: [
        "S'inscrire aux tournois ouverts",
        "Choisir son partenaire en double",
        "Suivre ses rondes, ses matchs et ses terrains",
        "Tenir à jour son classement et son niveau estimé",
      ],
    },
  ];

  return (
    <section
      id="roles"
      className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:py-24"
    >
      <motion.div {...fadeUp} transition={{ duration: 0.45 }}>
        <span className="text-xs font-semibold tracking-widest text-primary uppercase">
          Rôles
        </span>
        <h2 className="mt-3 max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
          Plus ou moins de privilèges, selon votre rôle.
        </h2>
      </motion.div>

      <div className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card, index) => (
          <motion.article
            key={card.role}
            {...fadeUp}
            transition={{ duration: 0.45, delay: index * 0.07 }}
            className="flex flex-col rounded-2xl border border-border bg-card p-6"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl bg-brand-soft text-primary">
                <card.icon className="size-5" />
              </span>
              <h3 className="text-lg font-bold tracking-tight">{card.role}</h3>
            </div>
            <Badge
              className={`mt-4 w-fit ${
                card.highlight
                  ? "bg-highlight text-highlight-foreground"
                  : "bg-brand-soft text-primary"
              }`}
            >
              {card.badge}
            </Badge>
            <ul className="mt-5 space-y-3">
              {card.perks.map((perk) => (
                <li key={perk} className="flex items-start gap-2.5 text-sm">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                  <span className="text-muted-foreground">{perk}</span>
                </li>
              ))}
            </ul>
          </motion.article>
        ))}
      </div>
    </section>
  );
}

function AccountsSection() {
  const navigate = useNavigate();

  return (
    <section
      id="comptes"
      className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6 lg:pb-24"
    >
      <motion.div
        {...fadeUp}
        transition={{ duration: 0.5 }}
        className="overflow-hidden rounded-3xl bg-primary text-primary-foreground"
      >
        <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1.5 text-xs font-medium">
              <span className="size-2 rounded-full bg-highlight" />
              Comptes et accès
            </span>
            <h2 className="mt-5 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              Un compte par membre, géré par le club.
            </h2>
            <p className="mt-4 max-w-xl text-sm leading-6 text-primary-foreground/80 sm:text-base">
              Chaque membre crée son compte avec son e-mail et son mot de passe,
              puis s'inscrit aux tournois depuis son espace. Un joueur sans
              téléphone peut aussi être enregistré par l'organisation, mot de
              passe compris. Les mots de passe sont hachés côté serveur et ne
              sont jamais stockés en clair.
            </p>
            <Button
              size="lg"
              className="mt-7 gap-2 bg-highlight text-highlight-foreground hover:bg-highlight/90"
              onClick={() => navigate("/auth?tab=signup")}
            >
              <UserPlus className="size-4" />
              Créer mon compte
            </Button>
          </div>

          <ol className="space-y-3">
            {
              [
                "Inscription avec e-mail, téléphone et mot de passe",
                "Compte créé par l'organisation pour un joueur sans téléphone",
                "Rôle attribué par le club : joueur, arbitre ou organisateur",
                "Un espace personnel : inscriptions, matchs et classement",
              ].map((item, index) => (
                <li
                  key={item}
                  className="flex items-center gap-3 rounded-xl bg-white/10 px-4 py-3"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-highlight font-display text-xs font-bold text-highlight-foreground">
                    {index + 1}
                  </span>
                  <span className="text-sm">{item}</span>
                </li>
              ))
            }
          </ol>
        </div>
      </motion.div>
    </section>
  );
}

function FinalCta() {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  return (
    <section className="border-t border-border/70">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:py-20">
        <div>
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Prêt à lancer le prochain tournoi ?
          </h2>
          <p className="mt-3 max-w-xl text-muted-foreground">
            Créez votre espace, composez les équipes et laissez le tableau
            avancer jusqu'à la finale.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            size="lg"
            className="gap-2"
            onClick={() =>
              navigate(isAuthenticated ? "/dashboard" : "/auth?tab=signup")
            }
          >
            {isAuthenticated ? "Ouvrir mon espace" : "Créer mon compte"}
            <ArrowRight className="size-4" />
          </Button>
          <Button size="lg" variant="outline" onClick={() => navigate("/auth")}>
            Se connecter
          </Button>
        </div>
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="border-t border-border/70 bg-card">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div>
          <Brand />
          <p className="mt-3 max-w-md text-xs leading-5 text-muted-foreground">
            Gestion des tournois internes du club : inscriptions, poules,
            tableaux, arbitrage, gymnases et classement.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="transition-colors hover:text-foreground"
            >
              {link.label}
            </a>
          ))}
          <a href="/auth" className="transition-colors hover:text-foreground">
            Connexion
          </a>
        </div>
      </div>
    </footer>
  );
}

export default function Landing() {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35 }}
      className="min-h-screen bg-background"
    >
      <SiteHeader />
      <main>
        <Hero />
        <Features />
        <HowItWorks />
        <Modalities />
        <Roles />
        <AccountsSection />
        <FinalCta />
      </main>
      <SiteFooter />
    </motion.div>
  );
}
