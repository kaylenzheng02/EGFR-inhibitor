import { useEffect, useState } from "react";

type MoleculeAnimation = {
  compoundId: string;
  score: number;
  frames: string[];
  frameRate: number;
  method: string;
};

export default function AsciiMolecule() {
  const [animation, setAnimation] = useState<MoleculeAnimation | null>(null);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}data/hero_molecule.json`, { signal: controller.signal })
      .then(response => response.json() as Promise<MoleculeAnimation>)
      .then(setAnimation)
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!animation || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(
      () => setFrame(current => (current + 1) % animation.frames.length),
      1000 / animation.frameRate,
    );
    return () => window.clearInterval(timer);
  }, [animation]);

  if (!animation) return null;
  return <div className="ascii-molecule">
    <pre aria-hidden="true">{animation.frames[frame]}</pre>
    <span>Python-generated 3D ASCII · {animation.compoundId} · score {animation.score.toFixed(2)}</span>
  </div>;
}
