import { cn } from "@/lib/utils";

/**
 * Marque du club : le logo officiel, déposé dans `public/Logotournoi2.png`.
 *
 * Il est présenté dans un cadre aux coins arrondis, ce qui lui donne la même
 * empreinte qu'une pastille de marque — il s'aligne donc partout où l'ancienne
 * marque prenait place (en-tête, page de connexion, pied de page). Le logo est
 * détouré : le pastille porte un fond blanc qui le fait ressortir sur les fonds
 * clairs comme sur les bandes bleues.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <img
      src="/Logotournoi2.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn(
        "size-9 shrink-0 rounded-[11px] bg-white object-contain",
        className,
      )}
    />
  );
}

export function Brand({
  className,
  invert,
}: {
  className?: string;
  /** Use the light-on-blue palette (auth panel, footer band). */
  invert?: boolean;
}) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <BrandMark />
      <span className="flex flex-col leading-none">
        <span className="font-display text-lg font-bold tracking-tight">
          CBAB
        </span>
        <span
          className={cn(
            "mt-1 text-[10px] font-semibold tracking-[0.16em] uppercase",
            invert ? "text-primary-foreground/70" : "text-muted-foreground",
          )}
        >
          Tournament Manager
        </span>
      </span>
    </span>
  );
}
