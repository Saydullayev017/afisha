import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../festivities.js", import.meta.url), "utf8");
const dailyEntry = { title: "Подарок сегодня", text: "Сегодняшнее пожелание.", icon: "snowflake" };
const greetings = [
  { title: "Счастья!", text: "Пожелание А.", icon: "heart" },
  { title: "Улыбок!", text: "Пожелание Б.", icon: "gift" },
  { title: "Чудес!", text: "Пожелание В.", icon: "star" },
];

class Animation {
  constructor(element, keyframes, timing) {
    this.element = element;
    this.keyframes = keyframes;
    this.timing = timing;
    this.playState = "running";
    this.finished = new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
  }
  pause() { this.playState = "paused"; }
  play() { this.playState = "running"; }
  finish() {
    if (this.playState !== "running") return;
    this.playState = "finished";
    this.resolve();
  }
  cancel() {
    const finished = this.playState === "finished";
    this.playState = "idle";
    if (!finished) this.reject(new Error("Animation cancelled"));
  }
}

class Element {
  constructor() {
    this.children = [];
    this.animations = [];
    this.dataset = {};
    this.style = {};
    this.attributes = new Map();
    this.classes = new Set();
    this.classList = {
      toggle: (name, value) => value ? this.classes.add(name) : this.classes.delete(name),
      contains: (name) => this.classes.has(name),
    };
  }
  set textContent(value) { this.value = value; this.replaceChildren(); }
  get textContent() { return this.children.length ? this.children.map((child) => child.textContent).join("") : this.value || ""; }
  appendChild(element) { this.children.push(element); element.parent = this; return element; }
  replaceChildren() { this.children.forEach((child) => { child.parent = null; }); this.children = []; }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getContext() {
    if (!this.context) this.context = {
      draws: 0,
      clearRect() { this.draws += 1; },
      setTransform() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
    };
    return this.context;
  }
  animate(keyframes, timing) {
    const animation = new Animation(this, keyframes, timing);
    this.animations.push(animation);
    return animation;
  }
}

function setup(options = {}) {
  const nodes = Object.fromEntries([
    "santa", "fireworks", "daily", "daily-message", "daily-title", "daily-text", "daily-icon", "daily-shine", "daily-pages",
  ].map((name) => [name, new Element()]));
  nodes.santa.hidden = true;
  const root = { querySelector: (selector) => nodes[selector.slice(6, -1)] };
  const document = {
    createElement: () => new Element(),
    createTextNode: (text) => ({ textContent: text }),
  };
  const math = Object.create(Math);
  math.random = () => .5;
  const context = vm.createContext({ window: {}, document, Math: math });
  vm.runInContext(source, context);
  const controller = context.window.createNewYearFestivities({
    root,
    config: { greetings: { interval: 9, messages: greetings }, ...options.config },
    reducedMotion: options.reducedMotion,
    paused: options.paused,
  });
  controller.fit("landscape", 1920, 1080);
  controller.setActive(true);
  controller.setDaily(dailyEntry, 1);
  return { nodes, controller };
}

const flush = async () => { for (let index = 0; index < 6; index += 1) await Promise.resolve(); };
const last = (element) => element.animations.at(-1);
async function rotate(controller, nodes) {
  controller.update(9.01);
  const exit = nodes["daily-message"].animations.findLast((animation) => animation.timing.duration === 320);
  exit.finish();
  await flush();
}

test("Пожелания сменяются по словам, не теряя ежедневный сюрприз", async () => {
  const { nodes, controller } = setup();
  assert.equal(nodes["daily-title"].textContent, dailyEntry.title);
  assert.equal(nodes["daily-pages"].children.length, 4);
  assert(nodes["daily-title"].children.some((child) => child.className === "ny-greeting-word"));
  assert.equal(nodes["daily-pages"].children[0].classList.contains("is-active"), true);
  await rotate(controller, nodes);
  assert.equal(nodes["daily-title"].textContent, "Улыбок!");
  assert.equal(nodes["daily-text"].textContent, "Пожелание Б.");
  assert.equal(nodes["daily-icon"].attributes.get("href"), "#icon-gift");
  assert.equal(nodes["daily-pages"].children[1].classList.contains("is-active"), true);
  await rotate(controller, nodes);
  assert.equal(nodes["daily-title"].textContent, "Чудес!");
  await rotate(controller, nodes);
  assert.equal(nodes["daily-title"].textContent, "Счастья!");
  await rotate(controller, nodes);
  assert.equal(nodes["daily-title"].textContent, dailyEntry.title);
  controller.setActive(false);
  await flush();
});

test("Смена даты отменяет незаконченный переход старого поздравления", async () => {
  const { nodes, controller } = setup();
  controller.update(9.1);
  const exit = last(nodes["daily-message"]);
  const tomorrow = { title: "Новый день", text: "Новое пожелание.", icon: "bell" };
  controller.setDaily(tomorrow, 2);
  exit.finish();
  await flush();
  assert.equal(nodes["daily-title"].textContent, tomorrow.title);
  assert.equal(nodes["daily-pages"].children[0].classList.contains("is-active"), true);
  controller.setActive(false);
  await flush();
});

test("Санта летит в обе стороны с паузой между пролётами", async () => {
  const { nodes, controller } = setup();
  controller.update(3.9);
  assert.equal(nodes.santa.hidden, true);
  controller.update(.2);
  assert.equal(nodes.santa.hidden, false);
  assert.equal(nodes.santa.dataset.direction, "right");
  const flight = last(nodes.santa);
  assert.equal(flight.timing.duration, 13000);
  assert.equal(flight.keyframes.length, 81);
  assert.match(flight.keyframes[0].transform, /translate3d\(-700px/);
  assert.match(flight.keyframes.at(-1).transform, /translate3d\(1970px/);
  controller.setPaused(true);
  assert.equal(flight.playState, "paused");
  controller.update(100);
  assert.equal(nodes.santa.animations.length, 1);
  controller.setPaused(false);
  flight.finish();
  await flush();
  assert.equal(nodes.santa.hidden, true);
  controller.update(34.9);
  assert.equal(nodes.santa.hidden, true);
  controller.update(.2);
  assert.equal(nodes.santa.dataset.direction, "left");
  assert.equal(nodes.santa.dataset.route, "lower");
  assert.match(last(nodes.santa).keyframes[0].transform, /translate3d\(1970px/);
  controller.setActive(false);
  await flush();
});

test("Салют — три последовательных запуска с ограниченным числом искр и очисткой", async () => {
  const { nodes, controller } = setup({ config: { santa: { enabled: false } } });
  controller.update(8.01);
  assert.equal(nodes.fireworks.children.length, 1);
  controller.update(.65);
  assert.equal(nodes.fireworks.children.length, 2);
  controller.update(.65);
  assert.equal(nodes.fireworks.children.length, 3);
  controller.update(.8);
  assert.equal(nodes.fireworks.children.length, 3);
  assert(nodes.fireworks.children.every((canvas) => canvas.dataset.phase === "burst"));
  assert(nodes.fireworks.children.every((canvas) => canvas.context.draws > 0));
  controller.fit("landscape", 1920, 1080, 2);
  assert(nodes.fireworks.children.every((canvas) => canvas.width === 720 && canvas.height === 1000));
  controller.update(3.6);
  assert.equal(nodes.fireworks.children.length, 0);
  controller.setActive(false);
  await flush();
});

test("Незавершённые салюты удаляются при смене ориентации", async () => {
  const { nodes, controller } = setup();
  controller.update(8.1);
  controller.fit("portrait", 1080, 1920);
  await flush();
  assert.equal(nodes.fireworks.children.length, 0);
  assert.equal(nodes.santa.hidden, true);
  controller.setActive(false);
  await flush();
});

test("Даже частое расписание не создаёт больше трёх локальных полотен", async () => {
  const { nodes, controller } = setup({ config: {
    santa: { enabled: false },
    fireworks: { firstDelay: .1, interval: [.1, .1] },
  } });
  for (let index = 0; index < 40; index += 1) {
    controller.update(.1);
    assert(nodes.fireworks.children.length <= 3);
  }
  controller.setActive(false);
  assert.equal(nodes.fireworks.children.length, 0);
  await flush();
});

test("Reduced motion и смена праздника выключают все новые движения", async () => {
  const { nodes, controller } = setup();
  controller.update(8.1);
  assert.equal(nodes.santa.hidden, false);
  assert.equal(nodes.fireworks.children.length, 1);
  controller.setReducedMotion(true);
  controller.update(300);
  await flush();
  assert.equal(nodes.santa.hidden, true);
  assert.equal(nodes.fireworks.children.length, 0);
  assert.equal(nodes["daily-title"].textContent, dailyEntry.title);
  assert.equal(nodes["daily-title"].children.length, 0);
  controller.setReducedMotion(false);
  controller.setActive(false);
  controller.update(300);
  assert.equal(nodes.santa.hidden, true);
  assert.equal(nodes.fireworks.children.length, 0);
  await flush();
});

test("На паузе поздравления и таймеры не запускаются", async () => {
  const { nodes, controller } = setup({ paused: true });
  controller.update(300);
  assert.equal(nodes.santa.hidden, true);
  assert.equal(nodes.fireworks.children.length, 0);
  assert.equal(nodes["daily-title"].textContent, dailyEntry.title);
  assert.equal(nodes["daily-message"].animations.length, 0);
  controller.setPaused(false);
  controller.update(4.1);
  assert.equal(nodes.santa.hidden, false);
  controller.setActive(false);
  await flush();
});
