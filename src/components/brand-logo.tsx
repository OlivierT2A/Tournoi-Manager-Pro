/**
 * Logo du club, décliné depuis `public/brand/logo.png` (voir `npm run brand`).
 * Purement décoratif : le nom de l'application est toujours écrit à côté.
 */
export function BrandLogo({
  size = 34,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      src="/brand/logo.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={`shrink-0 rounded-full ${className}`}
    />
  );
}
