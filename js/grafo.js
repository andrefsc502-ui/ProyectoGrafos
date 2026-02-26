(() => {
  const canvas = document.getElementById("board");
  const ctx = canvas.getContext("2d");

  const el = (id) => document.getElementById(id);

  const ui = {
    modeSelect: el("modeSelect"),
    modeNode: el("modeNode"),
    modeEdge: el("modeEdge"),
    nodeLabel: el("nodeLabel"),
    nodeColor: el("nodeColor"),
    edgeWeight: el("edgeWeight"),
    edgeColor: el("edgeColor"),
    edgeDirected: el("edgeDirected"),
    applyColors: el("applyColors"),
    deleteSelected: el("deleteSelected"),
    clearAll: el("clearAll"),
    genMatrix: el("genMatrix"),
    matrixArea: el("matrixArea"),
    statsArea: el("statsArea"),

    // Camino crítico
    startNode: el("startNode"),
    endNode: el("endNode"),
    onlyCritical: el("onlyCritical"),
    findCritical: el("findCritical"),
    clearCritical: el("clearCritical"),
    criticalOutput: el("criticalOutput"),
  };

  const Mode = Object.freeze({
    SELECT: "select",
    NODE: "node",
    EDGE: "edge",
  });

  // Nodos más grandes
  const RADIUS = 40;

  let mode = Mode.SELECT;
  let nodes = [];
  let edges = [];
  let selected = { type: null, id: null };
  let draggingNodeId = null;
  let dragOffset = { x: 0, y: 0 };

  let edgeFromNodeId = null;

  // Resaltado de camino crítico
  const highlight = {
    nodeIds: new Set(),
    edgeIds: new Set(),
    only: false
  };

  const uid = () => Math.random().toString(16).slice(2) + Date.now().toString(16);

  function setMode(next) {
    mode = next;
    ui.modeSelect.classList.toggle("active", mode === Mode.SELECT);
    ui.modeNode.classList.toggle("active", mode === Mode.NODE);
    ui.modeEdge.classList.toggle("active", mode === Mode.EDGE);
    edgeFromNodeId = null;
    draw();
  }

  function getMousePos(evt) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (evt.clientX - rect.left) * scaleX,
      y: (evt.clientY - rect.top) * scaleY,
    };
  }

  function dist(a, b) {
    const dx = a.x - b.x, dy = a.y - b.y;
    return Math.hypot(dx, dy);
  }

  function findNodeAt(p) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (dist(p, n) <= RADIUS) return n;
    }
    return null;
  }

  function pointToSegmentDistance(p, a, b) {
    const vx = b.x - a.x, vy = b.y - a.y;
    const wx = p.x - a.x, wy = p.y - a.y;
    const c1 = vx * wx + vy * wy;
    if (c1 <= 0) return Math.hypot(p.x - a.x, p.y - a.y);
    const c2 = vx * vx + vy * vy;
    if (c2 <= c1) return Math.hypot(p.x - b.x, p.y - b.y);
    const t = c1 / c2;
    const px = a.x + t * vx, py = a.y + t * vy;
    return Math.hypot(p.x - px, p.y - py);
  }

  function findEdgeAt(p) {
    const tol = 12;

    for (let i = edges.length - 1; i >= 0; i--) {
      const e = edges[i];
      const from = nodes.find(n => n.id === e.from);
      const to = nodes.find(n => n.id === e.to);
      if (!from || !to) continue;

      if (e.from === e.to) {
        const loopCenter = { x: from.x + RADIUS * 0.9, y: from.y - RADIUS * 0.9 };
        const loopR = RADIUS * 0.9;
        const d = Math.abs(dist(p, loopCenter) - loopR);
        if (d <= tol) return e;
      } else {
        const d = pointToSegmentDistance(p, from, to);
        if (d <= tol) return e;
      }
    }
    return null;
  }

  function refreshNodeOptions() {
    const items = nodes.map(n => ({ id: n.id, label: n.label }))
                      .sort((a,b) => a.label.localeCompare(b.label, "es"));

    const prevStart = ui.startNode.value;
    const prevEnd = ui.endNode.value;

    ui.startNode.innerHTML = "";
    ui.endNode.innerHTML = "";

    if (items.length === 0) {
      ui.startNode.innerHTML = `<option value="">(sin nodos)</option>`;
      ui.endNode.innerHTML = `<option value="">(sin nodos)</option>`;
      return;
    }

    for (const it of items) {
      const o1 = document.createElement("option");
      o1.value = it.id;
      o1.textContent = it.label;
      ui.startNode.appendChild(o1);

      const o2 = document.createElement("option");
      o2.value = it.id;
      o2.textContent = it.label;
      ui.endNode.appendChild(o2);
    }

    // Reintentar mantener selección previa
    if (items.some(x => x.id === prevStart)) ui.startNode.value = prevStart;
    if (items.some(x => x.id === prevEnd)) ui.endNode.value = prevEnd;

    // Si inicio y fin quedan iguales, mover fin a otro si existe
    if (ui.startNode.value === ui.endNode.value && items.length >= 2) {
      ui.endNode.value = items[1].id;
    }
  }

  function addNode(p) {
    const labelInput = ui.nodeLabel.value.trim();
    const autoLabel = `N${nodes.length + 1}`;

    const node = {
      id: uid(),
      x: p.x,
      y: p.y,
      label: labelInput || autoLabel,
      color: ui.nodeColor.value,
    };
    nodes.push(node);
    ui.nodeLabel.value = "";

    selected = { type: "node", id: node.id };
    refreshNodeOptions();
    draw();
  }

  function addEdge(fromId, toId) {
    const weight = Number(ui.edgeWeight.value);
    const w = Number.isFinite(weight) ? weight : 1;

    const edge = {
      id: uid(),
      from: fromId,
      to: toId,
      weight: w,
      directed: !!ui.edgeDirected.checked,
      color: ui.edgeColor.value,
    };

    edges.push(edge);
    selected = { type: "edge", id: edge.id };
    edgeFromNodeId = null;

    // si cambia el grafo, el camino crítico resaltado deja de ser válido
    clearCriticalHighlight(false);
    draw();
  }

  function deleteSelected() {
    if (!selected.type) return;

    if (selected.type === "node") {
      const nodeId = selected.id;
      nodes = nodes.filter(n => n.id !== nodeId);
      edges = edges.filter(e => e.from !== nodeId && e.to !== nodeId);
    } else if (selected.type === "edge") {
      edges = edges.filter(e => e.id !== selected.id);
    }
    selected = { type: null, id: null };
    edgeFromNodeId = null;

    clearCriticalHighlight(false);
    refreshNodeOptions();
    draw();
  }

  function clearAll() {
    nodes = [];
    edges = [];
    selected = { type: null, id: null };
    edgeFromNodeId = null;

    clearCriticalHighlight(true);

    ui.matrixArea.innerHTML = `<div class="muted">Aún no se generó la matriz.</div>`;
    ui.statsArea.innerHTML = `<div class="muted">—</div>`;
    refreshNodeOptions();
    draw();
  }

  function applyColorsToSelected() {
    if (!selected.type) return;

    if (selected.type === "node") {
      const n = nodes.find(x => x.id === selected.id);
      if (n) n.color = ui.nodeColor.value;
    } else if (selected.type === "edge") {
      const e = edges.find(x => x.id === selected.id);
      if (e) e.color = ui.edgeColor.value;
    }
    draw();
  }

  function drawArrowhead(ax, ay, bx, by) {
    const headLen = 14;
    const angle = Math.atan2(by - ay, bx - ax);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - headLen * Math.cos(angle - Math.PI / 7), by - headLen * Math.sin(angle - Math.PI / 7));
    ctx.lineTo(bx - headLen * Math.cos(angle + Math.PI / 7), by - headLen * Math.sin(angle + Math.PI / 7));
    ctx.closePath();
    ctx.fill();
  }

  function isEdgeHighlighted(e) {
    return highlight.edgeIds.has(e.id);
  }
  function isNodeHighlighted(n) {
    return highlight.nodeIds.has(n.id);
  }

  function drawEdge(e) {
    const from = nodes.find(n => n.id === e.from);
    const to = nodes.find(n => n.id === e.to);
    if (!from || !to) return;

    if (highlight.only && highlight.edgeIds.size > 0 && !isEdgeHighlighted(e)) return;

    const isSelected = selected.type === "edge" && selected.id === e.id;
    const isHi = isEdgeHighlighted(e);

    ctx.save();

    // estilo base
    ctx.strokeStyle = e.color;
    ctx.fillStyle = e.color;
    ctx.lineWidth = isSelected ? 3.6 : 2.4;

    // resaltado camino crítico
    if (isHi) {
      ctx.shadowColor = "rgba(79,140,255,.85)";
      ctx.shadowBlur = 14;
      ctx.lineWidth = 4.8;
    }

    if (e.from === e.to) {
      const loopCenter = { x: from.x + RADIUS * 0.9, y: from.y - RADIUS * 0.9 };
      const loopR = RADIUS * 0.9;

      ctx.beginPath();
      ctx.arc(loopCenter.x, loopCenter.y, loopR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 13px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(e.weight), loopCenter.x, loopCenter.y - loopR - 12);

      if (e.directed) {
        ctx.fillStyle = e.color;
        drawArrowhead(loopCenter.x - loopR, loopCenter.y, loopCenter.x, loopCenter.y - loopR);
      }

      ctx.restore();
      return;
    }

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;

    const start = { x: from.x + ux * RADIUS, y: from.y + uy * RADIUS };
    const end = { x: to.x - ux * RADIUS, y: to.y - uy * RADIUS };

    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();

    if (e.directed) {
      drawArrowhead(start.x, start.y, end.x, end.y);
    }

    // peso
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 13px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(e.weight), mid.x, mid.y - 12);

    ctx.restore();
  }

  function drawNode(n) {
    if (highlight.only && highlight.nodeIds.size > 0 && !isNodeHighlighted(n)) return;

    const isSelected = selected.type === "node" && selected.id === n.id;
    const isEdgeFrom = edgeFromNodeId === n.id && mode === Mode.EDGE;
    const isHi = isNodeHighlighted(n);

    ctx.save();

    if (isSelected || isEdgeFrom || isHi) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, RADIUS + 7, 0, Math.PI * 2);

      if (isHi) {
        ctx.fillStyle = "rgba(79,140,255,.18)";
      } else if (isEdgeFrom) {
        ctx.fillStyle = "rgba(79,140,255,.22)";
      } else {
        ctx.fillStyle = "rgba(255,255,255,.10)";
      }
      ctx.fill();
    }

    // nodo
    ctx.beginPath();
    ctx.arc(n.x, n.y, RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = n.color;
    ctx.fill();

    // borde
    ctx.lineWidth = isSelected ? 3.2 : 1.6;
    ctx.strokeStyle = isSelected ? "rgba(255,255,255,.85)" : "rgba(0,0,0,.35)";

    if (isHi) {
      ctx.shadowColor = "rgba(79,140,255,.85)";
      ctx.shadowBlur = 14;
      ctx.lineWidth = 3.6;
      ctx.strokeStyle = "rgba(255,255,255,.90)";
    }

    ctx.stroke();

    // etiqueta
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#0b0f17";
    ctx.font = "900 14px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(n.label, n.x, n.y);

    ctx.restore();
  }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const e of edges) drawEdge(e);
    for (const n of nodes) drawNode(n);

    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.font = "700 12px system-ui";
    const modeLabel =
      mode === Mode.SELECT ? "Modo: Seleccionar/Mover" :
      mode === Mode.NODE   ? "Modo: Agregar Nodo (click para crear)" :
                             "Modo: Agregar Arista (click origen y destino)";
    ctx.fillText(modeLabel, 14, 20);
    ctx.restore();
  }

  // ===== MATRIZ =====
  function normalizeNodeOrder() {
    return nodes.map((n, idx) => ({ ...n, idx }));
  }

  function buildAdjMatrix() {
    const ordered = normalizeNodeOrder();
    const n = ordered.length;

    const indexOf = new Map();
    for (let i = 0; i < n; i++) indexOf.set(ordered[i].id, i);

    const A = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));

    for (const e of edges) {
      const i = indexOf.get(e.from);
      const j = indexOf.get(e.to);
      if (i == null || j == null) continue;

      A[i][j] += e.weight;

      if (!e.directed && i !== j) {
        A[j][i] += e.weight;
      }
    }

    return { A, ordered };
  }

  function computeRowCol(A) {
    const n = A.length;

    const rowSums = Array(n).fill(0);
    const colSums = Array(n).fill(0);
    const rowCounts = Array(n).fill(0);
    const colCounts = Array(n).fill(0);

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const v = A[i][j];
        rowSums[i] += v;
        colSums[j] += v;
        if (v !== 0) {
          rowCounts[i] += 1;
          colCounts[j] += 1;
        }
      }
    }

    const maxRowSum = n ? Math.max(...rowSums) : 0;
    const maxColSum = n ? Math.max(...colSums) : 0;
    const maxRowCount = n ? Math.max(...rowCounts) : 0;
    const maxColCount = n ? Math.max(...colCounts) : 0;

    return { rowSums, colSums, rowCounts, colCounts, maxRowSum, maxColSum, maxRowCount, maxColCount };
  }

  function renderMatrix() {
    const { A, ordered } = buildAdjMatrix();
    const n = A.length;

    if (n === 0) {
      ui.matrixArea.innerHTML = `<div class="muted">No hay nodos. Agrega nodos para generar la matriz.</div>`;
      ui.statsArea.innerHTML = `<div class="muted">—</div>`;
      return;
    }

    const stats = computeRowCol(A);

    let html = `<table class="matrix">`;
    html += `<thead><tr><th></th>`;

    for (let j = 0; j < n; j++) html += `<th>${ordered[j].label}</th>`;
    html += `<th class="meta">ΣFila</th><th class="meta">#Fila</th>`;
    html += `</tr></thead><tbody>`;

    for (let i = 0; i < n; i++) {
      html += `<tr>`;
      html += `<td class="rowhdr">${ordered[i].label}</td>`;
      for (let j = 0; j < n; j++) html += `<td>${A[i][j]}</td>`;
      html += `<td class="meta">${stats.rowSums[i]}</td>`;
      html += `<td class="meta">${stats.rowCounts[i]}</td>`;
      html += `</tr>`;
    }

    html += `<tr>`;
    html += `<td class="rowhdr">ΣCol</td>`;
    for (let j = 0; j < n; j++) html += `<td class="meta">${stats.colSums[j]}</td>`;
    html += `<td class="meta">—</td><td class="meta">—</td>`;
    html += `</tr>`;

    html += `<tr>`;
    html += `<td class="rowhdr">#Col</td>`;
    for (let j = 0; j < n; j++) html += `<td class="meta">${stats.colCounts[j]}</td>`;
    html += `<td class="meta">—</td><td class="meta">—</td>`;
    html += `</tr>`;

    html += `</tbody></table>`;

    ui.matrixArea.innerHTML = html;

    ui.statsArea.innerHTML = `
      <div class="item"><div class="k">Máximo contador de filas (#Fila)</div><div class="v">${stats.maxRowCount}</div></div>
      <div class="item"><div class="k">Máximo contador de columnas (#Col)</div><div class="v">${stats.maxColCount}</div></div>
      <div class="item"><div class="k">Máximo valor de fila (ΣFila)</div><div class="v">${stats.maxRowSum}</div></div>
      <div class="item"><div class="k">Máximo valor de columna (ΣCol)</div><div class="v">${stats.maxColSum}</div></div>
    `;
  }

  // ===== CAMINO CRÍTICO (DAG) =====
  function clearCriticalHighlight(resetOutput) {
    highlight.nodeIds.clear();
    highlight.edgeIds.clear();
    highlight.only = false;
    ui.onlyCritical.checked = false;
    if (resetOutput) {
      ui.criticalOutput.innerHTML = `<div class="muted">Aún no se calculó el camino crítico.</div>`;
    }
    draw();
  }

  function validateForCriticalPath(startId, endId) {
    if (!startId || !endId) return { ok: false, msg: "Selecciona nodo inicio y nodo fin." };
    if (startId === endId) return { ok: false, msg: "Inicio y fin deben ser diferentes." };
    if (nodes.length < 2) return { ok: false, msg: "Debes tener al menos 2 nodos." };
    if (edges.length === 0) return { ok: false, msg: "Debes tener aristas para calcular camino crítico." };

    // 1) Debe ser dirigido: todas las aristas dirigidas
    const undirected = edges.find(e => !e.directed);
    if (undirected) return { ok: false, msg: "Condición fallida: el grafo debe ser dirigido (todas las aristas deben estar en 'dirigida')." };

    // 2) Pesos no negativos
    const neg = edges.find(e => e.weight < 0);
    if (neg) return { ok: false, msg: "Condición fallida: los pesos deben ser no negativos (>= 0)." };

    // 3) DAG (sin ciclos): Kahn
    const adj = new Map();
    const indeg = new Map();
    for (const n of nodes) {
      adj.set(n.id, []);
      indeg.set(n.id, 0);
    }

    for (const e of edges) {
      // bucle = ciclo
      if (e.from === e.to) return { ok: false, msg: "Condición fallida: hay un bucle (ciclo). Un DAG no puede tener ciclos." };
      adj.get(e.from).push({ to: e.to, w: e.weight, edgeId: e.id });
      indeg.set(e.to, indeg.get(e.to) + 1);
    }

    const q = [];
    for (const [id, d] of indeg.entries()) if (d === 0) q.push(id);

    const topo = [];
    while (q.length) {
      const u = q.shift();
      topo.push(u);
      for (const nx of adj.get(u)) {
        const v = nx.to;
        indeg.set(v, indeg.get(v) - 1);
        if (indeg.get(v) === 0) q.push(v);
      }
    }

    if (topo.length !== nodes.length) {
      return { ok: false, msg: "Condición fallida: el grafo tiene ciclos (no es DAG)." };
    }

    return { ok: true, topo, adj };
  }

  function findCriticalPath() {
    const startId = ui.startNode.value;
    const endId = ui.endNode.value;

    const val = validateForCriticalPath(startId, endId);
    if (!val.ok) {
      ui.criticalOutput.innerHTML = `<div class="muted"><b>Error:</b> ${val.msg}</div>`;
      clearCriticalHighlight(false);
      return;
    }

    const { topo, adj } = val;

    // Longest path in DAG from start to end
    const dist = new Map();
    const predNode = new Map();
    const predEdge = new Map();

    for (const n of nodes) dist.set(n.id, Number.NEGATIVE_INFINITY);
    dist.set(startId, 0);

    for (const u of topo) {
      const du = dist.get(u);
      if (du === Number.NEGATIVE_INFINITY) continue;
      for (const nx of adj.get(u)) {
        const v = nx.to;
        const cand = du + nx.w;
        if (cand > dist.get(v)) {
          dist.set(v, cand);
          predNode.set(v, u);
          predEdge.set(v, nx.edgeId);
        }
      }
    }

    const best = dist.get(endId);
    if (best === Number.NEGATIVE_INFINITY) {
      ui.criticalOutput.innerHTML = `<div class="muted"><b>Error:</b> No existe camino desde el inicio al fin.</div>`;
      clearCriticalHighlight(false);
      return;
    }

    // Reconstruir camino
    const pathNodes = [];
    const pathEdges = [];
    let cur = endId;

    pathNodes.push(cur);
    while (cur !== startId) {
      const p = predNode.get(cur);
      if (!p) break;
      const eId = predEdge.get(cur);
      pathEdges.push(eId);
      cur = p;
      pathNodes.push(cur);
    }
    pathNodes.reverse();
    pathEdges.reverse();

    // Guardar resaltado
    highlight.nodeIds = new Set(pathNodes);
    highlight.edgeIds = new Set(pathEdges);
    highlight.only = !!ui.onlyCritical.checked;

    // Mostrar resultado textual
    const labelOf = (id) => nodes.find(n => n.id === id)?.label ?? id;
    const labels = pathNodes.map(labelOf).join(" → ");

    ui.criticalOutput.innerHTML = `
      <div style="display:grid; gap:8px;">
        <div><b>Camino crítico encontrado</b></div>
        <div class="muted"><b>Longitud total:</b> ${best}</div>
        <div class="muted"><b>Ruta:</b> ${labels}</div>
        <div class="muted">En la pizarra se resaltó el camino crítico${highlight.only ? " (mostrando solo ese camino)." : "."}</div>
      </div>
    `;

    draw();
  }

  // ===== EVENTOS UI =====
  ui.modeSelect.addEventListener("click", () => setMode(Mode.SELECT));
  ui.modeNode.addEventListener("click", () => setMode(Mode.NODE));
  ui.modeEdge.addEventListener("click", () => setMode(Mode.EDGE));

  ui.deleteSelected.addEventListener("click", deleteSelected);
  ui.clearAll.addEventListener("click", () => {
    if (confirm("¿Seguro que quieres limpiar toda la pizarra?")) clearAll();
  });
  ui.applyColors.addEventListener("click", applyColorsToSelected);
  ui.genMatrix.addEventListener("click", renderMatrix);

  ui.findCritical.addEventListener("click", findCriticalPath);
  ui.clearCritical.addEventListener("click", () => clearCriticalHighlight(true));
  ui.onlyCritical.addEventListener("change", () => {
    highlight.only = !!ui.onlyCritical.checked;
    draw();
  });

  // ===== EVENTOS CANVAS =====
  canvas.addEventListener("mousedown", (evt) => {
    const p = getMousePos(evt);
    const n = findNodeAt(p);

    if (mode === Mode.SELECT) {
      if (n) {
        selected = { type: "node", id: n.id };
        draggingNodeId = n.id;
        dragOffset.x = p.x - n.x;
        dragOffset.y = p.y - n.y;
        draw();
        return;
      }
      const e = findEdgeAt(p);
      if (e) {
        selected = { type: "edge", id: e.id };
        draw();
        return;
      }
      selected = { type: null, id: null };
      draw();
    }
  });

  canvas.addEventListener("mousemove", (evt) => {
    if (!draggingNodeId) return;
    if (mode !== Mode.SELECT) return;

    const p = getMousePos(evt);
    const n = nodes.find(x => x.id === draggingNodeId);
    if (!n) return;

    n.x = Math.max(RADIUS, Math.min(canvas.width - RADIUS, p.x - dragOffset.x));
    n.y = Math.max(RADIUS, Math.min(canvas.height - RADIUS, p.y - dragOffset.y));

    clearCriticalHighlight(false);
    draw();
  });

  canvas.addEventListener("mouseup", () => { draggingNodeId = null; });
  canvas.addEventListener("mouseleave", () => { draggingNodeId = null; });

  canvas.addEventListener("click", (evt) => {
    const p = getMousePos(evt);

    if (mode === Mode.NODE) {
      addNode(p);
      clearCriticalHighlight(false);
      return;
    }

    if (mode === Mode.EDGE) {
      const n = findNodeAt(p);
      if (!n) return;

      if (!edgeFromNodeId) {
        edgeFromNodeId = n.id;
        selected = { type: "node", id: n.id };
        draw();
        return;
      }

      addEdge(edgeFromNodeId, n.id);
      return;
    }

    if (mode === Mode.SELECT) {
      const n = findNodeAt(p);
      if (n) { selected = { type: "node", id: n.id }; draw(); return; }

      const e = findEdgeAt(p);
      if (e) { selected = { type: "edge", id: e.id }; draw(); return; }

      selected = { type: null, id: null };
      draw();
    }
  });

  // ===== INIT =====
  refreshNodeOptions();
  setMode(Mode.SELECT);
  draw();
})();