import { Toaster } from "@/components/ui/sonner";
import { RequireAuth } from "@/components/RequireAuth";
import { VlyToolbar } from "../vly-toolbar-readonly.tsx";
import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import React, { StrictMode, useEffect, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes, useLocation } from "react-router";
import { registerServiceWorker } from "./lib/pwa";
import "./index.css";

// Application installable : le service worker prend le relais en production.
registerServiceWorker();

// Lazy load route components for better code splitting
const Landing = lazy(() => import("./pages/Landing.tsx"));
const AuthPage = lazy(() => import("./pages/Auth.tsx"));
const Dashboard = lazy(() => import("./pages/Dashboard.tsx"));
const Profile = lazy(() => import("./pages/Profile.tsx"));
const Users = lazy(() => import("./pages/Users.tsx"));
const Tournaments = lazy(() => import("./pages/Tournaments.tsx"));
const TournamentDetail = lazy(() => import("./pages/TournamentDetail.tsx"));
const MyMatches = lazy(() => import("./pages/MyMatches.tsx"));
const Venues = lazy(() => import("./pages/Venues.tsx"));
const Settings = lazy(() => import("./pages/Settings.tsx"));
const Audit = lazy(() => import("./pages/Audit.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));

// Simple loading fallback for route transitions
function RouteLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-pulse text-muted-foreground">Loading...</div>
    </div>
  );
}

/** Silent error boundary — if VlyToolbar crashes it renders nothing instead of
 *  crashing the whole app (e.g. hook errors in WebContainer environment). */
class ToolbarErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err: Error) {
    console.warn("[VlyToolbar] Caught error, toolbar disabled:", err.message);
  }
  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

/** Hard guard so runtime errors never leave the preview as a blank page. */
class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string; stack: string }
> {
  state = { hasError: false, message: "", stack: "" };
  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error.message || "Unknown runtime error",
      stack: error.stack || "",
    };
  }
  componentDidCatch(err: Error) {
    console.error("[WebContainer preview] Root crash:", err);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
          <div className="max-w-lg text-center">
            <p className="text-sm font-semibold">Preview runtime error</p>
            <p className="mt-2 text-xs text-muted-foreground break-words">
              {this.state.message}
            </p>
            {this.state.stack && (
              <pre className="mt-3 text-left text-[10px] leading-4 text-muted-foreground/80 max-h-40 overflow-auto rounded border border-border/60 p-2">
                {this.state.stack}
              </pre>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL as string);



function RouteSyncer() {
  const location = useLocation();
  useEffect(() => {
    window.parent.postMessage(
      { type: "iframe-route-change", path: location.pathname },
      "*",
    );
  }, [location.pathname]);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (event.data?.type === "navigate") {
        if (event.data.direction === "back") window.history.back();
        if (event.data.direction === "forward") window.history.forward();
      }
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  return null;
}


createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RootErrorBoundary>
      <ToolbarErrorBoundary>
        <VlyToolbar />
      </ToolbarErrorBoundary>
      <ConvexAuthProvider client={convex}>
        <BrowserRouter>
          <RouteSyncer />
          <Suspense fallback={<RouteLoading />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route
                path="/auth"
                element={<AuthPage redirectAfterAuth="/dashboard" />}
              />
              <Route
                path="/dashboard"
                element={
                  <RequireAuth
                    title="Connectez-vous pour accéder à votre espace"
                    description="Votre compte, votre rôle et vos privilèges Podium."
                  >
                    <Dashboard />
                  </RequireAuth>
                }
              />
              <Route
                path="/dashboard/profil"
                element={
                  <RequireAuth
                    title="Connectez-vous pour voir votre profil"
                    description="Vos informations de compte et les données importées."
                  >
                    <Profile />
                  </RequireAuth>
                }
              />
              <Route
                path="/dashboard/journal"
                element={
                  <RequireAuth
                    title="Connectez-vous pour consulter le journal"
                    description="Trace des actions d'administration du club."
                  >
                    <Audit />
                  </RequireAuth>
                }
              />
              <Route
                path="/dashboard/tournois"
                element={
                  <RequireAuth
                    title="Connectez-vous pour voir les tournois"
                    description="Inscriptions, tableaux, scores et classements du club."
                  >
                    <Tournaments />
                  </RequireAuth>
                }
              />
              <Route
                path="/dashboard/tournois/:tournamentId"
                element={
                  <RequireAuth
                    title="Connectez-vous pour ouvrir ce tournoi"
                    description="Modalités, inscriptions, équipes, matchs et classement."
                  >
                    <TournamentDetail />
                  </RequireAuth>
                }
              />
              <Route
                path="/dashboard/matchs"
                element={
                  <RequireAuth
                    title="Connectez-vous pour voir vos matchs"
                    description="Vos matchs, vos scores et les validations en attente."
                  >
                    <MyMatches />
                  </RequireAuth>
                }
              />
              <Route
                path="/dashboard/gymnases"
                element={
                  <RequireAuth
                    title="Connectez-vous pour gérer les gymnases"
                    description="Les lieux et leurs coordonnées sont réservés aux administrateurs."
                  >
                    <Venues />
                  </RequireAuth>
                }
              />
              <Route
                path="/dashboard/utilisateurs"
                element={
                  <RequireAuth
                    title="Connectez-vous pour ouvrir le registre"
                    description="Le référentiel des utilisateurs est réservé aux administrateurs."
                  >
                    <Users />
                  </RequireAuth>
                }
              />
              <Route
                path="/dashboard/reglages"
                element={
                  <RequireAuth
                    title="Connectez-vous pour ouvrir les réglages"
                    description="La grille des classements est réservée aux administrateurs."
                  >
                    <Settings />
                  </RequireAuth>
                }
              />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
        <Toaster />
      </ConvexAuthProvider>
    </RootErrorBoundary>
  </StrictMode>,
);
