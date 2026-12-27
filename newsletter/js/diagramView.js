// D3 v7 is bundled locally to allow an offline prototype.

const nodesCSVURL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vTeL_ZNMDxGeyc-DXN_TOq-CRSDHmXeMHaaa85yVk1lzSrkFVnzwxE0P8CAX4zcthtbgAW3vnWTQA3O/pub?gid=1025729289&single=true&output=csv";
const linksCSVURL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vTeL_ZNMDxGeyc-DXN_TOq-CRSDHmXeMHaaa85yVk1lzSrkFVnzwxE0P8CAX4zcthtbgAW3vnWTQA3O/pub?gid=2103570227&single=true&output=csv";

const colorMap = {
  essay: "#FF665E",
  "sci-fi": "#00A95C",
  "external link": "#0000EE",
  artwork: "#c49fd4",
  default: "#999999",
};

const preferredCategoryOrder = [
  "essay",
  "sci-fi",
  "artwork",
  "external link",
];

const state = {
  nodes: [],
  links: [],
  nodeById: new Map(),
  activeCategories: new Set(),
  query: "",
  mode: "explore",
  selectedNodeId: null,
  hoveredNodeId: null,
  previewNodeId: null,
  previewPinned: false,
  selectedLink: null,
  currentNumberedIndex: 0,
  visibleNumberedNodes: [],
  exploreTransform: d3.zoomIdentity,
  focusTransitionToken: 0,
  initialNavigationDone: false,
  sizeByMetric: false,
  influenceMedian: 1,
  metricsByNodeId: new Map(),
  simulation: null,
  svg: null,
  zoomLayer: null,
  zoomBehavior: null,
  nodeSelection: null,
  regionSelection: null,
  regionVisibleIds: new Set(),
  regionLabelSelection: null,
  hoveredRegionId: null,
  lastRegionTick: 0,
  constellationLayouts: new Map(),
  annotationBoxes: new Map(),
  viewportSize: null,
  userNavigated: false,
  zooming: false,
  dragging: false,
  lastGestureEnd: -Infinity,
  linkSelection: null,
  linkHitboxSelection: null,
  linkLabelSelection: null,
};

const diagramContainer = document.getElementById("diagram-container");
const loadingState = document.getElementById("loading-state");
const legendItems = document.getElementById("legend-items");
const searchInput = document.getElementById("node-search");
const sizeByMetricToggle = document.getElementById("size-by-metric");
const rankingDescription = document.getElementById("ranking-description");
const weightFormula = document.getElementById("weight-formula");
const rankingList = document.getElementById("ranking-list");
const focusModeToggle = document.getElementById("focus-mode-toggle");
const modeDescription = document.getElementById("mode-description");
const resetButton = document.getElementById("reset-controls");
const interfacePanel = document.getElementById("interface-panel");
const interfacePanelToggle = document.getElementById("interface-panel-toggle");
const resultCount = document.getElementById("result-count");
const currentNodeNumber = document.getElementById("current-node-number");
const previousButton = document.getElementById("prev-node");
const nextButton = document.getElementById("next-node");
const randomButton = document.getElementById("random-node");
const preview = document.getElementById("preview");
const previewContent = document.getElementById("preview-content");
const previewClose = document.getElementById("preview-close");
const catalogue = document.getElementById("loan-catalogue");
const loanList = document.getElementById("loan-list");

let searchDebounceTimer = null;
let resizeDebounceTimer = null;

loadDiagram();

async function loadDiagram() {
  try {
    const [nodesRaw, linksRaw] = await loadArchiveData();
    const seenIds = new Set();
    state.nodes = nodesRaw.map(parseNode).filter(node => {
      if(!node.id || !node.title || seenIds.has(node.id)) return false;
      seenIds.add(node.id);
      return true;
    });

    state.nodeById = new Map(state.nodes.map((node) => [node.id, node]));

    state.links = linksRaw
      .map(parseLink)
      .filter(
        (link) =>
          link.source &&
          link.target &&
          state.nodeById.has(link.source) &&
          state.nodeById.has(link.target)
      );
    appendInlineRelations();

    buildNetworkMetrics();

    state.activeCategories = new Set(
      state.nodes.map((node) => node.category)
    );

    buildLegend();
    buildLoanCatalogue();
    bindControls();
    if (window.matchMedia("(max-width: 900px)").matches) setPanelCollapsed(true, false);
    renderDiagram();
    loadingState?.classList.add("hidden");
  } catch (error) {
    console.error("Could not load the Archive of Patchy Studies:", error);
    if (loadingState) {
      loadingState.textContent =
        "The diagram could not be loaded. Check that the published Google Sheets CSV links are still available.";
    }
  }
}

async function loadArchiveData() {
  const snapshot = window.ARCHIVE_SNAPSHOT, params = new URLSearchParams(location.search);
  const localPreview = location.protocol === "file:" && params.get("live") !== "1";
  if(snapshot && (params.get("snapshot") === "1" || localPreview)){
    state.dataMode = "snapshot";
    return [snapshot.nodes, snapshot.links];
  }
  const controller = new AbortController(), timeout = setTimeout(()=>controller.abort(), 6500);
  try {
    const [nodes,links] = await Promise.all([d3.csv(nodesCSVURL,{signal:controller.signal,cache:"no-store"}),d3.csv(linksCSVURL,{signal:controller.signal,cache:"no-store"})]);
    if(!nodes.columns?.includes("title") || !nodes.columns?.includes("sequence") || !nodes.columns?.includes("chronology_date") || !nodes.some(row=>clean(row.title)&&clean(row.category)) || !links.columns?.includes("source")) throw new Error("Unrecognized or outdated catalogue");
    // Sequence is calculated in the spreadsheet. Do not silently substitute permanent borrowing keys.
    const studies=nodes.filter(row => clean(row.title) && ["essay","sci-fi"].includes(clean(row.category).toLowerCase()));
    const order=studies.map(row=>Number(clean(row.sequence))).sort((a,b)=>a-b);
    if(order.length===0 || !order.every((n,i)=>n===i+1)) throw new Error("Catalogue sequence not yet available");
    state.dataMode = "live";
    return [nodes,links];
  } catch(error) {
    if(!snapshot) throw error;
    state.dataMode = "fallback";
    return [snapshot.nodes,snapshot.links];
  } finally {clearTimeout(timeout);}
}
function appendInlineRelations() {
  const byNumber=new Map(), ambiguous=new Set();
  // Numeric relation shorthand uses permanent catalogue keys, never mutable public sequence numbers.
  for(const node of state.nodes) if(node.requestNumber){if(byNumber.has(node.requestNumber))ambiguous.add(node.requestNumber);else byNumber.set(node.requestNumber,node);}
  const pair=(a,b)=>[a,b].sort().join("\u0000"),seen=new Set(state.links.map(l=>pair(l.source,l.target)));
  for(const node of state.nodes){
    for(const raw of node.relatedTo.split(/[,;\n\s]+/)){
      const key=raw.replace(/^#/,"");
      if(!key) continue;
      const target=state.nodeById.get(key)||(!ambiguous.has(key)?byNumber.get(key):null);
      if(!target || target.id===node.id)continue;
      const k=pair(node.id,target.id);if(seen.has(k))continue;seen.add(k);
      state.links.push({id:"inline-"+state.links.length,source:node.id,target:target.id,relation:"Related study"});
    }
  }
}

function validHttpURL(value) {
  try { const url=new URL(clean(value)); return ["http:", "https:"].includes(url.protocol) ? url.href : ""; }
  catch { return ""; }
}
function parseNode(row) {
  const category=clean(row.category).toLowerCase() || "default", fiction=category === "sci-fi";
  // The legacy link column alone does not establish a manuscript's publication status.
  const rawAccess=clean(row.fiction_access).toLowerCase();
  const requestNumber=clean(row.number)||null;
  const hasRequestNumber=/^\d{1,8}$/.test(requestNumber||"");
  const fictionAccess=fiction?(rawAccess==="published"?"published":(!rawAccess||rawAccess==="borrow")&&hasRequestNumber?"borrow":"withheld"):null;
  // Only essays and fiction participate in the numbered chronology.
  const sequence=clean(row.sequence);
  const number=(category==="essay"||fiction)&&/^[1-9]\d*$/.test(sequence)?sequence:null;
  const id=clean(row.id)||(requestNumber&&/^\d+$/.test(requestNumber)?"study-"+requestNumber:"");
  const link=fiction ? (fictionAccess === "published" ? validHttpURL(row.publication_url) : "") : validHttpURL(row.link);
  return {
    id, title: clean(row.title), number, requestNumber, relatedTo:clean(row.related_to),
    caption: clean(row.caption), link, fictionAccess, image: clean(row.image) || null,
    category,
    x: !fiction && clean(row.x) && Number.isFinite(+row.x) ? +row.x : undefined,
    y: !fiction && clean(row.y) && Number.isFinite(+row.y) ? +row.y : undefined,
  };
}

function parseLink(row, index) {
  return {
    id: `link-${index}`,
    source: clean(row.source),
    target: clean(row.target),
    relation: clean(row.relation),
  };
}

function buildNetworkMetrics() {
  const neighborIdsByNode = new Map(
    state.nodes.map((node) => [node.id, new Set()])
  );

  state.links.forEach((link) => {
    neighborIdsByNode.get(link.source)?.add(link.target);
    neighborIdsByNode.get(link.target)?.add(link.source);
  });

  state.metricsByNodeId = new Map(
    state.nodes.map((node) => {
      const neighborIds = [...(neighborIdsByNode.get(node.id) || [])];
      const neighbors = neighborIds
        .map((id) => state.nodeById.get(id))
        .filter(Boolean);
      const numberedNeighbors = neighbors
        .filter((neighbor) => clean(neighbor.number))
        .sort((a, b) => Number(a.number) - Number(b.number));
      const externalNeighbors = neighbors.filter(
        (neighbor) => neighbor.category === "external link"
      );
      const numberedValues = numberedNeighbors
        .map((neighbor) => Number(neighbor.number))
        .filter(Number.isFinite);

      return [
        node.id,
        {
          neighborIds,
          neighbors,
          numberedNeighbors,
          externalNeighbors,
          degree: neighborIds.length,
          studyCount: numberedNeighbors.length,
          sourceCount: externalNeighbors.length,
          earliestStudy: numberedValues.length
            ? Math.min(...numberedValues)
            : null,
          latestStudy: numberedValues.length
            ? Math.max(...numberedValues)
            : null,
        },
      ];
    })
  );

  state.influenceMedian = calculateInfluenceMedian();
}

function getNodeMetrics(nodeOrId) {
  const id = typeof nodeOrId === "string" ? nodeOrId : nodeOrId?.id;
  return (
    state.metricsByNodeId.get(id) || {
      neighborIds: [],
      neighbors: [],
      numberedNeighbors: [],
      externalNeighbors: [],
      degree: 0,
      studyCount: 0,
      sourceCount: 0,
      earliestStudy: null,
      latestStudy: null,
    }
  );
}

function getInfluenceMetricConfig() {
  return {
    description:
      "External links ranked by unique direct connections to numbered studies. Recurrence is used as a trace of influence, not proof of causality.",
    score: (node) => getNodeMetrics(node).studyCount,
    eligible: (node) => node.category === "external link",
    singular: "study",
    plural: "studies",
  };
}

function calculateInfluenceMedian() {
  const positiveScores = state.nodes
    .filter((node) => node.category === "external link")
    .map((node) => getNodeMetrics(node).studyCount)
    .filter((score) => score > 0)
    .sort((a, b) => a - b);

  if (!positiveScores.length) return 1;

  const middle = Math.floor(positiveScores.length / 2);
  return positiveScores.length % 2
    ? positiveScores[middle]
    : (positiveScores[middle - 1] + positiveScores[middle]) / 2;
}

function bindControls() {
  document.getElementById("open-catalogue")?.addEventListener("click", () => catalogue?.showModal());
  document.getElementById("close-catalogue")?.addEventListener("click", () => catalogue?.close());
  loanList?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-manuscript-id]");
    if (!button) return;
    const node = state.nodeById.get(button.dataset.manuscriptId);
    if (!node) return;
    if (state.query && searchInput) { state.query = ""; searchInput.value = ""; }
    state.activeCategories.add("sci-fi");
    const genre = legendItems?.querySelector('[data-category="sci-fi"]');
    if (genre) genre.checked = true;
    catalogue.close();
    updateVisibility();
    navigateToNode(node, { focus: state.mode === "focus", showPreview: true });
  });
  searchInput?.addEventListener("input", () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = window.setTimeout(() => {
      state.query = normalizeSearch(searchInput.value);

      if (
        state.selectedNodeId &&
        !nodeMatchesSearch(state.nodeById.get(state.selectedNodeId))
      ) {
        clearSelection({ keepPreview: false });
        if (state.mode === "focus") {
          clearFocusNeighborhood({ keepZoom: true });
        }
      }

      updateVisibility();
    }, 120);
  });

  searchInput?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();

    const matches = getSearchMatchingNodes().filter(nodeMatchesCategory);
    if (!matches.length) return;

    const exact = findExactSearchMatch(matches, state.query) || matches[0];
    navigateToNode(exact, {
      focus: state.mode === "focus",
      showPreview: true,
    });
  });

  sizeByMetricToggle?.addEventListener("change", () => {
    state.sizeByMetric = sizeByMetricToggle.checked;
    updateMetricVisuals();
  });

  rankingList?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-node-id]");
    if (!button) return;
    const node = state.nodeById.get(button.dataset.nodeId);
    if (!node) return;
    navigateToNode(node, {
      focus: state.mode === "focus",
      showPreview: true,
    });
  });

  previewContent?.addEventListener("submit", event=>{if(!event.target.matches("[data-demo-borrow]"))return;event.preventDefault();event.target.querySelector(".borrow-form-note").textContent="Preview only. No request or email has been sent.";});
  previewContent?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-node-id]");
    if (!button) return;
    event.stopPropagation();
    const node = state.nodeById.get(button.dataset.nodeId);
    if (!node) return;
    focusNodeFromPreview(node);
  });

  focusModeToggle?.addEventListener("change", () => {
    setMode(focusModeToggle.checked ? "focus" : "explore");
  });

  resetButton?.addEventListener("click", resetControls);
  interfacePanelToggle?.addEventListener("click", toggleInterfacePanel);
  previousButton?.addEventListener("click", () => stepNumberedNode(-1));
  nextButton?.addEventListener("click", () => stepNumberedNode(1));
  randomButton?.addEventListener("click", navigateToRandomNumberedNode);

  previewClose?.addEventListener("click", (event) => {
    event.stopPropagation();
    state.hoveredNodeId = null; state.hoveredRegionId = null;
    hidePreview();
    if (state.mode === "explore") {
      state.selectedNodeId = null;
      updateSelectionStyles();
    }
  });

  window.addEventListener("resize", () => {
    clearTimeout(resizeDebounceTimer);
    resizeDebounceTimer = window.setTimeout(resizeDiagram, 120);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      hidePreview();
      if (state.mode === "focus") {
        clearSelection({ keepPreview: false });
        clearFocusNeighborhood({ keepZoom: true });
        updateVisibility();
      } else {
        state.selectedNodeId = null;
        updateSelectionStyles();
      }
    }
  });
}

function toggleInterfacePanel() { setPanelCollapsed(!interfacePanel?.classList.contains("is-collapsed")); }
function setPanelCollapsed(collapsed, resize=true) {
  if (!interfacePanel || !interfacePanelToggle) return;
  interfacePanel.classList.toggle("is-collapsed", collapsed);
  const action = collapsed ? "Expand" : "Collapse";
  interfacePanelToggle.setAttribute("aria-expanded", String(!collapsed));
  interfacePanelToggle.setAttribute("aria-label", `${action} diagram controls`);
  interfacePanelToggle.title=`${action} diagram controls`;
  const icon=interfacePanelToggle.querySelector(".panel-collapse-icon");
  if(icon)icon.textContent=collapsed?"+":"−";
  if(resize && state.mode === "focus")window.requestAnimationFrame(resizeDiagram);
}

function buildLegend() {
  if (!legendItems) return;
  legendItems.innerHTML = "";

  const categories = [...new Set(state.nodes.map((node) => node.category))].sort(
    (a, b) => {
      const aIndex = preferredCategoryOrder.indexOf(a);
      const bIndex = preferredCategoryOrder.indexOf(b);
      if (aIndex !== -1 || bIndex !== -1) {
        if (aIndex === -1) return 1;
        if (bIndex === -1) return -1;
        return aIndex - bIndex;
      }
      return a.localeCompare(b);
    }
  );

  categories.forEach((category) => {
    const label = document.createElement("label");
    label.className = "legend-item";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = state.activeCategories.has(category);
    checkbox.dataset.category = category;
    checkbox.setAttribute("aria-label", `Show ${category} nodes`);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) state.activeCategories.add(category);
      else state.activeCategories.delete(category);

      if (
        state.selectedNodeId &&
        !nodeMatchesCategory(state.nodeById.get(state.selectedNodeId))
      ) {
        clearSelection({ keepPreview: false });
        if (state.mode === "focus") {
          clearFocusNeighborhood({ keepZoom: true });
        }
      }

      updateVisibility();
    });

    const swatch = document.createElement("span");
    swatch.className = "legend-swatch";
    swatch.style.background = colorForCategory(category);
    if (category === "sci-fi") swatch.classList.add("fiction-swatch");
    swatch.setAttribute("aria-hidden", "true");

    const name = document.createElement("span");
    name.className = "legend-name";
    name.textContent = category === "sci-fi" ? "fiction" : category;

    const count = document.createElement("span");
    count.className = "legend-count";
    count.textContent = state.nodes.filter(
      (node) => node.category === category
    ).length;

    label.append(checkbox, swatch, name, count);
    legendItems.appendChild(label);
  });
}

function renderDiagram() {
  state.simulation?.stop();
  diagramContainer.querySelector("svg")?.remove();

  const { width, height } = diagramContainer.getBoundingClientRect();
  state.viewportSize={width,height};

  const svg = d3
    .select(diagramContainer)
    .insert("svg", ":first-child")
    .attr("width", width)
    .attr("height", height)
    .attr("viewBox", `0 0 ${width} ${height}`)
    .classed("regions-mode", true)
    .attr("role", "img")
    .attr("aria-label", "Interactive network diagram");

  const zoomLayer = svg.append("g").attr("class", "zoom-layer");
  // Manuscripts are hyperedges: the only positioned objects are nonfiction records.
  const pointNodes = state.nodes.filter(node => !isFiction(node));
  const pointLinks = state.links.filter(link => !isFictionLink(link));
  const manuscripts = state.nodes.filter(isFiction);
  const linkLayer = zoomLayer.append("g").attr("class", "link-layer");
  const regionLayer = zoomLayer.append("g").attr("class", "fiction-constellation-layer");
  const regionSelection = regionLayer.selectAll("path.fiction-constellation")
    .data(manuscripts, node => node.id).join("path")
    .attr("class", "fiction-constellation").attr("data-fiction-id", node => node.id)
    .attr("aria-hidden", "true")
    .on("mouseenter", beginHoverPreview)
    .on("mouseleave", endHoverPreview)
    .on("click", (event, node) => { event.stopPropagation(); handleNodeActivation(node, event); })
    .on("keydown", (event, node) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault(); event.stopPropagation(); handleNodeActivation(node, event);
    });
  regionSelection.append("title").text(node => `${node.number}: ${node.title}`);
  const labelLayer = zoomLayer.append("g").attr("class", "link-label-layer");
  const nodeLayer = zoomLayer.append("g").attr("class", "node-layer");
  // Titles annotate a connecting segment, without independent position or node geometry.
  const regionLabelSelection = zoomLayer.append("g").attr("class", "region-annotation-layer")
    .selectAll("text.region-annotation").data(manuscripts, node => node.id).join("text")
    .attr("class", "region-annotation").attr("data-fiction-id", node => node.id)
    .attr("tabindex", 0).attr("role", "button")
    .attr("aria-label", node => `Fiction constellation ${node.number}: ${node.title}`)
    .text(node => `${node.number}: ${node.title}`)
    .on("mouseenter", beginHoverPreview)
    .on("mouseleave", endHoverPreview)
    .on("click", (event, node) => { event.stopPropagation(); handleNodeActivation(node, event); })
    .on("keydown", (event, node) => { if(event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); handleNodeActivation(node, event); } });

  const zoomBehavior = d3
    .zoom()
    .scaleExtent([0.2, 6])
    .on("start", (event) => { state.zooming=true; if(event.sourceEvent)state.userNavigated=true; dismissHoverPreview(); })
    .on("end", () => { state.zooming=false; state.lastGestureEnd=performance.now(); })
    .on("zoom", (event) => {
      zoomLayer.attr("transform", event.transform);
      if (state.mode === "explore") {
        state.exploreTransform = event.transform;
      }
    });

  svg.call(zoomBehavior);
  svg.on("click", () => {
    hidePreview();
    hideAllLinkLabels();

    if (state.mode === "focus") {
      clearSelection({ keepPreview: false });
      clearFocusNeighborhood({ keepZoom: true });
      updateVisibility();
    } else {
      state.selectedNodeId = null;
      updateSelectionStyles();
    }
  });

  const linkSelection = linkLayer
    .selectAll("line.diagram-link")
    .data(pointLinks, (link) => link.id)
    .join("line")
    .attr("class", "diagram-link")
    .attr("stroke", "#2c2c2c")
    .attr("stroke-opacity", 0.5)
    .attr("stroke-width", 1);

  const linkLabelSelection = labelLayer
    .selectAll("g.link-label")
    .data(pointLinks, (link) => link.id)
    .join("g")
    .attr("class", "link-label")
    .style("display", "none");

  linkLabelSelection.each(function buildLinkLabel(link) {
    const relation = clean(link.relation);
    if (!relation) return;

    const group = d3.select(this);
    const lines = wrapWords(relation, 30);
    const fontSize = 6;
    const lineHeight = fontSize * 1.5;
    const padding = fontSize;
    const charWidth = fontSize * 0.5;
    const maxLineLength = Math.max(...lines.map((line) => line.length), 1);
    const textWidth = maxLineLength * charWidth;
    const textHeight = lines.length * lineHeight;

    group
      .append("rect")
      .attr("x", -textWidth / 2 - padding)
      .attr("y", -textHeight / 2 - padding)
      .attr("width", textWidth + padding * 2)
      .attr("height", textHeight + padding * 2)
      .attr("fill", "rgb(245,255,245)")
      .attr("rx", 6);

    const text = group
      .append("text")
      .attr("text-anchor", "middle")
      .attr("fill", "#2c2c2c")
      .style("font-size", `${fontSize}px`);

    const firstLineOffset =
      -((lines.length - 1) * lineHeight) / 2 + fontSize * 0.3;

    lines.forEach((line, index) => {
      text
        .append("tspan")
        .attr("x", 0)
        .attr("dy", index === 0 ? firstLineOffset : lineHeight)
        .text(line);
    });
  });

  const linkHitboxSelection = linkLayer
    .append("g")
    .attr("class", "link-hitbox-layer")
    .selectAll("line.link-hitbox")
    .data(pointLinks, (link) => link.id)
    .join("line")
    .attr("class", "link-hitbox")
    .attr("stroke", "transparent")
    .attr("stroke-width", 20)
    .style("cursor", (link) => (link.relation ? "pointer" : "default"))
    .on("mouseenter", (event, link) => {
      if (!link.relation || isTouchLayout()) return;
      showOnlyLinkLabel(link.id);
    })
    .on("mouseleave", (event, link) => {
      if (!link.relation || isTouchLayout()) return;
      hideLinkLabel(link.id);
    })
    .on("click", (event, link) => {
      if (!link.relation || !isTouchLayout()) return;
      event.stopPropagation();
      toggleLinkLabel(link.id);
    });

  const nodeSelection = nodeLayer
    .selectAll("g.node")
    .data(pointNodes, (node) => node.id)
    .join("g")
    .attr("class", "node")
    .attr("data-node-id", node => node.id)
    .attr("tabindex", 0)
    .attr("role", "button")
    .attr("aria-label", (node) => nodeAccessibleLabel(node))
    .style("cursor", "pointer")
    .call(createDragBehavior());

  nodeSelection.each(function drawNode(node) {
    const group = d3.select(this);
    const fullLabel = node.number
      ? `${node.number}: ${node.title}`
      : node.title;
    const lines = wrapWords(fullLabel, 18);
    const fontSize = node.number ? 9 : 6;
    const paddingX = fontSize * 0.65;
    const paddingY = fontSize * 0.65;
    const lineHeight = fontSize * 1.2;
    const charWidth = fontSize * 0.6;
    const maxLineLength = Math.max(...lines.map((line) => line.length), 1);

    node._width = maxLineLength * charWidth + paddingX * 2;
    node._height = lines.length * lineHeight + paddingY * 2;

    group
      .append("rect")
      .attr("x", -node._width / 2)
      .attr("y", -node._height / 2)
      .attr("width", node._width)
      .attr("height", node._height)
      .attr("rx", 8)
      .attr("ry", 8)
      .attr("fill", colorForCategory(node.category));

    const text = group
      .append("text")
      .attr("text-anchor", "middle")
      .attr("fill", "#f5f5f5")
      .style("font-size", `${fontSize}px`)
      .style("pointer-events", "none");

    const firstLineOffset =
      -((lines.length - 1) * lineHeight) / 2 + fontSize * 0.4;

    lines.forEach((line, index) => {
      text
        .append("tspan")
        .attr("x", 0)
        .attr("dy", index === 0 ? firstLineOffset : lineHeight)
        .text(line);
    });
  });

  nodeSelection
    .on("mouseenter", beginHoverPreview)
    .on("mouseleave", endHoverPreview)
    .on("click", (event, node) => {
      event.stopPropagation();
      handleNodeActivation(node, event);
    })
    .on("keydown", (event, node) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.stopPropagation();
      handleNodeActivation(node, event);
    });

  state.svg = svg;
  state.zoomLayer = zoomLayer;
  state.zoomBehavior = zoomBehavior;
  state.nodeSelection = nodeSelection;
  state.regionSelection = regionSelection;
  state.regionLabelSelection = regionLabelSelection;
  state.linkSelection = linkSelection;
  state.linkHitboxSelection = linkHitboxSelection;
  state.linkLabelSelection = linkLabelSelection;

  updateMetricVisuals({ restartSimulation: false });

  const simulation = d3
    .forceSimulation(pointNodes)
    .force(
      "link",
      d3
        .forceLink(pointLinks)
        .id((node) => node.id)
        .distance(200)
        .strength(0.32)
    )
    .force("fiction-cohesion", fictionCohesion(manuscripts))
    .force("charge", d3.forceManyBody().strength(-300))
    .force("center", d3.forceCenter(width / 2, height / 2))
    .force(
      "collision",
      d3
        .forceCollide()
        .radius(
          (node) =>
            (Math.max(node._width, node._height) / 2) *
              (node._visualScale || 1) +
            10
        )
        .strength(0.8)
    );

  // Settle the initial layout before fitting it into the viewport.
  simulation.stop().tick(320).alpha(0);

  function drawTick() {
    linkSelection
      .attr("x1", (link) => link.source.x)
      .attr("y1", (link) => link.source.y)
      .attr("x2", (link) => link.target.x)
      .attr("y2", (link) => link.target.y);

    linkHitboxSelection
      .attr("x1", (link) => link.source.x)
      .attr("y1", (link) => link.source.y)
      .attr("x2", (link) => link.target.x)
      .attr("y2", (link) => link.target.y);

    linkLabelSelection.attr("transform", (link) => {
      const x = (link.source.x + link.target.x) / 2;
      const y = (link.source.y + link.target.y) / 2;
      return `translate(${x},${y})`;
    });

    nodeSelection.attr("transform", nodeTransform);
    if (performance.now() - state.lastRegionTick > 75 || simulation.alpha() < 0.003) {
      state.lastRegionTick = performance.now();
      updateRegionGeometry();
    }

    if (!state.initialNavigationDone && simulation.alpha() < 0.45) {
      state.initialNavigationDone = true;
      updateVisibility();
      zoomToNodeSet(new Set(state.nodes.map(node => node.id)), false, {initial:true});
    }
  }
  simulation.on("tick", drawTick);
  state.simulation = simulation;
  updateVisibility();
  drawTick();
}

function dismissHoverPreview() {
  state.hoveredNodeId=null; state.hoveredRegionId=null;
  if (!state.previewPinned && state.previewNodeId) hidePreview();
  updateRegionPresentation();
  restoreConnectionOpacity();
}
function beginHoverPreview(event, node) {
  if(isTouchLayout() || state.previewPinned || state.zooming || state.dragging || performance.now()-state.lastGestureEnd<140 || isNodeHidden(node))return;
  if(state.previewNodeId===node.id)return;
  state.hoveredNodeId=isFiction(node)?null:node.id;
  state.hoveredRegionId=isFiction(node)?node.id:null;
  showPreview(node,{transient:true});
  if(!isFiction(node))emphasizeConnections(node.id);
  else restoreConnectionOpacity();
}
function endHoverPreview(event, node) {
  if(isTouchLayout() || state.previewPinned)return;
  if(isFiction(node) && event.relatedTarget?.closest?.(`[data-fiction-id="${node.id}"]`))return;
  if(state.previewNodeId!==node.id && state.hoveredNodeId!==node.id && state.hoveredRegionId!==node.id)return;
  dismissHoverPreview();
}
function handleNodeActivation(node, event) {
  if (isNodeHidden(node)) return;

  state.selectedNodeId = node.id;
  state.hoveredNodeId=null;state.hoveredRegionId=null;
  updateSelectionStyles();
  syncCurrentNumberedIndex(node);

  if (state.mode === "focus") {
    applyFocusNeighborhood(node.id, { animate: true, recenter: true });
  }

  showPreview(node, { event, transient: false });
}

function focusNodeFromPreview(node) {
  if (!node) return;

  state.selectedNodeId = node.id;
  updateSelectionStyles();

  if (state.mode !== "focus") {
    setMode("focus");
  }

  navigateToNode(node, {
    focus: true,
    showPreview: true,
  });
}

function setMode(mode) {
  if (mode !== "explore" && mode !== "focus" || state.mode === mode) return;

  state.mode = mode;
  state.focusTransitionToken += 1;

  if (focusModeToggle) {
    focusModeToggle.checked = mode === "focus";
  }

  if (modeDescription) {
    modeDescription.textContent =
      mode === "focus"
        ? "Select a point or constellation to reveal its immediate relations."
        : "Explore the full filtered diagram.";
  }

  if (mode === "focus") {
    state.exploreTransform =
      state.exploreTransform || d3.zoomTransform(state.svg?.node());

    if (state.selectedNodeId) {
      applyFocusNeighborhood(state.selectedNodeId, {
        animate: true,
        recenter: true,
      });
    } else {
      clearFocusNeighborhood({ keepZoom: true });
    }
  } else {
    clearSelection({ keepPreview: false });
    clearFocusNeighborhood({ keepZoom: false });
    restoreExploreZoom();
  }

  updateVisibility();
}

function resetControls() {
  state.query = "";
  state.activeCategories = new Set(
    state.nodes.map((node) => node.category)
  );

  if (searchInput) searchInput.value = "";
  state.sizeByMetric = false;
  if (sizeByMetricToggle) sizeByMetricToggle.checked = false;
  updateMetricVisuals();

  legendItems
    ?.querySelectorAll('input[type="checkbox"][data-category]')
    .forEach((checkbox) => {
      checkbox.checked = true;
    });

  clearSelection({ keepPreview: false });
  clearFocusNeighborhood({ keepZoom: true });
  updateVisibility();
  state.userNavigated=false;
  zoomToNodeSet(new Set(state.nodes.map(node=>node.id)),true,{initial:true});
}

function updateVisibility() {
  if (!state.nodeSelection) return;

  const visibleNodeIds = getVisibleRecordIds();

  state.nodeSelection
    .classed("is-filtered-out", (node) => {
      const visible = visibleNodeIds.has(node.id);
      return !visible;
    })
    .classed(
      "is-search-match",
      (node) => Boolean(state.query) && nodeMatchesBaseFilters(node)
    )
    .style("pointer-events", (node) =>
      visibleNodeIds.has(node.id) ? "all" : "none"
    )
    .style("opacity", (node) => (visibleNodeIds.has(node.id) ? 1 : 0));

  const linkVisible = (link) => {
    const sourceId = linkEndpointId(link.source);
    const targetId = linkEndpointId(link.target);
    return visibleNodeIds.has(sourceId) && visibleNodeIds.has(targetId);
  };

  state.linkSelection
    .classed("is-filtered-out", (link) => !linkVisible(link))
    .style("pointer-events", (link) =>
      linkVisible(link) ? "stroke" : "none"
    )
    .style("opacity", (link) => (linkVisible(link) ? 0.30 : 0));

  state.linkHitboxSelection
    .classed("is-filtered-out", (link) => !linkVisible(link))
    .style("pointer-events", (link) =>
      linkVisible(link) && link.relation ? "stroke" : "none"
    );

  state.linkLabelSelection
    .classed("is-filtered-out", (link) => !linkVisible(link))
    .style("display", (link) =>
      linkVisible(link) && isLinkLabelOpen(link.id) ? "block" : "none"
    );

  state.regionVisibleIds = visibleNodeIds;
  updateRegionPresentation();
  updateRegionGeometry();
  updateNumberedNavigation(visibleNodeIds);
  updateResultCount(visibleNodeIds, linkVisible);
  updateRankingList();

  if (state.mode === "focus" && state.selectedNodeId) {
    applyFocusNeighborhood(state.selectedNodeId, {
      animate: false,
      recenter: false,
    });
  }
}

function getVisibleRecordIds() {
  const ids = new Set(state.nodes.filter(nodeMatchesBaseFilters).map(node => node.id));
  // A manuscript match must reveal its actual members; an exact point match
  // can also reveal the manuscript regions incident to that point.
  if (state.query) {
    const matches = [...ids].map(id => state.nodeById.get(id));
    for (const n of matches) {
      if (isFiction(n)) {
        getNodeMetrics(n).neighbors.filter(nodeMatchesCategory).forEach(member => ids.add(member.id));
      } else {
        getNodeMetrics(n).neighbors.filter(member => isFiction(member) && nodeMatchesCategory(member)).forEach(member => ids.add(member.id));
      }
    }
  }
  return ids;
}
function nodeMatchesBaseFilters(node) {
  return nodeMatchesCategory(node) && nodeMatchesSearch(node);
}

function nodeMatchesCategory(node) {
  return Boolean(node) && state.activeCategories.has(node.category);
}

function nodeMatchesSearch(node) {
  if (!node) return false;
  if (!state.query) return true;

  const numericQuery = state.query.match(/^#?(\d+)$/);
  if (numericQuery) {
    return clean(node.number) === numericQuery[1];
  }

  return nodeSearchText(node).includes(state.query);
}

function nodeSearchText(node) {
  const relatedText = getNodeMetrics(node).neighbors.flatMap((neighbor) => [
    neighbor.title,
    neighbor.caption,
  ]);

  return [
    node.id,
    node.number,
    node.title,
    node.caption,
    node.category,
    ...relatedText,
  ]
    .map(clean)
    .join(" ")
    .toLowerCase();
}

function getSearchMatchingNodes() {
  return state.nodes.filter(nodeMatchesSearch);
}

function findExactSearchMatch(nodes, query) {
  const normalized = normalizeSearch(query);
  if (!normalized) return null;

  const numericQuery = normalized.match(/^#?(\d+)$/);
  if (numericQuery) {
    return nodes.find((node) => clean(node.number) === numericQuery[1]) || null;
  }

  return (
    nodes.find((node) => normalizeSearch(node.title) === normalized) || null
  );
}

function getFocusNeighborhood(nodeId) {
  const selectedNode = state.nodeById.get(nodeId);
  if (!nodeMatchesCategory(selectedNode)) {
    return { nodeIds: new Set(), linkIds: new Set() };
  }

  const nodeIds = new Set([nodeId]);
  const linkIds = new Set();

  state.links.forEach((link) => {
    const sourceId = linkEndpointId(link.source);
    const targetId = linkEndpointId(link.target);
    const touchesSelected = sourceId === nodeId || targetId === nodeId;
    if (!touchesSelected) return;

    const otherId = sourceId === nodeId ? targetId : sourceId;
    const otherNode = state.nodeById.get(otherId);
    if (!nodeMatchesCategory(otherNode)) return;

    nodeIds.add(otherId);
    linkIds.add(link.id);
  });

  return { nodeIds, linkIds };
}

function applyFocusNeighborhood(nodeId, options = {}) {
  if (state.mode !== "focus" || !state.nodeSelection) return;

  const { animate = true, recenter = true } = options;
  const token = ++state.focusTransitionToken;
  const { nodeIds, linkIds } = getFocusNeighborhood(nodeId);

  state.nodeSelection
    .filter((node) => nodeIds.has(node.id))
    .classed("is-filtered-out", false)
    .classed("focus-displayed-none", false)
    .classed("focus-hidden", false)
    .style("display", null)
    .style("pointer-events", "all")
    .style("opacity", 1);

  state.linkSelection
    .filter((link) => linkIds.has(link.id))
    .classed("is-filtered-out", false)
    .classed("focus-displayed-none", false)
    .classed("focus-hidden", false)
    .style("display", null)
    .style("pointer-events", "stroke")
    .style("opacity", 0.62);

  state.linkHitboxSelection
    .filter((link) => linkIds.has(link.id))
    .classed("is-filtered-out", false)
    .classed("focus-displayed-none", false)
    .classed("focus-hidden", false)
    .style("display", null)
    .style("pointer-events", (link) => (link.relation ? "stroke" : "none"));

  state.linkLabelSelection
    .filter((link) => linkIds.has(link.id))
    .classed("is-filtered-out", false)
    .classed("focus-displayed-none", false)
    .classed("focus-hidden", false);

  const hiddenNodes = state.nodeSelection.filter(
    (node) => !nodeIds.has(node.id)
  );
  const hiddenLinks = state.linkSelection.filter(
    (link) => !linkIds.has(link.id)
  );
  const hiddenHitboxes = state.linkHitboxSelection.filter(
    (link) => !linkIds.has(link.id)
  );
  const hiddenLabels = state.linkLabelSelection.filter(
    (link) => !linkIds.has(link.id)
  );

  hiddenNodes.classed("focus-hidden", true).style("pointer-events", "none");
  hiddenLinks.classed("focus-hidden", true).style("pointer-events", "none");
  hiddenHitboxes
    .classed("focus-hidden", true)
    .style("pointer-events", "none");
  hiddenLabels
    .classed("focus-hidden", true)
    .style("pointer-events", "none");

  state.regionVisibleIds = nodeIds;
  updateRegionPresentation();
  updateRegionGeometry();
  updateFocusResultCount(nodeIds, linkIds);

  const finalize = () => {
    if (token !== state.focusTransitionToken) return;

    hiddenNodes
      .classed("focus-displayed-none", true)
      .style("display", "none");
    hiddenLinks
      .classed("focus-displayed-none", true)
      .style("display", "none");
    hiddenHitboxes
      .classed("focus-displayed-none", true)
      .style("display", "none");
    hiddenLabels
      .classed("focus-displayed-none", true)
      .style("display", "none");

    if (recenter) zoomToNodeSet(nodeIds, animate);
  };

  if (animate) window.setTimeout(finalize, 190);
  else finalize();
}

function clearFocusNeighborhood(options = {}) {
  if (!state.nodeSelection) return;

  const { keepZoom = true } = options;
  state.focusTransitionToken += 1;

  [
    state.nodeSelection,
    state.linkSelection,
    state.linkHitboxSelection,
    state.linkLabelSelection,
  ].forEach((selection) => {
    selection
      .classed("focus-displayed-none", false)
      .classed("focus-hidden", false)
      .style("display", null);
  });

  updateVisibilityBaseOnly();

  if (!keepZoom && state.mode === "explore") restoreExploreZoom();
}

function updateVisibilityBaseOnly() {
  if (!state.nodeSelection) return;

  const visibleNodeIds = getVisibleRecordIds();

  state.nodeSelection
    .classed("is-filtered-out", (node) => !visibleNodeIds.has(node.id))
    .style("display", null)
    .style("pointer-events", (node) =>
      visibleNodeIds.has(node.id) ? "all" : "none"
    )
    .style("opacity", (node) => (visibleNodeIds.has(node.id) ? 1 : 0));

  state.regionVisibleIds = visibleNodeIds;
  updateRegionPresentation();
  updateRegionGeometry();

  const isVisibleLink = (link) =>
    visibleNodeIds.has(linkEndpointId(link.source)) &&
    visibleNodeIds.has(linkEndpointId(link.target));

  state.linkSelection
    .classed("is-filtered-out", (link) => !isVisibleLink(link))
    .style("display", null)
    .style("pointer-events", (link) =>
      isVisibleLink(link) ? "stroke" : "none"
    )
    .style("opacity", (link) => (isVisibleLink(link) ? 0.30 : 0));

  state.linkHitboxSelection
    .classed("is-filtered-out", (link) => !isVisibleLink(link))
    .style("display", null)
    .style("pointer-events", (link) =>
      isVisibleLink(link) && link.relation ? "stroke" : "none"
    );

  state.linkLabelSelection
    .classed("is-filtered-out", (link) => !isVisibleLink(link))
    .style("display", "none");
}

function updateNumberedNavigation(visibleNodeIds) {
  state.visibleNumberedNodes = state.nodes
    .filter(
      (node) => node.number && visibleNodeIds.has(node.id)
    )
    .sort((a, b) => Number(a.number) - Number(b.number));

  if (!state.visibleNumberedNodes.length) {
    state.currentNumberedIndex = 0;
    if (currentNodeNumber) currentNodeNumber.textContent = "—";
    [previousButton, nextButton, randomButton].forEach((button) => {
      if (button) button.disabled = true;
    });
    return;
  }

  [previousButton, nextButton, randomButton].forEach((button) => {
    if (button) button.disabled = false;
  });

  const selectedIndex = state.visibleNumberedNodes.findIndex(
    (node) => node.id === state.selectedNodeId
  );

  if (selectedIndex !== -1) {
    state.currentNumberedIndex = selectedIndex;
  } else {
    state.currentNumberedIndex = clamp(
      state.currentNumberedIndex,
      0,
      state.visibleNumberedNodes.length - 1
    );
  }

  updateCurrentNumberDisplay();
}

function updateCurrentNumberDisplay() {
  const current = state.visibleNumberedNodes[state.currentNumberedIndex];
  if (!currentNodeNumber) return;
  currentNodeNumber.textContent = current?.number || "—";
  currentNodeNumber.title = current?.title || "No numbered study visible";
}

function stepNumberedNode(direction) {
  const nodes = state.visibleNumberedNodes;
  if (!nodes.length) return;

  state.currentNumberedIndex =
    (state.currentNumberedIndex + direction + nodes.length) % nodes.length;

  navigateToNode(nodes[state.currentNumberedIndex], {
    focus: state.mode === "focus",
    showPreview: true,
  });
}

function navigateToRandomNumberedNode(options = {}) {
  const nodes = state.visibleNumberedNodes;
  if (!nodes.length) return;

  const randomIndex = Math.floor(Math.random() * nodes.length);
  state.currentNumberedIndex = randomIndex;

  navigateToNode(nodes[randomIndex], {
    focus: state.mode === "focus",
    showPreview: options.showPreview !== false,
  });
}

function navigateToNode(node, options = {}) {
  if (!node) return;

  const { focus = false, showPreview: shouldShowPreview = true } = options;

  state.selectedNodeId = shouldShowPreview || focus || isTouchLayout() ? node.id : null;
  updateSelectionStyles();
  syncCurrentNumberedIndex(node);

  if (focus && state.mode === "focus") {
    applyFocusNeighborhood(node.id, { animate: true, recenter: true });
  } else {
    if (isFiction(node)) {
      zoomToNodeSet(new Set(regionMembers(node).map(member => member.id)), true);
    } else panToNode(node);
  }

  if (shouldShowPreview) {
    showPreview(node, { transient: false });
  }
}

function syncCurrentNumberedIndex(node) {
  if (!node?.number || !state.visibleNumberedNodes.length) return;
  const index = state.visibleNumberedNodes.findIndex(
    (candidate) => candidate.id === node.id
  );
  if (index === -1) return;
  state.currentNumberedIndex = index;
  updateCurrentNumberDisplay();
}

function panToNode(node) {
  if (!state.svg || !state.zoomBehavior || !Number.isFinite(node.x)) return;
  const { width,height }=diagramContainer.getBoundingClientRect();
  const compact=width<=900, scale=2;
  const panelWidth=interfacePanel?.offsetWidth||0;
  const left=compact?16:Math.min(panelWidth+24,width*.30), right=compact?16:Math.min(405,width*.36);
  const targetX=left+(width-left-right)/2, targetY=compact?height*.23:height/2;
  const transform=d3.zoomIdentity.translate(targetX-node.x*scale,targetY-node.y*scale).scale(scale);
  state.svg.transition().duration(reducedMotion()?0:650).call(state.zoomBehavior.transform,transform);
}

function zoomToNodeSet(nodeIds, animate = true, options = {}) {
  if (!state.svg || !state.zoomBehavior || !nodeIds.size) return;

  const nodes = state.nodes.filter(
    (node) => !isFiction(node) && nodeIds.has(node.id) && Number.isFinite(node.x)
  );
  if (!nodes.length) return;

  const { width, height } = diagramContainer.getBoundingClientRect();
  const compact=width<=900;
  const panelWidth=interfacePanel?.offsetWidth||0;
  const selectedRecord=state.nodeById.get(state.selectedNodeId);
  const leftPadding=compact?18:Math.min(panelWidth+28,width*.32);
  const rightPadding=compact?18:selectedRecord&&!options.initial?Math.min(405,width*.36):84;
  const topPadding=options.initial?(compact?65:20):(compact?76:54);
  const bottomPadding=options.initial?(compact?80:26):(compact?(selectedRecord?Math.round(height*.60):96):72);

  let minX = d3.min(
    nodes,
    (node) => node.x - (node._width * (node._visualScale || 1)) / 2
  );
  let maxX = d3.max(
    nodes,
    (node) => node.x + (node._width * (node._visualScale || 1)) / 2
  );
  let minY = d3.min(
    nodes,
    (node) => node.y - (node._height * (node._visualScale || 1)) / 2
  );
  let maxY = d3.max(
    nodes,
    (node) => node.y + (node._height * (node._visualScale || 1)) / 2
  );

  if(options.initial)for(const box of state.annotationBoxes.values()){
    minX=Math.min(minX,box.x);maxX=Math.max(maxX,box.x+box.w);minY=Math.min(minY,box.y);maxY=Math.max(maxY,box.y+box.h);
  }
  const boundsWidth = Math.max(1, maxX - minX);
  const boundsHeight = Math.max(1, maxY - minY);
  const availableWidth = Math.max(100, width - leftPadding - rightPadding);
  const availableHeight = Math.max(100, height - topPadding - bottomPadding);
  let scale = clamp(
    Math.min(availableWidth / boundsWidth, availableHeight / boundsHeight) * (options.initial ? (compact ? 1.0 : 1.12) : 0.90),
    0.20,
    3.2
  );

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const viewportCenterX = leftPadding + availableWidth / 2;
  const viewportCenterY = topPadding + availableHeight / 2;
  let tx=viewportCenterX-centerX*scale, ty=viewportCenterY-centerY*scale;
  if(options.initial&&!compact&&state.annotationBoxes.size){
    const labels=[...state.annotationBoxes.values()],lx=d3.min(labels,b=>b.x),rx=d3.max(labels,b=>b.x+b.w),ly=d3.min(labels,b=>b.y),ry=d3.max(labels,b=>b.y+b.h);
    // Let peripheral points extend offscreen, but never start with a fiction title cropped.
    scale=Math.min(scale,(width-32)/(rx-lx),(height-32)/(ry-ly));
    tx=clamp(viewportCenterX-centerX*scale,16-lx*scale,width-16-rx*scale);
    ty=clamp(viewportCenterY-centerY*scale,16-ly*scale,height-16-ry*scale);
  }

  const transform = d3.zoomIdentity
    .translate(
      tx,
      ty
    )
    .scale(scale);

  const target = animate && !reducedMotion() ? state.svg.transition().duration(620) : state.svg;
  target.call(state.zoomBehavior.transform, transform);
}

function restoreExploreZoom() {
  if (!state.svg || !state.zoomBehavior) return;
  const transform = state.exploreTransform || d3.zoomIdentity;
  state.svg
    .transition()
    .duration(reducedMotion() ? 0 : 520)
    .call(state.zoomBehavior.transform, transform);
}

function recordLabel(n){return n.number?`${n.number}: ${n.title}`:n.title;}
function categoryMark(n){const category=n.category==="sci-fi"?"fiction":n.category||"default";return `<span class="category-mark ${isFiction(n)?"mark-fiction":""}" style="--mark-color:${colorForCategory(n.category)}" aria-hidden="true"></span>`;}
function neighborButtonHTML(n){return `<button class="preview-neighbor" type="button" data-node-id="${escapeAttribute(n.id)}" aria-label="${escapeAttribute(recordLabel(n)+", "+(isFiction(n)?"fiction":n.category))}">${categoryMark(n)}<span>${escapeHTML(recordLabel(n))}</span></button>`;}
function showPreview(node, options = {}) {
  if (!preview || !previewContent || !node) return;

  const { transient = false } = options;
  const metrics = getNodeMetrics(node);
  const numberPrefix = node.number ? `${escapeHTML(node.number)}: ` : "";
  const imageHTML = node.image
    ? `<img src="${escapeAttribute(window.ARCHIVE_IMAGES?.[node.image] || validHttpURL(node.image) || "./images/" + encodeURIComponent(node.image))}" class="preview-image" alt="">`
    : "";
  const captionHTML = node.caption
    ? `<div class="preview-caption">${escapeHTML(node.caption)}</div>`
    : "";
  const fiction=isFiction(node), published=fiction&&node.fictionAccess==="published", withheld=fiction&&node.fictionAccess==="withheld";
  const accessLabel=fiction?(published?"Fiction · published":withheld?"Fiction · manuscript, unavailable":"Fiction · manuscript, on request"):node.category;
  const actionHTML = transient ? "" : withheld ? `<p class="publication-missing">This manuscript is currently unavailable for borrowing.</p>` : fiction&&!published
    ? borrowFormHTML(node)
    : node.link ? `<div class="source-block"><a class="preview-action source-action" href="${escapeAttribute(node.link)}" target="_blank" rel="noopener noreferrer">${published?"Open publication":"Open source"}</a></div>`
    : published?`<p class="publication-missing">Publication source has not been added.</p>`:"";

  const metricItems = [
    `${metrics.degree} ${metrics.degree === 1 ? "relation" : "relations"}`,
  ];

  if (node.category === "external link") {
    metricItems.push(
      `${metrics.studyCount} linked ${
        metrics.studyCount === 1 ? "study" : "studies"
      }`
    );

    if (metrics.studyCount > 0) {
      metricItems.push(`${formatWeightRatio(metrics.studyCount)}× median weight`);
    }
  } else if (clean(node.number)) {
    metricItems.push(
      `${metrics.sourceCount} ${
        metrics.sourceCount === 1 ? "source" : "sources"
      }`
    );
  }

  if (
    node.category === "external link" &&
    metrics.earliestStudy !== null &&
    metrics.latestStudy !== null &&
    metrics.earliestStudy !== metrics.latestStudy
  ) {
    metricItems.push(`#${metrics.earliestStudy}–#${metrics.latestStudy}`);
  }

  const metricsHTML = `
    <div class="preview-metrics">
      ${metricItems
        .map(
          (item) =>
            `<span class="preview-metric">${escapeHTML(item)}</span>`
        )
        .join("")}
    </div>
  `;

  const relationNodes =
    node.category === "external link"
      ? metrics.numberedNeighbors.filter(neighbor=>!isFiction(neighbor))
      : isFiction(node) ? metrics.neighbors.filter(member => !isFiction(member)).sort((a,b) => (a.number ? 0 : 1) - (b.number ? 0 : 1) || (Number(a.number)||0) - (Number(b.number)||0) || a.title.localeCompare(b.title)) : metrics.externalNeighbors;

  const relationsTitle =
    node.category === "external link"
      ? "Directly linked studies"
      : isFiction(node) ? "Constellation members" : "Connected references";

  const relationsHTML = relationNodes.length
    ? `
      <div class="preview-relations">
        <div class="preview-relations-title">${relationsTitle}</div>
        <div class="preview-neighbor-list">
          ${relationNodes.map(neighborButtonHTML).join("")}
        </div>
      </div>
    `
    : "";

  const relatedFictions = metrics.neighbors.filter(isFiction).sort((a,b) => Number(a.number)-Number(b.number));
  const relatedFictionsHTML = relatedFictions.length ? `
    <div class="preview-relations related-fiction-list">
      <div class="preview-relations-title">${isFiction(node) ? "Related fictions" : "Fiction constellations containing this study"}</div>
      <div class="preview-neighbor-list">${relatedFictions.map(neighborButtonHTML).join("")}</div>
    </div>` : "";
  previewContent.innerHTML = `
    <div class="preview-state">${transient ? "Preview · click to pin" : "Pinned"}</div>
    ${imageHTML}
    <div class="preview-scroll-body">
      <strong>${numberPrefix}${escapeHTML(node.title)}</strong>
      <div class="preview-category">${escapeHTML(accessLabel)}</div>
      ${actionHTML}
      ${captionHTML}
      ${metricsHTML}
      ${relationsHTML}
      ${relatedFictionsHTML}
    </div>`;
  state.previewNodeId=node.id;
  state.previewPinned=!transient;
  preview.classList.toggle("fiction-preview", fiction);
  preview.classList.add("is-open");
  preview.classList.toggle("is-pinned", !transient);
  preview.dataset.transient=String(transient);
  preview.dataset.pinned=String(!transient);
  preview.tabIndex=-1;
  preview.setAttribute("aria-label",`${node.title}. ${transient ? "Preview" : "Pinned details"}.`);
  // Pointer hover never repositions the panel; both record types share the same dock.
  updateRegionPresentation();
  previewContent.scrollTop=0;
}

function hidePreview() {
  state.previewNodeId = null;
  state.previewPinned = false;
  state.hoveredNodeId=null; state.hoveredRegionId=null;
  updateRegionPresentation();
  preview?.classList.remove("is-open", "is-pinned");
  if (preview) {
    preview.dataset.transient = "false";
    preview.dataset.pinned = "false";
    preview.tabIndex = -1;
    preview.setAttribute("aria-label", "Study details");
  }
  if (previewContent) previewContent.innerHTML = "";
}

function clearSelection(options = {}) {
  const { keepPreview = false } = options;
  state.selectedNodeId = null;
  state.selectedLink = null;
  updateSelectionStyles();
  if (!keepPreview) hidePreview();
}

function updateSelectionStyles() {
  state.nodeSelection?.classed(
    "is-selected",
    (node) => node.id === state.selectedNodeId
  );
  updateRegionPresentation();
}

function emphasizeConnections(nodeId) {
  if (!state.linkSelection || state.mode === "focus") return;

  state.linkSelection.style("opacity", (link) => {
    if (linkSelectionHidden(link)) return 0;
    return linkTouchesNode(link, nodeId) ? 0.9 : 0.08;
  });

  state.linkLabelSelection
    .filter((link) => link.relation)
    .style("display", (link) =>
      linkTouchesNode(link, nodeId) && !linkSelectionHidden(link)
        ? "block"
        : "none"
    );
}

function restoreConnectionOpacity() {
  if (!state.linkSelection) return;

  state.linkSelection.style("opacity", (link) =>
    linkSelectionHidden(link) ? 0 : state.mode === "focus" ? 0.62 : 0.30
  );
  hideAllLinkLabels();
}

function linkSelectionHidden(link) {
  const element = state.linkSelection
    ?.filter((candidate) => candidate.id === link.id)
    .node();
  return Boolean(
    element?.classList.contains("is-filtered-out") ||
      element?.classList.contains("focus-hidden") ||
      element?.classList.contains("focus-displayed-none")
  );
}

function showOnlyLinkLabel(linkId) {
  state.linkLabelSelection?.style("display", (link) =>
    link.id === linkId && !linkSelectionHidden(link) ? "block" : "none"
  );
}

function hideLinkLabel(linkId) {
  state.linkLabelSelection
    ?.filter((link) => link.id === linkId)
    .style("display", "none");
}

function toggleLinkLabel(linkId) {
  const label = state.linkLabelSelection?.filter(
    (link) => link.id === linkId
  );
  if (!label) return;

  const currentlyOpen = label.style("display") === "block";
  hideAllLinkLabels();
  if (!currentlyOpen) label.style("display", "block");
}

function hideAllLinkLabels() {
  state.linkLabelSelection?.style("display", "none");
}

function isLinkLabelOpen(linkId) {
  const node = state.linkLabelSelection
    ?.filter((link) => link.id === linkId)
    .node();
  return node?.style.display === "block";
}

function updateRankingList() {
  const config = getInfluenceMetricConfig();
  if (rankingDescription) {
    rankingDescription.textContent = config.description;
  }

  if (weightFormula) {
    const medianLabel = Number.isInteger(state.influenceMedian)
      ? state.influenceMedian
      : state.influenceMedian.toFixed(1);
    weightFormula.textContent = `Make node size relative to weight`;
  }

  if (!rankingList) return;

  const rankedNodes = state.nodes
    .filter((node) => config.eligible(node) && nodeMatchesBaseFilters(node))
    .map((node) => ({
      node,
      score: config.score(node),
      degree: getNodeMetrics(node).degree,
    }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.degree - a.degree ||
        a.node.title.localeCompare(b.node.title)
    )
    .slice(0, 8);

  if (!rankedNodes.length) {
    rankingList.innerHTML =
      '<li class="ranking-empty">No ranked nodes match the current filters.</li>';
    return;
  }

  let displayRank = 0;
  let previousScore = null;

  rankingList.innerHTML = rankedNodes
    .map((entry, index) => {
      if (entry.score !== previousScore) {
        displayRank = index + 1;
        previousScore = entry.score;
      }

      const unit = entry.score === 1 ? config.singular : config.plural;
      const numberPrefix = entry.node.number
        ? `#${entry.node.number} `
        : "";

      return `
        <li>
          <button
            class="ranking-item"
            type="button"
            data-node-id="${escapeAttribute(entry.node.id)}"
            title="${escapeAttribute(entry.node.title)}"
          >
            <span class="ranking-position">${displayRank}</span>
            <span class="ranking-name">${escapeHTML(
              numberPrefix + entry.node.title
            )}</span>
            <span class="ranking-score">${entry.score} ${unit} · ${formatWeightRatio(entry.score)}×</span>
          </button>
        </li>
      `;
    })
    .join("");
}

function formatWeightRatio(score) {
  const median = Math.max(state.influenceMedian || 1, 1);
  const ratio = score / median;
  return Number.isInteger(ratio) ? String(ratio) : ratio.toFixed(1);
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function updateMetricVisuals(options = {}) {
  const { restartSimulation = true } = options;
  const config = getInfluenceMetricConfig();
  const median = Math.max(state.influenceMedian || 1, 1);

  state.nodes.forEach((node) => {
    const eligible = config.eligible(node);
    const score = eligible ? config.score(node) : 0;
    const relativeWeight = score > 0 ? score / median : 0;

    node._visualScale =
      state.sizeByMetric && eligible
        ? clamp(relativeWeight, 0.5, 5)
        : 1;
  });

  state.nodeSelection?.attr("transform", nodeTransform);

  const collision = state.simulation?.force("collision");
  collision?.radius(
    (node) =>
      (Math.max(node._width, node._height) / 2) *
        (node._visualScale || 1) +
      10
  );

  if (restartSimulation && state.simulation) {
    state.simulation.alpha(0.28).restart();
  }
}

function nodeTransform(node) {
  const x = Number.isFinite(node.x) ? node.x : 0;
  const y = Number.isFinite(node.y) ? node.y : 0;
  return `translate(${x},${y}) scale(${node._visualScale || 1})`;
}

function updateResultCount(visibleNodeIds, linkVisible) {
  if (!resultCount) return;

  const visibleLinks = state.links.filter(linkVisible).length;
  const modeSuffix = state.mode === "focus" ? " · focus" : "";
  const fictionCount = state.nodes.filter(node => isFiction(node) && visibleNodeIds.has(node.id)).length;
  resultCount.textContent = `${visibleNodeIds.size-fictionCount} nodes · ${fictionCount} fiction constellations · ${visibleLinks} relations${modeSuffix}${state.dataMode==="fallback"?" · saved snapshot (live unavailable)":""}`;
}

function updateFocusResultCount(nodeIds, linkIds) {
  if (!resultCount) return;
  const fictionCount = state.nodes.filter(node => isFiction(node) && nodeIds.has(node.id)).length;
  resultCount.textContent = `${nodeIds.size-fictionCount} nodes · ${fictionCount} fiction constellations · ${linkIds.size} relations · focus${state.dataMode==="fallback"?" · saved snapshot (live unavailable)":""}`;
}

function createDragBehavior() {
  return d3.drag()
    .on("start", (event,node) => { node._didDrag=false; })
    .on("drag", (event,node) => {
      if(!node._didDrag){
        node._didDrag=true;state.dragging=true;dismissHoverPreview();
        state.simulation?.alphaTarget(0.3).restart();
      }
      node.fx=event.x;node.fy=event.y;
    })
    .on("end", (event,node) => {
      if(node._didDrag){node.fx=null;node.fy=null;node._didDrag=false;}
      if(!event.active && state.dragging){state.dragging=false;state.lastGestureEnd=performance.now();state.simulation?.alphaTarget(0);}
    });
}

function resizeDiagram() {
  if (!state.svg || !state.simulation) return;
  const {width,height}=diagramContainer.getBoundingClientRect(),old=state.viewportSize||{width,height};
  state.viewportSize={width,height};
  state.svg.attr("width",width).attr("height",height).attr("viewBox",`0 0 ${width} ${height}`);
  // The graph uses a settled world coordinate system. Resizing the viewport
  // never reheats the simulation or displaces its stable label placements.
  const selected=state.nodeById.get(state.selectedNodeId);
  if(state.mode==="focus"&&selected){const {nodeIds}=getFocusNeighborhood(selected.id);zoomToNodeSet(nodeIds,false);}
  else if(!state.userNavigated&&!selected)zoomToNodeSet(new Set(state.nodes.map(n=>n.id)),false,{initial:true});
  else {const t=d3.zoomTransform(state.svg.node());state.svg.call(state.zoomBehavior.transform,d3.zoomIdentity.translate(t.x+(width-old.width)/2,t.y+(height-old.height)/2).scale(t.k));}
}

function isNodeHidden(node) {
  if (isFiction(node)) return !state.regionVisibleIds.has(node.id);
  const element = state.nodeSelection
    ?.filter((candidate) => candidate.id === node.id)
    .node();
  return Boolean(
    element?.classList.contains("is-filtered-out") ||
      element?.classList.contains("focus-hidden") ||
      element?.classList.contains("focus-displayed-none")
  );
}

function linkTouchesNode(link, nodeId) {
  return (
    linkEndpointId(link.source) === nodeId ||
    linkEndpointId(link.target) === nodeId
  );
}

function linkEndpointId(endpoint) {
  return typeof endpoint === "object" ? endpoint.id : endpoint;
}

function colorForCategory(category) {
  return colorMap[category] || colorMap.default;
}

function nodeAccessibleLabel(node) {
  const number = node.number ? `Study ${node.number}. ` : "";
  const metrics = getNodeMetrics(node);
  return `${number}${node.title}. ${node.category}. ${metrics.degree} relations. ${node.caption}`.trim();
}

function wrapWords(text, maxCharacters) {
  const words = clean(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [""];

  const lines = [];
  let currentLine = [];

  words.forEach((word) => {
    const testLine = [...currentLine, word].join(" ");
    if (testLine.length > maxCharacters && currentLine.length) {
      lines.push(currentLine.join(" "));
      currentLine = [word];
    } else {
      currentLine.push(word);
    }
  });

  if (currentLine.length) lines.push(currentLine.join(" "));
  return lines;
}

function normalizeSearch(value) {
  return clean(value).toLowerCase();
}

function clean(value) {
  return String(value ?? "").trim();
}

function isTouchLayout() {
  return window.matchMedia("(max-width: 900px), (hover: none)").matches;
}

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function escapeHTML(value) {
  return clean(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHTML(value).replaceAll("`", "&#096;");
}

// A fiction has metadata and relations but no x/y coordinate, rect, or force vertex.
function isFiction(node) { return node?.category === "sci-fi"; }
function isFictionLink(link) {
  return isFiction(state.nodeById.get(linkEndpointId(link.source))) ||
    isFiction(state.nodeById.get(linkEndpointId(link.target)));
}
function fictionCohesion(manuscripts) {
  const groups = manuscripts.map(n => getNodeMetrics(n).neighbors.filter(member => !isFiction(member)));
  // A weak group force on the actual member points (computed mean, no phantom anchor).
  return alpha => {
    for (const group of groups) {
      if(group.length < 2) continue;
      const cx = d3.mean(group, n => n.x), cy = d3.mean(group, n => n.y);
      const radius = 85 + 24 * Math.sqrt(group.length);
      for(const point of group) {
        const dx=cx-point.x, dy=cy-point.y, distance=Math.hypot(dx,dy);
        if(distance>radius) {
          const strength=alpha*.135*(distance-radius)/distance;
          point.vx+=dx*strength; point.vy+=dy*strength;
        }
      }
    }
  };
}
function activeFiction() {
  const id = state.previewPinned ? state.previewNodeId : (state.hoveredRegionId || state.selectedNodeId);
  const node = state.nodeById.get(id);
  return isFiction(node) && state.regionVisibleIds.has(id) ? node : null;
}
function regionMembers(node) {
  return getNodeMetrics(node).neighbors.filter(member => !isFiction(member) && state.regionVisibleIds.has(member.id) &&
    Number.isFinite(member.x) && Number.isFinite(member.y));
}
function updateRegionPresentation() {
  if (!state.regionSelection) return;
  const active = activeFiction();
  const members = new Set(active ? regionMembers(active).map(node => node.id) : []);
  const currentPoint = state.nodeById.get(state.previewPinned ? state.previewNodeId : (state.hoveredNodeId || state.selectedNodeId));
  const relevant = new Set(active ? getNodeMetrics(active).neighbors.filter(isFiction).map(n=>n.id) : currentPoint && !isFiction(currentPoint) ? getNodeMetrics(currentPoint).neighbors.filter(isFiction).map(n=>n.id) : []);
  state.svg?.classed("constellation-active", !!active);
  for(const selection of [state.regionSelection,state.regionLabelSelection]) {
    selection?.style("display", node => state.regionVisibleIds.has(node.id) && regionMembers(node).length ? null : "none")
      .classed("region-active", node => !!active && node.id === active.id)
      .classed("region-related", node => relevant.has(node.id))
      .classed("region-muted", node => !!active && node.id !== active.id && !relevant.has(node.id));
  }
  state.nodeSelection?.classed("is-region-member", node => members.has(node.id));
  state.linkSelection?.classed("member-pair", link => members.has(linkEndpointId(link.source)) && members.has(linkEndpointId(link.target)));
}
function updateRegionGeometry() {
  if (!state.regionSelection) return;
  const visiblePoints=state.nodes.filter(n=>!isFiction(n)&&state.regionVisibleIds.has(n.id)&&Number.isFinite(n.x));
  const occupied=visiblePoints.map(n=>({x:n.x-(n._width||20)*(n._visualScale||1)/2-5,y:n.y-(n._height||20)*(n._visualScale||1)/2-4,w:(n._width||20)*(n._visualScale||1)+10,h:(n._height||20)*(n._visualScale||1)+8}));
  const labels=[], geometries=new Map();
  const measure=document.createElement("canvas").getContext("2d");
  if(measure)measure.font="italic 500 10px Arial, sans-serif";
  const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
  const ordered=state.nodes.filter(n=>isFiction(n)&&state.regionVisibleIds.has(n.id)).sort((a,b)=>Number(a.number)-Number(b.number));
  for(const node of ordered) {
    const members=regionMembers(node);
    if(!members.length)continue;
    const signature=node.id+":"+members.map(m=>m.id).sort().join(",");
    let layout=state.constellationLayouts.get(signature);
    if(!layout){
      const fresh=constellationGeometry(members);
      layout={pairs:fresh.edges.map(([a,b])=>[a.id,b.id]),placement:null};
      state.constellationLayouts.set(signature,layout);
    }
    const edges=layout.pairs.map(([a,b])=>[state.nodeById.get(a),state.nodeById.get(b)]);
    const text=recordLabel(node),width=Math.max(26,measure?.measureText(text).width||text.length*5.45),height=14;
    // Evaluate candidate placements only for a newly visible member set.
    if(!layout.placement){
      const candidates=[];
      for(const [a,b] of edges){
        const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
        if(len<10)continue;
        for(const t of [.22,.35,.5,.65,.78])for(const side of [-1,1])for(const gap of [8,16,24,36,52,72,96,124]){
          const ox=-side*dy/len*gap,oy=side*dx/len*gap+height/3;
          const ideal=Math.abs(dy)>Math.abs(dx)*.8?(side*dy>0?"end":"start"):"middle";
          for(const anchor of ["middle","start","end"]){
            candidates.push({a:a.id,b:b.id,t,ox,oy,anchor,bias:gap*1.1+Math.abs(dy)/len*5+Math.abs(t-.5)*10+(anchor===ideal?0:8)});
          }
        }
      }
      if(!candidates.length){const m=members[0];candidates.push({a:m.id,b:m.id,t:0,ox:0,oy:-(m._height||20)*(m._visualScale||1)/2-10,anchor:"middle",bias:0});}
      let best=null,bestScore=Infinity;
      for(const c of candidates){
        const position=labelPosition(c,width,height);let score=c.bias;
        for(const rect of occupied)score+=overlap(position.box,rect)*120;
        for(const rect of labels)score+=overlap(position.box,rect)*220;
        if(score<bestScore){bestScore=score;best=c;}
      }
      layout.placement=best;
    }
    const label=labelPosition(layout.placement,width,height);
    labels.push(label.box);
    geometries.set(node.id,{edges,path:edges.map(([a,b])=>`M${a.x},${a.y}L${b.x},${b.y}`).join(""),label,signature});
  }
  state.annotationBoxes=new Map([...geometries].map(([id,g])=>[id,g.label.box]));
  state.regionSelection.each(function(node){const g=geometries.get(node.id);d3.select(this).attr("d",g?.path||"").attr("data-segments",g?.edges.length||0);});
  state.regionLabelSelection.each(function(node){
    const g=geometries.get(node.id),label=g?.label;
    d3.select(this).attr("x",label?.x??0).attr("y",label?.y??0).attr("text-anchor",label?.anchor??"start").attr("data-layout-key",g?.signature||null).style("visibility",label?null:"hidden");
  });
  updateRegionPresentation();
}
function labelPosition(p,width,height){
  const a=state.nodeById.get(p.a),b=state.nodeById.get(p.b);
  const x=a.x+(b.x-a.x)*p.t+p.ox,y=a.y+(b.y-a.y)*p.t+p.oy;
  const left=p.anchor==="middle"?x-width/2:p.anchor==="end"?x-width:x;
  return {x,y,anchor:p.anchor,box:{x:left-4,y:y-12,w:width+8,h:height+4}};
}
// Draw only n−1 straight segments connecting the direct member points. The
// minimum spanning tree is a visual grouping device, not additional data links.
// A single visible member has an annotation but no fabricated connector.
function constellationGeometry(members) {
  if(!members.length)return {members,edges:[],path:""};
  const visited=new Set([0]),edges=[];
  while(visited.size<members.length) {
    let a=-1,b=-1,best=Infinity;
    for(const i of visited) for(let j=0;j<members.length;j++) if(!visited.has(j)) {
      const u=members[i],v=members[j],distance=(u.x-v.x)**2+(u.y-v.y)**2;
      if(distance<best){best=distance;a=i;b=j;}
    }
    if(b<0)break;
    visited.add(b);edges.push([members[a],members[b]]);
  }
  return {members,edges,path:edges.map(([a,b])=>`M${a.x},${a.y}L${b.x},${b.y}`).join("")};
}
function borrowFormHTML(node){
  const configured=clean(window.ARCHIVE_BORROW_FORM_URL);
  if(/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(configured)){
    const url=new URL(configured);url.searchParams.set("study",node.requestNumber);
    return `<div class="borrow-block"><iframe class="borrow-frame" title="Request to borrow ${escapeAttribute(node.title)}" src="${escapeAttribute(url.href)}" loading="eager" referrerpolicy="strict-origin-when-cross-origin"></iframe><a class="borrow-fallback" href="${escapeAttribute(url.href)}" target="_blank" rel="noopener noreferrer">Open request form if it does not load</a></div>`;
  }
  return `<div class="borrow-block"><form class="borrow-form" data-demo-borrow="true"><label for="borrow-email">Your subscriber email</label><input id="borrow-email" type="email" autocomplete="email" required maxlength="254" placeholder="you@example.com"><button class="preview-action borrow-action" type="submit">Request to borrow</button><p>Your email is used to check your subscription and respond to this request. Reading copies are sent individually in the body of an email, subject to approval.</p><p class="borrow-form-note" role="status">Preview only — delivery is not connected.</p></form></div>`;
}
function buildLoanCatalogue() {
  if(!loanList)return;
  loanList.innerHTML = state.nodes.filter(isFiction).sort((a,b)=>Number(a.number)-Number(b.number))
    .map(node=>`<button type="button" class="catalogue-row" data-manuscript-id="${escapeAttribute(node.id)}">
      ${categoryMark(node)}<span class="catalogue-title">${escapeHTML(recordLabel(node))}</span><span class="catalogue-status">${node.fictionAccess==="published"?"Published":node.fictionAccess==="withheld"?"Unavailable":"On request"}</span><span class="catalogue-arrow" aria-hidden="true">›</span>
    </button>`).join("");
}
