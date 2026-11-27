"use strict";
/* All map drawing coordinates are kilometres in EPSG:5179. */
function makeMap(onRegion, onPlace, describe, onHex) {
  const geo = window.KOREA_GEO,
    atlas = window.KOREA_ATLAS,
    ctxData = window.KOREA_CONTEXT,
    canvas = document.querySelector("#map"),
    ctx = canvas.getContext("2d");
  const tip = document.querySelector("#tooltip"),
    hit = document.createElement("canvas").getContext("2d");
  const regions = new Map(geo.regions.map((r) => [r.id, { ...r, outline: new Path2D(r.path) }]));
  const land = new Path2D(),
    neighbours = new Path2D((ctxData.countries || []).join("")),
    rivers = new Path2D((ctxData.rivers || []).join("")),
    railroads = new Path2D((ctxData.railroads || []).join("")),
    highways = new Path2D((ctxData.highways || []).join("")),
    ktxLines = new Path2D((ctxData.ktxLines || []).join(""));
  const borders = new Path2D(geo.provinceBorders);
  const dokdoPin = document.querySelector("#dokdo-pin");
  for (const r of regions.values()) land.addPath(r.outline);

  const radius = geo.radius,
    steps = geo.projection.spacingKm,
    grid = new Path2D(),
    cells = new Map();
  const corners = Array.from({ length: 6 }, (_, i) => [
    radius * Math.sin((i * Math.PI) / 3),
    radius * Math.cos((i * Math.PI) / 3),
  ]);
  geo.hexes.forEach((h, i) => {
    const tile = new Path2D();
    corners.forEach(([dx, dy], j) => tile[j ? "lineTo" : "moveTo"](h.x + dx, h.y + dy));
    tile.closePath();
    h.shape = tile;
    h.i = i;
    grid.addPath(tile);
    cells.set(h.q + "," + h.r, h);
  });

  const labels = [
    ["11110", "서울"],
    ["28177", "인천"],
    ["41115", "수원"],
    ["41135", "성남"],
    ["41465", "용인"],
    ["41597", "화성"],
    ["51110", "춘천"],
    ["51130", "원주"],
    ["51150", "강릉"],
    ["43111", "청주"],
    ["43130", "충주"],
    ["44131", "천안"],
    ["36110", "세종"],
    ["30140", "대전"],
    ["52111", "전주"],
    ["12210", "광주"],
    ["12110", "목포"],
    ["12130", "여수"],
    ["27110", "대구"],
    ["47170", "안동"],
    ["47111", "포항"],
    ["47190", "구미"],
    ["47130", "경주"],
    ["31140", "울산"],
    ["48123", "창원"],
    ["48170", "진주"],
    ["26110", "부산"],
    ["50110", "제주"],
    ["50130", "서귀포"],
    ["47940", "울릉도"],
  ];

  // Dynamic peak coordinates from nationalParks sites
  const peakSites = [];
  for (const name of ["한라산국립공원", "지리산국립공원", "설악산국립공원"]) {
    const s = atlas.sites.find((v) => v[5] === name);
    if (s) peakSites.push([name.replace("국립공원", ""), s[3], s[4]]);
  }

  const layerIndexByKey = new Map(atlas.layers.map((l, i) => [l.key, i]));
  const wonderIndexSet = new Set(atlas.wonders);
  const wonderCatBySite = new Map((atlas.wonderMeta || []).map(([idx, cat]) => [idx, cat]));
  const powerColor = {
    "power-nuclear": "#a43d7b",
    "power-coal": "#44464b",
    "power-gas": "#c77d2b",
    "power-oil": "#7d5133",
    "power-hydro": "#2f74a3",
    "power-solar": "#d8a427",
    "power-wind": "#2f907a",
    "power-tidal": "#2b5e8f",
    "power-biomass": "#6b8b43",
    "power-waste": "#746e63",
  };
  const wonderColor = {
    세계유산: "#9b3d2c",
    자연경관: "#2e6d4d",
    기반시설: "#2c5477",
    도시명소: "#84582a",
  };

  let w = 1,
    h = 1,
    dpr = 1,
    zoom = 1,
    scale = 1,
    cx = 1004,
    cy = -1770,
    selected = "11110",
    selectedHex = null,
    hoveredHex = null,
    hoveredRegion = null,
    lens = "terrain",
    metricStyle = () => "#e7e3c9",
    activeLayer = -1,
    focusedPlace = null,
    theme = "light",
    filterSet = null;

  let overlays = {
    wonders: true,
    rail: false,
    airRoutes: false,
    highway: false,
    hubs: false,
    power: false,
    yields: false,
  };
  let capitalMode = false,
    capitalHexes = [];

  let dragging = false,
    frame = 0,
    pointers = new Map(),
    dragStart,
    dragDelta = 0,
    pinchDistance = 0,
    labelsDrawn = [],
    marksDrawn = [],
    waterDrawn = [],
    arcsDrawn = [];

  const base = document.createElement("canvas");
  let baseKey = "";
  const left = 730,
    top = -2080,
    bw = 680,
    bh = 640;

  function xy(x, y) {
    return [(x - cx) * scale + w / 2, (y - cy) * scale + h / 2];
  }
  function world(x, y) {
    return [(x - w / 2) / scale + cx, (y - h / 2) / scale + cy];
  }
  function request() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        draw();
      });
  }
  function fit() {
    zoom = 1;
    cx = 1004;
    cy = -1770;
    updateScale();
    request();
  }
  function updateScale() {
    scale = Math.min(h / 626, w / (w < 520 ? 450 : 535)) * zoom;
  }
  function zoomAt(factor, x = w / 2, y = h / 2) {
    const prev = world(x, y);
    zoom = Math.min(24, Math.max(0.65, zoom * factor));
    updateScale();
    const next = world(x, y);
    cx += prev[0] - next[0];
    cy += prev[1] - next[1];
    request();
  }

  const landColorsLight = {
    10: ["#8b9c66", "#9aa672", "#80925e"],
    20: ["#acb47d"],
    30: ["#bbbd86"],
    40: ["#d7bd78", "#d1be84", "#d9c789"],
    50: ["#c7a47d", "#cfa982"],
    60: ["#c9bf9c"],
    80: ["#b3c6ae"],
    90: ["#b0bd87"],
  };
  const landColorsDark = {
    10: ["#233c2e", "#284434", "#1f372a"],
    20: ["#2e4633"],
    30: ["#334935"],
    40: ["#504b2d", "#4a462a", "#585231"],
    50: ["#514034", "#5c483a"],
    60: ["#454337"],
    80: ["#284443"],
    90: ["#2d4939"],
  };

  function noise(n) {
    const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
    return v - Math.floor(v);
  }
  function polygon(c, points, fill, stroke, width = 0.2) {
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.stroke();
    }
  }
  function peak(c, x, y, size, n, dark) {
    const a = x - size * 0.95,
      b = x + size * 0.88,
      t = y - size * 1.08;
    polygon(
      c,
      [
        [a, y + 0.4],
        [x - size * 0.31, y - size * 0.58],
        [x, t],
        [x + size * 0.27, y - size * 0.58],
        [b, y + 0.4],
        [x + size * 0.15, y + 0.12],
      ],
      dark ? "#545d4a" : "#c3c19a",
      dark ? "#384534" : "#697653",
      0.27
    );
    polygon(
      c,
      [
        [x, t],
        [x + size * 0.27, y - size * 0.58],
        [b, y + 0.4],
        [x + size * 0.12, y - 0.04],
        [x - size * 0.05, y - size * 0.36],
        [x + size * 0.09, y - size * 0.48],
      ],
      dark ? "#384538" : "#8b9877",
      null
    );
    if (n > 0.5) {
      polygon(
        c,
        [
          [x, t],
          [x + size * 0.15, t + size * 0.3],
          [x, t + size * 0.24],
          [x - size * 0.17, t + size * 0.34],
        ],
        dark ? "#839282" : "#e4ddbd",
        null
      );
    }
  }
  function pine(c, x, y, s, dark) {
    c.fillStyle = dark ? "#2a4432" : "#697753";
    c.fillRect(x - 0.1, y - 0.5, 0.23, 0.82);
    polygon(
      c,
      [
        [x, y - s],
        [x + s * 0.36, y - s * 0.48],
        [x + s * 0.2, y - s * 0.48],
        [x + s * 0.48, y],
        [x - s * 0.44, y],
        [x - s * 0.23, y - s * 0.47],
        [x - s * 0.37, y - s * 0.47],
      ],
      dark ? "#30523c" : "#5c7852",
      dark ? "#223b2b" : "#4e6748",
      0.12
    );
  }
  function house(c, x, y, s, dark) {
    polygon(
      c,
      [
        [x - s, y - 0.5 * s],
        [x, y - 0.85 * s],
        [x + s, y - 0.5 * s],
        [x + s, y + 0.4 * s],
        [x, y + 0.78 * s],
        [x - s, y + 0.4 * s],
      ],
      dark ? "#6d5f49" : "#d5c4a0",
      dark ? "#433a2c" : "#776d52",
      0.18
    );
    polygon(
      c,
      [
        [x - s * 1.15, y - 0.45 * s],
        [x - 0.2 * s, y - s * 1.19],
        [x + 0.55 * s, y - s * 1.04],
        [x + s * 1.2, y - 0.52 * s],
        [x, y - 0.2 * s],
      ],
      dark ? "#8b6440" : "#917353",
      dark ? "#543d27" : "#725d49",
      0.13
    );
  }
  function decorate(c, cell, height, cover, dark) {
    const n = noise(cell.i + 2),
      x = cell.x,
      y = cell.y;
    if (height > 410) {
      peak(c, x - 1.5, y - 0.1, 2.2 + n, n, dark);
      peak(c, x + 1.15, y + 0.9, 2.2 + Math.min(2.4, height / 460), n + 0.1, dark);
      if (n > 0.4) pine(c, x - 2.5, y + 2.1, 1.3, dark);
    } else if (cover === 10 || cover === 20) {
      if (height > 220 && n > 0.48) peak(c, x - 1.2, y + 0.9, 2.7 + n, n, dark);
      for (let j = 0; j < 5; j++) {
        const z = cell.i * 8 + j;
        pine(c, x + (noise(z) - 0.5) * 5.7, y - 1.2 + j * 0.65, 1.55 + noise(z + 4) * 1.2, dark);
      }
    } else if (cover === 40) {
      c.save();
      c.translate(x, y);
      c.transform(1, -0.34, 0.5, 0.85, 0, 0);
      c.strokeStyle = dark ? "#68603a" : "#afa065";
      c.lineWidth = 0.27;
      c.beginPath();
      for (let j = -2; j <= 2; j++) {
        c.moveTo(-2.6, j * 0.8);
        c.lineTo(2.4, j * 0.8);
      }
      c.stroke();
      c.restore();
    } else if (cover === 50) {
      house(c, x - 0.95, y - 0.2, 1.2, dark);
      house(c, x + 1.2, y + 0.6, 1, dark);
    }
  }

  function drawBase() {
    const dark = theme === "dark";
    const res = zoom > 5 ? 4 : 2.5,
      key = lens + "/" + res + "/" + theme + "/" + (metricStyle._stamp || 0);
    if (baseKey === key) return;
    baseKey = key;
    base.width = Math.ceil(bw * res);
    base.height = Math.ceil(bh * res);
    const c = base.getContext("2d");
    c.setTransform(res, 0, 0, res, -left * res, -top * res);
    c.lineJoin = "round";

    // Coastal water aura
    c.save();
    c.strokeStyle = dark ? "#1f4a4566" : "#91b2a766";
    c.lineWidth = 4.2;
    c.stroke(land);
    c.strokeStyle = dark ? "#2a625c66" : "#a5c3b666";
    c.lineWidth = 2.0;
    c.stroke(land);
    c.restore();

    c.fillStyle = dark ? "#22342b" : "#bbb98b";
    c.fill(land);
    c.save();
    c.clip(land);
    if (lens === "terrain") {
      const lc = dark ? landColorsDark : landColorsLight;
      for (const cell of geo.hexes) {
        const i = cell.i,
          cover = atlas.surface.cover[i],
          height = atlas.surface.height[i],
          palette = lc[cover] || [dark ? "#354538" : "#c8c5a0"];
        c.fillStyle = palette[Math.floor(noise(i) * palette.length)];
        c.fill(cell.shape);
        if (height !== null) decorate(c, cell, height, cover, dark);
      }
    } else if (lens.startsWith("hex-")) {
      for (const cell of geo.hexes) {
        c.fillStyle = metricStyle(cell.i);
        c.fill(cell.shape);
      }
    } else {
      for (const r of regions.values()) {
        c.fillStyle = metricStyle(r.id);
        c.fill(r.outline);
      }
    }
    c.strokeStyle =
      lens === "terrain"
        ? dark
          ? "#84a38c24"
          : "#5e694450"
        : dark
          ? "#d6e2d022"
          : "#44543d2e";
    c.lineWidth = 0.35;
    c.stroke(grid);
    c.strokeStyle = dark ? "#4a847c" : lens === "terrain" ? "#6c9186" : "#678c82cc";
    c.lineWidth = lens === "terrain" ? 1.15 : 0.72;
    c.stroke(rivers);
    c.strokeStyle = dark ? "#869e8766" : "#5f7054";
    c.lineWidth = 0.55;
    c.setLineDash([2.2, 0.9]);
    c.stroke(borders);
    c.setLineDash([]);
    c.restore();

    c.strokeStyle = dark ? "#4a6558" : "#58674c";
    c.lineWidth = 0.58;
    c.stroke(land);
  }

  const grain = document.createElement("canvas");
  grain.width = grain.height = 160;
  {
    const c = grain.getContext("2d"),
      pixels = c.createImageData(160, 160);
    for (let j = 0; j < 160 * 160; j++) {
      pixels.data[j * 4] = 50;
      pixels.data[j * 4 + 1] = 56;
      pixels.data[j * 4 + 2] = 40;
      pixels.data[j * 4 + 3] = Math.floor(noise(j) * 14);
    }
    c.putImageData(pixels, 0, 0);
  }

  function hexDistance(a, b) {
    const dq = a.q - b.q,
      dr = a.r - b.r;
    return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
  }

  function draw() {
    const dark = theme === "dark";
    const [dx, dy] = xy(geo.dokdo.x, geo.dokdo.y);
    dokdoPin.hidden = dx < 5 || dx > w - 5 || dy < 14 || dy > h - 14;
    dokdoPin.style.left = dx + "px";
    dokdoPin.style.top = dy + "px";
    dokdoPin.classList.toggle("align-left", dx > w - 60);
    if (!canvas.width) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sea = ctx.createLinearGradient(0, 0, w, h);
    if (dark) {
      sea.addColorStop(0, "#0b1719");
      sea.addColorStop(0.5, "#102124");
      sea.addColorStop(1, "#0d1b1e");
    } else {
      sea.addColorStop(0, "#d8dbc2");
      sea.addColorStop(0.5, "#c4d4c3");
      sea.addColorStop(1, "#b4c9bc");
    }
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);

    const [x0, y0] = world(0, 0),
      [x1, y1] = world(w, h);
    ctx.beginPath();
    for (let x = Math.ceil(x0 / 50) * 50; x < x1; x += 50) {
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y1);
    }
    for (let y = Math.ceil(y0 / 50) * 50; y < y1; y += 50) {
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.strokeStyle = dark ? "#2e4b4955" : "#83967b4d";
    ctx.lineWidth = 0.55 / scale;
    ctx.stroke();

    ctx.fillStyle = dark ? "#182623" : "#d9d8bd";
    ctx.fill(neighbours);
    ctx.strokeStyle = dark ? "#2d433d" : "#9aa385";
    ctx.lineWidth = 0.7 / scale;
    ctx.stroke(neighbours);

    drawBase();
    ctx.drawImage(base, left, top, bw, bh);

    // Fog of War condition filter
    if (filterSet) {
      ctx.fillStyle = dark ? "#060e0cc2" : "#1b292184";
      for (const r of regions.values()) {
        if (!filterSet.has(r.id)) ctx.fill(r.outline);
      }
      ctx.strokeStyle = "#e6c36c";
      ctx.lineWidth = 1.25 / scale;
      for (const id of filterSet) {
        const r = regions.get(id);
        if (r) ctx.stroke(r.outline);
      }
    }

    if (zoom > 1.7) {
      ctx.strokeStyle = dark ? "#9fb7a255" : "#59695370";
      ctx.lineWidth = 0.55 / scale;
      for (const r of regions.values()) ctx.stroke(r.outline);
    }

    if (overlays.highway) {
      ctx.strokeStyle = dark ? "#d99242aa" : "#b87430aa";
      ctx.lineWidth = 1.25 / scale;
      ctx.stroke(highways);
    }
    if (overlays.rail) {
      ctx.strokeStyle = dark ? "#9a8a7870" : "#594c4080";
      ctx.lineWidth = 0.9 / scale;
      ctx.stroke(railroads);
      ctx.strokeStyle = "#b53c2e";
      ctx.lineWidth = 2.1 / scale;
      ctx.stroke(ktxLines);
      ctx.strokeStyle = "#f4dc9b";
      ctx.lineWidth = 0.9 / scale;
      ctx.setLineDash([4 / scale, 4 / scale]);
      ctx.stroke(ktxLines);
      ctx.setLineDash([]);
    }

    // Capital / 3-City Alliance territory highlight
    if (capitalMode && capitalHexes.length) {
      const union = new Set();
      for (const chi of capitalHexes) {
        const center = geo.hexes[chi];
        if (!center) continue;
        for (const cell of geo.hexes) {
          if (hexDistance(center, cell) <= 3) union.add(cell);
        }
      }
      ctx.fillStyle = dark ? "#d8aa3d40" : "#d8aa3d48";
      ctx.strokeStyle = "#d99626";
      ctx.lineWidth = 1.2 / scale;
      for (const cell of union) {
        ctx.fill(cell.shape);
        ctx.stroke(cell.shape);
      }
      // Trade links between alliance cities
      if (capitalHexes.length >= 2) {
        ctx.save();
        ctx.strokeStyle = "#f2cd6d";
        ctx.lineWidth = 2.2 / scale;
        ctx.setLineDash([6 / scale, 4 / scale]);
        ctx.beginPath();
        capitalHexes.forEach((chi, idx) => {
          const c = geo.hexes[chi];
          if (c) ctx[idx ? "lineTo" : "moveTo"](c.x, c.y);
        });
        ctx.stroke();
        ctx.restore();
      }
      for (const chi of capitalHexes) {
        const c = geo.hexes[chi];
        if (!c) continue;
        ctx.strokeStyle = "#912618";
        ctx.lineWidth = 2.4 / scale;
        ctx.stroke(c.shape);
      }
    }

    if (hoveredRegion && regions.has(hoveredRegion) && hoveredRegion !== selected) {
      ctx.strokeStyle = dark ? "#a8d2ba88" : "#31574399";
      ctx.lineWidth = 1.15 / scale;
      ctx.stroke(regions.get(hoveredRegion).outline);
    }
    if (hoveredHex && hoveredHex.i !== selectedHex) {
      ctx.strokeStyle = dark ? "#e0c88899" : "#264736aa";
      ctx.lineWidth = 1.1 / scale;
      ctx.stroke(hoveredHex.shape);
    }
    if (selectedHex !== null && geo.hexes[selectedHex]) {
      ctx.strokeStyle = "#c95832";
      ctx.lineWidth = 1.5 / scale;
      ctx.stroke(geo.hexes[selectedHex].shape);
    }

    const selectedRegion = regions.get(selected);
    if (selectedRegion) {
      ctx.strokeStyle = "#f4dfaa";
      ctx.lineWidth = 2.7 / scale;
      ctx.stroke(selectedRegion.outline);
      ctx.strokeStyle = "#9d4825";
      ctx.lineWidth = 1.6 / scale;
      ctx.stroke(selectedRegion.outline);
    }
    ctx.restore();

    if (!dark) {
      ctx.fillStyle = ctx.createPattern(grain, "repeat");
      ctx.fillRect(0, 0, w, h);
    }

    if (zoom < 3) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.fillStyle = dark ? "#769d95a6" : "#48655ea6";
      ctx.font = "italic 14px Georgia, Batang, serif";
      for (const [text, x, y] of [
        ["서  해", 830, -1795],
        ["동  해", 1192, -1943],
        ["남  해", 1040, -1544],
      ])
        ctx.fillText(text, ...xy(x, y));
      ctx.restore();
    }

    // Domestic air trade arcs overlay
    arcsDrawn = [];
    if (overlays.airRoutes && atlas.airRoutes) {
      for (let i = 0; i < atlas.airRoutes.length; i++) {
        const rt = atlas.airRoutes[i];
        const [, , , , x1w, y1w, x2w, y2w, pax] = rt;
        const [x1, y1] = xy(x1w, y1w),
          [x2, y2] = xy(x2w, y2w);
        const dxA = x2 - x1,
          dyA = y2 - y1;
        const dist = Math.hypot(dxA, dyA);
        if (dist < 4) continue;
        const nx = -dyA / dist,
          ny = dxA / dist;
        const curve = Math.min(48, dist * 0.16);
        const mx = (x1 + x2) / 2 + nx * curve,
          my = (y1 + y2) / 2 + ny * curve;
        const lw = Math.max(1.0, Math.min(3.8, (Math.log10(pax) - 4.2) * 1.15));
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.strokeStyle = dark ? "rgba(105, 202, 248, 0.55)" : "rgba(32, 108, 166, 0.52)";
        ctx.lineWidth = lw;
        ctx.stroke();
        ctx.restore();
        // Midpoint of quadratic bezier at t=0.5
        const bx = 0.25 * x1 + 0.5 * mx + 0.25 * x2,
          by = 0.25 * y1 + 0.5 * my + 0.25 * y2;
        arcsDrawn.push([bx, by, rt]);
      }
    }

    if (overlays.yields && atlas.hexYields) {
      const showDetail = zoom >= 2.1;
      for (const cell of geo.hexes) {
        const [x, y] = xy(cell.x, cell.y);
        if (x < 6 || x > w - 6 || y < 6 || y > h - 6) continue;
        const yv = atlas.hexYields[cell.i];
        const sum = yv[0] + yv[1] + yv[2] + yv[3] + yv[4];
        if (!showDetail) {
          if (sum < 6) continue;
          ctx.fillStyle = sum >= 11 ? "#c75836cc" : sum >= 8 ? "#d29b38cc" : "#438a66bb";
          ctx.beginPath();
          ctx.arc(x, y, Math.min(4.2, 1.8 + sum * 0.18), 0, Math.PI * 2);
          ctx.fill();
        } else {
          const colors = ["#608e42", "#b77430", "#d4a428", "#356f9e", "#8f4d91"];
          const bw5 = 3.2;
          const totalW = bw5 * 5 + 4;
          const sx = x - totalW / 2;
          ctx.fillStyle = dark ? "#14241ee0" : "#f7f3e4d8";
          ctx.fillRect(sx - 2, y - 6, totalW + 4, 12);
          for (let k = 0; k < 5; k++) {
            const barH = Math.max(1.5, yv[k] * 1.9);
            ctx.fillStyle = colors[k];
            ctx.fillRect(sx + k * (bw5 + 1), y + 4 - barH, bw5, barH);
          }
        }
      }
    }

    marksDrawn = [];
    labelsDrawn = [];
    waterDrawn = [];

    if (overlays.rail && ctxData.ktxStations) {
      for (const [name, sx, sy] of ctxData.ktxStations) {
        const [x, y] = xy(sx, sy);
        if (x < 4 || x > w - 4 || y < 4 || y > h - 4) continue;
        ctx.fillStyle = "#fff9e8";
        ctx.strokeStyle = "#982d23";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(x, y, zoom > 1.8 ? 3.5 : 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (zoom >= 1.9) {
          ctx.font = "600 10px 'Malgun Gothic', sans-serif";
          ctx.strokeStyle = dark ? "#111f1b" : "#f6f2df";
          ctx.lineWidth = 2.6;
          ctx.strokeText(name, x + 5, y + 3);
          ctx.fillStyle = dark ? "#f1b6a6" : "#6c1f17";
          ctx.fillText(name, x + 5, y + 3);
        }
      }
    }

    if (overlays.power) {
      for (let i = 0; i < atlas.sites.length; i++) {
        const s = atlas.sites[i],
          l = atlas.layers[s[0]];
        if (!l.key.startsWith("power-")) continue;
        const [x, y] = xy(s[3], s[4]);
        if (x < 2 || x > w - 2 || y < 2 || y > h - 2) continue;
        const r = Math.max(2.6, Math.min(8.5, Math.sqrt((s[6] || 20) / 110)));
        ctx.fillStyle = powerColor[l.key] || "#5a6355";
        ctx.strokeStyle = "#f8f3de";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        marksDrawn.push([x, y, i]);
      }
    }

    if (overlays.hubs) {
      const airLi = layerIndexByKey.get("airports"),
        portLi = layerIndexByKey.get("ports");
      for (let i = 0; i < atlas.sites.length; i++) {
        const s = atlas.sites[i];
        if (s[0] !== airLi && s[0] !== portLi) continue;
        const [x, y] = xy(s[3], s[4]);
        if (x < 4 || x > w - 4 || y < 4 || y > h - 4) continue;
        const isPort = s[0] === portLi;
        ctx.save();
        ctx.translate(x, y);
        if (isPort) {
          polygon(ctx, [[-4.5, -4.5], [4.5, -4.5], [4.5, 4.5], [-4.5, 4.5]], "#1f6178", "#f7f1d9", 1.3);
        } else {
          polygon(ctx, [[0, -5.5], [5.5, 0], [0, 5.5], [-5.5, 0]], "#244374", "#f7f1d9", 1.3);
        }
        ctx.restore();
        marksDrawn.push([x, y, i]);
        if (zoom >= 2.2 || (zoom >= 1.3 && (s[6] || 0) >= 15000000) || (isPort && (s[6] || 0) >= 20000)) {
          ctx.font = "700 10px 'Malgun Gothic', sans-serif";
          ctx.strokeStyle = dark ? "#101e1a" : "#f5f1de";
          ctx.lineWidth = 2.8;
          ctx.strokeText(s[5], x + 7, y + 3);
          ctx.fillStyle = dark ? "#9ed8f5" : isPort ? "#14495c" : "#1b335c";
          ctx.fillText(s[5], x + 7, y + 3);
        }
      }
    }

    if (activeLayer >= 0) {
      for (const s of atlas.offshore || []) {
        if (s[0] !== activeLayer) continue;
        const [x, y] = xy(s[1], s[2]);
        if (x < 0 || x > w || y < 0 || y > h) continue;
        ctx.beginPath();
        ctx.arc(x, y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = "#f6f0d5";
        ctx.fill();
        ctx.strokeStyle = "#546e6a";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        waterDrawn.push([x, y, s]);
      }
    }

    if (activeLayer >= 0 || zoom >= 3.8 || focusedPlace !== null) {
      const occupied = new Set();
      const drawSite = (s, i, focus) => {
        const [x, y] = xy(s[3], s[4]);
        if (x < 0 || y < 0 || x > w || y > h) return;
        const k = Math.floor(x / 14) + "," + Math.floor(y / 14);
        if (!focus && occupied.has(k)) return;
        occupied.add(k);
        ctx.fillStyle = focus ? "#a0402b" : "#5a4731";
        ctx.strokeStyle = "#f4dfaa";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(x, y, focus ? 5.5 : 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        marksDrawn.push([x, y, i]);
      };
      atlas.sites.forEach((s, i) => {
        if ((activeLayer >= 0 ? s[0] === activeLayer : s[1] === selected) && i !== focusedPlace)
          drawSite(s, i, false);
      });
      if (focusedPlace !== null) drawSite(atlas.sites[focusedPlace], focusedPlace, true);
    }

    // Labels
    const marked = new Set();
    function label(r, name, primary) {
      if (!r) return;
      const [x, y] = xy(r.x, r.y),
        sel = r.id === selected;
      if (x < 3 || x > w - 3 || y < 3 || y > h - 3) return;
      const font = sel ? 13 : primary ? 11.5 : 10.5;
      ctx.font = (sel || primary ? "700 " : "") + font + "px 'Malgun Gothic', sans-serif";
      const tw = ctx.measureText(name).width,
        xx = x + 6,
        yy = y + 3;
      if (
        !sel &&
        labelsDrawn.some(
          (b) => xx < b[2] + 5 && xx + tw > b[0] - 5 && yy - 12 < b[3] + 3 && yy > b[1] - 3
        )
      )
        return;
      if (sel) {
        ctx.fillStyle = "#1c3d30";
        ctx.strokeStyle = "#e2c27e";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(xx - 4, yy - 14, tw + 10, 21, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff2cf";
        ctx.fillText(name, xx + 1, yy + 1);
      } else {
        ctx.lineWidth = 3.5;
        ctx.lineJoin = "round";
        ctx.strokeStyle = dark ? "#0f1c18" : "#ede9cf";
        ctx.strokeText(name, xx, yy);
        ctx.fillStyle = dark ? "#e5e0ca" : "#2b3d2b";
        ctx.fillText(name, xx, yy);
      }
      ctx.beginPath();
      ctx.arc(x - 1, y, sel ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = sel ? "#c95832" : dark ? "#9bb392" : "#4f5e42";
      ctx.fill();
      ctx.strokeStyle = dark ? "#172b24" : "#ede4bb";
      ctx.lineWidth = 1;
      ctx.stroke();
      labelsDrawn.push([x - 5, yy - 14, xx + tw + 5, yy + 6, r.id]);
      marked.add(r.id);
    }

    label(selectedRegion, selected === "11110" && zoom < 2 ? "서울 · 종로" : selectedRegion?.name, true);
    for (const [id, name] of labels) {
      if (!marked.has(id)) label(regions.get(id), name, true);
    }
    if (zoom > 2.2) {
      for (const r of regions.values()) if (!marked.has(r.id)) label(r, r.name, false);
    }

    // Natural peak & range labels in terrain mode
    if (lens === "terrain" && zoom < 2.6) {
      ctx.save();
      ctx.font = "italic 600 10.5px Georgia, Batang, serif";
      ctx.textAlign = "center";
      for (const [pname, pxw, pyw] of peakSites) {
        const [x, y] = xy(pxw, pyw);
        if (x < 20 || x > w - 20 || y < 20 || y > h - 20) continue;
        if (labelsDrawn.some((b) => x + 22 > b[0] && x - 22 < b[2] && y + 8 > b[1] && y - 10 < b[3])) continue;
        ctx.strokeStyle = dark ? "#0f1c18" : "#eee9cf";
        ctx.lineWidth = 2.6;
        ctx.strokeText("▲ " + pname, x, y + 12);
        ctx.fillStyle = dark ? "#b9c89f" : "#4e5c3e";
        ctx.fillText("▲ " + pname, x, y + 12);
      }
      ctx.restore();
    }

    // Capital crown markers (1, 2, 3)
    if (capitalMode && capitalHexes.length) {
      capitalHexes.forEach((chi, idx) => {
        const c = geo.hexes[chi];
        if (!c) return;
        const [x, y] = xy(c.x, c.y);
        ctx.save();
        ctx.fillStyle = "#c88a1e";
        ctx.strokeStyle = "#fff5d2";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(x, y - 2, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#16261d";
        ctx.font = "700 11px 'Malgun Gothic', sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(String(idx + 1), x, y + 2);
        ctx.restore();
      });
    }

    // Wonders pins
    if (overlays.wonders && activeLayer < 0) {
      const occupied = [];
      const catPriority = { 기반시설: 0, 자연경관: 1, 세계유산: 2, 도시명소: 3 };
      const sortedWonders = [...atlas.wonders].sort(
        (a, b) =>
          (catPriority[wonderCatBySite.get(a)] ?? 9) - (catPriority[wonderCatBySite.get(b)] ?? 9)
      );
      for (const i of sortedWonders) {
        const s = atlas.sites[i],
          [px, py] = xy(s[3], s[4]),
          x = px - 2,
          y = py - 12;
        if (
          x < 12 ||
          x > w - 12 ||
          y < 15 ||
          y > h - 15 ||
          occupied.some((v) => Math.hypot(x - v[0], y - v[1]) < (zoom < 2 ? 36 : 20)) ||
          labelsDrawn.some((b) => x + 8 > b[0] && x - 8 < b[2] && y + 8 > b[1] && y - 8 < b[3])
        )
          continue;
        ctx.strokeStyle = dark ? "#c9b388" : "#56432b";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(x, y + 6);
        ctx.stroke();
        ctx.save();
        ctx.translate(x, y);
        const cat = wonderCatBySite.get(i) || "도시명소";
        polygon(
          ctx,
          [
            [0, -9],
            [8, -4],
            [8, 4],
            [0, 9],
            [-8, 4],
            [-8, -4],
          ],
          wonderColor[cat] || "#785435",
          "#f5e1ae",
          1.25
        );
        ctx.beginPath();
        for (let n = 0; n < 10; n++) {
          const a = (Math.PI * n) / 5 - Math.PI / 2,
            r = n % 2 ? 2.0 : 4.7;
          ctx[n ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = "#f4d48c";
        ctx.fill();
        ctx.restore();
        occupied.push([x, y]);
        marksDrawn.push([x, y, i]);
      }
    }

    const km = zoom < 2 ? 50 : zoom < 5 ? 20 : zoom < 12 ? 10 : 5,
      sc = document.querySelector("#scale");
    sc.style.width = km * scale + "px";
    sc.textContent = km + " km";
  }

  function locate(x, y) {
    for (let i = marksDrawn.length - 1; i >= 0; i--) {
      const [px, py, site] = marksDrawn[i];
      if (Math.hypot(px - x, py - y) < 7) return { id: atlas.sites[site][1], site };
    }
    for (const [bx, by, rt] of arcsDrawn) {
      if (Math.hypot(bx - x, by - y) < 9) return { arc: rt };
    }
    for (const [px, py, record] of waterDrawn)
      if (Math.hypot(px - x, py - y) < 6) return { outside: record };
    for (const b of labelsDrawn)
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return { id: b[4] };
    const [wx, wy] = world(x, y);
    let r = wy / (1.5 * radius),
      q = wx / steps - r / 2,
      s = -q - r,
      iq = Math.round(q),
      ir = Math.round(r),
      iz = Math.round(s);
    if (Math.abs(iq - q) > Math.abs(ir - r) && Math.abs(iq - q) > Math.abs(iz - s)) iq = -ir - iz;
    else if (Math.abs(ir - r) > Math.abs(iz - s)) ir = -iq - iz;
    const cell = cells.get(iq + "," + ir);
    if (cell) {
      for (const id of cell.regionIds)
        if (hit.isPointInPath(regions.get(id).outline, wx, wy)) return { id, cell };
      return { id: cell.id, cell };
    }
    return null;
  }

  function coordinates(e) {
    const b = canvas.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top];
  }

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      tip.hidden = true;
      zoomAt(Math.exp(-Math.max(-200, Math.min(200, e.deltaY)) * 0.002), ...coordinates(e));
    },
    { passive: false }
  );
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const p = coordinates(e);
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, p);
    dragging = true;
    dragStart = p;
    dragDelta = 0;
    tip.hidden = true;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDistance = Math.hypot(a[0] - b[0], a[1] - b[1]);
      dragDelta = 10;
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    const [x, y] = coordinates(e);
    if (dragging && pointers.has(e.pointerId)) {
      const old = pointers.get(e.pointerId);
      pointers.set(e.pointerId, [x, y]);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()],
          dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinchDistance > 2 && dist > 2)
          zoomAt(dist / pinchDistance, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        pinchDistance = dist;
        dragDelta = 10;
      } else {
        cx -= (x - old[0]) / scale;
        cy -= (y - old[1]) / scale;
        dragDelta = Math.max(dragDelta, Math.hypot(x - dragStart[0], y - dragStart[1]));
      }
      canvas.classList.add("dragging");
      request();
      return;
    }
    if (e.pointerType === "touch") return;
    const pick = locate(x, y);
    const nextHoverHex = pick?.cell || null;
    const nextHoverReg = pick?.id || null;
    if (nextHoverHex !== hoveredHex || nextHoverReg !== hoveredRegion) {
      hoveredHex = nextHoverHex;
      hoveredRegion = nextHoverReg;
      request();
    }
    tip.hidden = !pick;
    if (pick) {
      if (pick.arc) {
        const [, , n1, n2, , , , , pax, cargo, flt] = pick.arc;
        tip.textContent =
          `✈ 항공 교역로 · ${n1} ↔ ${n2}\n` +
          `연간 여객 ${new Intl.NumberFormat("ko-KR").format(pax)}명 · ${new Intl.NumberFormat("ko-KR").format(flt)}편 · 화물 ${new Intl.NumberFormat("ko-KR").format(cargo)}톤`;
      } else if (pick.outside) {
        tip.textContent = pick.outside[3] + " · 행정경계 밖";
      } else if (pick.site != null) {
        const s = atlas.sites[pick.site],
          l = atlas.layers[s[0]];
        tip.textContent =
          (wonderIndexSet.has(pick.site) ? "★ 불가사의 · " : "") +
          s[5] +
          "\n" +
          l.name +
          (s[6] != null ? " · " + new Intl.NumberFormat("ko-KR").format(s[6]) + " " + l.unit : "");
      } else {
        tip.textContent = describe(pick.id, pick.cell);
      }
      tip.style.left = Math.min(Math.max(8, x + 12), w - tip.offsetWidth - 10) + "px";
      tip.style.top = Math.min(Math.max(8, y + 16), h - tip.offsetHeight - 10) + "px";
    }
  });
  function end(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (!pointers.size) {
      dragging = false;
      canvas.classList.remove("dragging");
      if (dragDelta < 5 && e.type === "pointerup") {
        const pick = locate(...coordinates(e));
        if (pick) {
          if (capitalMode && pick.cell) {
            selectedHex = pick.cell.i;
            onHex?.(pick.cell.i, pick.id);
            request();
          } else if (pick.outside) {
            onPlace(null, pick.outside);
          } else if (pick.site != null) {
            onPlace(pick.site);
          } else if (pick.id) {
            selectedHex = pick.cell ? pick.cell.i : null;
            onRegion(pick.id, pick.cell);
            request();
          }
        }
      }
    }
  }
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("pointerleave", () => {
    tip.hidden = true;
    if (hoveredHex || hoveredRegion) {
      hoveredHex = null;
      hoveredRegion = null;
      request();
    }
  });
  canvas.addEventListener("keydown", (e) => {
    let ok = true;
    switch (e.key) {
      case "+":
      case "=":
        zoomAt(1.4);
        break;
      case "-":
        zoomAt(1 / 1.4);
        break;
      case "Home":
        fit();
        break;
      case "ArrowLeft":
        cx -= 45 / scale;
        break;
      case "ArrowRight":
        cx += 45 / scale;
        break;
      case "ArrowUp":
        cy -= 45 / scale;
        break;
      case "ArrowDown":
        cy += 45 / scale;
        break;
      default:
        ok = false;
    }
    if (ok) {
      e.preventDefault();
      request();
    }
  });
  document.querySelector("#zoom-in").onclick = () => zoomAt(1.45);
  document.querySelector("#zoom-out").onclick = () => zoomAt(1 / 1.45);
  document.querySelector("#home").onclick = fit;

  new ResizeObserver(() => {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    updateScale();
    request();
  }).observe(canvas);

  return {
    setRegion(id, fly = false, hexIdx = null) {
      selected = id;
      focusedPlace = null;
      if (hexIdx !== null) selectedHex = hexIdx;
      else if (selectedHex !== null && !geo.hexes[selectedHex]?.regionIds.includes(id)) selectedHex = null;
      if (fly) {
        const r = regions.get(id);
        if (r) {
          const islands = id === geo.dokdo.regionId;
          cx = islands ? (r.x + geo.dokdo.x) / 2 : r.x;
          cy = islands ? (r.y + geo.dokdo.y) / 2 : r.y;
          zoom = 3;
          updateScale();
        }
      }
      request();
    },
    setSite(i) {
      focusedPlace = i;
      const s = atlas.sites[i];
      selectedHex = s[2];
      cx = s[3];
      cy = s[4];
      zoom = 8;
      updateScale();
      request();
    },
    setLens(k, style, li) {
      lens = k;
      metricStyle = style;
      activeLayer = li;
      tip.hidden = true;
      baseKey = "";
      request();
    },
    setOverlays(next) {
      overlays = { ...overlays, ...next };
      request();
    },
    setCapital(active, hexList) {
      capitalMode = active;
      if (Array.isArray(hexList)) capitalHexes = hexList;
      else if (hexList !== undefined && hexList !== null) capitalHexes = [hexList];
      request();
    },
    setFilter(idSet) {
      filterSet = idSet;
      request();
    },
    setTheme(nextTheme) {
      theme = nextTheme === "dark" ? "dark" : "light";
      baseKey = "";
      request();
    },
    fit,
  };
}
