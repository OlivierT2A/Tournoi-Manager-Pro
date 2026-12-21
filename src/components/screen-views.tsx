"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Fait défiler doucement un contenu plus haut que son cadre, en boucle :
 * haut → bas → pause → retour en haut. Sans dépassement, rien ne bouge.
 */
export function AutoScroll({
  children,
  maxHeight = "calc(100vh - 330px)",
  className = "",
}: {
  children: ReactNode;
  maxHeight?: string;
  className?: string;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    const speed = 32; // pixels par seconde
    const pause = 1800; // pause en haut et en bas, en millisecondes
    let overflow = 0;
    let position = 0;
    let direction = 1;
    let last = 0;
    let pausedUntil = performance.now() + pause;

    const measure = () => {
      overflow = Math.max(0, content.scrollHeight - viewport.clientHeight);
      if (overflow === 0) {
        position = 0;
        direction = 1;
        viewport.scrollTop = 0;
      } else if (position > overflow) {
        position = overflow;
        viewport.scrollTop = position;
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(content);

    let frame = requestAnimationFrame(function tick(time) {
      const dt = last === 0 ? 0 : Math.min(100, time - last);
      last = time;
      if (overflow > 0 && time >= pausedUntil) {
        position += (direction * speed * dt) / 1000;
        if (position >= overflow) {
          position = overflow;
          direction = -1;
          pausedUntil = time + pause;
        } else if (position <= 0) {
          position = 0;
          direction = 1;
          pausedUntil = time + pause;
        }
        viewport.scrollTop = position;
      }
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={viewportRef} className={`overflow-hidden ${className}`} style={{ maxHeight }}>
      <div ref={contentRef}>{children}</div>
    </div>
  );
}

/** Alterne deux vues toutes les `seconds` secondes pour l'écran public. */
export function AlternateViews({
  first,
  second,
  seconds = 20,
}: {
  first: ReactNode;
  second: ReactNode;
  seconds?: number;
}) {
  const [firstVisible, setFirstVisible] = useState(true);

  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setInterval(() => setFirstVisible((value) => !value), seconds * 1000);
    return () => window.clearInterval(timer);
  }, [seconds]);

  return <>{firstVisible ? first : second}</>;
}
