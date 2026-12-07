(() => {
  "use strict";

  const TAU = Math.PI * 2;
  const SALUTE_WIDTH = 360;
  const SALUTE_HEIGHT = 500;
  const ROCKET_DURATION = .78;
  const COLORS = ["#ffe5a0", "#ff9bab", "#8ff0cf", "#b4dfff", "#e1b4ff"];
  const DEFAULT_GREETINGS = [
    { icon: "heart", title: "Счастья в новом году!", text: "Пусть дома всегда ждут тепло, улыбки и самые любимые люди." },
    { icon: "star", title: "Пусть мечты сбываются!", text: "Желаем добрых новостей, ярких открытий и маленького чуда каждый день." },
    { icon: "gift", title: "С Новым годом!", text: "Пусть новый год подарит больше поводов обнимать близких и радоваться жизни." },
  ];

  const random = (min, max) => min + Math.random() * (max - min);
  const positive = (value, fallback, minimum = .1) => Number.isFinite(value) && value >= minimum ? value : fallback;
  const interval = (value, fallback) => Array.isArray(value)
    && value.length === 2 && value.every((part) => Number.isFinite(part) && part > 0)
    && value[1] >= value[0] ? value : fallback;

  // Классический скрипт: работает и через file://, без модулей и зависимостей.
  window.createNewYearFestivities = ({ root, config = {}, reducedMotion = false, paused = false }) => {
    if (!root) return null;

    const santa = root.querySelector("[data-santa]");
    const fireworks = root.querySelector("[data-fireworks]");
    const daily = root.querySelector("[data-daily]");
    const message = root.querySelector("[data-daily-message]");
    const title = root.querySelector("[data-daily-title]");
    const text = root.querySelector("[data-daily-text]");
    const icon = root.querySelector("[data-daily-icon]");
    const shine = root.querySelector("[data-daily-shine]");
    const pages = root.querySelector("[data-daily-pages]");
    const santaConfig = config.santa || {};
    const fireworkConfig = config.fireworks || {};
    const greetingConfig = config.greetings || {};
    const santaInterval = interval(santaConfig.interval, [28, 42]);
    const fireworkInterval = interval(fireworkConfig.interval, [18, 28]);
    const celebrationInterval = interval(fireworkConfig.celebrationInterval, [8, 13]);
    const messageInterval = positive(greetingConfig.interval, 9, 5);
    const greetings = Array.isArray(greetingConfig.messages) && greetingConfig.messages.length
      ? greetingConfig.messages.filter((entry) => entry && typeof entry.title === "string" && typeof entry.text === "string")
      : DEFAULT_GREETINGS;

    const animations = new Set();
    const flightAnimations = new Set();
    const salutes = new Set();
    const messageAnimations = new Set();
    let active = false;
    let isPaused = paused;
    let isReduced = reducedMotion;
    let layout = "portrait";
    let width = 1080;
    let height = 1920;
    let renderScale = 1;
    let nextFlight = positive(santaConfig.firstDelay, 4);
    let nextFirework = positive(fireworkConfig.firstDelay, 8);
    let nextMessage = messageInterval;
    let flightNumber = 0;
    let flightRunning = false;
    let skyVersion = 0;
    let queuedBursts = [];
    let sequence = [];
    let messageIndex = 0;
    let messageVersion = 0;
    let messageChanging = false;

    function animate(element, keyframes, timing, group, complete) {
      if (!element || typeof element.animate !== "function") {
        if (complete) complete();
        return;
      }
      const animation = element.animate(keyframes, { fill: "both", ...timing });
      animations.add(animation);
      group.add(animation);
      animation.finished.then(() => {
        animations.delete(animation);
        group.delete(animation);
        if (complete) complete();
        animation.cancel();
      }).catch(() => {
        // Смена темы, ориентации и reduced-motion штатно отменяют эффекты.
        animations.delete(animation);
        group.delete(animation);
      });
      if (isPaused) animation.pause();
    }

    function cancel(group) {
      for (const animation of group) {
        animations.delete(animation);
        animation.cancel();
      }
      group.clear();
    }

    function clearSky() {
      skyVersion += 1;
      cancel(flightAnimations);
      salutes.clear();
      queuedBursts = [];
      flightRunning = false;
      if (santa) santa.hidden = true;
      if (fireworks) fireworks.replaceChildren();
    }

    function flySanta() {
      if (!santa || flightRunning || santaConfig.enabled === false) return;
      flightRunning = true;
      const version = skyVersion;
      const returning = flightNumber % 2 === 1;
      const lowerRoute = flightNumber % 3 === 1;
      const trainWidth = layout === "landscape" ? 650 : 620;
      const baseY = lowerRoute
        ? (layout === "landscape" ? 775 : 1628)
        : (layout === "landscape" ? 34 : 20);
      const duration = positive(santaConfig.flightDuration, 13, 4);
      const keyframes = [];
      for (let step = 0; step <= 80; step += 1) {
        const p = step / 80;
        const travel = returning ? 1 - p : p;
        const x = -trainWidth - 50 + (width + trainWidth + 100) * travel;
        const y = baseY + Math.sin(p * TAU) * 12 - Math.sin(p * Math.PI) * 22;
        const bank = Math.cos(p * TAU) * (returning ? -1.4 : 1.4);
        keyframes.push({
          offset: p,
          transform: `translate3d(${x}px, ${y}px, 0) rotate(${bank}deg)`,
          opacity: Math.min(1, p / .03, (1 - p) / .03),
        });
      }
      santa.dataset.direction = returning ? "left" : "right";
      santa.dataset.route = lowerRoute ? "lower" : "upper";
      santa.hidden = false;
      flightNumber += 1;
      animate(santa, keyframes, { duration: duration * 1000, easing: "linear" }, flightAnimations, () => {
        if (version !== skyVersion) return;
        santa.hidden = true;
        flightRunning = false;
        nextFlight = random(...santaInterval);
      });
    }

    function resizeSalute(salute) {
      salute.canvas.width = Math.round(SALUTE_WIDTH * renderScale);
      salute.canvas.height = Math.round(SALUTE_HEIGHT * renderScale);
    }

    // Всего три небольших полотна вместо 90 отдельных compositor-слоёв.
    function launchFirework(position, color) {
      if (!fireworks) return;
      if (salutes.size >= 3) {
        const oldest = salutes.values().next().value;
        oldest.canvas.remove();
        salutes.delete(oldest);
      }
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { alpha: true });
      if (!context) return;
      canvas.className = "ny-firework-canvas";
      canvas.dataset.phase = "rocket";
      canvas.style.cssText = `left:${position[0] * width - SALUTE_WIDTH / 2}px;top:${position[1] * height - 170}px`;
      const particles = Array.from({ length: 30 }, (_, index) => ({
        angle: index / 30 * TAU + random(-.045, .045),
        speed: random(105, 170) * (index % 3 === 0 ? .65 : 1),
        duration: random(2, 2.8),
        size: random(1.4, 2.3),
      }));
      const salute = { canvas, context, color, particles, age: 0 };
      resizeSalute(salute);
      salutes.add(salute);
      fireworks.appendChild(canvas);
    }

    function drawSalute(salute) {
      const ctx = salute.context;
      ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
      ctx.clearRect(0, 0, SALUTE_WIDTH, SALUTE_HEIGHT);
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = salute.color;
      ctx.strokeStyle = salute.color;
      ctx.lineCap = "round";
      const x = SALUTE_WIDTH / 2;
      const y = 170;
      if (salute.age < ROCKET_DURATION) {
        const p = salute.age / ROCKET_DURATION;
        const headY = y + 170 * (1 - p) ** 2;
        ctx.globalAlpha = Math.sin(p * Math.PI) * .85;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, headY);
        ctx.lineTo(x, headY + 24 * (1 - p));
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, headY, 2.3, 0, TAU);
        ctx.fill();
      } else {
        if (salute.canvas.dataset.phase !== "burst") salute.canvas.dataset.phase = "burst";
        const t = salute.age - ROCKET_DURATION;
        if (t < .85) {
          ctx.globalAlpha = .18 * (1 - t / .85);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(x, y, 8 + t * 95, 0, TAU);
          ctx.stroke();
        }
        for (const particle of salute.particles) {
          const p = t / particle.duration;
          if (p >= 1) continue;
          const radius = particle.speed * (1 - Math.exp(-t * 1.15)) / 1.15;
          const dx = Math.cos(particle.angle) * radius;
          const dy = Math.sin(particle.angle) * radius + 24 * t * t;
          const speed = particle.speed * Math.exp(-t * 1.15);
          ctx.globalAlpha = Math.min(1, t / .07) * Math.pow(1 - p, 1.2);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x + dx - Math.cos(particle.angle) * speed * .055, y + dy - (Math.sin(particle.angle) * speed + 48 * t) * .055);
          ctx.lineTo(x + dx, y + dy);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x + dx, y + dy, particle.size * (1 - p * .5), 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    function updateSalutes(dt) {
      for (const salute of salutes) {
        salute.age += dt;
        if (salute.age > ROCKET_DURATION + 2.8) {
          salute.canvas.remove();
          salutes.delete(salute);
        } else drawSalute(salute);
      }
    }

    function queueSalute(celebration) {
      const positions = layout === "landscape"
        ? [[.61, .18], [.9, .3], [.77, .4]]
        : [[.18, .36], [.82, .43], [.54, .55]];
      const colorOffset = Math.floor(Math.random() * COLORS.length);
      queuedBursts = positions.map((position, index) => ({
        position,
        color: COLORS[(index + colorOffset) % COLORS.length],
        delay: index * .65,
      }));
      nextFirework = random(...(celebration ? celebrationInterval : fireworkInterval));
    }

    function showMessage(entry, animated) {
      if (!entry || !message || !title || !text) return;
      cancel(messageAnimations);
      title.textContent = entry.title;
      text.textContent = entry.text;
      daily.dataset.icon = entry.icon || "gift";
      if (icon) icon.setAttribute("href", `#icon-${entry.icon || "gift"}`);
      if (pages) {
        Array.from(pages.children).forEach((page, index) => page.classList.toggle("is-active", index === messageIndex));
      }
      if (!animated || isPaused || isReduced || !active) return;

      title.replaceChildren();
      entry.title.split(/\s+/).forEach((word, index) => {
        if (index) title.appendChild(document.createTextNode(" "));
        const span = document.createElement("span");
        span.className = "ny-greeting-word";
        span.textContent = word;
        title.appendChild(span);
        animate(span, [
          { opacity: 0, transform: "translateY(10px) rotate(1deg)" },
          { opacity: 1, transform: "translateY(0) rotate(0deg)" },
        ], { duration: 600, delay: 90 + index * 75, easing: "cubic-bezier(.2, .7, .3, 1)" }, messageAnimations);
      });
      animate(message, [
        { opacity: 0, transform: "translateY(8px)" },
        { opacity: 1, transform: "translateY(0)" },
      ], { duration: 500, easing: "ease-out" }, messageAnimations);
      animate(text, [
        { opacity: 0, transform: "translateY(5px)" },
        { opacity: 1, transform: "translateY(0)" },
      ], { duration: 650, delay: 200, easing: "ease-out" }, messageAnimations);
      animate(shine, [
        { transform: "translateX(-120%)", opacity: 0 },
        { transform: "translateX(0)", opacity: .65, offset: .45 },
        { transform: "translateX(120%)", opacity: 0 },
      ], { duration: 1500, easing: "ease-in-out" }, messageAnimations);
    }

    function rotateMessage() {
      if (sequence.length < 2 || messageChanging) return;
      const version = ++messageVersion;
      messageChanging = true;
      animate(message, [
        { opacity: 1, transform: "translateY(0)" },
        { opacity: 0, transform: "translateY(-8px)" },
      ], { duration: 320, easing: "ease-in" }, messageAnimations, () => {
        if (version !== messageVersion || !active) return;
        messageIndex = (messageIndex + 1) % sequence.length;
        messageChanging = false;
        showMessage(sequence[messageIndex], true);
      });
    }

    return {
      fit(nextLayout, nextWidth, nextHeight, nextScale = 1) {
        const changed = layout !== nextLayout || width !== nextWidth || height !== nextHeight;
        if (changed) {
          clearSky();
          layout = nextLayout;
          width = nextWidth;
          height = nextHeight;
          nextFlight = 2;
        }
        const scale = Math.min(2, positive(nextScale, 1, .1));
        if (scale !== renderScale) {
          renderScale = scale;
          for (const salute of salutes) {
            resizeSalute(salute);
            drawSalute(salute);
          }
        }
      },

      setActive(value) {
        if (active === value) return;
        active = value;
        if (!active) {
          clearSky();
          messageVersion += 1;
          messageChanging = false;
          showMessage(sequence[messageIndex], false);
          cancel(messageAnimations);
        } else {
          nextFlight = positive(santaConfig.firstDelay, 4);
          nextFirework = positive(fireworkConfig.firstDelay, 8);
        }
      },

      setPaused(value) {
        isPaused = value;
        for (const animation of animations) {
          if (value) animation.pause();
          else animation.play();
        }
      },

      setReducedMotion(value) {
        isReduced = value;
        if (value) {
          clearSky();
          messageVersion += 1;
          messageChanging = false;
          cancel(messageAnimations);
          showMessage(sequence[messageIndex], false);
        }
      },

      setDaily(entry, seed = 0) {
        messageVersion += 1;
        messageChanging = false;
        messageIndex = 0;
        nextMessage = messageInterval;
        const offset = ((seed % Math.max(1, greetings.length)) + greetings.length) % Math.max(1, greetings.length);
        sequence = [entry, ...Array.from({ length: Math.min(3, greetings.length) }, (_, index) => greetings[(offset + index) % greetings.length])];
        if (pages) {
          pages.replaceChildren();
          sequence.forEach(() => pages.appendChild(document.createElement("i")));
        }
        showMessage(entry, true);
      },

      update(dt, celebration = false) {
        if (!active || isPaused || isReduced || !Number.isFinite(dt) || dt <= 0) return;
        updateSalutes(dt);
        if (!flightRunning && santaConfig.enabled !== false) {
          nextFlight -= dt;
          if (nextFlight <= 0) flySanta();
        }
        if (fireworkConfig.enabled !== false) {
          let burstDelta = dt;
          nextFirework -= dt;
          if (nextFirework <= 0 && !queuedBursts.length) {
            burstDelta = Math.min(dt, -nextFirework);
            queueSalute(celebration);
          }
          const ready = [];
          queuedBursts = queuedBursts.filter((queued) => {
            queued.delay -= burstDelta;
            if (queued.delay > 0) return true;
            ready.push(queued);
            return false;
          });
          ready.forEach((queued) => launchFirework(queued.position, queued.color));
        }
        nextMessage -= dt;
        if (nextMessage <= 0) {
          nextMessage = messageInterval;
          rotateMessage();
        }
      },
    };
  };
})();
