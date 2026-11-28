(() => {
  "use strict";

  const WIDTH = 1080;
  const HEIGHT = 1920;
  const SCENE_DURATION = 10_000;
  const SCENE_NAMES = ["map", "book", "justice"];
  const poster = document.getElementById("poster");
  const scenes = Array.from(document.querySelectorAll(".scene"));
  const segments = Array.from(document.querySelectorAll(".progress-segment"));
  const canvas = document.getElementById("flagCanvas");
  const fallback = document.getElementById("flagFallback");
  const context = canvas.getContext("2d", { alpha: false });
  const clothSurface = document.createElement("canvas");
  clothSurface.width = 1660;
  clothSurface.height = 990;
  const clothContext = clothSurface.getContext("2d");
  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  const params = new URLSearchParams(window.location.search);
  const requestedScene = params.get("scene");
  const sceneFromName = SCENE_NAMES.indexOf(requestedScene);
  const initialScene = sceneFromName >= 0
    ? sceneFromName
    : Math.max(0, Math.min(scenes.length - 1, Number(requestedScene) || 0));

  let currentScene = -1;
  let elapsed = Math.floor(initialScene) * SCENE_DURATION;
  let lastTime = null;
  let lastPaint = -Infinity;
  let manualPause = params.get("pause") === "1";
  let reducedMotion = motionPreference.matches;
  let canvasScale = 1;
  let needsPaint = true;
  let flagLoaded = false;
  let backgroundGradient;
  const leavingTimers = new Map();
  const flag = new Image();
  flag.decoding = "async";

  function fitPoster() {
    const viewport = window.visualViewport;
    const width = viewport ? viewport.width : window.innerWidth;
    const height = viewport ? viewport.height : window.innerHeight;
    const scale = Math.min(width / WIDTH, height / HEIGHT);
    poster.style.setProperty("--poster-scale", scale.toFixed(6));

    // The animation never renders above the physical resolution of the display.
    canvasScale = Math.min(1, Math.max(.4, scale * Math.min(window.devicePixelRatio || 1, 2)));
    canvas.width = Math.round(WIDTH * canvasScale);
    canvas.height = Math.round(HEIGHT * canvasScale);
    if (context) {
      context.setTransform(canvasScale, 0, 0, canvasScale, 0, 0);
      backgroundGradient = context.createLinearGradient(0, 0, 0, HEIGHT);
      backgroundGradient.addColorStop(0, "#083944");
      backgroundGradient.addColorStop(.42, "#092e31");
      backgroundGradient.addColorStop(1, "#082c29");
    }
    needsPaint = true;
  }

  function activateScene(index) {
    if (index === currentScene) return;

    scenes.forEach((scene, sceneIndex) => {
      if (leavingTimers.has(scene)) {
        window.clearTimeout(leavingTimers.get(scene));
        leavingTimers.delete(scene);
      }
      if (sceneIndex === currentScene) {
        scene.classList.add("is-leaving");
        leavingTimers.set(scene, window.setTimeout(() => {
          scene.classList.remove("is-leaving");
          leavingTimers.delete(scene);
        }, 1150));
      } else {
        scene.classList.remove("is-leaving");
      }
      scene.classList.toggle("is-active", sceneIndex === index);
      scene.setAttribute("aria-hidden", String(sceneIndex !== index));
    });

    segments.forEach((segment, segmentIndex) => {
      segment.classList.toggle("is-active", segmentIndex === index);
      segment.classList.toggle("is-complete", segmentIndex < index);
    });

    currentScene = index;
    poster.dataset.scene = String(index);
    poster.dataset.sceneName = SCENE_NAMES[index];
  }

  function syncPause() {
    poster.dataset.paused = String(manualPause || document.hidden);
    lastTime = null;
  }

  function goToScene(index) {
    const next = (index + scenes.length) % scenes.length;
    elapsed = next * SCENE_DURATION;
    activateScene(next);
    poster.style.setProperty("--scene-progress", "0");
    needsPaint = true;
  }

  function makeParticles() {
    const container = document.getElementById("particles");
    const fragment = document.createDocumentFragment();
    let seed = 8121992;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let index = 0; index < 30; index += 1) {
      const particle = document.createElement("i");
      particle.className = "particle";
      particle.style.setProperty("--x", `${60 + random() * 960}px`);
      particle.style.setProperty("--size", `${1.3 + random() * 2.7}px`);
      particle.style.setProperty("--duration", `${24 + random() * 34}s`);
      particle.style.setProperty("--delay", `${-random() * 60}s`);
      particle.style.setProperty("--drift", `${-100 + random() * 200}px`);
      particle.style.setProperty("--opacity", (.15 + random() * .4).toFixed(2));
      fragment.appendChild(particle);
    }
    container.appendChild(fragment);
  }

  function drawCloth(time) {
    if (!clothContext) return;
    const strips = 415;
    const clothWidth = 1660;
    const clothHeight = 830;
    const stripWidth = clothWidth / strips;
    const sourceWidth = flag.naturalWidth / strips;

    clothContext.clearRect(0, 0, clothSurface.width, clothSurface.height);

    // Integer-aligned strips are composited BEFORE rotation, avoiding bright seams.
    for (let index = 0; index < strips; index += 1) {
      const u = index / strips;
      const wave = 70 + Math.sin(u * 10.5 - time * .68) * 23
        + Math.sin(u * 23 + time * .42) * 6;
      const height = clothHeight * (1 + Math.sin(u * 15 - time * .56) * .024);
      const x = index * stripWidth;

      clothContext.drawImage(flag, index * sourceWidth, 0, sourceWidth, flag.naturalHeight,
        x, wave, stripWidth, height);

      const shade = .21 + Math.sin(u * 15 - time * .56) * .125
        + Math.sin(u * 7 + time * .3) * .045;
      clothContext.fillStyle = `rgba(0, 27, 34, ${shade.toFixed(3)})`;
      clothContext.fillRect(x, wave, stripWidth, height);

      const shine = Math.max(0, Math.cos(u * 15 - time * .56)) * .095;
      clothContext.fillStyle = `rgba(220, 250, 241, ${shine.toFixed(3)})`;
      clothContext.fillRect(x, wave, stripWidth, height);
    }
    context.save();
    context.translate(-87, -12);
    context.rotate(.245);
    context.globalAlpha = .86;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(clothSurface, 0, -70);
    context.restore();
  }

  function drawLowerSilk(time) {
    context.save();
    context.translate(-200, 1620);
    context.rotate(-.2);

    for (let index = 0; index < 5; index += 1) {
      const y = 40 + index * 62;
      const drift = Math.sin(time * .21 + index * .8) * 28;
      context.beginPath();
      context.moveTo(0, y + 50);
      context.bezierCurveTo(440, y - 120 + drift, 950, y + 160 - drift, 1540, y - 70);
      context.lineTo(1540, y + 120);
      context.bezierCurveTo(950, y + 290 - drift, 440, y + 20 + drift, 0, y + 220);
      context.closePath();
      const silk = context.createLinearGradient(0, y, 0, y + 230);
      silk.addColorStop(0, "rgba(99, 153, 105, .13)");
      silk.addColorStop(.12, "rgba(77, 136, 99, .06)");
      silk.addColorStop(.6, "rgba(10, 46, 39, .02)");
      silk.addColorStop(1, "rgba(0, 17, 24, .12)");
      context.fillStyle = silk;
      context.fill();
    }
    context.restore();
  }

  function paintBackground(time) {
    if (!context || !flagLoaded) return;
    context.setTransform(canvasScale, 0, 0, canvasScale, 0, 0);
    context.fillStyle = backgroundGradient;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    drawCloth(reducedMotion ? 0 : time);
    drawLowerSilk(reducedMotion ? 0 : time);
    if (!canvas.classList.contains("is-ready")) {
      canvas.classList.add("is-ready");
      fallback.classList.add("is-hidden");
    }
    needsPaint = false;
  }

  function tick(now) {
    if (lastTime === null) lastTime = now;
    const paused = manualPause || document.hidden;
    if (!paused) elapsed += Math.min(now - lastTime, 250);
    lastTime = now;

    const nextScene = Math.floor(elapsed / SCENE_DURATION) % scenes.length;
    activateScene(nextScene);
    const progress = (elapsed % SCENE_DURATION) / SCENE_DURATION;

    // 30 fps is ample for slow fabric; SVG and CSS remain resolution-independent.
    if (now - lastPaint >= 1000 / 30 || needsPaint) {
      poster.style.setProperty("--scene-progress", progress.toFixed(4));
      if (needsPaint || (!paused && !reducedMotion)) paintBackground(elapsed / 1000);
      lastPaint = now;
    }
    window.requestAnimationFrame(tick);
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Kiosk browsers may manage fullscreen themselves; the banner still works.
    }
  }

  window.addEventListener("resize", fitPoster, { passive: true });
  window.visualViewport?.addEventListener("resize", fitPoster, { passive: true });
  document.addEventListener("visibilitychange", syncPause);
  document.querySelector(".display").addEventListener("dblclick", toggleFullscreen);
  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (event.code === "KeyF") toggleFullscreen();
    if (event.code === "Space") {
      event.preventDefault();
      manualPause = !manualPause;
      syncPause();
    }
    if (event.code === "ArrowRight") {
      event.preventDefault();
      goToScene(currentScene + 1);
    }
    if (event.code === "ArrowLeft") {
      event.preventDefault();
      goToScene(currentScene - 1);
    }
  });

  motionPreference.addEventListener("change", (event) => {
    reducedMotion = event.matches;
    needsPaint = true;
  });

  flag.addEventListener("load", () => {
    flagLoaded = true;
    needsPaint = true;
  });
  flag.src = "./assets/flag.svg";

  fitPoster();
  poster.style.setProperty("--map-perimeter", document.getElementById("country-outline").getTotalLength());
  makeParticles();
  activateScene(Math.floor(initialScene));
  syncPause();
  window.requestAnimationFrame(tick);
})();
