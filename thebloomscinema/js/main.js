import { renderDiagram } from "./diagramView.js";

function getColorByCategory(cat) {
  switch (cat) {
    case "Bloom":
      return "#e60026";
    case "Blooming Organisms":
      return "#f28c8c";
    case "Human and Nonhuman Agencies":
      return "#f57c00";
    case "Environmental Conditions":
      return "#795548";
    case "Technology":
      return "#757575";
    case "Capital":
      return "#1565c0";
    case "Speculation":
      return "#7b1fa2";
    case "Value":
      return "#43a047";
    case "Labor":
      return "#ec407a";
    default:
      return "#000000";
  }
}

let navigationMode = "manual";
let visibleNodes = [];
let visibleLinks = [];
let currentLinkKey = null;
let diagram = null;
let recentVisitedLinks = [];
let voiceEnabled = false;
let paused = false;
let nextTimer = null;
let currentNarrationText = "";
let currentTargetId = null;
let currentTargetCategory = null;
let visitToken = 0;
let uiHideTimer = null;
let screeningStarted = false;
let openingPhase = 0;
let openingAdvancing = false;

const SPECULATION_BLACKOUT_MS = 850;
const UI_HIDE_DELAY_MS = 3000;
const TITLE_FADE_MS = 450;

const navToggle = document.getElementById("modeToggle");
const modeLabel = document.getElementById("modeLabel");
const dock = document.getElementById("diagramDock");
const mapButton = document.getElementById("mapButton");
const fullscreenButton = document.getElementById("fullscreenButton");
const openingSequence = document.getElementById("openingSequence");
const openingContent = document.getElementById("openingContent");
const openingTitle = document.getElementById("openingTitle");
const openingCredit = document.getElementById("openingCredit");
const transitionOverlay = document.getElementById("transitionOverlay");
const captionElement = document.getElementById("caption");
const imageElement = document.getElementById("cinemaImage");

function cancelAdvance() {
  clearTimeout(nextTimer);
  nextTimer = null;
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getReadingDuration(text) {
  const words = (text.match(/\S+/g) || []).length;
  const pace = 165;
  return Math.max(5000, Math.min(55000, (words / pace) * 60000 + 2200));
}

function scheduleAdvance(text, targetId, token) {
  cancelAdvance();
  if (paused || navigationMode !== "random") return;
  nextTimer = setTimeout(() => {
    if (token === visitToken && !paused && navigationMode === "random") {
      onNarrationEnd(targetId);
    }
  }, getReadingDuration(text));
}

function setPaused(value) {
  paused = value;
  cancelAdvance();
  if (paused) {
    speechSynthesis.cancel();
  } else if (currentNarrationText && navigationMode === "random") {
    if (voiceEnabled) narrateText(currentNarrationText);
    scheduleAdvance(currentNarrationText, currentTargetId, visitToken);
  }
}

function toggleMap(force) {
  const open = force ?? !dock.classList.contains("open");
  dock.classList.toggle("open", open);
  mapButton.setAttribute("aria-expanded", String(open));
  if (open) showUI();
}

function showUI() {
  dock.classList.add("ui-visible");
  resetUIHideTimer();
}

function hideUI() {
  if (!screeningStarted) return;
  if (dock.classList.contains("open")) return;
  dock.classList.remove("ui-visible");
}

function resetUIHideTimer() {
  clearTimeout(uiHideTimer);
  if (!screeningStarted) return;
  uiHideTimer = setTimeout(() => {
    hideUI();
  }, UI_HIDE_DELAY_MS);
}

function bindUIWakeEvents() {
  ["mousemove", "mousedown", "touchstart", "keydown"].forEach(eventName => {
    document.addEventListener(eventName, () => {
      if (!screeningStarted) return;
      dock.classList.add("ui-visible");
      resetUIHideTimer();
    }, { passive: true });
  });

  dock.addEventListener("mouseenter", () => {
    dock.classList.add("open");
    showUI();
  });

  dock.addEventListener("mouseleave", () => {
    dock.classList.remove("open");
    resetUIHideTimer();
  });
}

mapButton.addEventListener("click", () => toggleMap());
fullscreenButton.addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
});

document.addEventListener("keydown", (event) => {
  if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;

  if (!screeningStarted && openingSequence.classList.contains("active")) {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      advanceOpeningSequence();
    }
    return;
  }

  if (!screeningStarted) return;
  if (event.code === "Space" && navigationMode === "random") {
    event.preventDefault();
    setPaused(!paused);
  }
  if (event.key.toLowerCase() === "m") toggleMap();
  if (event.key.toLowerCase() === "f") fullscreenButton.click();
  if (event.key === "Escape") toggleMap(false);
});

function narrateText(text, onEnd) {
  speechSynthesis.cancel();
  if (!voiceEnabled || paused || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.onend = onEnd || null;
  u.onerror = (e) => console.error("TTS error:", e);
  speechSynthesis.speak(u);
}

function updateDiagram(linkKey, shouldCenter = true) {
  const [, targetId] = linkKey.split("->").map((s) => s.trim());

  const nextIds = visibleLinks
    .filter((l) => {
      const src = typeof l.source === "object" ? l.source.id : l.source;
      return src === targetId && l.narration;
    })
    .map(
      (l) => `${typeof l.source === "object" ? l.source.id : l.source} -> ${typeof l.target === "object" ? l.target.id : l.target}`
    );

  if (!diagram) {
    diagram = renderDiagram(
      { nodes: visibleNodes, links: visibleLinks },
      {
        containerId: "#diagram",
        zoomExtent: 3,
        showLabels: true,
        directed: true,
        colorByCategory: true,
        nodeRadius: 8,
        arrowSize: 4,
        arrowOffset: 10,
        maxCurveOffset: 50,
        currentLinkId: linkKey,
        subsequentIds: nextIds,
        shouldCenter: navigationMode === "random"
      }
    );
  } else {
    window._diagramInstance.updateLinks(linkKey, nextIds, shouldCenter);
  }

  currentLinkKey = linkKey;
}

function clearManualNextNodes() {
  d3.selectAll(".manual-next-node")
    .classed("manual-next-node", false)
    .style("cursor", null)
    .on("pointerdown", null)
    .on("pointerup", null);
}

function showManualNextNodes(sourceId) {
  clearManualNextNodes();

  visibleLinks
    .filter((l) => {
      const src = typeof l.source === "object" ? l.source.id : l.source;
      return src === sourceId && l.narration;
    })
    .forEach((l) => {
      const tgtId = typeof l.target === "object" ? l.target.id : l.target;
      let pointerDownTime = 0;

      d3.select(`#node-${tgtId}`)
        .classed("manual-next-node", true)
        .style("cursor", "pointer")
        .on("pointerdown", function () {
          pointerDownTime = Date.now();
        })
        .on("pointerup", function (event) {
          const delta = Date.now() - pointerDownTime;
          if (delta < 300) {
            event.stopPropagation();
            const nodeId = this.id.replace(/^node-/, "");
            const newLinkKey = `${sourceId} -> ${nodeId}`;
            speechSynthesis.cancel();
            narrateLink(newLinkKey);
          }
        });
    });
}

function findLinkObject(linkKey) {
  return visibleLinks.find((l) => {
    const src = typeof l.source === "object" ? l.source.id : l.source;
    const tgt = typeof l.target === "object" ? l.target.id : l.target;
    return src === linkKey.split("->")[0].trim() && tgt === linkKey.split("->")[1].trim();
  });
}

function findTargetNode(linkKey) {
  const targetId = linkKey.split("->")[1].trim();
  return visibleNodes.find(n => n.id === targetId) || null;
}

function updateCinemaByLinkObject(linkObj) {
  if (!linkObj) return;
  const imageUrl = `./img/${linkObj.id}.jpg`;
  imageElement.onerror = () => {
    imageElement.src = "./img/default.jpg";
  };
  imageElement.classList.add("changing");
  imageElement.onload = () => imageElement.classList.remove("changing");
  imageElement.src = imageUrl;
  captionElement.textContent = linkObj.narration || "";
}

async function runCategoryTransition(nodeCategory) {
  if (nodeCategory !== "Speculation") return;
  transitionOverlay.classList.add("active");
  await delay(SPECULATION_BLACKOUT_MS);
  transitionOverlay.classList.remove("active");
}

async function narrateLink(linkKey) {
  const linkObj = findLinkObject(linkKey);
  if (!linkObj || !linkObj.narration) {
    console.warn("[narrateLink] No narration for", linkKey);
    return;
  }

  const targetNode = findTargetNode(linkKey);
  const targetCategory = targetNode?.category || null;

  speechSynthesis.cancel();
  cancelAdvance();
  visitToken++;

  await runCategoryTransition(targetCategory);

  updateCinemaByLinkObject(linkObj);
  updateDiagram(linkKey, navigationMode === "random");

  const [, targetId] = linkKey.split("->").map((s) => s.trim());
  currentTargetId = targetId;
  currentTargetCategory = targetCategory;

  if (navigationMode === "manual") {
    showManualNextNodes(targetId);
  }

  recentVisitedLinks.push(linkKey);
  if (recentVisitedLinks.length > 45) recentVisitedLinks.shift();

  d3.selectAll(".link").classed("visited", function (d) {
    const src = typeof d.source === "object" ? d.source.id : d.source;
    const tgt = typeof d.target === "object" ? d.target.id : d.target;
    const current = `${src} -> ${tgt}`;
    return recentVisitedLinks.includes(current);
  });

  currentNarrationText = linkObj.narration;

  if (navigationMode === "random") {
    if (voiceEnabled && !paused) narrateText(linkObj.narration);
    scheduleAdvance(linkObj.narration, targetId, visitToken);
  }
}

function onNarrationEnd(sourceId) {
  const allChoices = visibleLinks
    .filter((l) => {
      const src = typeof l.source === "object" ? l.source.id : l.source;
      return src === sourceId && l.narration;
    })
    .map((l) => `${typeof l.source === "object" ? l.source.id : l.source} -> ${typeof l.target === "object" ? l.target.id : l.target}`);

  if (!allChoices.length) return;
  const fresh = allChoices.filter((c) => !recentVisitedLinks.includes(c));
  const nextLink = fresh.length > 0 ? pickRandom(fresh) : pickRandom(allChoices);
  narrateLink(nextLink);
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function applyPlaybackMode(isAuto) {
  navigationMode = isAuto ? "random" : "manual";
  voiceEnabled = isAuto;
  modeLabel.textContent = isAuto ? "auto" : "manual";
  speechSynthesis.cancel();
  cancelAdvance();
  clearManualNextNodes();

  if (!currentLinkKey) return;

  if (navigationMode === "random") {
    if (window._diagramInstance) {
      window._diagramInstance.disableZoom();
      window._diagramInstance.centerOnCurrentTarget(300);
    }
    updateDiagram(currentLinkKey, true);
    if (!paused && currentNarrationText) {
      narrateText(currentNarrationText);
      scheduleAdvance(currentNarrationText, currentTargetId, visitToken);
    }
  } else {
    if (window._diagramInstance) {
      window._diagramInstance.enableZoom();
    }
    updateDiagram(currentLinkKey, false);
    const targetId = currentLinkKey.split("->")[1].trim();
    showManualNextNodes(targetId);
  }
}

async function startScreening() {
  screeningStarted = true;
  openingSequence.classList.remove("active");
  openingSequence.setAttribute("aria-hidden", "true");
  await delay(550);
  openingSequence.style.display = "none";
  showUI();
  await narrateLink(currentLinkKey);
  applyPlaybackMode(false);
}

async function advanceOpeningSequence() {
  if (openingAdvancing || screeningStarted) return;
  openingAdvancing = true;

  if (openingPhase === 0) {
    openingContent.classList.add("fade-out");
    await delay(TITLE_FADE_MS);
    openingTitle.classList.add("hidden-card");
    openingCredit.classList.remove("hidden-card");
    openingContent.classList.remove("title-card");
    openingContent.classList.add("credit-card");
    openingContent.classList.remove("fade-out");
    openingPhase = 1;
  } else if (openingPhase === 1) {
    openingContent.classList.add("fade-out");
    await delay(TITLE_FADE_MS);
    openingPhase = 2;
    await startScreening();
  }

  openingAdvancing = false;
}

async function init() {
  try {
    const resp = await fetch("data/diagram.json");
    const raw = await resp.json();

    visibleNodes = raw.nodes.map((n) => ({
      ...n,
      color: getColorByCategory(n.category),
    }));

    const nodeIds = new Set(visibleNodes.map((n) => n.id));

    visibleLinks = raw.relationships
      .filter((d) => nodeIds.has(d.fromId) && nodeIds.has(d.toId))
      .map((d) => ({
        id: d.id,
        source: d.fromId,
        target: d.toId,
        narration: d.type,
      }));

    const keys = visibleLinks.filter((l) => l.narration).map((l) => `${l.source} -> ${l.target}`);
    currentLinkKey = pickRandom(keys);
    updateDiagram(currentLinkKey, false);

    openingSequence.addEventListener("click", advanceOpeningSequence);
    openingContent.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        advanceOpeningSequence();
      }
    });
  } catch (err) {
    console.error("Failed to load diagram.json", err);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  if (imageElement) imageElement.src = "./img/default.jpg";
  if (captionElement) captionElement.textContent = "";

  navToggle.checked = false;
  modeLabel.textContent = "manual";

  navToggle.addEventListener("change", () => {
    applyPlaybackMode(navToggle.checked);
  });

  bindUIWakeEvents();
  init();
});
