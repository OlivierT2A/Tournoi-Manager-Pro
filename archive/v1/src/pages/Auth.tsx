import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { PasswordField, PasswordInput, checkPasswordPair } from "@/components/password-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/use-auth";
import { authErrorMessage } from "@/lib/account";
import { LICENCE_LABELS, MAX_ESTIMATE, MIN_ESTIMATE } from "@/lib/badminton";
import {
  clearPendingProfile,
  savePendingProfile,
} from "@/lib/pending-profile";
import { FALLBACK_LEVEL_GRID } from "@/lib/tournament";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

interface AuthProps {
  redirectAfterAuth?: string;
}

type Mode = "signin" | "signup" | "otp";

function resolveRedirectAfterAuth(
  returnTo: string | null,
  fallback = "/dashboard",
) {
  if (returnTo?.startsWith("/") && !returnTo.startsWith("//")) {
    return returnTo;
  }
  return fallback;
}

function FieldError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
    >
      {message}
    </div>
  );
}

const PANEL_POINTS = [
  "Inscription et connexion par e-mail et mot de passe",
  "Un compte pour s'inscrire aux tournois du club",
  "Rôle attribué automatiquement : joueur, arbitre ou administrateur",
];

function Auth({ redirectAfterAuth }: AuthProps = {}) {
  const { isLoading: authLoading, isAuthenticated, signIn } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const mode: Mode =
    tabParam === "signup" ? "signup" : tabParam === "otp" ? "otp" : "signin";

  const redirect = resolveRedirectAfterAuth(
    searchParams.get("returnTo"),
    redirectAfterAuth,
  );

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [otpEmail, setOtpEmail] = useState<string | null>(null);
  const [otp, setOtp] = useState("");
  const [showExtras, setShowExtras] = useState(false);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      navigate(redirect, { replace: true });
    }
  }, [authLoading, isAuthenticated, navigate, redirect]);

  function selectMode(next: Mode) {
    setError(null);
    setOtp("");
    setOtpEmail(null);
    if (next === "signin") {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab: next }, { replace: true });
    }
  }

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setPending(true);
    try {
      await signIn("password", {
        email: String(form.get("email") ?? "").trim(),
        password: String(form.get("password") ?? ""),
        flow: "signIn",
      });
    } catch (err) {
      setError(authErrorMessage(err));
      setPending(false);
    }
  }

  async function handleSignUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const phone = String(form.get("phone") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const confirmation = String(form.get("passwordConfirm") ?? "");
    const licence = String(form.get("licence") ?? "");
    const level = String(form.get("level") ?? "");
    const estimate = String(form.get("estimate") ?? "");

    setError(null);
    if (name.length < 2) {
      setError("Indiquez votre nom complet.");
      return;
    }
    // Le mot de passe n'est pris en compte qu'après une double saisie
    // identique : une faute de frappe créerait un compte inutilisable.
    const mismatch = checkPasswordPair(password, confirmation);
    if (mismatch) {
      setError(mismatch);
      return;
    }

    setPending(true);
    savePendingProfile({
      name,
      phone,
      licence:
        licence === "licensed" || licence === "non_licensed" || licence === "leisure"
          ? licence
          : undefined,
      level: level && level !== "none" ? level : undefined,
      weightEstimate: estimate ? Number(estimate) : undefined,
    });
    try {
      await signIn("password", { email, password, flow: "signUp" });
      toast.success("Compte créé", {
        description:
          "Bienvenue sur CBAB Tournament Manager, votre profil est prêt.",
      });
    } catch (err) {
      clearPendingProfile();
      setError(authErrorMessage(err));
      setPending(false);
    }
  }

  async function handleOtpRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    setError(null);
    setPending(true);
    try {
      await signIn("email-otp", { email });
      setOtpEmail(email);
      setOtp("");
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setPending(false);
    }
  }

  async function handleOtpVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      await signIn("email-otp", { email: otpEmail ?? "", code: otp });
    } catch {
      setError("Le code saisi est incorrect ou a expiré.");
      setOtp("");
      setPending(false);
    }
  }

  async function handleGuestLogin() {
    setError(null);
    setPending(true);
    try {
      await signIn("anonymous");
    } catch (err) {
      setError(authErrorMessage(err));
      setPending(false);
    }
  }

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[0.95fr_1.05fr]">
      <aside className="relative hidden overflow-hidden bg-primary p-10 text-primary-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="bg-grid-blue pointer-events-none absolute inset-0 opacity-20" />
        <button
          type="button"
          onClick={() => navigate("/")}
          className="relative z-10 flex cursor-pointer items-center gap-3 text-left"
        >
          <BrandMark className="size-10" />
          <span className="flex flex-col leading-none">
            <span className="font-display text-lg font-bold tracking-tight text-primary-foreground">
              CBAB
            </span>
            <span className="mt-0.5 text-[11px] font-medium tracking-wide text-primary-foreground/70 uppercase">
              Tournament Manager
            </span>
          </span>
        </button>

        <div className="relative z-10 max-w-md">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1.5 text-xs font-medium">
            <span className="size-2 rounded-full bg-highlight" />
            Espace membre
          </span>
          <h1 className="mt-6 text-3xl font-bold tracking-tight text-balance">
            Un compte, tous les tournois du club.
          </h1>
          <ul className="mt-6 space-y-3">
            {PANEL_POINTS.map((point) => (
              <li key={point} className="flex items-start gap-2.5 text-sm">
                <Check className="mt-0.5 size-4 shrink-0 text-highlight" />
                <span className="text-primary-foreground/85">{point}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-xs text-primary-foreground/60">
          Comptes, tournois, tableaux et classements du club
        </p>
      </aside>

      <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-md">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="mb-6 flex cursor-pointer items-center gap-2 lg:hidden"
          >
            <BrandMark />
            <span className="flex flex-col leading-none">
              <span className="font-display text-lg font-bold tracking-tight">
                CBAB
              </span>
              <span className="mt-0.5 text-[9px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                Tournament Manager
              </span>
            </span>
          </button>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
          >
            <Card className="border-border">
              <CardHeader>
                <CardTitle className="text-xl">Votre compte du club</CardTitle>
                <CardDescription>
                  Connectez-vous ou créez votre compte pour vous inscrire aux
                  tournois et suivre vos matchs.
                </CardDescription>
              </CardHeader>

              <CardContent>
                <Tabs
                  value={mode}
                  onValueChange={(value) => selectMode(value as Mode)}
                >
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="signin" className="gap-1.5">
                      <KeyRound className="size-3.5" />
                      Connexion
                    </TabsTrigger>
                    <TabsTrigger value="signup" className="gap-1.5">
                      <UserPlus className="size-3.5" />
                      Inscription
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="signin" className="mt-5">
                    <form onSubmit={handleSignIn} className="flex flex-col gap-4">
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="signin-email">E-mail</Label>
                        <Input
                          id="signin-email"
                          name="email"
                          type="email"
                          autoComplete="email"
                          placeholder="vous@exemple.com"
                          disabled={pending}
                          required
                        />
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="signin-password">Mot de passe</Label>
                        <PasswordInput
                          id="signin-password"
                          name="password"
                          autoComplete="current-password"
                          disabled={pending}
                        />
                      </div>
                      <FieldError message={error} />
                      <Button
                        type="submit"
                        className="w-full gap-2"
                        disabled={pending}
                      >
                        {pending ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <ArrowRight className="size-4" />
                        )}
                        Se connecter
                      </Button>
                      <p className="text-xs text-muted-foreground">
                        Pas encore de compte ?{" "}
                        <button
                          type="button"
                          className="cursor-pointer font-medium text-primary underline-offset-4 hover:underline"
                          onClick={() => selectMode("signup")}
                        >
                          Créez-en un en 30 secondes
                        </button>
                        .
                      </p>
                    </form>
                  </TabsContent>

                  <TabsContent value="signup" className="mt-5">
                    <form onSubmit={handleSignUp} className="flex flex-col gap-4">
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="signup-name">Nom complet</Label>
                        <Input
                          id="signup-name"
                          name="name"
                          autoComplete="name"
                          placeholder="Awa Koffi"
                          disabled={pending}
                          required
                        />
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="signup-email">E-mail</Label>
                        <Input
                          id="signup-email"
                          name="email"
                          type="email"
                          autoComplete="email"
                          placeholder="vous@exemple.com"
                          disabled={pending}
                          required
                        />
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="signup-phone">Téléphone</Label>
                        <Input
                          id="signup-phone"
                          name="phone"
                          type="tel"
                          autoComplete="tel"
                          placeholder="+225 07 00 00 00 00"
                          disabled={pending}
                        />
                      </div>
                      <div className="mt-2 border-t border-border pt-4">
                        <p className="text-sm font-semibold">Profil sportif</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Il sert à équilibrer les paires et à composer les rondes
                          des tournois du club.
                        </p>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex flex-col gap-2">
                          <Label htmlFor="signup-licence">Statut fédéral</Label>
                          <Select name="licence" defaultValue="licensed">
                            <SelectTrigger id="signup-licence">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="licensed">
                                {LICENCE_LABELS.licensed}
                              </SelectItem>
                              <SelectItem value="non_licensed">
                                {LICENCE_LABELS.non_licensed}
                              </SelectItem>
                              <SelectItem value="leisure">
                                {LICENCE_LABELS.leisure}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex flex-col gap-2">
                          <Label htmlFor="signup-level">Classement</Label>
                          <Select name="level" defaultValue="none">
                            <SelectTrigger id="signup-level">
                              <SelectValue placeholder="Non classé" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Non classé</SelectItem>
                              {FALLBACK_LEVEL_GRID.map((row) => (
                                <SelectItem key={row.label} value={row.label}>
                                  {row.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex flex-col gap-2 sm:col-span-2">
                          <Label htmlFor="signup-estimate">
                            Niveau estimé (sans classement)
                          </Label>
                          <Input
                            id="signup-estimate"
                            name="estimate"
                            type="number"
                            min={MIN_ESTIMATE}
                            max={MAX_ESTIMATE}
                            step={0.5}
                            placeholder={`De ${MIN_ESTIMATE} à ${MAX_ESTIMATE}`}
                            disabled={pending}
                          />
                        </div>
                      </div>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="signup-password">Mot de passe</Label>
                        <PasswordInput
                          id="signup-password"
                          name="password"
                          autoComplete="new-password"
                          placeholder="8 caractères minimum"
                          disabled={pending}
                          minLength={8}
                        />
                      </div>
                      <PasswordField
                        id="signup-confirm"
                        name="passwordConfirm"
                        label="Confirmez le mot de passe"
                        autoComplete="new-password"
                        disabled={pending}
                        placeholder="Ressaisissez le même mot de passe"
                        hint="La double saisie garantit que le mot de passe enregistré est bien celui que vous voulez."
                      />
                      <FieldError message={error} />
                      <Button
                        type="submit"
                        className="w-full gap-2"
                        disabled={pending}
                      >
                        {pending ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <UserPlus className="size-4" />
                        )}
                        Créer mon compte
                      </Button>
                      <p className="text-xs leading-5 text-muted-foreground">
                        Vous serez inscrit comme <strong>joueur</strong> ; un
                        administrateur pourra ensuite vous confier le rôle
                        d'arbitre, ou celui d'organisateur de tournois de votre
                        club. Le premier compte créé administre la plateforme.
                      </p>
                    </form>
                  </TabsContent>
                </Tabs>

                <div className="mt-6 border-t border-border pt-4">
                  {mode === "otp" && !otpEmail ? (
                    <form
                      onSubmit={handleOtpRequest}
                      className="flex flex-col gap-3"
                    >
                      <p className="text-sm font-medium">
                        Connexion par code e-mail
                      </p>
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="otp-email">E-mail</Label>
                        <Input
                          id="otp-email"
                          name="email"
                          type="email"
                          placeholder="vous@exemple.com"
                          disabled={pending}
                          required
                        />
                      </div>
                      <FieldError message={error} />
                      <div className="flex gap-2">
                        <Button
                          type="submit"
                          variant="outline"
                          className="flex-1 gap-2"
                          disabled={pending}
                        >
                          {pending ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Mail className="size-4" />
                          )}
                          Envoyer le code
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => selectMode("signin")}
                        >
                          Retour
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  {mode === "otp" && otpEmail ? (
                    <form
                      onSubmit={handleOtpVerify}
                      className="flex flex-col gap-3"
                    >
                      <p className="text-sm font-medium">
                        Code envoyé à {otpEmail}
                      </p>
                      <div className="flex justify-center">
                        <InputOTP
                          value={otp}
                          onChange={setOtp}
                          maxLength={6}
                          disabled={pending}
                        >
                          <InputOTPGroup>
                            {Array.from({ length: 6 }).map((_, index) => (
                              <InputOTPSlot key={index} index={index} />
                            ))}
                          </InputOTPGroup>
                        </InputOTP>
                      </div>
                      <FieldError message={error} />
                      <div className="flex gap-2">
                        <Button
                          type="submit"
                          className="flex-1"
                          disabled={pending || otp.length !== 6}
                        >
                          {pending ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : null}
                          Vérifier le code
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            setOtpEmail(null);
                            setOtp("");
                            setError(null);
                          }}
                        >
                          Changer
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  {mode !== "otp" ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        Autres options de connexion
                      </p>
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto p-0 text-xs"
                        onClick={() => setShowExtras((value) => !value)}
                      >
                        {showExtras ? "Masquer" : "Afficher"}
                      </Button>
                    </div>
                  ) : null}

                  {showExtras && mode !== "otp" ? (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      transition={{ duration: 0.25 }}
                      className="mt-3 flex flex-col gap-2 overflow-hidden"
                    >
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full justify-start gap-2"
                        onClick={() => selectMode("otp")}
                        disabled={pending}
                      >
                        <Mail className="size-4" />
                        Recevoir un code de connexion par e-mail
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="w-full justify-start gap-2 text-muted-foreground"
                        onClick={handleGuestLogin}
                        disabled={pending}
                      >
                        <UserX className="size-4" />
                        Continuer en invité
                      </Button>
                    </motion.div>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          </motion.div>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5" />
            Mots de passe hachés (scrypt) · compte propre à cette application
          </p>
        </div>
      </main>
    </div>
  );
}

export default function AuthPage(props: AuthProps) {
  return (
    <Suspense>
      <Auth {...props} />
    </Suspense>
  );
}
