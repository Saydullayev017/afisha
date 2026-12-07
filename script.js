(() => {
  "use strict";

  /* ==========================================================================
     Конфигурация
     ========================================================================== */

  const FALLBACK_CONFIG = {
    timezoneName: "Asia/Tashkent",
    timezoneOffsetMinutes: 300,
    defaultHoliday: "new-year",
    autoFallback: "new-year",
    holidays: [
      {
        id: "new-year",
        name: "Новый год",
        template: "new-year",
        sceneDuration: 12000,
        documentTitle: "С Новым годом · Обратный отсчёт",
        schedule: { from: "12-10", to: "01-14" },
        countdown: {
          month: 1,
          day: 1,
          hour: 0,
          minute: 0,
          celebrationDays: 9,
          label: "ДО НОВОГО ГОДА ОСТАЛОСЬ",
        },
        dailyExtras: [],
      },
      {
        id: "constitution",
        name: "День Конституции",
        template: "ceremonial",
        sceneDuration: 10000,
        documentTitle: "8 декабря · День Конституции Узбекистана",
        schedule: { from: "12-01", to: "12-08" },
      },
    ],
  };

  const config = (() => {
    const supplied = window.AFISHA_CONFIG;
    return supplied && Array.isArray(supplied.holidays) && supplied.holidays.length
      ? supplied
      : FALLBACK_CONFIG;
  })();

  const TIMEZONE_OFFSET_MINUTES = Number.isFinite(config.timezoneOffsetMinutes)
    ? config.timezoneOffsetMinutes
    : 300;
  const OFFSET_MS = TIMEZONE_OFFSET_MINUTES * 60 * 1000;
  const TAU = Math.PI * 2;
  const MAX_CANVAS_PIXELS = 8_400_000;

  const MONTHS_GENITIVE = [
    "января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря",
  ];

  const UNIT_FORMS = {
    days: ["день", "дня", "дней"],
    hours: ["час", "часа", "часов"],
    minutes: ["минута", "минуты", "минут"],
    seconds: ["секунда", "секунды", "секунд"],
  };

  /* ==========================================================================
     Ссылки на DOM и состояние
     ========================================================================== */

  const poster = document.getElementById("poster");
  if (!poster) return;

  const display = document.querySelector(".display");
  const themes = Array.from(document.querySelectorAll(".theme"));
  const operator = document.getElementById("operator");
  const operatorOptions = document.getElementById("operatorOptions");
  const operatorMeta = document.getElementById("operatorMeta");
  const nyCanvas = document.getElementById("nyCanvas");
  const confettiLayer = document.getElementById("nyConfetti");
  const flagCanvas = document.getElementById("flagCanvas");
  const flagFallback = document.getElementById("flagFallback");
  const particlesContainer = document.getElementById("particles");

  const params = new URLSearchParams(window.location.search);
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const dayParam = parseDayParam(params.get("day"));

  const state = {
    reducedMotion: motionQuery.matches,
    manualPause: params.get("pause") === "1" || params.get("paused") === "1",
    paused: false,
    layout: "portrait",
    stageW: 1080,
    stageH: 1920,
    posterScale: 1,
    renderScale: 1,
    nowOverride: parseNow(params.get("now")),
    dailyIndexOverride: dayParam.index,
    dailyDateOverride: dayParam.date,
    autoMode: false,
    activeHoliday: null,
    activeTheme: null,
    scenes: [],
    segments: [],
    sceneDuration: 12000,
    sceneNames: [],
    progressSegment: null,
    elapsed: 0,
    currentScene: -1,
    celebration: false,
    animationTime: 0,
    paintElapsed: 0,
    confettiDelay: -1,
    lastFrame: performance.now(),
    needsPaint: true,
    midnightTimer: 0,
    countdownTimer: 0,
  };

  const nyCtx = nyCanvas ? nyCanvas.getContext("2d", { alpha: true }) : null;
  const flagCtx = flagCanvas ? flagCanvas.getContext("2d", { alpha: false }) : null;
  const clothCanvas = document.createElement("canvas");
  const clothCtx = clothCanvas.getContext("2d", { alpha: true });

  const flagImage = new Image();
  flagImage.decoding = "async";

  const ny = {
    stars: [],
    snow: [],
    shooting: [],
    shootingTimer: 6,
    ready: false,
  };
  const confettiParticles = new Set();

  const flagState = {
    ready: false,
    clothDrawn: false,
  };

  const newYearHoliday = config.holidays.find((holiday) => holiday.template === "new-year");
  const festivities = typeof window.createNewYearFestivities === "function"
    ? window.createNewYearFestivities({
      root: themes.find((theme) => theme.dataset.holiday === newYearHoliday?.id),
      config: newYearHoliday?.festivities,
      reducedMotion: state.reducedMotion,
      paused: state.manualPause || document.hidden,
    })
    : null;

  /* ==========================================================================
     Небольшие утилиты
     ========================================================================== */

  function parseNow(value) {
    if (!value) return null;
    const trimmed = value.trim();
    if (/^\d{10,13}$/.test(trimmed)) {
      const numeric = Number(trimmed);
      const date = new Date(trimmed.length <= 10 ? numeric * 1000 : numeric);
      return Number.isNaN(date.getTime()) ? null : date;
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  function parseDayParam(value) {
    if (!value) return { index: null, date: null };
    if (/^\d+$/.test(value)) return { index: Number(value), date: null };
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (match) {
      return {
        index: null,
        date: {
          year: Number(match[1]),
          month: Number(match[2]) - 1,
          day: Number(match[3]),
        },
      };
    }
    return { index: null, date: null };
  }

  function readStore(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function writeStore(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // file:// и приватный режим могут запрещать localStorage.
    }
  }

  function plural(number, forms) {
    const n10 = Math.abs(number) % 10;
    const n100 = Math.abs(number) % 100;
    if (n10 === 1 && n100 !== 11) return forms[0];
    if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
    return forms[2];
  }

  function setText(element, value) {
    if (!element) return;
    const text = String(value);
    if (element.textContent !== text) element.textContent = text;
  }

  function getNowMs() {
    return state.nowOverride ? state.nowOverride.getTime() : Date.now();
  }

  function tashkentParts(ms) {
    const shifted = new Date(ms + OFFSET_MS);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth(),
      day: shifted.getUTCDate(),
      hours: shifted.getUTCHours(),
      minutes: shifted.getUTCMinutes(),
      seconds: shifted.getUTCSeconds(),
      weekday: shifted.getUTCDay(),
    };
  }

  function findHoliday(id) {
    if (!id) return null;
    const needle = String(id).toLowerCase();
    return config.holidays.find((holiday) => String(holiday.id).toLowerCase() === needle) || null;
  }

  function scheduleContains(schedule, monthIndex, day) {
    if (!schedule || !schedule.from || !schedule.to) return false;
    const parse = (key) => {
      const [month, date] = String(key).split("-").map(Number);
      return Number.isFinite(month) && Number.isFinite(date) ? month * 100 + date : NaN;
    };
    const from = parse(schedule.from);
    const to = parse(schedule.to);
    const current = (monthIndex + 1) * 100 + day;
    if (!Number.isFinite(from) || !Number.isFinite(to)) return false;
    if (from <= to) return current >= from && current <= to;
    return current >= from || current <= to;
  }

  function resolveScheduledHoliday() {
    const parts = tashkentParts(getNowMs());
    const match = config.holidays.find((holiday) =>
      scheduleContains(holiday.schedule, parts.month, parts.day));
    return match
      || findHoliday(config.autoFallback)
      || findHoliday(config.defaultHoliday)
      || config.holidays[0];
  }

  function sceneNamesFor(holiday) {
    if (holiday && holiday.template === "new-year") return ["tree", "clock", "gifts", "snowman"];
    return ["map", "book", "justice"];
  }

  function msUntilTashkentMidnight() {
    const actual = Date.now();
    const parts = tashkentParts(actual);
    const nextMidnight = Date.UTC(parts.year, parts.month, parts.day + 1, 0, 0, 0, 0) - OFFSET_MS;
    return Math.max(1000, nextMidnight - actual + 350);
  }

  /* ==========================================================================
     Масштабирование сцены и canvas
     ========================================================================== */

  function fitPoster() {
    const viewport = window.visualViewport;
    const width = Math.max(1, viewport ? viewport.width : window.innerWidth);
    const height = Math.max(1, viewport ? viewport.height : window.innerHeight);
    const nextLayout = width > height * 1.08 ? "landscape" : "portrait";

    state.layout = nextLayout;
    state.stageW = nextLayout === "landscape" ? 1920 : 1080;
    state.stageH = nextLayout === "landscape" ? 1080 : 1920;
    poster.dataset.layout = nextLayout;
    poster.style.setProperty("--stage-w", `${state.stageW}px`);
    poster.style.setProperty("--stage-h", `${state.stageH}px`);

    // Никакого потолка scale: на 2160×3840 и 3840×2160 афиша
    // отрисовывается ровно в x2 от логических 1080×1920 / 1920×1080.
    state.posterScale = Math.min(width / state.stageW, height / state.stageH);
    poster.style.setProperty("--poster-scale", state.posterScale.toFixed(6));

    resizeCanvases();
    festivities?.fit(state.layout, state.stageW, state.stageH, state.renderScale);
  }

  function resizeCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const desired = Math.max(.35, state.posterScale * dpr);
    const budget = Math.sqrt(MAX_CANVAS_PIXELS / (state.stageW * state.stageH));
    state.renderScale = Math.min(desired, budget);

    const pixelWidth = Math.max(1, Math.round(state.stageW * state.renderScale));
    const pixelHeight = Math.max(1, Math.round(state.stageH * state.renderScale));
    const isNewYear = !state.activeHoliday || state.activeHoliday.template === "new-year";

    // Не держим второе полноразмерное 4K-полотно для невидимой темы.
    for (const [canvas, active, drawingState] of [
      [nyCanvas, isNewYear, ny],
      [flagCanvas, !isNewYear, flagState],
    ]) {
      if (!canvas) continue;
      const width = active ? pixelWidth : 1;
      const height = active ? pixelHeight : 1;
      if (canvas.width === width && canvas.height === height) continue;
      canvas.width = width;
      canvas.height = height;
      drawingState.ready = false;
      if (canvas === flagCanvas) flagState.clothDrawn = false;
    }

    if (!isNewYear && flagImage.complete && flagImage.naturalWidth) buildClothSurface();
    state.needsPaint = true;
  }

  function buildClothSurface() {
    if (!clothCtx || !flagImage.naturalWidth) return;
    if (!state.activeHoliday || state.activeHoliday.template === "new-year") return;
    const aspect = flagImage.naturalHeight / flagImage.naturalWidth || .62;
    const targetWidth = Math.min(Math.round(state.stageW * 1.55), 2400);
    const targetHeight = Math.round(targetWidth * aspect);
    if (clothCanvas.width !== targetWidth || clothCanvas.height !== targetHeight) {
      clothCanvas.width = targetWidth;
      clothCanvas.height = targetHeight;
    }
    flagState.clothDrawn = false;
    state.needsPaint = true;
  }

  /* ==========================================================================
     Частицы афиши Конституции
     ========================================================================== */

  function makeParticles() {
    if (!particlesContainer) return;
    const fragment = document.createDocumentFragment();
    let seed = 8121992;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let index = 0; index < 34; index += 1) {
      const particle = document.createElement("i");
      particle.className = "particle";
      particle.style.setProperty("--x", `${4 + random() * 92}%`);
      particle.style.setProperty("--size", `${1.3 + random() * 2.8}px`);
      particle.style.setProperty("--duration", `${24 + random() * 34}s`);
      particle.style.setProperty("--delay", `${-random() * 60}s`);
      particle.style.setProperty("--drift", `${-140 + random() * 280}px`);
      particle.style.setProperty("--opacity", (.15 + random() * .4).toFixed(2));
      fragment.appendChild(particle);
    }
    particlesContainer.appendChild(fragment);
  }

  /* ==========================================================================
     Новогодние частицы
     ========================================================================== */

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function buildNewYearObjects() {
    const stars = [];
    for (let index = 0; index < 120; index += 1) {
      stars.push({
        x: Math.random(),
        y: Math.random() * .74,
        r: randomBetween(.5, 2),
        phase: Math.random() * TAU,
        speed: randomBetween(.35, 1.6),
        alpha: randomBetween(.25, .9),
        warm: Math.random() < .45,
        glow: Math.random() < .16,
      });
    }

    const snow = [];
    for (let index = 0; index < 160; index += 1) {
      snow.push({
        x: Math.random(),
        y: Math.random(),
        z: randomBetween(.55, 1.45),
        r: randomBetween(.8, 2.6),
        vy: randomBetween(18, 48),
        drift: randomBetween(6, 14),
        phase: Math.random() * TAU,
        swaySpeed: randomBetween(.4, 1.4),
        alpha: randomBetween(.22, .85),
      });
    }

    ny.stars = stars;
    ny.snow = snow;
    ny.shooting = [];
    ny.shootingTimer = randomBetween(3, 9);
    ny.ready = false;
    state.needsPaint = true;
  }

  function spawnShootingStar() {
    const direction = Math.random() < .5 ? 1 : -1;
    const life = randomBetween(.5, 1.05);
    ny.shooting.push({
      x: randomBetween(.05, .95),
      y: randomBetween(.02, .3),
      vx: direction * randomBetween(.22, .48),
      vy: randomBetween(.06, .18),
      life,
      maxLife: life,
    });
  }

  function updateNewYearParticles(dt, time) {
    const W = state.stageW;
    const H = state.stageH;
    for (const flake of ny.snow) {
      flake.y += flake.vy * flake.z * dt / H;
      flake.x += (3 + Math.sin(time * flake.swaySpeed + flake.phase) * flake.drift) * dt / W;
      if (flake.y > 1.06) {
        flake.y = -.06;
        flake.x = Math.random();
      }
      if (flake.x < -.06) flake.x += 1.12;
      if (flake.x > 1.06) flake.x -= 1.12;
    }

    ny.shootingTimer -= dt;
    if (ny.shootingTimer <= 0) {
      spawnShootingStar();
      ny.shootingTimer = randomBetween(3.5, 9);
    }

    for (const star of ny.shooting) {
      star.x += star.vx * dt;
      star.y += star.vy * dt;
      star.life -= dt;
    }
    ny.shooting = ny.shooting.filter((star) => star.life > 0);
  }

  /* Конфетти живёт в небольшом окне иллюстрации, а не на всём 4K-экране.
     Браузер двигает кусочки через compositor; JS не трогает их каждый кадр. */
  function clearConfetti() {
    for (const particle of confettiParticles) {
      particle.animation.cancel();
      particle.element.remove();
    }
    confettiParticles.clear();
  }

  function launchConfetti() {
    if (!confettiLayer || state.reducedMotion || state.paused) return;
    if (typeof confettiLayer.animate !== "function") return;
    clearConfetti();

    const W = state.layout === "landscape" ? 924 : 964;
    const H = state.layout === "landscape" ? 952 : 760;
    const colors = ["#ff9c93", "#ffe1a0", "#82e8cc", "#b6dfff", "#f5b6d9"];

    for (let index = 0; index < 32; index += 1) {
      const direction = index % 2 ? 1 : -1;
      const duration = randomBetween(3.2, 4.4);
      const vx = direction * randomBetween(24, 76);
      const vy = randomBetween(-220, -310);
      const spin = randomBetween(-180, 180);
      const phase = randomBetween(0, 360);
      const element = document.createElement("i");
      element.className = "ny-confetti-piece";
      element.style.cssText = `left:${W * (direction > 0 ? .3 : .7)}px;top:${H * .62}px;`
        + `width:${randomBetween(5, 9)}px;height:${randomBetween(9, 15)}px;`
        + `background:${colors[index % colors.length]}`;
      confettiLayer.appendChild(element);

      const keyframes = [];
      for (let step = 0; step <= 32; step += 1) {
        const progress = step / 32;
        const t = progress * duration;
        const x = vx * t + Math.sin(t * 3 + phase) * 9 * progress;
        const y = vy * t + 82 * t * t;
        keyframes.push({
          offset: progress,
          transform: `translate3d(${x}px, ${y}px, 0) rotate(${phase + spin * t}deg) rotateY(${t * 210}deg)`,
          opacity: progress < .08 ? progress / .08 : Math.min(1, (1 - progress) / .25),
        });
      }

      const animation = element.animate(keyframes, {
        duration: duration * 1000,
        delay: randomBetween(0, 180),
        easing: "linear",
        fill: "both",
      });
      const particle = { element, animation };
      confettiParticles.add(particle);
      animation.onfinish = () => {
        element.remove();
        confettiParticles.delete(particle);
      };
    }
  }

  /* ==========================================================================
     Отрисовка новогоднего фона
     ========================================================================== */

  function drawNewYear(time) {
    if (!nyCtx) return;

    const W = state.stageW;
    const H = state.stageH;
    const unit = Math.min(W, H) / 1080;
    const t = state.reducedMotion ? 0 : time;

    nyCtx.setTransform(state.renderScale, 0, 0, state.renderScale, 0, 0);
    nyCtx.clearRect(0, 0, W, H);
    nyCtx.globalAlpha = 1;
    nyCtx.globalCompositeOperation = "source-over";

    nyCtx.save();
    nyCtx.globalCompositeOperation = "lighter";

    // Большие неподвижные свечения уже есть в CSS, Canvas рисует только частицы.
    for (const star of ny.stars) {
      const twinkle = star.alpha * (.52 + .48 * Math.sin(t * star.speed + star.phase));
      const x = star.x * W;
      const y = star.y * H;
      const radius = star.r * unit;
      nyCtx.globalAlpha = Math.max(0, twinkle);
      nyCtx.fillStyle = star.warm ? "#ffeab9" : "#dffcf5";
      nyCtx.beginPath();
      nyCtx.arc(x, y, radius, 0, TAU);
      nyCtx.fill();

      if (star.glow) {
        nyCtx.globalAlpha = Math.max(0, twinkle * .18);
        nyCtx.beginPath();
        nyCtx.arc(x, y, radius * 4.2, 0, TAU);
        nyCtx.fill();
      }
    }
    nyCtx.globalAlpha = 1;

    for (const star of ny.shooting) {
      const headX = star.x * W;
      const headY = star.y * H;
      const tailX = (star.x - star.vx * .12) * W;
      const tailY = (star.y - star.vy * .12) * H;
      const opacity = Math.sin((star.life / star.maxLife) * Math.PI);
      const trail = nyCtx.createLinearGradient(headX, headY, tailX, tailY);
      trail.addColorStop(0, `rgba(255, 247, 218, ${(.9 * opacity).toFixed(3)})`);
      trail.addColorStop(1, "rgba(255, 247, 218, 0)");
      nyCtx.strokeStyle = trail;
      nyCtx.lineWidth = 2.1 * unit;
      nyCtx.lineCap = "round";
      nyCtx.beginPath();
      nyCtx.moveTo(headX, headY);
      nyCtx.lineTo(tailX, tailY);
      nyCtx.stroke();

      nyCtx.globalAlpha = opacity;
      nyCtx.fillStyle = "#fff7da";
      nyCtx.beginPath();
      nyCtx.arc(headX, headY, 1.9 * unit, 0, TAU);
      nyCtx.fill();
      nyCtx.globalAlpha = 1;
    }

    nyCtx.globalAlpha = 1;
    nyCtx.restore();

    for (const flake of ny.snow) {
      const x = flake.x * W;
      const y = flake.y * H;
      const radius = flake.r * flake.z * unit;
      const sparkle = .88 + .12 * Math.sin(t * .8 + flake.phase);
      nyCtx.globalAlpha = Math.max(0, flake.alpha * sparkle);
      nyCtx.fillStyle = "#eafffa";
      nyCtx.beginPath();
      nyCtx.arc(x, y, Math.max(.4, radius), 0, TAU);
      nyCtx.fill();
    }
    nyCtx.globalAlpha = 1;

    if (!ny.ready) {
      ny.ready = true;
      nyCanvas.classList.add("is-ready");
    }
  }

  /* ==========================================================================
     Отрисовка афиши Конституции
     ========================================================================== */

  function drawCloth(time) {
    if (!clothCtx || !flagImage.naturalWidth) return;
    if (!clothCanvas.width || !clothCanvas.height) return;

    const clothWidth = clothCanvas.width;
    const clothHeight = clothCanvas.height;
    const strips = 220;
    const stripWidth = clothWidth / strips;
    const sourceWidth = flagImage.naturalWidth / strips;

    clothCtx.clearRect(0, 0, clothWidth, clothHeight);

    for (let index = 0; index < strips; index += 1) {
      const u = index / strips;
      const wave = clothHeight * .07
        + Math.sin(u * 10.5 - time * .68) * clothHeight * .024
        + Math.sin(u * 23 + time * .42) * clothHeight * .006;
      const height = clothHeight * (1 + Math.sin(u * 15 - time * .56) * .024);
      const x = index * stripWidth;

      clothCtx.drawImage(
        flagImage,
        index * sourceWidth, 0, sourceWidth, flagImage.naturalHeight,
        x, wave, stripWidth + .75, height,
      );

      const shade = .21
        + Math.sin(u * 15 - time * .56) * .125
        + Math.sin(u * 7 + time * .3) * .045;
      clothCtx.fillStyle = `rgba(0, 27, 34, ${shade.toFixed(3)})`;
      clothCtx.fillRect(x, wave, stripWidth + .75, height);

      const shine = Math.max(0, Math.cos(u * 15 - time * .56)) * .095;
      clothCtx.fillStyle = `rgba(220, 250, 241, ${shine.toFixed(3)})`;
      clothCtx.fillRect(x, wave, stripWidth + .75, height);
    }

    flagState.clothDrawn = true;
  }

  function drawLowerSilk(time) {
    if (!flagCtx) return;
    const W = state.stageW;
    const H = state.stageH;

    flagCtx.save();
    flagCtx.translate(-W * .185, H * .844);
    flagCtx.rotate(-.2);

    for (let index = 0; index < 5; index += 1) {
      const y = H * .021 + index * H * .032;
      const drift = Math.sin(time * .21 + index * .8) * H * .015;
      flagCtx.beginPath();
      flagCtx.moveTo(0, y + H * .026);
      flagCtx.bezierCurveTo(
        W * .407, y - H * .063 + drift,
        W * .88, y + H * .083 - drift,
        W * 1.426, y - H * .036,
      );
      flagCtx.lineTo(W * 1.426, y + H * .063);
      flagCtx.bezierCurveTo(
        W * .88, y + H * .151 - drift,
        W * .407, y + H * .01 + drift,
        0, y + H * .115,
      );
      flagCtx.closePath();
      const silk = flagCtx.createLinearGradient(0, y, 0, y + H * .12);
      silk.addColorStop(0, "rgba(99, 153, 105, .13)");
      silk.addColorStop(.12, "rgba(77, 136, 99, .06)");
      silk.addColorStop(.6, "rgba(10, 46, 39, .02)");
      silk.addColorStop(1, "rgba(0, 17, 24, .12)");
      flagCtx.fillStyle = silk;
      flagCtx.fill();
    }
    flagCtx.restore();
  }

  function drawFlag(time, dt) {
    if (!flagCtx || !flagImage.complete || !flagImage.naturalWidth) return;

    const W = state.stageW;
    const H = state.stageH;
    const animate = !state.reducedMotion && dt > 0;
    const clothTime = state.reducedMotion ? 0 : time;

    flagCtx.setTransform(state.renderScale, 0, 0, state.renderScale, 0, 0);
    flagCtx.globalAlpha = 1;

    const background = flagCtx.createLinearGradient(0, 0, 0, H);
    background.addColorStop(0, "#083944");
    background.addColorStop(.42, "#092e31");
    background.addColorStop(1, "#082c29");
    flagCtx.fillStyle = background;
    flagCtx.fillRect(0, 0, W, H);

    if (!flagState.clothDrawn || animate) {
      drawCloth(clothTime);
    }

    flagCtx.save();
    flagCtx.translate(-W * .08, -H * .006);
    flagCtx.rotate(.245);
    flagCtx.globalAlpha = .86;
    flagCtx.imageSmoothingEnabled = true;
    flagCtx.imageSmoothingQuality = "high";
    flagCtx.drawImage(clothCanvas, 0, -clothCanvas.height * .07);
    flagCtx.restore();

    drawLowerSilk(state.reducedMotion ? 0 : time);

    if (!flagState.ready) {
      flagState.ready = true;
      flagCanvas.classList.add("is-ready");
      if (flagFallback) flagFallback.classList.add("is-hidden");
    }
  }

  /* ==========================================================================
     Сюрприз дня
     ========================================================================== */

  function currentDailyDate() {
    if (state.dailyDateOverride) return state.dailyDateOverride;
    return tashkentParts(getNowMs());
  }

  function refreshDaily() {
    const holiday = state.activeHoliday;
    if (!state.activeTheme || !holiday) return;
    const extras = holiday.dailyExtras;
    if (!Array.isArray(extras) || !extras.length) return;

    const date = currentDailyDate();
    const epochDay = Math.floor(Date.UTC(date.year, date.month, date.day) / 86400000);
    const index = state.dailyIndexOverride !== null
      ? state.dailyIndexOverride
      : epochDay;
    const extra = extras[((index % extras.length) + extras.length) % extras.length];
    const daily = state.activeTheme.querySelector("[data-daily]");
    if (!daily || !extra) return;

    daily.dataset.icon = extra.icon || "snowflake";
    const icon = daily.querySelector("[data-daily-icon]");
    if (icon) icon.setAttribute("href", `#icon-${extra.icon || "snowflake"}`);

    const dateLabel = daily.querySelector("[data-daily-date]");
    if (dateLabel && date.month >= 0 && date.month < 12) {
      setText(dateLabel, `${date.day} ${MONTHS_GENITIVE[date.month].toUpperCase()}`);
    }

    if (festivities) festivities.setDaily(extra, index);
    else {
      setText(daily.querySelector("[data-daily-title]"), extra.title || "");
      setText(daily.querySelector("[data-daily-text]"), extra.text || "");
    }

    scheduleMidnight();
  }

  function scheduleMidnight() {
    window.clearTimeout(state.midnightTimer);
    if (state.nowOverride) return;
    state.midnightTimer = window.setTimeout(() => {
      if (state.activeHoliday && state.activeHoliday.template === "new-year") {
        refreshDaily();
      }
      tickCountdown();
      scheduleMidnight();
    }, msUntilTashkentMidnight());
  }

  /* ==========================================================================
     Обратный отсчёт
     ========================================================================== */

  function computeCountdown() {
    const holiday = state.activeHoliday;
    const countdown = holiday && holiday.countdown;
    if (!countdown) return null;

    const actual = getNowMs();
    const parts = tashkentParts(actual);
    const hour = Number.isFinite(countdown.hour) ? countdown.hour : 0;
    const minute = Number.isFinite(countdown.minute) ? countdown.minute : 0;
    const celebrationDays = Number.isFinite(countdown.celebrationDays)
      ? countdown.celebrationDays
      : 0;

    let year = parts.year;
    let target = Date.UTC(year, countdown.month - 1, countdown.day, hour, minute, 0, 0) - OFFSET_MS;

    if (actual >= target) {
      const daysAfter = (actual - target) / 86400000;
      if (daysAfter < celebrationDays) {
        return { celebration: true, year, target, diff: 0 };
      }
      year += 1;
      target = Date.UTC(year, countdown.month - 1, countdown.day, hour, minute, 0, 0) - OFFSET_MS;
    }

    return {
      celebration: false,
      year,
      target,
      diff: Math.max(0, target - actual),
    };
  }

  function updateUnit(theme, unit, value) {
    const element = theme.querySelector(`[data-unit="${unit}"]`);
    if (!element) return;
    const text = String(value).padStart(2, "0");
    if (element.textContent === text) return;
    element.textContent = text;
    if (!state.reducedMotion && !state.paused && typeof element.animate === "function") {
      element.animate([
        { opacity: .65, transform: "translateY(3px)" },
        { opacity: 1, transform: "translateY(0)" },
      ], { duration: 220, easing: "ease-out" });
    }
  }

  function updateUnitLabel(theme, unit, value) {
    const element = theme.querySelector(`[data-label="${unit}"]`);
    if (element) setText(element, plural(value, UNIT_FORMS[unit]));
  }

  function tickCountdown() {
    const holiday = state.activeHoliday;
    const theme = state.activeTheme;
    if (!holiday || !theme || holiday.template !== "new-year") return;

    const info = computeCountdown();
    if (!info) return;

    state.celebration = info.celebration;
    theme.querySelectorAll("[data-newyear-year]").forEach((element) => {
      setText(element, info.year);
    });

    const countdown = theme.querySelector("[data-countdown]");
    const celebration = theme.querySelector("[data-celebration]");
    const note = theme.querySelector("[data-days-left]");

    if (info.celebration) {
      if (countdown) countdown.hidden = true;
      if (celebration) celebration.hidden = false;
      if (note) setText(note, "С Новым годом!");
      return;
    }

    if (countdown) countdown.hidden = false;
    if (celebration) celebration.hidden = true;

    const totalSeconds = Math.floor(info.diff / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    updateUnit(theme, "days", days);
    updateUnit(theme, "hours", hours);
    updateUnit(theme, "minutes", minutes);
    updateUnit(theme, "seconds", seconds);

    updateUnitLabel(theme, "days", days);
    updateUnitLabel(theme, "hours", hours);
    updateUnitLabel(theme, "minutes", minutes);
    updateUnitLabel(theme, "seconds", seconds);

    if (note) {
      let noteText;
      if (days >= 1) {
        noteText = `До Нового года ${days} ${plural(days, UNIT_FORMS.days)}`;
      } else if (hours >= 1) {
        noteText = `До Нового года ${hours} ${plural(hours, UNIT_FORMS.hours)}`;
      } else {
        noteText = "До Нового года считанные минуты";
      }
      setText(note, noteText);
    }
  }

  /* ==========================================================================
     Сцены
     ========================================================================== */

  function clearLeavingTimers() {
    state.scenes.forEach((scene) => {
      if (scene._leaveTimer) {
        window.clearTimeout(scene._leaveTimer);
        scene._leaveTimer = 0;
      }
    });
  }

  function activateScene(index, force = false) {
    if (!state.scenes.length) return;
    const next = Math.max(0, Math.min(state.scenes.length - 1, index));
    if (!force && next === state.currentScene) return;

    state.scenes.forEach((scene, sceneIndex) => {
      if (sceneIndex === next) {
        window.clearTimeout(scene._leaveTimer);
        scene._leaveTimer = 0;
        scene.classList.remove("is-leaving");
        scene.classList.add("is-active");
        scene.setAttribute("aria-hidden", "false");
      } else {
        if (scene.classList.contains("is-active")) {
          scene.classList.add("is-leaving");
          window.clearTimeout(scene._leaveTimer);
          scene._leaveTimer = window.setTimeout(() => {
            scene.classList.remove("is-leaving");
          }, 1100);
        }
        scene.classList.remove("is-active");
        scene.setAttribute("aria-hidden", "true");
      }
    });

    state.segments.forEach((segment, segmentIndex) => {
      segment.classList.toggle("is-active", segmentIndex === next);
      segment.classList.toggle("is-complete", segmentIndex < next);
    });

    state.currentScene = next;
    state.progressSegment = state.segments[next] || null;
    poster.dataset.scene = String(next);
    poster.dataset.sceneName = state.sceneNames[next] || String(next);

    clearConfetti();
    state.confettiDelay = state.activeHoliday.template === "new-year"
      && ["gifts", "snowman"].includes(state.sceneNames[next]) ? 1.2 : -1;
    updateProgress(0);
  }

  function updateProgress(progress) {
    // Локальная переменная меняет только один индикатор, а не всё дерево афиши.
    if (state.progressSegment) {
      state.progressSegment.style.setProperty("--scene-progress", progress.toFixed(4));
    }
  }

  function goToScene(index) {
    if (!state.scenes.length) return;
    const next = (index + state.scenes.length) % state.scenes.length;
    state.elapsed = next * state.sceneDuration;
    activateScene(next);
    updateProgress(0);
  }

  function updateScenes(dt) {
    if (!state.scenes.length) return;
    state.elapsed += dt * 1000;
    const total = state.sceneDuration * state.scenes.length;
    if (state.elapsed >= total) state.elapsed %= total;

    const next = Math.floor(state.elapsed / state.sceneDuration) % state.scenes.length;
    if (next !== state.currentScene) activateScene(next);

    const progress = (state.elapsed % state.sceneDuration) / state.sceneDuration;
    updateProgress(progress);
  }

  /* ==========================================================================
     Переключение афиши
     ========================================================================== */

  function setHoliday(id, options = {}) {
    const holiday = findHoliday(id)
      || findHoliday(config.defaultHoliday)
      || config.holidays[0];
    if (!holiday) return;

    const changed = !state.activeHoliday || state.activeHoliday.id !== holiday.id;
    clearLeavingTimers();
    state.activeHoliday = holiday;
    poster.dataset.holiday = holiday.id;
    poster.dataset.theme = holiday.template || "ceremonial";
    document.title = holiday.documentTitle || holiday.name || document.title;

    themes.forEach((theme) => {
      const isActive = theme.dataset.holiday === holiday.id;
      theme.hidden = !isActive;
      theme.classList.toggle("is-active", isActive);
      theme.classList.toggle("is-entering", isActive && changed);
    });

    const theme = themes.find((item) => item.dataset.holiday === holiday.id);
    if (!theme) return;

    state.activeTheme = theme;
    festivities?.setActive(holiday.template === "new-year");
    state.scenes = Array.from(theme.querySelectorAll(".scene"));
    state.segments = Array.from(theme.querySelectorAll(".progress-segment"));
    state.sceneDuration = holiday.sceneDuration || 10000;
    state.sceneNames = sceneNamesFor(holiday);

    state.scenes.forEach((scene) => scene.classList.remove("is-leaving"));

    state.currentScene = -1;
    let sceneIndex = Number.isInteger(options.sceneIndex) ? options.sceneIndex : 0;
    sceneIndex = Math.max(0, Math.min(state.scenes.length - 1, sceneIndex));
    state.elapsed = sceneIndex * state.sceneDuration;
    activateScene(sceneIndex, true);
    updateProgress(0);

    if (holiday.template === "new-year") {
      state.celebration = false;
      refreshDaily();
      tickCountdown();
    } else {
      state.celebration = false;
    }

    resizeCanvases();
    state.paintElapsed = 0;
    updateOperator();
    syncPause();
  }

  /* ==========================================================================
     Меню оператора
     ========================================================================== */

  let operatorLastFocus = null;

  function buildOperator() {
    if (!operatorOptions) return;
    operatorOptions.textContent = "";

    config.holidays.forEach((holiday, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.holiday = holiday.id;

      const name = document.createElement("strong");
      name.textContent = holiday.name || holiday.id;
      const meta = document.createElement("small");
      meta.textContent = holiday.schedule
        ? `${holiday.schedule.from.replace("-", ".")} — ${holiday.schedule.to.replace("-", ".")}`
        : `${index + 1}`;
      button.append(name, meta);

      button.addEventListener("click", () => {
        state.autoMode = false;
        writeStore("afisha:holiday", holiday.id);
        setHoliday(holiday.id);
        closeOperator();
      });
      operatorOptions.appendChild(button);
    });

    const autoButton = document.createElement("button");
    autoButton.type = "button";
    autoButton.dataset.auto = "true";
    const autoName = document.createElement("strong");
    autoName.textContent = "По расписанию";
    const autoMeta = document.createElement("small");
    autoMeta.textContent = "AUTO";
    autoButton.append(autoName, autoMeta);
    autoButton.addEventListener("click", () => {
      state.autoMode = true;
      writeStore("afisha:holiday", "auto");
      setHoliday(resolveScheduledHoliday().id);
      closeOperator();
    });
    operatorOptions.appendChild(autoButton);
  }

  function updateOperator() {
    if (!operatorOptions) return;
    Array.from(operatorOptions.children).forEach((button) => {
      const active = state.autoMode
        ? button.dataset.auto === "true"
        : button.dataset.holiday === (state.activeHoliday && state.activeHoliday.id);
      button.classList.toggle("is-active", active);
    });
    updateOperatorMeta();
  }

  function updateOperatorMeta() {
    if (!operatorMeta) return;
    const holiday = state.activeHoliday;
    if (!holiday) {
      operatorMeta.textContent = "";
      return;
    }
    const parts = tashkentParts(getNowMs());
    const hours = String(parts.hours).padStart(2, "0");
    const minutes = String(parts.minutes).padStart(2, "0");
    const date = `${parts.day} ${MONTHS_GENITIVE[parts.month]} ${parts.year}, ${hours}:${minutes}`;
    const mode = state.autoMode ? " · авто по расписанию" : "";
    const pause = state.manualPause ? " · пауза" : "";
    operatorMeta.textContent =
      `${holiday.name} · ${date} · ${config.timezoneName || "Asia/Tashkent"}${mode}${pause}`;
  }

  function openOperator() {
    if (!operator) return;
    operator.hidden = false;
    updateOperator();
    operatorLastFocus = document.activeElement;
    const active = operatorOptions
      ? (operatorOptions.querySelector(".is-active") || operatorOptions.querySelector("button"))
      : null;
    if (active) active.focus();
  }

  function closeOperator() {
    if (!operator || operator.hidden) return;
    operator.hidden = true;
    if (operatorLastFocus && typeof operatorLastFocus.focus === "function") {
      operatorLastFocus.focus();
    }
    operatorLastFocus = null;
  }

  function toggleOperator() {
    if (!operator) return;
    if (operator.hidden) openOperator();
    else closeOperator();
  }

  /* ==========================================================================
     Пауза и полноэкранный режим
     ========================================================================== */

  function syncPause() {
    state.paused = state.manualPause || document.hidden;
    poster.dataset.paused = String(state.paused);
    state.lastFrame = performance.now();
    for (const particle of confettiParticles) {
      if (state.paused) particle.animation.pause();
      else particle.animation.play();
    }
    festivities?.setPaused(state.paused);
    updateOperatorMeta();
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Киоск-браузеры могут управлять полным экраном самостоятельно.
    }
  }

  /* ==========================================================================
     Клавиатура
     ========================================================================== */

  function handleKeydown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.code === "KeyM") {
      event.preventDefault();
      toggleOperator();
      return;
    }
    if (event.code === "Escape") {
      if (operator && !operator.hidden) {
        event.preventDefault();
        closeOperator();
      }
      return;
    }
    if (operator && !operator.hidden) return;
    if (event.repeat) return;

    if (event.code === "Space") {
      event.preventDefault();
      state.manualPause = !state.manualPause;
      syncPause();
      return;
    }
    if (event.code === "ArrowRight") {
      event.preventDefault();
      goToScene(state.currentScene + 1);
      return;
    }
    if (event.code === "ArrowLeft") {
      event.preventDefault();
      goToScene(state.currentScene - 1);
      return;
    }
    if (event.code === "KeyF") {
      event.preventDefault();
      toggleFullscreen();
      return;
    }
    if (/^Digit[1-9]$/.test(event.code)) {
      const index = Number(event.code.slice(5)) - 1;
      const holiday = config.holidays[index];
      if (holiday) {
        event.preventDefault();
        state.autoMode = false;
        writeStore("afisha:holiday", holiday.id);
        setHoliday(holiday.id);
      }
    }
  }

  /* ==========================================================================
     Главный цикл
     ========================================================================== */

  function frame(now) {
    const rawDelta = (now - state.lastFrame) / 1000;
    state.lastFrame = now;
    const delta = Math.min(Math.max(rawDelta, 0), .1);
    const paused = state.manualPause || document.hidden;

    if (paused !== state.paused) {
      state.paused = paused;
      poster.dataset.paused = String(paused);
      festivities?.setPaused(paused);
    }
    if (!paused) {
      updateScenes(delta);
      if (!state.reducedMotion) {
        state.animationTime += delta;
        state.paintElapsed += delta;
        if (state.confettiDelay >= 0) {
          state.confettiDelay -= delta;
          if (state.confettiDelay < 0) launchConfetti();
        }
      }
    }
    if (!state.activeHoliday) {
      window.requestAnimationFrame(frame);
      return;
    }

    const isNewYear = state.activeHoliday.template === "new-year";
    const ready = isNewYear ? ny.ready : flagState.ready;
    const freeze = state.reducedMotion;
    const shouldDraw = state.needsPaint || !ready || (!paused && !freeze);

    if (isNewYear) {
      if (!paused && !freeze) {
        updateNewYearParticles(delta, state.animationTime);
        festivities?.update(delta, state.celebration);
      }
      // Один рисунок на каждый requestAnimationFrame: без пропусков 30/60 Гц
      // и без потери dt между рисунками. При паузе время также останавливается.
      if (shouldDraw) drawNewYear(state.animationTime);
      state.needsPaint = false;
    } else if (shouldDraw && (state.needsPaint || !ready || state.paintElapsed >= 1 / 30 - .0005)) {
      drawFlag(state.animationTime, paused || freeze ? 0 : state.paintElapsed);
      state.paintElapsed = Math.max(0, state.paintElapsed - 1 / 30);
      state.needsPaint = false;
    }

    window.requestAnimationFrame(frame);
  }

  /* ==========================================================================
     Инициализация
     ========================================================================== */

  function init() {
    buildOperator();
    makeParticles();
    buildNewYearObjects();
    fitPoster();

    try {
      const outline = document.getElementById("country-outline");
      if (outline) {
        poster.style.setProperty("--map-perimeter", outline.getTotalLength().toFixed(0));
      }
    } catch {
      // Карта не критична для остальных сцен.
    }

    const stored = readStore("afisha:holiday");
    const urlHoliday = params.get("holiday");
    const foundUrlHoliday = findHoliday(urlHoliday);
    let initialId;

    if (foundUrlHoliday) {
      initialId = foundUrlHoliday.id;
      state.autoMode = false;
    } else if (params.get("auto") === "1" || stored === "auto") {
      state.autoMode = true;
      initialId = resolveScheduledHoliday().id;
    } else {
      const storedHoliday = findHoliday(stored);
      const defaultHoliday = findHoliday(config.defaultHoliday);
      initialId = (storedHoliday && storedHoliday.id)
        || (defaultHoliday && defaultHoliday.id)
        || config.holidays[0].id;
    }

    const initialHoliday = findHoliday(initialId) || config.holidays[0];
    const names = sceneNamesFor(initialHoliday);
    let sceneIndex = 0;
    const rawScene = params.get("scene");

    if (rawScene !== null) {
      const numeric = Number(rawScene);
      if (Number.isInteger(numeric) && numeric >= 0) {
        sceneIndex = numeric;
      } else {
        const named = names.findIndex((name) => name.toLowerCase() === rawScene.toLowerCase());
        if (named >= 0) sceneIndex = named;
      }
    }

    setHoliday(initialHoliday.id, { sceneIndex });
    state.countdownTimer = window.setInterval(tickCountdown, 500);
    syncPause();
    scheduleMidnight();
    window.requestAnimationFrame(frame);
  }

  /* ==========================================================================
     События
     ========================================================================== */

  window.addEventListener("resize", fitPoster, { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", fitPoster, { passive: true });
  }
  document.addEventListener("visibilitychange", syncPause);
  document.addEventListener("keydown", handleKeydown);

  if (display) display.addEventListener("dblclick", toggleFullscreen);
  if (operator) {
    operator.querySelectorAll("[data-operator-close]").forEach((element) => {
      element.addEventListener("click", closeOperator);
    });
  }

  if (typeof motionQuery.addEventListener === "function") {
    motionQuery.addEventListener("change", (event) => {
      state.reducedMotion = event.matches;
      if (event.matches) clearConfetti();
      festivities?.setReducedMotion(event.matches);
      state.needsPaint = true;
    });
  }

  flagImage.addEventListener("load", () => {
    buildClothSurface();
    state.needsPaint = true;
  });
  flagImage.addEventListener("error", () => {
    if (flagFallback) flagFallback.classList.remove("is-hidden");
  });
  flagImage.src = "./assets/flag.svg";

  init();
})();
