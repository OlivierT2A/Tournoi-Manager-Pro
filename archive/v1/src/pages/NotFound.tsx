import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";
import { ArrowLeft, LayoutDashboard } from "lucide-react";
import { useNavigate } from "react-router";

export default function NotFound() {
  const navigate = useNavigate();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4 }}
      className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4"
    >
      <div className="bg-halo-blue pointer-events-none absolute inset-0" />
      <div className="bg-grid-blue pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(60%_60%_at_50%_40%,black,transparent)]" />

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
        className="relative flex w-full max-w-md flex-col items-center rounded-2xl border border-border bg-card p-8 text-center"
      >
        <BrandMark className="size-12" />
        <p className="mt-5 font-display text-5xl font-bold tracking-tight">
          404
        </p>
        <h1 className="mt-2 text-lg font-bold tracking-tight">
          Cette page n'existe pas
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Le lien est peut-être obsolète. Revenez à l'accueil ou ouvrez votre
          espace du club.
        </p>
        <div className="mt-6 flex w-full flex-col gap-2 sm:flex-row">
          <Button
            className="flex-1 gap-2"
            onClick={() => navigate("/dashboard")}
          >
            <LayoutDashboard className="size-4" />
            Mon espace
          </Button>
          <Button
            variant="outline"
            className="flex-1 gap-2"
            onClick={() => navigate("/")}
          >
            <ArrowLeft className="size-4" />
            Accueil
          </Button>
        </div>
      </motion.div>
    </motion.div>
  );
}
