import {
  ACESFilmicToneMapping, AdditiveBlending, BufferGeometry, CanvasTexture, CircleGeometry, Color,
  CylinderGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, Fog, HemisphereLight,
  InstancedMesh, LatheGeometry, Mesh, MeshStandardMaterial, Object3D, PCFShadowMap,
  PerspectiveCamera, Points, PointsMaterial, Scene, ShaderMaterial, SpotLight, Sprite,
  SpriteMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from "three";

/**
 * The 3D world behind every page: a crowd at night under one searchlight.
 *
 * Pages never touch Three.js. They describe what they want to see as a View, and the
 * world glides from wherever it is now to there. That is what makes moving between
 * pages feel like one continuous shot.
 */

export type Spot = [x: number, z: number];

export interface View {
  camera: [x: number, y: number, z: number];
  lookAt: [x: number, y: number, z: number];
  /** One character per figure: 1 lit and raised, 0 dark, x faulty and pulled out, - moonlit. Null: all moonlit. */
  crowd: string | null;
  /** Where the searchlight points. "wander" sweeps slowly, null turns it off. */
  beam: { on: number | Spot | "wander"; radius: number } | null;
  /** Name tags: not there, above the heads, or lifted away. */
  tags: "none" | "worn" | "gone";
  /** The one person singled out, coloured like the light. */
  exposed: number | null;
}

export const PEOPLE = 604;
const COLUMNS = 34;
const GAP = 1.18;
const LAMP = new Vector3(-3, 24, 10);

const NIGHT = new Color("#0a0f2e");
const DARK = new Color("#161d4f");
const MOONLIT = new Color("#5b68b8");
const LIT = new Color("#fff1cf");
const FAULTY = new Color("#ff9a86");
const EXPOSED = new Color("#ffd43b");

const NAMES = [
  "Maya", "Tom", "Lena", "Raj", "Aisha", "Ben", "Chloe", "Diego", "Emeka", "Farah", "Grace", "Hugo",
  "Ines", "Jonas", "Kavya", "Liam", "Mina", "Noah", "Olga", "Pedro", "Quinn", "Rosa", "Sam", "Tara",
];

/** Where each person stands. Exported so a page can aim the beam at a group. */
export function standingAt(i: number): Spot {
  const rows = Math.ceil(PEOPLE / COLUMNS);
  const row = Math.floor(i / COLUMNS);
  const nudge = (seed: number): number => (((Math.sin((i + 1) * seed) * 43758.5453) % 1) + 1) % 1 - 0.5;
  return [
    ((i % COLUMNS) - (COLUMNS - 1) / 2 + (row % 2) * 0.5 + nudge(12.9898) * 0.45) * GAP,
    (row - (rows - 1) / 2 + nudge(78.233) * 0.45) * GAP * 1.15,
  ];
}

export interface World {
  show(view: View): void;
  /** Stop everything that moves by itself. Camera moves between views become cuts. */
  setStill(still: boolean): void;
  /** Keep an HTML label beside one figure. */
  follow(label: HTMLElement, figure: number): () => void;
  dispose(): void;
}

/** Returns null if this browser cannot draw 3D. */
export function createWorld(canvas: HTMLCanvasElement): World | null {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setClearColor(NIGHT);

  let calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const scene = new Scene();
  scene.fog = new Fog(NIGHT, 22, 62);
  const camera = new PerspectiveCamera(38, 1, 0.1, 120);

  scene.add(new HemisphereLight("#b9c4ff", "#0a0f2e", 0.75));
  const moon = new DirectionalLight("#dfe5ff", 2.1);
  moon.position.set(14, 12, -9);
  scene.add(moon);

  const ground = new Mesh(new CircleGeometry(90, 48), new MeshStandardMaterial({ color: "#1a2262", roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const crowd = makeCrowd();
  scene.add(crowd.mesh);
  const beam = makeBeam();
  scene.add(beam.light, beam.light.target, beam.cone);
  const tags = makeTags();
  scene.add(...tags.sprites);
  const dust = makeDust();
  scene.add(dust);

  let view: View = {
    camera: [0, 3, 22], lookAt: [0, 1, 0], crowd: null, beam: null, tags: "none", exposed: null,
  };
  const eye = new Vector3(0, 5, 34);
  const gaze = new Vector3(0, 1, 0);
  const pointer = new Vector2();
  const sway = new Vector2();
  const labels = new Map<HTMLElement, number>();
  const scratch = new Vector3();
  let frame = 0;
  let last = performance.now();
  let first = true;

  function draw(now: number): void {
    frame = requestAnimationFrame(draw);
    const seconds = Math.min((now - last) / 1000, 0.1);
    last = now;
    /** The share of the remaining distance to cover in this frame. */
    const glide = (speed: number): number => (calm || first ? 1 : 1 - Math.exp(-seconds * speed));

    sway.lerp(pointer, glide(2));
    eye.lerp(scratch.set(...view.camera), glide(1.9));
    gaze.lerp(scratch.set(...view.lookAt), glide(1.9));
    camera.position.set(eye.x + sway.x * 0.35, eye.y - sway.y * 0.18, eye.z);
    camera.lookAt(gaze);

    crowd.update(view, glide, calm ? 0 : now / 1000);
    beam.update(view, glide, calm ? 0 : now / 1000);
    tags.update(view, glide);
    if (!calm) dust.rotation.y = now / 90_000;
    renderer.render(scene, camera);
    first = false;

    for (const [label, figure] of labels) {
      const [x, z] = standingAt(figure);
      scratch.set(x, crowd.heightOf(figure) + 2.1, z).project(camera);
      label.style.transform =
        `translate(${((scratch.x + 1) / 2) * canvas.clientWidth}px, ${((1 - scratch.y) / 2) * canvas.clientHeight}px)`;
    }
  }

  function resize(): void {
    const { clientWidth: width, clientHeight: height } = canvas;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // On a tall phone screen, widen the lens so the crowd still fits.
    camera.fov = camera.aspect < 0.8 ? 62 : 38;
    camera.updateProjectionMatrix();
  }
  const watchPointer = (event: PointerEvent): void => {
    if (calm) return;
    pointer.set((event.clientX / innerWidth) * 2 - 1, (event.clientY / innerHeight) * 2 - 1);
  };
  const pauseWhenHidden = (): void => {
    cancelAnimationFrame(frame);
    last = performance.now();
    if (!document.hidden) frame = requestAnimationFrame(draw);
  };

  const sizeWatcher = new ResizeObserver(resize);
  sizeWatcher.observe(canvas);
  addEventListener("pointermove", watchPointer);
  document.addEventListener("visibilitychange", pauseWhenHidden);
  resize();
  frame = requestAnimationFrame(draw);

  return {
    show(next) {
      view = next;
    },
    setStill(still) {
      calm = still;
      if (still) pointer.set(0, 0);
    },
    follow(label, figure) {
      labels.set(label, figure);
      return () => labels.delete(label);
    },
    dispose() {
      cancelAnimationFrame(frame);
      sizeWatcher.disconnect();
      removeEventListener("pointermove", watchPointer);
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      renderer.dispose();
    },
  };
}

type Glide = (speed: number) => number;

// --- The crowd ---

function makeCrowd() {
  const material = new MeshStandardMaterial({ roughness: 0.7 });
  // Let each figure glow a little in its own colour, so lit ones read as lit anywhere.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * vColor.rgb * 0.42;",
    );
  };
  const mesh = new InstancedMesh(figureShape(), material, PEOPLE);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const body = new Object3D();
  const figures = Array.from({ length: PEOPLE }, (_, i) => ({
    at: standingAt(i),
    color: MOONLIT.clone(),
    height: 0,
    tilt: 0,
    pace: 2.6 + ((i * 7919) % 100) / 32, // people react at slightly different speeds
    size: 0.9 + ((i * 104729) % 100) / 420,
    turn: ((i * 31) % 628) / 100,
  }));

  return {
    mesh,
    heightOf: (i: number): number => figures[i]?.height ?? 0,
    update({ crowd, exposed }: View, glide: Glide, time: number): void {
      figures.forEach((figure, i) => {
        const mark = crowd === null ? null : crowd[i];
        const [color, height, tilt] =
          i === exposed ? [EXPOSED, 0.85, 0]
          : mark === "x" ? [FAULTY, 1.5, 0.35]
          : mark === "1" ? [LIT, 0.45, 0]
          : mark === null || mark === "-" ? [MOONLIT, 0, 0]
          : [DARK, 0, 0];
        const share = glide(mark === "x" ? figure.pace * 0.5 : figure.pace);
        figure.color.lerp(color, share);
        figure.height += (height - figure.height) * share;
        figure.tilt += (tilt - figure.tilt) * share;

        body.position.set(figure.at[0], figure.height, figure.at[1]);
        body.rotation.set(figure.tilt, figure.turn, Math.sin(time * 0.7 + i) * 0.018);
        body.scale.setScalar(figure.size);
        body.updateMatrix();
        mesh.setMatrixAt(i, body.matrix);
        mesh.setColorAt(i, figure.color);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}

/** A simple peg doll: the outline of half a person, spun around. */
function figureShape(): LatheGeometry {
  const outline = [[0, 0], [0.33, 0], [0.37, 0.07], [0.35, 0.45], [0.31, 0.75], [0.2, 0.96], [0.1, 1.04]];
  const head = Array.from({ length: 9 }, (_, i) => {
    const angle = -1.1 + (i / 8) * (Math.PI / 2 + 1.1);
    return [Math.max(Math.cos(angle) * 0.245, 0), 1.28 + Math.sin(angle) * 0.245];
  });
  return new LatheGeometry([...outline, ...head].map(([x, y]) => new Vector2(x, y)), 16);
}

// --- The searchlight ---

function makeBeam() {
  const light = new SpotLight("#ffdc8a", 0, 0, 0.2, 0.35, 0);
  light.position.copy(LAMP);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.bias = -0.0006;

  // The visible shaft of light: a cone with its tip at the lamp.
  const shape = new CylinderGeometry(0, 1, 1, 56, 1, true);
  shape.translate(0, -0.5, 0);
  const strength = { value: 0 };
  const cone = new Mesh(shape, new ShaderMaterial({
    uniforms: { strength },
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: `
      varying float along; varying float facing;
      void main() {
        along = uv.y;
        vec4 spot = modelViewMatrix * vec4(position, 1.0);
        vec3 outward = normalize(normalMatrix * normal);
        facing = abs(dot(outward, normalize(-spot.xyz)));
        gl_Position = projectionMatrix * spot;
      }`,
    fragmentShader: `
      uniform float strength; varying float along; varying float facing;
      void main() {
        float soft = pow(facing, 1.6) * mix(0.16, 0.6, along * along);
        gl_FragColor = vec4(1.0, 0.86, 0.45, soft * strength);
      }`,
  }));

  const at = new Vector3();
  const goal = new Vector3();
  const down = new Vector3(0, -1, 0);
  const direction = new Vector3();
  let radius = 3;

  return {
    light,
    cone,
    update({ beam }: View, glide: Glide, time: number): void {
      if (beam) {
        if (beam.on === "wander") goal.set(Math.sin(time * 0.12) * 7, 0, 2 + Math.sin(time * 0.17) * 3);
        else {
          const [x, z] = typeof beam.on === "number" ? standingAt(beam.on) : beam.on;
          goal.set(x, 0, z);
        }
        at.lerp(goal, glide(2.2));
        radius += (beam.radius - radius) * glide(1.7);
      }
      strength.value += ((beam ? 1 : 0) - strength.value) * glide(2.5);
      direction.subVectors(at, LAMP);
      const length = direction.length();
      light.target.position.copy(at);
      light.target.updateMatrixWorld();
      light.angle = Math.atan(radius / length);
      light.intensity = 7 * strength.value;
      cone.position.copy(LAMP);
      cone.quaternion.setFromUnitVectors(down, direction.normalize());
      cone.scale.set(radius, length, radius);
      cone.visible = strength.value > 0.01;
    },
  };
}

// --- Name tags and dust ---

function makeTags() {
  const wearers = Array.from({ length: 26 }, (_, i) => 578 - i * 21 - ((i * i) % 5)).filter((i) => i >= 0);
  const sprites = wearers.map((figure, i) => {
    const sprite = new Sprite(new SpriteMaterial({ map: nameTag(NAMES[i % NAMES.length]!), transparent: true, opacity: 0 }));
    const [x, z] = standingAt(figure);
    sprite.position.set(x, 2.1, z);
    sprite.scale.set(1.5, 0.47, 1);
    return sprite;
  });
  return {
    sprites,
    update({ tags }: View, glide: Glide): void {
      sprites.forEach((sprite, i) => {
        const share = glide(tags === "gone" ? 0.7 + (i % 5) * 0.25 : 3);
        const height = tags === "gone" ? 9 : 2.1;
        sprite.position.y += (height - sprite.position.y) * share;
        sprite.material.rotation += ((tags === "gone" ? ((i % 7) - 3) * 0.3 : 0) - sprite.material.rotation) * share;
        sprite.material.opacity += ((tags === "worn" ? 1 : 0) - sprite.material.opacity) * share;
        sprite.visible = sprite.material.opacity > 0.01;
      });
    },
  };
}

function nameTag(name: string): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 80;
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#f2f4ff";
  pen.beginPath();
  pen.roundRect(4, 4, 248, 72, 10);
  pen.fill();
  pen.fillStyle = "#10173f";
  pen.font = "700 40px system-ui, sans-serif";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillText(name, 128, 42);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function makeDust(): Points {
  const spots = Array.from({ length: 200 * 3 }, (_, i) => {
    const random = (((Math.sin((i + 1) * 91.17) * 47453.5453) % 1) + 1) % 1;
    return i % 3 === 1 ? random * 14 : (random - 0.5) * 52;
  });
  const shape = new BufferGeometry();
  shape.setAttribute("position", new Float32BufferAttribute(spots, 3));
  return new Points(shape, new PointsMaterial({
    color: "#aab6ff", size: 0.05, transparent: true, opacity: 0.55, depthWrite: false,
  }));
}
