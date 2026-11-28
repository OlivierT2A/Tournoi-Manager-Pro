import { Button } from "@/components/ui/button";
import { useInstallPrompt } from "@/lib/pwa";
import { Download } from "lucide-react";
import { toast } from "sonner";

/**
 * Bouton « Installer l'application » : il n'apparaît que quand le navigateur
 * annonce l'app être installable (Chrome, Edge), et disparaît une fois l'app
 * installée. Ailleurs — Safari iOS en particulier — l'app s'ajoute à l'écran
 * d'accueil depuis le menu Partager.
 */
export function InstallAppButton({
  className,
  variant = "outline",
  size = "sm",
  label = "Installer l'application",
}: {
  className?: string;
  variant?: "default" | "outline" | "ghost" | "secondary";
  size?: "sm" | "lg" | "default";
  label?: string;
}) {
  const { canInstall, install } = useInstallPrompt();

  if (!canInstall) return null;

  return (
    <Button
      size={size}
      variant={variant}
      className={className}
      onClick={async () => {
        const accepted = await install();
        if (accepted) {
          toast.success("Application installée", {
            description:
              "CBAB Tournament Manager s'ouvre maintenant comme une application.",
          });
        }
      }}
    >
      <Download className="size-4" />
      {label}
    </Button>
  );
}
