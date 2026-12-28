import { useEffect, useRef } from "react";

/**
 * A flat drawing of the crowd, for browsers that cannot draw the 3D world. One figure is
 * one person. Figures are lit, dimmed or put under the
 * spotlight, and glide from one state to the next.
 */

export interface CrowdView {
  lit: string; // one character per person: "1" is lit, "0" is dimmed
  spotlight: number | null; // the one person singled out
  label: string; // their name
}

interface Figure {
  light: number; // 0 dimmed, 1 lit
  spot: number; // 0 white, 1 yellow and large
}

const YELLOW = [255, 212, 59];
const GLIDE = 0.14; // share of the remaining distance covered in each frame

export function FlatCrowd({ people, view, description }: { people: number; view: CrowdView; description: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const figures = useRef<Figure[]>([]);
  const latestView = useRef(view);
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    latestView.current = view;
    wake.current();
  }, [view]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const pen = canvas.getContext("2d")!;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    figures.current = Array.from({ length: people }, () => ({ light: 1, spot: 0 }));
    let frame = 0;

    function draw() {
      frame = 0;
      const { lit, spotlight, label } = latestView.current;
      const { clientWidth: width, clientHeight: height } = canvas;
      const scale = devicePixelRatio;
      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, width, height);

      const place = arrange(people, width, height);
      let moving = false;
      figures.current.forEach((figure, i) => {
        const goal = { light: lit[i] === "0" ? 0 : 1, spot: i === spotlight ? 1 : 0 };
        for (const key of ["light", "spot"] as const) {
          const left = goal[key] - figure[key];
          if (calm || Math.abs(left) < 0.01) figure[key] = goal[key];
          else {
            figure[key] += left * GLIDE;
            moving = true;
          }
        }
        if (i !== spotlight) drawPerson(pen, place(i), figure);
      });
      // Drawn last, so nobody stands in front of them.
      if (spotlight !== null) {
        const figure = figures.current[spotlight]!;
        drawSpotlight(pen, place(spotlight), figure.spot, label, width);
        drawPerson(pen, place(spotlight), figure);
      }
      if (moving) frame = requestAnimationFrame(draw);
    }

    wake.current = () => {
      frame ||= requestAnimationFrame(draw);
    };
    const resize = new ResizeObserver(wake.current);
    resize.observe(canvas);
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [people]);

  return <canvas ref={canvasRef} role="img" aria-label={description} className="block h-full w-full" />;
}

interface Place {
  x: number;
  y: number;
  size: number;
}

/** Loose rows that fill the space. Each person is nudged a little, always the same way. */
function arrange(people: number, width: number, height: number): (i: number) => Place {
  const columns = Math.max(1, Math.ceil(Math.sqrt((people * width) / height)));
  const rows = Math.ceil(people / columns);
  const [stepX, stepY] = [width / (columns + 0.5), height / rows];
  const size = Math.min(stepX, stepY) * 0.82;
  return (i) => {
    const row = Math.floor(i / columns);
    const nudge = (seed: number): number => ((Math.sin((i + 1) * seed) * 43758.5453) % 1) * 0.12;
    return {
      x: ((i % columns) + (row % 2 === 0 ? 0.5 : 1) + nudge(12.9898)) * stepX,
      y: (row + 0.5 + nudge(78.233)) * stepY,
      size,
    };
  };
}

function drawPerson(pen: CanvasRenderingContext2D, { x, y, size }: Place, { light, spot }: Figure): void {
  const [r, g, b] = YELLOW.map((channel) => Math.round(255 + (channel - 255) * spot));
  const s = size * (1 + spot * 0.9);
  pen.fillStyle = `rgba(${r}, ${g}, ${b}, ${Math.max(0.17 + 0.75 * light, spot)})`;
  pen.beginPath();
  pen.arc(x, y - s * 0.24, s * 0.2, 0, Math.PI * 2); // head
  pen.fill();
  pen.beginPath();
  pen.arc(x, y + s * 0.4, s * 0.36, Math.PI, 0); // shoulders
  pen.fill();
}

function drawSpotlight(
  pen: CanvasRenderingContext2D, { x, y, size }: Place, strength: number, label: string, width: number,
): void {
  const radius = size * 2.6;
  const glow = pen.createRadialGradient(x, y, 0, x, y, radius);
  glow.addColorStop(0, `rgba(255, 212, 59, ${0.5 * strength})`);
  glow.addColorStop(1, "rgba(255, 212, 59, 0)");
  pen.fillStyle = glow;
  pen.fillRect(x - radius, y - radius, radius * 2, radius * 2);

  pen.font = '700 18px "Atkinson Hyperlegible", sans-serif';
  const labelWidth = pen.measureText(label).width + 20;
  const onLeft = x + size * 1.4 + labelWidth > width;
  const left = onLeft ? x - size * 1.4 - labelWidth : x + size * 1.4;
  pen.globalAlpha = strength;
  pen.fillStyle = "#ffd43b";
  pen.fillRect(left, y - 15, labelWidth, 30);
  pen.fillStyle = "#11163a";
  pen.textBaseline = "middle";
  pen.fillText(label, left + 10, y + 1);
  pen.globalAlpha = 1;
}
