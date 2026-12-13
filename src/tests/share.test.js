const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const app = fs.readFileSync(path.join(__dirname, "../static/app.js"), "utf8");

class Element {
  constructor() {
    this.listeners = {};
    this.children = [];
    this.classList = { add() {}, remove() {} };
    this.dataset = {};
    this.value = "";
    this.hidden = false;
  }
  set innerHTML(value) {
    this.html = value;
    this.children = [];
  }
  addEventListener(event, callback) {
    this.listeners[event] = callback;
  }
  appendChild(child) {
    this.children.push(child);
  }
  setAttribute(name, value) {
    this[name] = value;
  }
  querySelector(selector) {
    this.elements ||= {};
    return (this.elements[selector] ||= new Element());
  }
  querySelectorAll() {
    return [];
  }
}

async function loadApp({ search = "", share, clipboard } = {}) {
  const elements = {};
  const document = {
    body: new Element(),
    getElementById(id) {
      return (elements[id] ||= new Element());
    },
    querySelector() {
      return new Element();
    },
    querySelectorAll() {
      return [];
    },
    createElement() {
      return new Element();
    },
    addEventListener(event, callback) {
      if (event === "DOMContentLoaded") callback();
    },
  };
  const activities = {
    "Chess & Games": {
      description: "Play games",
      schedule: "Monday",
      max_participants: 10,
      participants: ["student@example.com"],
    },
    "Art Club": {
      description: "Make art",
      schedule: "Tuesday",
      max_participants: 10,
      participants: [],
    },
  };
  const requests = [];
  vm.runInNewContext(app, {
    document,
    window: {
      location: {
        origin: "https://school.example",
        pathname: "/static/index.html",
        search,
      },
      addEventListener() {},
    },
    navigator: { share, clipboard },
    localStorage: { getItem() { return null; } },
    fetch: async (url) => {
      requests.push(url);
      return { json: async () => activities };
    },
    URL,
    URLSearchParams,
    console: { error() {} },
    setTimeout() {},
  });
  await new Promise(setImmediate);
  return { elements, requests };
}

test("sharing sends only the selected title and clean activity URL after a click", async () => {
  const shares = [];
  const copies = [];
  const { elements, requests } = await loadApp({
    search: "?token=private&activity=Chess+%26+Games",
    share: async (data) => shares.push(data),
    clipboard: { writeText: async (text) => copies.push(text) },
  });
  assert.equal(elements["activity-search"].value, "Chess & Games");
  assert.equal(elements["activities-list"].children.length, 1);
  assert.deepEqual(requests, ["/activities"]);
  assert.equal(shares.length, 0);
  assert.equal(copies.length, 0);

  const card = elements["activities-list"].children[0];
  await card.querySelector(".share-button").listeners.click();
  await card.querySelector(".copy-link-button").listeners.click();
  const url = "https://school.example/static/index.html?activity=Chess+%26+Games";
  assert.equal(JSON.stringify(shares), JSON.stringify([{ title: "Chess & Games", url }]));
  assert.deepEqual(copies, [`Chess & Games\n${url}`]);
});

test("copy remains available without device sharing and reports failures", async () => {
  const { elements } = await loadApp({
    clipboard: { writeText: async () => { throw new Error("Permission denied"); } },
  });
  const card = elements["activities-list"].children[0];
  assert.equal(card.querySelector(".share-button").hidden, true);
  await card.querySelector(".copy-link-button").listeners.click();
  assert.match(elements.message.textContent, /Unable to copy/);
});

test("a cancelled share is quiet; other share failures are reported", async () => {
  let error = Object.assign(new Error("Cancelled"), { name: "AbortError" });
  const { elements } = await loadApp({ share: async () => { throw error; } });
  const button = elements["activities-list"].children[0].querySelector(".share-button");
  await button.listeners.click();
  assert.equal(elements.message.textContent, undefined);
  error = new Error("Unavailable");
  await button.listeners.click();
  assert.match(elements.message.textContent, /Unable to share/);
});
