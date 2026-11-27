"use strict";
(() => {
  const $ = (s) => document.querySelector(s),
    geo = window.KOREA_GEO,
    A = window.KOREA_ATLAS,
    C = window.KOREA_CONTEXT;
  if (!geo || !A || !C) {
    $("#footer-status").textContent =
      "지도 자료를 열 수 없습니다. data 폴더와 index.html을 같은 위치에 두세요.";
    return;
  }

  const regions = new Map(geo.regions.map((r) => [r.id, r])),
    metrics = new Map([...A.metrics, ...A.provinceMetrics].map((m) => [m.key, m])),
    provinceRows = new Map(A.provinceRows.map((p) => [p.name, p])),
    layerKeys = new Map(A.layers.map((l, i) => [l.key, i])),
    parentByChild = new Map(Object.entries(A.parentMap || {})),
    parentRows = new Map((A.parentCities || []).map((p) => [p.id, p])),
    wonderSet = new Set(A.wonders),
    wonderMetaMap = new Map((A.wonderMeta || []).map(([idx, cat, reason]) => [idx, { cat, reason }]));

  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );
  const number = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 }),
    num = (v) => (Number.isFinite(v) ? number.format(v) : "미집계"),
    precise = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 3 });

  let unitMode = "parent"; // "parent" (230 통합 시) | "gu" (256 일반구 포함)
  let selected = regions.has(location.hash.slice(1)) ? location.hash.slice(1) : "11110",
    selectedHex = null,
    lens = "terrain",
    lensCat = "기본",
    thresholds = [],
    activePage = "map",
    activeFilter = "all",
    overlays = {
      wonders: true,
      rail: false,
      airRoutes: false,
      highway: false,
      hubs: false,
      power: false,
      yields: false,
    },
    capitalMode = false,
    capitalHexes = [];

  let explorerX = "seniorShare",
    explorerY = "fertilityRate",
    scope = "",
    sortBy = "y",
    descending = true,
    logX = false,
    logY = false,
    bubbleBy = "population";

  let compareA = "11680",
    compareB = "41597",
    compareTab = "vs",
    advisorIdx = 0;

  let map,
    focusBefore = null;
  const sortedCache = new Map();

  function entityId(id) {
    return unitMode === "parent" && parentByChild.has(id) ? parentByChild.get(id) : id;
  }

  function unitLabel(id) {
    const eid = entityId(id);
    if (eid !== id && parentRows.has(eid)) {
      const p = parentRows.get(eid);
      return p.province + " " + p.name;
    }
    const r = regions.get(id);
    return r ? r.province + " " + r.name : id;
  }

  function displayName(id) {
    const eid = entityId(id);
    if (eid !== id && parentRows.has(eid)) return parentRows.get(eid).name;
    return regions.get(id)?.name || id;
  }

  function get(id, k, forceRaw = false) {
    const m = metrics.get(k);
    if (!m) return undefined;
    if (m.scope === "province") return provinceRows.get(A.contexts[id]?.grdpProvince)?.values[k];
    if (!forceRaw && unitMode === "parent" && parentByChild.has(id)) {
      const pid = parentByChild.get(id);
      const pv = parentRows.get(pid)?.values[k];
      if (pv !== undefined) return pv;
    }
    return A.values[id]?.[k];
  }

  function unitPool() {
    if (unitMode === "gu")
      return geo.regions.map((r) => ({ id: r.id, name: r.name, province: r.province, goId: r.id }));
    const seenParent = new Set(),
      list = [];
    for (const r of geo.regions) {
      if (parentByChild.has(r.id)) {
        const pid = parentByChild.get(r.id);
        if (seenParent.has(pid)) continue;
        seenParent.add(pid);
        const p = parentRows.get(pid);
        list.push({ id: r.id, pid, name: p.name, province: p.province, goId: r.id, isParent: true });
      } else {
        list.push({ id: r.id, name: r.name, province: r.province, goId: r.id });
      }
    }
    return list;
  }

  function sorted(k) {
    const ck = unitMode + ":" + k;
    if (!sortedCache.has(ck)) {
      sortedCache.set(
        ck,
        unitPool()
          .filter((u) => Number.isFinite(get(u.id, k)))
          .sort((a, b) => get(b.id, k) - get(a.id, k) || a.id.localeCompare(b.id))
      );
    }
    return sortedCache.get(ck);
  }

  function rank(id, k) {
    const val = get(id, k);
    if (!Number.isFinite(val)) return null;
    const list = sorted(k);
    const pos = 1 + list.filter((u) => get(u.id, k) > val).length;
    return { pos, total: list.length };
  }

  function percentile(id, k, invert = false) {
    const r = rank(id, k);
    if (!r || r.total <= 1) return 50;
    const p = Math.round(100 * (1 - (r.pos - 1) / (r.total - 1)));
    return invert ? 100 - p : p;
  }

  function pretty(v, unit) {
    if (!Number.isFinite(v)) return ["미집계", ""];
    if (unit === "백만원" && Math.abs(v) >= 1000000) return [num(Math.round(v / 10000) / 100), "조 원"];
    if (unit === "십억원" && Math.abs(v) >= 1000) return [num(Math.round(v / 10) / 100), "조 원"];
    if (unit === "억원" && Math.abs(v) >= 10000) return [num(Math.round(v / 100) / 100), "조 원"];
    if (Math.abs(v) >= 100000 && ["명", "권", "개", "곳", "㎡"].includes(unit))
      return [num(Math.round(v / 100) / 100), "만 " + unit];
    return [num(v), unit];
  }

  const PALETTES = {
    emerald: ["#e7e3c9", "#ccd5ae", "#a2bb92", "#70977d", "#497661", "#2c554a"],
    gold: ["#f2ebd4", "#e6d29f", "#d7b46a", "#be8f3d", "#9a6b24", "#6e4714"],
    indigo: ["#e9edf0", "#c4d2dc", "#92b0c7", "#5d89ad", "#38648b", "#1e4163"],
    crimson: ["#f3e9dd", "#e7c9ae", "#d89f78", "#c4714c", "#a34930", "#76291a"],
    violet: ["#efe8ef", "#dac5de", "#bc96c6", "#9863a8", "#743b87", "#4f205e"],
    climate: ["#507aa1", "#88adc2", "#cfd8c9", "#e2be89", "#cd8252", "#9e482c"],
    diverging: ["#9e3c2c", "#cf7b59", "#e6bea0", "#d4dec8", "#74a493", "#2b6b5c"],
  };
  const emptyColor = "#c4c1b4";

  const HEX_LENSES = {
    "hex-total": { name: "10km 타일 총산출", idx: -1, colors: PALETTES.emerald, unit: "점" },
    "hex-food": { name: "10km 타일 식량", idx: 0, colors: PALETTES.emerald, unit: "점" },
    "hex-prod": { name: "10km 타일 생산", idx: 1, colors: PALETTES.crimson, unit: "점" },
    "hex-gold": { name: "10km 타일 금", idx: 2, colors: PALETTES.gold, unit: "점" },
    "hex-sci": { name: "10km 타일 과학", idx: 3, colors: PALETTES.indigo, unit: "점" },
    "hex-cult": { name: "10km 타일 문화", idx: 4, colors: PALETTES.violet, unit: "점" },
  };

  function paletteFor(k) {
    if (["netMigration", "youthNetMigrationRate", "realGrdpGrowth", "jobSelfSufficiency"].includes(k)) {
      const pivot = k === "jobSelfSufficiency" ? 100 : 0;
      return { name: "diverging", colors: PALETTES.diverging, pivot };
    }
    if (["annualMeanTemp", "summerMaxTemp", "winterMinTemp"].includes(k))
      return { name: "climate", colors: PALETTES.climate };
    if (
      [
        "quakeM2",
        "quakeM3",
        "seniorShare",
        "elderlyAloneRate",
        "smokingRate",
        "stressRate",
        "highRiskDrinking",
        "vacantHomeRate",
        "oldHomeRate",
        "fireRate",
        "trafficAccidents",
        "disasterDamage",
        "disasterRiskZones",
        "crimeRate",
      ].includes(k)
    )
      return { name: "crimson", colors: PALETTES.crimson };
    if (
      [
        "districtGrdp",
        "grdpPerCapitaDistrict",
        "grdp",
        "grdpPerCapita",
        "incomePerCapita",
        "disposableIncomePerCapita",
        "fiscalIndependence",
        "fiscalAutonomy",
        "aptPriceIndex",
        "exports",
        "monthlyWage",
        "marketShops",
      ].includes(k)
    )
      return { name: "gold", colors: PALETTES.gold };
    if (
      [
        "population",
        "popDensity",
        "workers",
        "establishments",
        "univStudents",
        "univFaculty",
        "books",
        "academiesPer1k",
        "carsPerCapita",
        "patents",
        "doctorsPer1k",
        "beds",
        "powerMW",
        "evChargers",
      ].includes(k)
    )
      return { name: "indigo", colors: PALETTES.indigo };
    if (["localHeritage", "museums", "culturalInfraPer100k"].includes(k))
      return { name: "violet", colors: PALETTES.violet };
    return { name: "emerald", colors: PALETTES.emerald };
  }

  const LENS_CATEGORIES = {
    기본: [
      ["terrain", "지형도", "mountain"],
      ["population", "시민 (인구)", "people"],
      ["districtGrdp", "금 (GRDP)", "gold"],
      ["workers", "생산 (종사자)", "factory"],
      ["univStudents", "지식 (대학생)", "science"],
      ["museums", "문화 (박물관)", "culture"],
    ],
    "육각 타일": [
      ["hex-total", "타일 총산출", "layers"],
      ["hex-food", "타일 식량", "grain"],
      ["hex-prod", "타일 생산", "factory"],
      ["hex-gold", "타일 금", "gold"],
      ["hex-sci", "타일 과학", "science"],
      ["hex-cult", "타일 문화", "culture"],
    ],
    경제: [
      ["grdpPerCapitaDistrict", "1인당 GRDP", "gold"],
      ["jobSelfSufficiency", "일자리 자족률", "factory"],
      ["fiscalAutonomy", "재정자주도", "gold"],
      ["aptPriceIndex", "아파트 가격지수", "home"],
      ["evChargers", "전기차 충전소", "bolt"],
    ],
    인구: [
      ["popDensity", "인구밀도", "people"],
      ["extinctionRiskIndex", "지방소멸위험", "shield"],
      ["fertilityRate", "합계출산율", "heart"],
      ["youthNetMigrationRate", "청년 순이동률", "people"],
      ["seniorShare", "고령인구 비율", "people"],
    ],
    "지식·삶": [
      ["doctorsPer1k", "천명당 의사 수", "heart"],
      ["healthyLifeRate", "건강생활실천율", "heart"],
      ["localHeritage", "향토유산", "culture"],
      ["vacantHomeRate", "빈집 비율", "home"],
      ["carsPerCapita", "1인당 자동차", "train"],
    ],
    "자연·재난": [
      ["annualMeanTemp", "연평균 기온", "mountain"],
      ["annualPrecip", "연강수량", "grain"],
      ["recreationForests", "자연휴양림", "tree"],
      ["powerMW", "발전 설비용량", "bolt"],
      ["quakeM2", "육상 지진", "shield"],
    ],
  };

  const wonderRegionIds = new Set(A.wonders.map((i) => A.sites[i][1]));
  const MAP_FILTERS = [
    { key: "all", label: "전체 지역 (안개 끄기)", fn: () => true },
    { key: "extinctionHigh", label: "지방소멸 고위험 (< 0.2)", fn: (id) => (get(id, "extinctionRiskIndex") ?? 9) < 0.2 },
    { key: "youthVibrant", label: "청년 활력 우수 (≥ 1.0)", fn: (id) => (get(id, "extinctionRiskIndex") ?? 0) >= 1.0 },
    { key: "richGrdp", label: "1인당 GRDP 6,000만+", fn: (id) => (get(id, "grdpPerCapitaDistrict") ?? 0) >= 6000 },
    { key: "jobHub", label: "일자리 자족 도시 (≥ 100%)", fn: (id) => (get(id, "jobSelfSufficiency") ?? 0) >= 100 },
    {
      key: "hiTechManuf",
      label: "첨단 제조·반도체 특화",
      fn: (id) => (get(id, "workerShareC26") ?? 0) >= 4 || (get(id, "workerShareC") ?? 0) >= 35,
    },
    { key: "hasUniv", label: "대학 캠퍼스 보유", fn: (id) => (get(id, "universities") ?? 0) >= 1 },
    {
      key: "hasWonder",
      label: "불가사의 보유 지역",
      fn: (id) => {
        if (wonderRegionIds.has(id)) return true;
        if (unitMode === "parent" && parentByChild.has(id)) {
          return parentRows.get(parentByChild.get(id)).childIds.some((c) => wonderRegionIds.has(c));
        }
        return false;
      },
    },
  ];

  const byRegion = new Map(geo.regions.map((r) => [r.id, []]));
  A.sites.forEach((s, i) => byRegion.get(s[1]).push(i));

  const dlg = $("#sheet");
  function open(title, kicker, body, page) {
    if (!dlg.open) {
      focusBefore = document.activeElement;
      dlg.showModal();
    }
    $("#sheet-title").textContent = title;
    $("#sheet-kicker").textContent = kicker;
    $("#sheet-body").innerHTML = body;
    dlg.scrollTop = 0;
    activePage = page;
    updateNav();
  }
  function close() {
    if (dlg.open) dlg.close();
  }
  dlg.addEventListener("close", () => {
    if (dlg.open) return;
    if (location.hash === "#dokdo") history.replaceState(null, "", "#" + selected);
    activePage = "map";
    updateNav();
    if (!dlg.open && focusBefore?.isConnected) focusBefore.focus({ preventScroll: true });
  });
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) {
      const b = dlg.getBoundingClientRect();
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close();
    }
  });
  function updateNav() {
    document.querySelectorAll("nav button").forEach((b) => {
      const match =
        b.dataset.page === activePage || (b.dataset.page === "capital" && capitalMode && activePage === "map");
      if (match) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  }

  function describe(id, cell) {
    const hl = HEX_LENSES[lens];
    const m = metrics.get(lens);
    const title = unitLabel(id);
    let out = title;
    if (hl && cell && A.hexYields?.[cell.i]) {
      const yv = A.hexYields[cell.i];
      const val = hl.idx < 0 ? yv[0] + yv[1] + yv[2] + yv[3] + yv[4] : yv[hl.idx];
      out = title + "\n" + hl.name + ": " + val + " " + hl.unit;
    } else if (m) {
      const v = get(id, lens);
      const area = m.scope === "province" ? A.contexts[id].grdpProvince + " 전체" : title;
      out = area + "\n" + m.name + ": " + (Number.isFinite(v) ? num(v) + " " + m.unit : "미집계");
    }
    if (cell) {
      const height = A.surface.height[cell.i],
        cover = A.surface.classes[A.surface.cover[cell.i]],
        yv = A.hexYields?.[cell.i];
      const geoTxt = [cover, Number.isFinite(height) ? num(height) + " m" : ""].filter(Boolean).join(" · ");
      const yieldTxt = yv ? `식${yv[0]} · 생${yv[1]} · 금${yv[2]} · 과${yv[3]} · 문${yv[4]}` : "";
      out += "\n" + [geoTxt, yieldTxt].filter(Boolean).join(" | ");
    }
    return out;
  }

  function select(id, fly = false, hexIdx = null) {
    if (!regions.has(id)) return;
    selected = id;
    if (hexIdx !== null) selectedHex = hexIdx;
    else if (selectedHex !== null && !geo.hexes[selectedHex]?.regionIds.includes(id)) selectedHex = null;
    map.setRegion(id, fly, selectedHex);
    renderCity();
    close();
    try {
      history.replaceState(null, "", "#" + id);
    } catch {}
  }

  function goSite(i, outside) {
    if (outside) {
      const l = A.layers[outside[0]],
        s = A.sources.find((v) => v.name === l.source);
      open(
        outside[3],
        "PLACE · 시설 기록",
        "<p>" +
          esc(l.name) +
          ' · 원자료 좌표가 해안 5 km 밖 해상·도서에 위치해 시군구 합계에서 제외했습니다.</p><p class="source-note">' +
          sourceLink(s) +
          "</p>",
        "place"
      );
      return;
    }
    const s = A.sites[i];
    if (!s) return;
    select(s[1], true, s[2]);
    map.setSite(i);
    siteInfo(i);
  }

  function applyFilter(key) {
    activeFilter = key;
    const f = MAP_FILTERS.find((x) => x.key === key) || MAP_FILTERS[0];
    if (f.key === "all") {
      map.setFilter(null);
      $("#filter-badge").hidden = true;
      return;
    }
    const matched = new Set();
    let matchedPop = 0,
      totalPop = 0;
    const seenParent = new Set();
    for (const r of geo.regions) {
      if (f.fn(r.id)) matched.add(r.id);
      if (unitMode === "parent" && parentByChild.has(r.id)) {
        const pid = parentByChild.get(r.id);
        if (seenParent.has(pid)) continue;
        seenParent.add(pid);
      }
      const p = get(r.id, "population") || 0;
      totalPop += p;
      if (f.fn(r.id)) matchedPop += p;
    }
    const unitCnt =
      unitMode === "parent"
        ? unitPool().filter((u) => matched.has(u.id)).length
        : matched.size;
    map.setFilter(matched);
    $("#filter-badge").hidden = false;
    $("#filter-badge").textContent =
      `일치 ${unitCnt}곳 · 인구 ${totalPop ? Math.round((100 * matchedPop) / totalPop) : 0}%`;
  }

  function renderLensControls() {
    $("#unit-parent").classList.toggle("active", unitMode === "parent");
    $("#unit-gu").classList.toggle("active", unitMode === "gu");

    $("#lens-cats").innerHTML = Object.keys(LENS_CATEGORIES)
      .map(
        (c) =>
          '<button class="lens-cat ' +
          (c === lensCat ? "active" : "") +
          '" data-cat="' +
          esc(c) +
          '">' +
          esc(c) +
          "</button>"
      )
      .join("");

    const items = LENS_CATEGORIES[lensCat] || LENS_CATEGORIES["기본"];
    $("#quick-lenses").innerHTML = items
      .filter(([key]) => key === "terrain" || Boolean(HEX_LENSES[key]) || metrics.has(key))
      .map(
        ([key, n, ic]) =>
          '<button aria-pressed="' +
          (key === lens) +
          '" aria-label="' +
          esc(n) +
          ' 렌즈" title="' +
          esc(n) +
          ' 렌즈" class="lens ' +
          (key === lens ? "active" : "") +
          '" data-lens="' +
          key +
          '">' +
          icon(ic) +
          "<span>" +
          esc(n) +
          "</span></button>"
      )
      .join("");

    const ovList = [
      ["wonders", "불가사의", "star"],
      ["rail", "KTX·철도", "train"],
      ["airRoutes", "항공 교역", "compass"],
      ["highway", "고속도로", "arrow"],
      ["hubs", "공항·항만", "pin"],
      ["power", "발전소", "bolt"],
      ["yields", "타일 산출", "layers"],
    ];
    $("#overlay-toggles").innerHTML = ovList
      .map(
        ([k, lbl, ic]) =>
          '<button class="ov-btn" data-ov="' +
          k +
          '" aria-pressed="' +
          Boolean(overlays[k]) +
          '">' +
          icon(ic) +
          "<span>" +
          esc(lbl) +
          "</span></button>"
      )
      .join("");

    const sel = $("#map-filter");
    if (!sel.options.length) {
      sel.innerHTML = MAP_FILTERS.map((f) => `<option value="${esc(f.key)}">${esc(f.label)}</option>`).join("");
      sel.onchange = () => applyFilter(sel.value);
    }
    sel.value = activeFilter;
  }

  let styleStamp = 1;
  function setLens(k) {
    if (k !== "terrain" && !HEX_LENSES[k] && !metrics.has(k)) return;
    lens = k;
    for (const [cat, list] of Object.entries(LENS_CATEGORIES)) {
      if (list.some(([key]) => key === k)) {
        lensCat = cat;
        break;
      }
    }
    const hl = HEX_LENSES[k];
    const m = metrics.get(k);
    let legend = "";
    let colorFn;

    if (hl) {
      const vals = A.hexYields.map((y) => (hl.idx < 0 ? y[0] + y[1] + y[2] + y[3] + y[4] : y[hl.idx]));
      const maxVal = hl.idx < 0 ? Math.max(...vals, 15) : 5;
      legend =
        "<strong>" +
        esc(hl.name) +
        "</strong>" +
        swatch(hl.colors[0], "0") +
        swatch(hl.colors[3], Math.round(maxVal / 2) + " " + hl.unit) +
        swatch(hl.colors[5], maxVal + " " + hl.unit);
      colorFn = (hexIndex) => {
        const yv = A.hexYields?.[hexIndex];
        if (!yv) return emptyColor;
        const v = hl.idx < 0 ? yv[0] + yv[1] + yv[2] + yv[3] + yv[4] : yv[hl.idx];
        const bin = Math.min(5, Math.max(0, Math.round((v / maxVal) * 5)));
        return hl.colors[bin];
      };
    } else if (!m) {
      legend =
        "<strong>지형</strong>" +
        [
          ["#8d9e6a", "수목지"],
          ["#d6bf7f", "농경지"],
          ["#c8a57d", "시가지"],
          ["#acb59c", "산악"],
        ]
          .map(([c, n]) => swatch(c, n))
          .join("");
      colorFn = () => "#e7e3c9";
    } else {
      const pal = paletteFor(k);
      if (pal.pivot !== undefined) {
        const vals = sorted(k).map((u) => get(u.id, k)).reverse();
        const neg = vals.filter((v) => v < pal.pivot);
        const pos = vals.filter((v) => v >= pal.pivot);
        const lowCut1 = neg.length ? neg[Math.floor(neg.length * 0.33)] : pal.pivot;
        const lowCut2 = neg.length ? neg[Math.floor(neg.length * 0.66)] : pal.pivot;
        const hiCut1 = pos.length ? pos[Math.floor(pos.length * 0.33)] : pal.pivot;
        const hiCut2 = pos.length ? pos[Math.floor(pos.length * 0.66)] : pal.pivot;
        const ends = vals.length ? num(vals[0]) + " ~ " + num(vals.at(-1)) + " " + esc(m.unit) : "미집계";
        legend =
          '<button class="legend-info" data-metric="' +
          esc(k) +
          '">' +
          esc(m.name) +
          " ⓘ</button>" +
          swatch(pal.colors[0], pal.pivot === 100 ? "유출(<100)" : "감소") +
          swatch(pal.colors[3], pal.pivot === 100 ? "균형" : "0 부근") +
          swatch(pal.colors[5], pal.pivot === 100 ? "유입(>100)" : "증가") +
          "<span>" +
          ends +
          "</span>" +
          swatch(emptyColor, "미집계");
        colorFn = (id) => {
          const v = get(id, k);
          if (!Number.isFinite(v)) return emptyColor;
          if (v < pal.pivot) {
            if (v <= lowCut1) return pal.colors[0];
            if (v <= lowCut2) return pal.colors[1];
            return pal.colors[2];
          }
          if (v <= hiCut1) return pal.colors[3];
          if (v <= hiCut2) return pal.colors[4];
          return pal.colors[5];
        };
      } else {
        const vals =
          m.scope === "province"
            ? A.provinceRows
                .map((p) => p.values[k])
                .filter(Number.isFinite)
                .sort((a, b) => a - b)
            : sorted(k)
                .map((u) => get(u.id, k))
                .reverse();
        thresholds = Array.from(
          new Set([1, 2, 3, 4, 5].map((i) => vals[Math.floor(((vals.length - 1) * i) / 6)]))
        ).filter((x) => x !== undefined && x < vals[vals.length - 1]);
        const ends = vals.length ? num(vals[0]) + " ~ " + num(vals.at(-1)) + " " + esc(m.unit) : "미집계";
        legend =
          '<button class="legend-info" data-metric="' +
          esc(k) +
          '">' +
          esc(m.name) +
          (m.scope === "province" ? " · 시도 전체" : "") +
          " ⓘ</button>" +
          swatch(pal.colors[0], "낮음") +
          swatch(pal.colors[3], "중간") +
          swatch(pal.colors[5], "높음") +
          "<span>" +
          ends +
          "</span>" +
          swatch(emptyColor, "미집계");
        colorFn = (id) => {
          const v = get(id, k);
          if (!Number.isFinite(v)) return emptyColor;
          const bin = thresholds.filter((t) => v > t).length;
          return pal.colors[thresholds.length ? Math.round((bin * 5) / thresholds.length) : 0];
        };
      }
    }
    colorFn._stamp = ++styleStamp;
    $("#legend").innerHTML = legend;
    map.setLens(k, colorFn, layerKeys.get(k) ?? -1);
    renderLensControls();
    updateStatus();
    renderLensReading();
  }

  function renderLensReading() {
    const intro = $(".city-intro"),
      m = metrics.get(lens);
    $("#region-lens")?.remove();
    if (!intro || !m) return;
    const v = get(selected, lens);
    const r = m.scope === "province" ? null : rank(selected, lens);
    const scopeTxt =
      m.scope === "province"
        ? A.contexts[selected].grdpProvince + " 전체"
        : unitMode === "parent" && parentByChild.has(selected)
          ? parentRows.get(parentByChild.get(selected)).name + " 통합"
          : "선택 렌즈";
    intro.insertAdjacentHTML(
      "beforeend",
      '<button id="region-lens" data-metric="' +
        esc(lens) +
        '"><small>' +
        esc(scopeTxt + " · " + m.year + (r ? " · 전국 " + r.pos + "/" + r.total + "위" : "")) +
        "</small><span>" +
        esc(m.name) +
        "</span><strong>" +
        esc(Number.isFinite(v) ? precise.format(v) + " " + m.unit : "미집계") +
        "</strong></button>"
    );
  }

  function swatch(c, n) {
    return '<span><em style="background:' + c + '"></em>' + esc(n) + "</span>";
  }

  function updateStatus() {
    const hl = HEX_LENSES[lens],
      l = metrics.get(lens);
    $("#footer-status").textContent =
      (hl ? hl.name + " · 10 km 격자" : l ? l.name + " · " + l.year : "지형도 · 10 km 육각 격자") +
      "　│　" +
      (unitMode === "parent" ? "통합 시 기준(230)" : "일반구 포함(256)") +
      " · " +
      A.sources.length +
      "개 공개자료";
  }

  function yieldItem(k, n, ic) {
    const m = metrics.get(k);
    if (!m) return "";
    const val = get(selected, k);
    const [v, u] = pretty(val, m.unit);
    const r = rank(selected, k);
    return (
      '<button class="yield" data-metric="' +
      esc(k) +
      '"><small><span>' +
      icon(ic) +
      esc(n) +
      "</span>" +
      (r ? '<span class="rank-pill">' + r.pos + "위</span>" : "") +
      "</small><strong>" +
      v +
      "<span>" +
      esc(u) +
      "</span></strong><em>" +
      esc(m.name) +
      "</em></button>"
    );
  }

  function layerIcon(k) {
    if (k.startsWith("power-")) return "bolt";
    if (k.includes("heritage") || k === "museums" || k === "localHeritage") return "culture";
    if (k === "markets" || k === "ports") return "gold";
    if (k === "parks" || k === "recreationForests") return "tree";
    if (k === "schools" || k === "libraries" || k === "universities") return "book";
    return "pin";
  }

  const SUB_MANUF = {
    C26: ["반도체·전자 지구", "실리콘·디스플레이 거점", "반도체·전자부품 제조"],
    C30: ["자동차 지구", "한국의 모터 시티", "자동차·트레일러 제조"],
    C31: ["조선·해양 지구", "해양 플랜트·조선 거점", "선박·항공 등 운송장비 제조"],
    C24: ["철강·금속 지구", "제철의 심장", "1차 철강·금속 제조"],
    C19: ["정유·에너지 지구", "석유정제 거점", "석유정제·에너지 산업"],
    C20: ["석유화학 지구", "화학 콤비나트", "화학물질·제품 제조"],
    C21: ["바이오·제약 지구", "바이오 헬스 거점", "의약품·바이오 제조"],
    C28: ["전기장비 지구", "전력기기 거점", "전기장비·배터리 제조"],
    C29: ["정밀기계 지구", "스마트 팩토리 거점", "산업용 기계·장비 제조"],
    C25: ["금속가공 지구", "정밀 부품 거점", "금속 가공제품 제조"],
    C10: ["식품가공 지구", "푸드 밸리", "식료품 제조"],
    C11: ["음료·주류 지구", "양조·음료 거점", "음료 제조"],
    C13: ["섬유 산업 지구", "텍스타일 거점", "섬유제품 제조"],
    C14: ["패션·의류 지구", "어패럴 거점", "의복·패션 제조"],
    C22: ["소재·플라스틱 지구", "고분자 소재 거점", "고무·플라스틱 제조"],
    C27: ["정밀광학 지구", "메디테크·광학 거점", "의료·정밀·광학기기 제조"],
  };

  const SECTOR_META = {
    A: ["농림어업 지구", "풍요로운 농어촌", "농림어업"],
    B: ["자원·광업 지구", "광물 채굴 거점", "광업"],
    C: ["첨단 제조 지구", "산업 생산 거점", "제조업"],
    D: ["에너지 발전 지구", "전력 공급 거점", "전기·가스·에너지"],
    E: ["환경·순환 지구", "환경 플랜트 거점", "환경·재생"],
    F: ["건설·인프라 지구", "도시 건설 거점", "건설업"],
    G: ["상업·유통 지구", "유통 허브", "도·소매업"],
    H: ["물류·항만 지구", "교역 관문", "운송·물류업"],
    I: ["관광·미식 지구", "해양·관광 명소", "숙박·음식점업"],
    J: ["디지털·IT 지구", "테크노 밸리", "정보통신·SW"],
    K: ["금융 중심 지구", "금융의 심장", "금융·보험업"],
    L: ["자산·개발 지구", "도시 개발 거점", "부동산·임대업"],
    M: ["과학·연구 캠퍼스", "사이언스 폴리스", "전문·과학·기술 연구"],
    N: ["비즈니스 지원 지구", "기업 서비스 거점", "사업지원 서비스"],
    P: ["교육·학술 지구", "배움의 요람", "교육 서비스업"],
    Q: ["의료·돌봄 지구", "메디컬 허브", "보건·사회복지"],
    R: ["문화·여가 지구", "예술·스포츠 거점", "문화·예술·여가"],
    S: ["생활서비스 지구", "도심 생활 거점", "생활서비스업"],
  };

  function specialty(id) {
    const shares = A.metrics.filter(
      (m) =>
        /^workerShare[A-S]$/.test(m.key) &&
        Number.isFinite(get(id, m.key)) &&
        A.nationalValues?.[m.key] > 0
    );
    if (shares.length) {
      const score = (m) => (get(id, m.key) / A.nationalValues[m.key]) * Math.sqrt(get(id, m.key));
      const major = shares.filter((m) => get(id, m.key) >= 3.0);
      const pool = major.length ? major : shares;
      pool.sort((a, b) => score(b) - score(a));

      const top = pool[0],
        second = pool[1];
      let title = SECTOR_META[top.sector][0],
        nickname = SECTOR_META[top.sector][1],
        fieldName = SECTOR_META[top.sector][2],
        chosenKey = top.key,
        shareVal = get(id, top.key),
        natVal = A.nationalValues[top.key];

      if (top.sector === "C" || get(id, "workerShareC") >= 25) {
        const subM = A.metrics.filter(
          (m) =>
            /^workerShareC\d+$/.test(m.key) &&
            Number.isFinite(get(id, m.key)) &&
            get(id, m.key) >= 2.0 &&
            A.nationalValues?.[m.key] > 0
        );
        if (subM.length) {
          subM.sort(
            (a, b) =>
              (get(id, b.key) / A.nationalValues[b.key]) * Math.sqrt(get(id, b.key)) -
              (get(id, a.key) / A.nationalValues[a.key]) * Math.sqrt(get(id, a.key))
          );
          const bestSub = subM[0];
          const meta = SUB_MANUF[bestSub.sector];
          if (meta && (top.sector === "C" || get(id, bestSub.key) / A.nationalValues[bestSub.key] >= 2.5)) {
            title = meta[0];
            nickname = meta[1];
            fieldName = meta[2];
            chosenKey = bestSub.key;
            shareVal = get(id, bestSub.key);
            natVal = A.nationalValues[bestSub.key];
          }
        }
      }

      const ratio = shareVal / natVal;
      const inN = Math.max(1, Math.round(100 / shareVal));
      const natN = Math.max(1, Math.round(100 / natVal));
      const secondaryTitle = second && second.sector !== top.sector ? SECTOR_META[second.sector][0] : null;
      const prefix =
        unitMode === "parent" && parentByChild.has(id)
          ? parentRows.get(parentByChild.get(id)).name + " 전체 직장인 "
          : "이 지역 직장인 ";

      return {
        title,
        secondary: secondaryTitle,
        nickname,
        key: chosenKey,
        text:
          prefix +
          inN +
          "명 중 1명(" +
          num(shareVal) +
          "%)은 " +
          fieldName +
          " 분야에서 일합니다. 전국 평균(" +
          natN +
          "명 중 1명 · " +
          num(natVal) +
          "%)의 " +
          num(ratio) +
          "배에 달합니다.",
      };
    }

    const pairs = [
      ["books", "학술 지구", "지식의 서고"],
      ["markets", "상업 지구", "전통 장터"],
      ["museums", "문화 지구", "역사·예술 도시"],
      ["powerMW", "발전 지구", "에너지 공급지"],
      ["farmland", "농업 지구", "풍요로운 들판"],
    ].filter(([k]) => Number.isFinite(get(id, k)) && get(id, k) > 0);
    pairs.sort(
      (a, b) =>
        (rank(id, a[0])?.pos || 999) / (sorted(a[0]).length || 1) -
        (rank(id, b[0])?.pos || 999) / (sorted(b[0]).length || 1)
    );
    if (!pairs.length)
      return { title: "신설 자치구", nickname: "개편 행정구역", text: "상세 통계는 도시 상세 보고서에서 확인할 수 있습니다." };
    const [k, n, nick] = pairs[0],
      m = metrics.get(k),
      r = rank(id, k);
    return {
      title: n,
      nickname: nick,
      key: k,
      text:
        m.name +
        " " +
        num(get(id, k)) +
        " " +
        m.unit +
        "으로 집계 지역 " +
        (r ? r.total + "곳 중 전국 " + r.pos + "위" : "상위권") +
        "입니다.",
    };
  }

  function civilopediaSummary(id, spec, local) {
    const name = displayName(id);
    const elev = get(id, "elevation"),
      forest = get(id, "forest"),
      farm = get(id, "farmland"),
      built = get(id, "built");
    const terrainDesc =
      (built || 0) >= 35
        ? "도심 시가지가 집중된"
        : (elev || 0) >= 350
          ? "해발 고도가 높은 산악 지형의"
          : (farm || 0) >= 35
            ? "비옥한 농경지가 펼쳐진"
            : (forest || 0) >= 55
              ? "울창한 산림을 품은"
              : "도시와 자연이 어우러진";

    const pop = get(id, "population"),
      ext = get(id, "extinctionRiskIndex"),
      grdp = get(id, "districtGrdp"),
      grdpR = rank(id, "districtGrdp");
    const vitality =
      ext >= 1.0
        ? "청년층 비중이 두터운 성장 도시"
        : ext < 0.25
          ? "고령화가 빠르게 진행된 소멸 대응 도시"
          : "안정적인 인구 구조를 갖춘 도시";

    const wonders = local.filter((i) => wonderSet.has(i)).map((i) => A.sites[i][5]);
    const airports = local.filter((i) => A.layers[A.sites[i][0]].key === "airports").map((i) => A.sites[i][5]);
    const ports = local.filter((i) => A.layers[A.sites[i][0]].key === "ports").map((i) => A.sites[i][5]);
    const landmarks = [...wonders.slice(0, 2), ...airports.slice(0, 1), ...ports.slice(0, 1)];

    let s1 = `${name}은(는) ${terrainDesc} ${vitality}입니다(인구 ${pretty(pop, "명").join(" ")}). `;
    let s2 = Number.isFinite(grdp)
      ? `${spec.title}를 중심으로 ${pretty(grdp, "십억원").join(" ")} 규모의 지역경제(전국 ${grdpR ? grdpR.pos + "위" : "집계"})를 이끌고 있습니다.`
      : `${spec.title} 성격을 띠며 지역 생활권을 형성하고 있습니다.`;
    let s3 = landmarks.length ? ` 주요 거점으로 ${landmarks.join(", ")} 등을 품고 있습니다.` : "";
    return s1 + s2 + s3;
  }

  function pyramidSvg(id) {
    const eid = entityId(id);
    const pyr = A.pyramids?.[eid] || A.pyramids?.[id];
    if (!pyr || pyr.length !== 18) return "";
    const labels = ["0대", "10대", "20대", "30대", "40대", "50대", "60대", "70대", "80+"];
    const maxVal = Math.max(...pyr, 1);
    const cx = 128;
    const maxW = 92;
    let bars = "";
    for (let i = 0; i < 9; i++) {
      const y = 112 - i * 13;
      const m = pyr[i],
        f = pyr[9 + i];
      const mw = (m / maxVal) * maxW,
        fw = (f / maxVal) * maxW;
      bars += `<rect x="${(cx - 14 - mw).toFixed(1)}" y="${y}" width="${mw.toFixed(1)}" height="9" rx="1.5" fill="#3d6f96"><title>${labels[i]} 남성 ${num(m)}명</title></rect>`;
      bars += `<rect x="${(cx + 14).toFixed(1)}" y="${y}" width="${fw.toFixed(1)}" height="9" rx="1.5" fill="#b35c44"><title>${labels[i]} 여성 ${num(f)}명</title></rect>`;
      bars += `<text x="${cx}" y="${y + 7.5}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#4f5b49">${labels[i]}</text>`;
    }
    const ext = get(id, "extinctionRiskIndex");
    const extLabel = ext < 0.2 ? "소멸 고위험" : ext < 0.5 ? "소멸 위험" : ext >= 1.0 ? "청년 활력" : "보통";
    return (
      '<section class="city-section"><h3 class="section-title">인구 피라미드 (10세 구간)</h3><div class="pyramid-box">' +
      `<div class="pyramid-head"><span>◀ 남성 ${num(get(id, "malePopulation"))}명</span><span>소멸지수 <b>${num(ext)}</b> (${extLabel})</span><span>여성 ${num(get(id, "femalePopulation"))}명 ▶</span></div>` +
      `<svg viewBox="0 0 256 126" role="img" aria-label="성별 연령별 인구 피라미드">${bars}</svg>` +
      "</div></section>"
    );
  }

  function climateCard(id) {
    const mean = get(id, "annualMeanTemp"),
      tmax = get(id, "summerMaxTemp"),
      tmin = get(id, "winterMinTemp"),
      rain = get(id, "annualPrecip");
    if (!Number.isFinite(mean) || !Number.isFinite(tmax) || !Number.isFinite(tmin)) return "";
    const pct = (t) => Math.max(0, Math.min(100, ((t + 15) / 50) * 100));
    const leftPct = pct(tmin),
      rightPct = pct(tmax),
      meanPct = pct(mean);
    return (
      '<section class="city-section"><h3 class="section-title">기후 스펙트럼</h3><div class="climate-box">' +
      `<div class="climate-head" style="display:flex;justify-content:space-between;font-size:11.5px"><span>연평균 <strong>${num(mean)}°C</strong> (연교차 ${num(get(id, "annualTempRange"))}°C)</span><span>강수량 <strong>${num(rain)} mm</strong></span></div>` +
      `<div class="climate-bar-wrap"><div class="climate-track"><div class="climate-range" style="left:${leftPct.toFixed(1)}%;width:${Math.max(4, rightPct - leftPct).toFixed(1)}%"></div><div class="climate-mean" style="left:${meanPct.toFixed(1)}%"></div></div></div>` +
      `<div class="climate-labels"><span>한겨울 최저 ${num(tmin)}°C</span><span>한여름 최고 ${num(tmax)}°C</span></div>` +
      "</div></section>"
    );
  }

  function radarSvg(id, compareId = null) {
    const axes = [
      ["시민", "population", false],
      ["금", "grdpPerCapitaDistrict", false],
      ["생산", "workers", false],
      ["지식", "univStudents", false],
      ["문화", "culturalInfraPer100k", false],
      ["의료·삶", "doctorsPer1k", false],
    ];
    const cx = 88,
      cy = 68,
      R = 46;
    const pts = (targetId) =>
      axes.map(([, k, inv], i) => {
        const ang = (Math.PI * 2 * i) / 6 - Math.PI / 2;
        const p = Number.isFinite(get(targetId, k)) ? Math.max(8, percentile(targetId, k, inv)) : 12;
        const r = (p / 100) * R;
        return [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r];
      });

    let grid = "";
    for (const frac of [0.33, 0.66, 1]) {
      const ring = axes
        .map((_, i) => {
          const ang = (Math.PI * 2 * i) / 6 - Math.PI / 2;
          return `${(cx + Math.cos(ang) * R * frac).toFixed(1)},${(cy + Math.sin(ang) * R * frac).toFixed(1)}`;
        })
        .join(" ");
      grid += `<polygon points="${ring}" fill="none" stroke="#c8c6b2" stroke-width="0.8"/>`;
    }
    const spokes = axes
      .map(([lbl], i) => {
        const ang = (Math.PI * 2 * i) / 6 - Math.PI / 2;
        const x2 = cx + Math.cos(ang) * R,
          y2 = cy + Math.sin(ang) * R;
        const lx = cx + Math.cos(ang) * (R + 14),
          ly = cy + Math.sin(ang) * (R + 12) + 3;
        return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#d4d1be" stroke-width="0.8"/><text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="9" font-weight="700" fill="#465442">${lbl}</text>`;
      })
      .join("");

    const p1 = pts(id).map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
    const poly1 = `<polygon points="${p1}" fill="#2b634b44" stroke="#22533f" stroke-width="1.8"/>`;
    let poly2 = "";
    if (compareId) {
      const p2 = pts(compareId).map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
      poly2 = `<polygon points="${p2}" fill="#b5603540" stroke="#a64b25" stroke-width="1.8"/>`;
    }
    return `<svg viewBox="-12 -4 200 144" role="img" aria-label="문명 6대 역량 백분위 레이더">${grid}${spokes}${poly1}${poly2}</svg>`;
  }

  function renderCity() {
    const r = regions.get(selected),
      spec = specialty(selected),
      isChild = unitMode === "parent" && parentByChild.has(selected),
      eid = entityId(selected),
      childIds = isChild ? parentRows.get(eid).childIds : [selected],
      local = childIds.flatMap((cid) => byRegion.get(cid) || []);

    const important = local.filter(
      (i) => wonderSet.has(i) || A.layers[A.sites[i][0]].key.startsWith("heritage")
    );
    const featured = important.slice(0, 4),
      seen = new Set(featured.map((i) => A.sites[i][0]));
    for (const k of ["airports", "ports", "universities", "localHeritage", "museums", "markets", "libraries"]) {
      if (featured.length >= 4) break;
      const li = layerKeys.get(k),
        i = local.find((idx) => A.sites[idx][0] === li);
      if (i !== undefined && !seen.has(li)) {
        featured.push(i);
        seen.add(li);
      }
    }

    const topSectors = A.metrics
      .filter((m) => /^workerShare[A-S]$/.test(m.key) && Number.isFinite(get(selected, m.key)))
      .sort((a, b) => get(selected, b.key) - get(selected, a.key))
      .slice(0, 4);
    const wfBars = topSectors.length
      ? '<div class="workforce-mini">' +
        topSectors
          .map((m) => {
            const v = get(selected, m.key),
              nat = A.nationalValues?.[m.key] || 0;
            return (
              '<div class="wf-row"><span>' +
              esc(m.name.replace(/ 종사자 비율$/, "")) +
              "</span><b>" +
              num(v) +
              '%</b><div class="wf-bar" title="빨간 선은 전국 평균 (' +
              num(nat) +
              '%)"><i style="width:' +
              Math.min(100, v) +
              '%"></i><em style="left:' +
              Math.min(98, nat) +
              '%"></em></div></div>'
            );
          })
          .join("") +
        "</div>"
      : "";

    const hi =
      selectedHex !== null && geo.hexes[selectedHex]?.regionIds.includes(selected)
        ? selectedHex
        : geo.hexes.findIndex((h) => h.id === selected);
    const cell = hi >= 0 ? geo.hexes[hi] : null;
    let hexHtml = "";
    if (cell && A.hexYields?.[cell.i]) {
      const yv = A.hexYields[cell.i];
      const cover = A.surface.classes[A.surface.cover[cell.i]] || "표본 없음";
      const height = A.surface.height[cell.i];
      const siteCnt = A.hexSites?.[cell.i] || 0;
      hexHtml =
        '<section class="city-section"><h3 class="section-title">10 km 육각 타일</h3><div class="hex-card"><div class="hex-card-head"><span>' +
        esc(cover) +
        (Number.isFinite(height) ? " · " + num(height) + " m" : "") +
        "</span><small>시설 " +
        num(siteCnt) +
        '곳</small></div><div class="hex-yield-pills">' +
        [
          ["식량", yv[0]],
          ["생산", yv[1]],
          ["금", yv[2]],
          ["과학", yv[3]],
          ["문화", yv[4]],
        ]
          .map(([lbl, val]) => `<div class="hex-pill"><small>${lbl}</small><strong>+${val}</strong></div>`)
          .join("") +
        "</div></div></section>";
    }

    const seoul = r.province === "서울특별시";
    const titleName = isChild ? parentRows.get(eid).name : r.name;
    const subTag = isChild
      ? '<span class="badge parent-tag">통합 시 · ' + esc(r.name) + " 포함</span>"
      : "";

    $("#city").innerHTML =
      '<div class="city-intro"><div class="city-intro-head"><span class="province">' +
      esc(r.province) +
      '</span><span class="city-nickname">' +
      esc(spec.nickname) +
      "</span></div><h2>" +
      esc(titleName) +
      '</h2><div class="city-badges"><span class="badge">' +
      icon("flag") +
      esc(spec.title) +
      "</span>" +
      (spec.secondary ? '<span class="badge secondary">' + esc(spec.secondary) + "</span>" : "") +
      subTag +
      "</div></div>" +
      '<div class="city-visuals"><figure class="city-art">' +
      (seoul
        ? '<img src="assets/seoul.webp" alt="궁궐과 산을 판화풍으로 그린 서울 삽화"><small>서울 풍경 삽화</small>'
        : '<canvas id="local-chart" aria-label="' + esc(r.name) + ' 경계 약도"></canvas><small>행정 경계도</small>') +
      '</figure><div class="city-radar">' +
      radarSvg(selected) +
      "<small>전국 백분위</small></div></div>" +
      '<section class="city-section"><div class="civilopedia">' +
      esc(civilopediaSummary(selected, spec, local)) +
      "</div></section>" +
      '<section class="city-section"><h3 class="section-title">문명 6대 산출량</h3><div class="yields">' +
      [
        yieldItem("population", "시민", "people"),
        yieldItem("districtGrdp", "금", "gold"),
        yieldItem("workers", "생산", "factory"),
        yieldItem("univStudents", "지식", "science"),
        yieldItem("museums", "문화", "culture"),
        yieldItem("doctorsPer1k", "보건·생명", "heart"),
      ].join("") +
      "</div></section>" +
      '<section class="city-section"><h3 class="section-title">' +
      esc(spec.title) +
      '</h3><p class="summary-text">' +
      esc(spec.text) +
      "</p>" +
      wfBars +
      "</section>" +
      pyramidSvg(selected) +
      climateCard(selected) +
      hexHtml +
      '<section class="city-section"><h3 class="section-title">대표 명소 · 불가사의</h3><ul class="local-sites">' +
      (featured.length
        ? featured
            .map((i) => {
              const s = A.sites[i],
                l = A.layers[s[0]];
              return (
                "<li><i>" +
                icon(wonderSet.has(i) ? "star" : layerIcon(l.key)) +
                '</i><button data-site="' +
                i +
                '">' +
                esc(s[5]) +
                "</button><small>" +
                esc(wonderSet.has(i) ? "불가사의" : l.name) +
                "</small></li>"
              );
            })
            .join("")
        : "<li>연결된 명소가 없습니다.</li>") +
      '</ul></section><div class="city-actions"><button class="record-detail primary" data-page="city">도시 상세 보고서 ' +
      icon("arrow") +
      '</button><button class="record-detail" id="vs-this">도시 비교 (VS) ' +
      icon("compare") +
      "</button></div>";

    if (!seoul) drawLocal(r);
    renderLensReading();
    $(".record").scrollTop = 0;
    $("#mobile-record").textContent = titleName + " 기록 ↓";
    $("#vs-this").onclick = () => {
      compareA = selected;
      compareTab = "vs";
      if (compareB === compareA) compareB = compareA === "11680" ? "41597" : "11680";
      comparePage();
    };
  }

  function drawLocal(r) {
    const cv = $("#local-chart"),
      c = cv.getContext("2d"),
      d = Math.min(devicePixelRatio || 1, 2),
      w = cv.clientWidth,
      h = cv.clientHeight;
    cv.width = w * d;
    cv.height = h * d;
    const dark = document.body.classList.contains("dark");
    const extent = geo.hexes
      .filter((cell) => cell.regionIds.includes(r.id))
      .map((cell) => Math.hypot(cell.x - r.x, cell.y - r.y))
      .sort((a, b) => a - b);
    const sc = h / (Math.max(7, extent[Math.floor(extent.length * 0.88)] || 10) * 2.1);
    c.scale(d, d);
    c.fillStyle = dark ? "#142620" : "#d5dfcc";
    c.fillRect(0, 0, w, h);
    c.translate(w / 2, h / 2);
    c.scale(sc, sc);
    c.translate(-r.x, -r.y);
    const highlightSet = new Set(
      unitMode === "parent" && parentByChild.has(r.id) ? parentRows.get(parentByChild.get(r.id)).childIds : [r.id]
    );
    for (const z of geo.regions) {
      const p = new Path2D(z.path);
      c.fillStyle =
        z.id === r.id
          ? dark
            ? "#3f7d5d"
            : "#678556"
          : highlightSet.has(z.id)
            ? dark
              ? "#2d5a43"
              : "#99b081"
            : dark
              ? "#1c3129"
              : "#e5e0c5";
      c.fill(p);
      c.strokeStyle = dark ? "#3e5c50" : "#7e8a70";
      c.lineWidth = 0.65 / sc;
      c.stroke(p);
    }
    c.beginPath();
    c.arc(r.x, r.y, 3 / sc, 0, Math.PI * 2);
    c.fillStyle = "#c95832";
    c.fill();
  }

  function metricInfo(k) {
    const m = metrics.get(k),
      v = get(selected, k),
      s = A.sources.find((x) => x.name === (A.contexts[selected]?.valueSources?.[k] || m.source));
    const r = m.scope === "province" ? null : rank(selected, k);
    open(
      m.name,
      "INDICATOR · 지표 해설",
      '<p class="lead">' +
        esc(m.scope === "province" ? A.contexts[selected].grdpProvince + " 전체" : unitLabel(selected)) +
        (r ? " · 전국 " + r.pos + " / " + r.total + "위" : "") +
        "</p><h3>" +
        esc(Number.isFinite(v) ? precise.format(v) + " " + m.unit : "미집계") +
        "</h3><p>" +
        esc(m.note) +
        '</p><p class="source-note">' +
        esc(qualityNote(selected, k)) +
        '</p><p class="source-note">' +
        esc(m.period || m.year) +
        " · " +
        sourceLink(s) +
        '</p><button class="choice" data-apply="' +
        esc(k) +
        '">지도 렌즈로 보기 ' +
        icon("arrow") +
        "</button>",
      "metric"
    );
  }

  function qualityNote(id, k) {
    const ctx = A.contexts?.[id] || {},
      defs = A.flagDefinitions || {},
      flags = ctx.flags?.[k] || [];
    return [ctx.missing?.[k], ...flags]
      .filter(Boolean)
      .map((f) => defs[f] || f)
      .join(" · ");
  }

  function relatedAreas(id) {
    const ctx = A.contexts?.[id];
    if (!ctx) return "";
    const province = A.provinceRows?.find((p) => p.name === ctx.grdpProvince);
    const comparisons = (ctx.comparisonIds || [])
      .map((k) => A.aggregateRows.find((r) => r.id === k))
      .filter(Boolean);
    const table = (title, row, meta) =>
      "<details><summary>" +
      esc(title) +
      "</summary><table><thead><tr><th>지표</th><th>공표값</th><th>기준</th></tr></thead><tbody>" +
      meta
        .filter((m) => Number.isFinite(row.values[m.key]))
        .map(
          (m) =>
            "<tr><td>" +
            esc(m.name) +
            "</td><td>" +
            precise.format(row.values[m.key]) +
            " " +
            esc(m.unit) +
            "</td><td>" +
            esc(m.year) +
            "</td></tr>"
        )
        .join("") +
      "</tbody></table></details>";
    return (
      (province ? table("광역 경제·사회 지표 · " + province.name + " 전체", province, A.provinceMetrics) : "") +
      comparisons
        .map((r) =>
          table(
            (r.kind === "parentCity" ? "상위 시" : "개편 전 지역") + " 전체 · " + r.province + " " + r.name,
            r,
            A.metrics
          )
        )
        .join("")
    );
  }

  function workforceChart(id) {
    const sectors = A.metrics
      .filter((m) => /^workerShare[A-S]$/.test(m.key) && Number.isFinite(get(id, m.key)))
      .sort((a, b) => get(id, b.key) - get(id, a.key))
      .slice(0, 6);
    if (!sectors.length) return "";
    return (
      '<section class="workforce"><h3>사업장 종사자 업종 구성</h3><p class="lead">2024년 종사자 비중이 높은 상위 6개 대분류 업종입니다.</p>' +
      sectors
        .map((m) => {
          const value = get(id, m.key);
          return (
            '<div class="wf-row" style="grid-template-columns:minmax(0,1fr) 55px 40%"><span>' +
            esc(m.name.replace(/ 종사자 비율$/, "")) +
            "</span><b>" +
            num(value) +
            '%</b><div class="wf-bar"><i style="width:' +
            Math.min(100, value) +
            '%"></i></div></div>'
          );
        })
        .join("") +
      "</section>"
    );
  }

  function sourceLink(s) {
    return s && /^https?:\/\//.test(s.url)
      ? '<a class="source-link" href="' +
          esc(s.url) +
          '" target="_blank" rel="noopener noreferrer">' +
          esc(s.name) +
          " ↗</a>"
      : esc(s?.name);
  }

  function siteInfo(i) {
    const s = A.sites[i],
      l = A.layers[s[0]],
      src = A.sources.find((x) => x.name === l.source),
      wm = wonderMetaMap.get(i);
    open(
      s[5],
      wm ? "WONDER · " + wm.cat : "PLACE · 시설 기록",
      '<p class="lead">' +
        esc(regions.get(s[1]).province + " " + regions.get(s[1]).name) +
        " · " +
        esc(l.name) +
        "</p>" +
        (s[6] != null ? "<h3>" + esc(l.measure) + " " + num(s[6]) + " " + esc(l.unit) + "</h3>" : "") +
        (wm ? "<p><strong>불가사의 선정 기준:</strong> " + esc(wm.reason) + "</p>" : "") +
        '<p class="source-note">' +
        esc(l.year) +
        " · " +
        sourceLink(src) +
        '</p><button class="choice" data-locate="' +
        i +
        '">지도에서 위치 보기 ' +
        icon("pin") +
        "</button>",
      "place"
    );
  }

  function search() {
    open(
      "지역 찾기",
      "REGION INDEX",
      '<input class="search-field" id="q" autocomplete="off" placeholder="시군구 이름, 시도명 또는 독도 검색" aria-label="지역 이름 검색"><div class="group-head" id="result-count" aria-live="polite"></div><div class="choices" id="results"></div>',
      "search"
    );
    const q = $("#q");
    function show() {
      const rawQ = q.value.trim();
      const words = rawQ ? rawQ.split(/\s+/) : [];
      const found = geo.regions.filter((r) => words.every((x) => (r.province + " " + r.name).includes(x)));
      const matchDokdo =
        rawQ && words.every((w) => "경상북도 울릉군 울릉읍 독도리 서도 동도 dokdo".includes(w.toLowerCase()));
      $("#result-count").textContent = found.length + Number(!!matchDokdo) + "개 검색 결과";
      $("#results").innerHTML =
        ((matchDokdo
          ? '<button class="choice" data-page="dokdo">독도<small>경상북도 울릉군 · 동도와 서도</small></button>'
          : "") +
          found
            .map(
              (r) =>
                '<button class="choice" data-go="' +
                r.id +
                '">' +
                esc(r.name) +
                "<small>" +
                esc(r.province) +
                "</small></button>"
            )
            .join("")) || "<p>일치하는 지역이 없습니다.</p>";
    }
    q.oninput = show;
    show();
    q.focus();
  }

  function lensList() {
    open(
      "전체 지도 렌즈 (" + (A.metrics.length + A.provinceMetrics.length + 7) + "종)",
      "MAP LENSES",
      '<p class="lead">원하는 지표나 10 km 육각 타일 산출량을 고르면 지도의 색상이 바뀝니다. 현재 집계 단위는 <strong>' +
        (unitMode === "parent" ? "통합 시(230)" : "일반구 포함(256)") +
        '</strong>입니다.</p><input class="search-field" id="lens-q" placeholder="렌즈 이름 또는 분류 검색 (예: 타일, 출산, 의사, 향토유산, 반도체)" aria-label="렌즈 검색"><div class="choices" id="lens-choices"></div>',
      "lenses"
    );
    const all = [
      { key: "terrain", name: "지형 (표면고도 · 토지피복)", year: "2021", unit: "", group: "지리·환경" },
      ...Object.entries(HEX_LENSES).map(([key, v]) => ({ key, name: v.name, year: "격자", unit: v.unit, group: "육각 타일" })),
      ...metrics.values(),
    ];
    const show = () => {
      const q = $("#lens-q").value.trim().toLowerCase();
      $("#lens-choices").innerHTML =
        all
          .filter((m) => !q || (m.name + " " + (m.group || "")).toLowerCase().includes(q))
          .map(
            (m) =>
              '<button class="choice ' +
              (m.key === lens ? "active" : "") +
              '" data-apply="' +
              esc(m.key) +
              '">' +
              esc(m.name) +
              "<small>" +
              esc(m.group || "기타") +
              (m.scope === "province" ? " · 시도 전체" : "") +
              " · " +
              esc(m.year) +
              (m.unit ? " (" + esc(m.unit) + ")" : "") +
              "</small></button>"
          )
          .join("") || "<p>일치하는 렌즈가 없습니다.</p>";
    };
    $("#lens-q").oninput = show;
    show();
    $("#lens-q").focus();
  }

  function cityDetail() {
    const eid = entityId(selected);
    const isChild = eid !== selected;
    const childIds = isChild ? parentRows.get(eid).childIds : [selected];
    const list = childIds.flatMap((cid) => byRegion.get(cid) || []);
    const spec = specialty(selected);
    const groups = Map.groupBy(A.metrics, (m) => m.group || "기타");

    const groupTables = [...groups]
      .map(([gName, ms]) => {
        const rowsHtml = ms
          .map((m) => {
            const v = get(selected, m.key);
            const r = Number.isFinite(v) ? rank(selected, m.key) : null;
            return (
              '<tr><td><button data-metric="' +
              esc(m.key) +
              '">' +
              esc(m.name) +
              "</button></td><td>" +
              esc(Number.isFinite(v) ? num(v) + " " + m.unit : "미집계") +
              "</td><td>" +
              (r ? r.pos + "/" + r.total + "위" : "-") +
              "</td><td>" +
              esc(m.year) +
              "</td></tr>"
            );
          })
          .join("");
        return (
          "<details" +
          (["인구", "지역경제"].includes(gName) ? " open" : "") +
          "><summary>" +
          esc(gName) +
          " (" +
          ms.length +
          "개)</summary><table><thead><tr><th>지표</th><th>값</th><th>전국 순위</th><th>기준</th></tr></thead><tbody>" +
          rowsHtml +
          "</tbody></table></details>"
        );
      })
      .join("");

    open(
      unitLabel(selected),
      "CITY RECORD · 도시 상세 보고서",
      '<p class="lead">' +
        esc(spec.text) +
        "</p>" +
        workforceChart(selected) +
        relatedAreas(selected) +
        groupTables +
        '<details id="site-directory"><summary>지역 시설 전체 · ' +
        num(list.length) +
        '건</summary><input class="search-field" id="site-q" placeholder="시설명 또는 종류 검색" aria-label="지역 시설 검색"><div id="site-list" class="choices"></div><button id="site-more" class="choice" style="margin-top:8px">더 보기</button></details>',
      "city"
    );

    let limit = 60;
    function show() {
      const q = $("#site-q").value.trim(),
        all = list.filter((i) => {
          const s = A.sites[i];
          return (s[5] + A.layers[s[0]].name).includes(q);
        });
      $("#site-list").innerHTML =
        all
          .slice(0, limit)
          .map(
            (i) =>
              '<button class="choice" data-site="' +
              i +
              '">' +
              esc(A.sites[i][5]) +
              "<small>" +
              esc(A.layers[A.sites[i][0]].name) +
              "</small></button>"
          )
          .join("") || "<p>해당 조건의 시설이 없습니다.</p>";
      $("#site-more").hidden = all.length <= limit;
    }
    $("#site-q").oninput = () => {
      limit = 60;
      show();
    };
    $("#site-more").onclick = () => {
      limit += 60;
      show();
    };
    show();
  }

  // Explorer
  const EX_PRESETS = [
    ["고령화 vs 출산율", "seniorShare", "fertilityRate", false, false],
    ["소멸위험 vs 빈집 비율", "extinctionRiskIndex", "vacantHomeRate", false, false],
    ["인구밀도 vs 1인당 GRDP", "popDensity", "grdpPerCapitaDistrict", true, true],
    ["제조업 비중 vs 일자리 자족률", "workerShareC", "jobSelfSufficiency", false, false],
    ["청년 순이동률 vs 아파트 가격지수", "youthNetMigrationRate", "aptPriceIndex", false, false],
    ["의사 수 vs 건강생활실천율", "doctorsPer1k", "healthyLifeRate", true, false],
  ];

  function options(sel) {
    const groups = Map.groupBy(A.metrics, (m) => m.group || "기타");
    return [...groups]
      .map(
        ([title, items]) =>
          '<optgroup label="' +
          esc(title) +
          '">' +
          items
            .map(
              (m) =>
                '<option value="' +
                esc(m.key) +
                '" ' +
                (sel === m.key ? "selected" : "") +
                ">" +
                esc(m.name) +
                "</option>"
            )
            .join("") +
          "</optgroup>"
      )
      .join("");
  }

  function explorer() {
    open(
      "지역 데이터 탐색기",
      "DATA EXPLORER",
      '<div class="preset-row">' +
        EX_PRESETS.map(
          ([lbl], idx) => '<button class="preset-btn" data-preset="' + idx + '">' + esc(lbl) + "</button>"
        ).join("") +
        '</div><div class="field"><label>가로축(X)<select id="ex-x">' +
        options(explorerX) +
        '</select></label><label>세로축(Y)<select id="ex-y">' +
        options(explorerY) +
        '</select></label><label>시도<select id="ex-scope"><option value="">전국</option>' +
        [...new Set(geo.regions.map((r) => r.province))]
          .map((p) => "<option " + (p === scope ? "selected" : "") + ">" + esc(p) + "</option>")
          .join("") +
        '</select></label><label><input type="checkbox" id="ex-logx" ' +
        (logX ? "checked" : "") +
        '> X 로그축</label><label><input type="checkbox" id="ex-logy" ' +
        (logY ? "checked" : "") +
        '> Y 로그축</label><label>점 크기<select id="ex-bubble"><option value="none">고정</option><option value="population" ' +
        (bubbleBy === "population" ? "selected" : "") +
        '>인구 비례</option><option value="districtGrdp" ' +
        (bubbleBy === "districtGrdp" ? "selected" : "") +
        '>GRDP 비례</option></select></label></div><div class="scatter-stats" id="scatter-note"></div><div id="chart"></div><div class="field"><label>정렬<select id="ex-sort"><option value="y">세로축 값</option><option value="x">가로축 값</option><option value="name">지역 이름</option></select></label><button class="choice" id="ex-dir"></button><button class="choice" id="map-y">세로축을 지도에 표시 ↗</button><button class="choice" id="ex-csv">' +
        icon("download") +
        ' CSV 저장</button></div><div class="tablescroll"><table><thead id="ex-head"></thead><tbody id="ex-rows"></tbody></table></div>',
      "explorer"
    );
    $("#ex-sort").value = sortBy;
    const change = () => {
      explorerX = $("#ex-x").value;
      explorerY = $("#ex-y").value;
      scope = $("#ex-scope").value;
      sortBy = $("#ex-sort").value;
      logX = $("#ex-logx").checked;
      logY = $("#ex-logy").checked;
      bubbleBy = $("#ex-bubble").value;
      plot();
    };
    ["#ex-x", "#ex-y", "#ex-scope", "#ex-sort", "#ex-logx", "#ex-logy", "#ex-bubble"].forEach(
      (s) => ($(s).onchange = change)
    );
    $("#ex-dir").onclick = () => {
      descending = !descending;
      plot();
    };
    $("#map-y").onclick = () => {
      setLens(explorerY);
      close();
    };
    $("#sheet-body").querySelectorAll("[data-preset]").forEach((btn) => {
      btn.onclick = () => {
        const [, px, py, lx, ly] = EX_PRESETS[Number(btn.dataset.preset)];
        explorerX = $("#ex-x").value = px;
        explorerY = $("#ex-y").value = py;
        logX = $("#ex-logx").checked = lx;
        logY = $("#ex-logy").checked = ly;
        plot();
      };
    });
    $("#ex-csv").onclick = () => {
      const x = metrics.get(explorerX),
        y = metrics.get(explorerY);
      const rows = unitPool().filter((u) => !scope || u.province === scope);
      const csvLines = [
        ["시도", "시군구", x.name, y.name].join(","),
        ...rows.map((u) =>
          [`"${u.province}"`, `"${u.name}"`, get(u.id, x.key) ?? "", get(u.id, y.key) ?? ""].join(",")
        ),
      ].join("\n");
      const blob = new Blob(["\ufeff" + csvLines], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `korea-civ-${x.key}-${y.key}.csv`;
      a.click();
    };
    plot();
  }

  function provColor(prov) {
    if (["서울특별시", "경기도", "인천광역시"].includes(prov)) return "#2a634b";
    if (["부산광역시", "울산광역시", "경상남도", "대구광역시", "경상북도"].includes(prov)) return "#35668c";
    if (["대전광역시", "세종특별자치시", "충청북도", "충청남도"].includes(prov)) return "#b07c2e";
    if (["전남광주통합특별시", "전북특별자치도"].includes(prov)) return "#9c4734";
    return "#6d5987";
  }

  function plot() {
    const x = metrics.get(explorerX),
      y = metrics.get(explorerY),
      rows = unitPool().filter((u) => !scope || u.province === scope);

    const tx = (v) => (logX ? Math.log10(v) : v),
      ty = (v) => (logY ? Math.log10(v) : v);
    const valid = (r) => {
      const vx = get(r.id, x.key),
        vy = get(r.id, y.key);
      return Number.isFinite(vx) && Number.isFinite(vy) && (!logX || vx > 0) && (!logY || vy > 0);
    };
    const both = rows.filter(valid);
    const xs = both.map((r) => tx(get(r.id, x.key))),
      ys = both.map((r) => ty(get(r.id, y.key)));
    const xmin = xs.length ? Math.min(...xs) : 0,
      xmax = xs.length ? Math.max(...xs) : 1,
      ymin = ys.length ? Math.min(...ys) : 0,
      ymax = ys.length ? Math.max(...ys) : 1;

    const px = (v) => 75 + (xmax === xmin ? 0.5 : (tx(v) - xmin) / (xmax - xmin)) * 615,
      py = (v) => 176 - (ymax === ymin ? 0.5 : (ty(v) - ymin) / (ymax - ymin)) * 150;

    let corrText = "상관계수 계산 불가",
      regLine = "";
    if (both.length >= 3 && xmax > xmin && ymax > ymin) {
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length,
        my = ys.reduce((a, b) => a + b, 0) / ys.length;
      let numSum = 0,
        denX = 0,
        denY = 0;
      for (let i = 0; i < xs.length; i++) {
        const dx = xs[i] - mx,
          dy = ys[i] - my;
        numSum += dx * dy;
        denX += dx * dx;
        denY += dy * dy;
      }
      if (denX > 0 && denY > 0) {
        const r = numSum / Math.sqrt(denX * denY);
        const slope = numSum / denX;
        const intercept = my - slope * mx;
        const yAtMin = slope * xmin + intercept,
          yAtMax = slope * xmax + intercept;
        const sy1 = 176 - ((yAtMin - ymin) / (ymax - ymin)) * 150,
          sy2 = 176 - ((yAtMax - ymin) / (ymax - ymin)) * 150;
        regLine = `<line x1="75" y1="${Math.max(20, Math.min(182, sy1)).toFixed(1)}" x2="690" y2="${Math.max(20, Math.min(182, sy2)).toFixed(1)}" stroke="#c2523a" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.85"/>`;
        corrText = `상관계수 r = <strong>${r.toFixed(2)}</strong>`;
      }
    }

    const maxBub = bubbleBy === "none" ? 1 : Math.max(1, ...both.map((r) => get(r.id, bubbleBy) || 0));

    $("#scatter-note").innerHTML =
      `<span>표시: <strong>${both.length}</strong> / ${rows.length}개 지역 (${unitMode === "parent" ? "통합 시" : "일반구"})</span>` +
      `<span>${corrText}</span>` +
      `<span class="muted">● 수도권 · ● 영남 · ● 충청 · ● 호남 · ● 강원/제주</span>`;

    const selEid = entityId(selected);
    const dots = both
      .map((r) => {
        const isSel = r.id === selected || r.pid === selEid;
        let rad = 3.8;
        if (bubbleBy !== "none") {
          const bv = get(r.id, bubbleBy) || 0;
          rad = Math.max(2.6, Math.min(12, 2.6 + Math.sqrt(bv / maxBub) * 9.5));
        }
        if (isSel) rad = Math.max(rad, 5.5);
        return (
          '<circle data-go="' +
          r.goId +
          '" cx="' +
          px(get(r.id, x.key)).toFixed(2) +
          '" cy="' +
          py(get(r.id, y.key)).toFixed(2) +
          '" r="' +
          rad.toFixed(1) +
          '" fill="' +
          (isSel ? "#d1532b" : provColor(r.province)) +
          '" stroke="' +
          (isSel ? "#1b281e" : "#fffef8") +
          '" stroke-width="' +
          (isSel ? "1.6" : "0.7") +
          '" opacity="' +
          (isSel ? "1" : "0.78") +
          '"><title>' +
          esc(
            r.province +
              " " +
              r.name +
              " · " +
              x.name +
              " " +
              num(get(r.id, x.key)) +
              " " +
              x.unit +
              " · " +
              y.name +
              " " +
              num(get(r.id, y.key)) +
              " " +
              y.unit
          ) +
          "</title></circle>"
        );
      })
      .join("");

    const fmtLim = (v, isLog) => num(isLog ? Math.pow(10, v) : v);
    $("#chart").innerHTML =
      '<svg class="plot" role="img" aria-label="' +
      esc(x.name + "와 " + y.name + " 산점도") +
      '" viewBox="0 0 725 212" preserveAspectRatio="xMidYMid meet"><path d="M75 22v154h615" stroke="#85947a" fill="none"/><path d="M75 99h615" stroke="#d0d3be" stroke-dasharray="3 4"/><g fill="#4f5d48" font-size="10.5"><text x="68" y="30" text-anchor="end">' +
      fmtLim(ymax, logY) +
      '</text><text x="68" y="176" text-anchor="end">' +
      fmtLim(ymin, logY) +
      '</text><text x="75" y="194">' +
      fmtLim(xmin, logX) +
      '</text><text x="690" y="194" text-anchor="end">' +
      fmtLim(xmax, logX) +
      '</text><text x="382" y="199" text-anchor="middle" font-weight="700">' +
      esc(x.name + " (" + x.unit + (logX ? ", 로그" : "") + ")") +
      '</text><text x="78" y="15" font-weight="700">' +
      esc(y.name + " (" + y.unit + (logY ? ", 로그" : "") + ")") +
      "</text></g>" +
      regLine +
      dots +
      "</svg>";

    const dir = descending ? -1 : 1;
    rows.sort((a, b) => {
      if (sortBy === "name") return dir * (a.province + a.name).localeCompare(b.province + b.name, "ko");
      const k = sortBy === "x" ? x.key : y.key,
        va = get(a.id, k),
        vb = get(b.id, k);
      return (
        Number.isFinite(vb) - Number.isFinite(va) ||
        (Number.isFinite(va) ? dir * (va - vb) : 0) ||
        a.id.localeCompare(b.id)
      );
    });
    $("#ex-dir").textContent = descending ? "내림차순 ↓" : "오름차순 ↑";
    $("#ex-head").innerHTML =
      "<tr><th>지역</th><th>" +
      esc(x.name + " (" + x.unit + ")") +
      "</th><th>" +
      esc(y.name + " (" + y.unit + ")") +
      "</th></tr>";
    $("#ex-rows").innerHTML = rows
      .map(
        (r) =>
          '<tr data-region="' +
          r.goId +
          '" class="' +
          (r.id === selected || r.pid === selEid ? "selected" : "") +
          '"><td><button data-go="' +
          r.goId +
          '">' +
          esc(r.province + " " + r.name) +
          "</button></td><td>" +
          num(get(r.id, x.key)) +
          "</td><td>" +
          num(get(r.id, y.key)) +
          "</td></tr>"
      )
      .join("");
  }

  // Advisors Council
  const ADVISORS = [
    {
      name: "내정 자문관",
      icon: "people",
      primary: "population",
      secondary: "extinctionRiskIndex",
      tertiary: "fertilityRate",
      brief: "인구 규모, 청년 유입, 합계출산율과 지방소멸 위험을 점검합니다.",
      comment: (id) => {
        const ext = get(id, "extinctionRiskIndex"),
          fer = get(id, "fertilityRate");
        const status =
          ext < 0.2 ? "고위험 소멸 단계" : ext < 0.5 ? "소멸 위험 진입 단계" : ext >= 1.0 ? "청년 활력 우수 지역" : "인구 구조 보통 단계";
        return `${displayName(id)}의 소멸위험지수는 ${num(ext)}(${status}), 합계출산율은 ${num(fer)}명입니다.`;
      },
    },
    {
      name: "재정 자문관",
      icon: "gold",
      primary: "districtGrdp",
      secondary: "grdpPerCapitaDistrict",
      tertiary: "fiscalAutonomy",
      brief: "지역내총생산(GRDP), 1인당 생산력, 지자체 재정자주도를 관리합니다.",
      comment: (id) => {
        const g = get(id, "districtGrdp"),
          pc = get(id, "grdpPerCapitaDistrict"),
          fa = get(id, "fiscalAutonomy");
        return `${displayName(id)}의 지역내총생산은 ${pretty(g, "십억원").join(" ")}, 1인당 GRDP는 ${num(pc)}만 원, 재정자주도는 ${num(fa)}%입니다.`;
      },
    },
    {
      name: "산업 자문관",
      icon: "factory",
      primary: "workers",
      secondary: "jobSelfSufficiency",
      tertiary: "workerShareC",
      brief: "사업체 종사자, 일자리 자족률, 제조·서비스 특화 지구를 진단합니다.",
      comment: (id) => {
        const s = specialty(id),
          js = get(id, "jobSelfSufficiency");
        return `${displayName(id)}의 주 특화 지구는 '${s.title}(${s.nickname})'이며, 일자리 자족률은 ${num(js)}%입니다.`;
      },
    },
    {
      name: "과학·교육 자문관",
      icon: "science",
      primary: "univStudents",
      secondary: "books",
      tertiary: "academiesPer1k",
      brief: "대학 캠퍼스 인재, 학술 장서, 연구·교육 기반을 분석합니다.",
      comment: (id) => {
        const st = get(id, "univStudents"),
          bk = get(id, "books"),
          un = get(id, "universities");
        return `${displayName(id)}에는 대학 캠퍼스 ${num(un)}곳(재학생 ${num(st)}명)과 도서관 장서 ${pretty(bk, "권").join(" ")}이 있습니다.`;
      },
    },
    {
      name: "문화·유산 자문관",
      icon: "culture",
      primary: "localHeritage",
      secondary: "museums",
      tertiary: "culturalInfraPer100k",
      brief: "향토유산, 세계유산, 박물관·미술관, 문화기반시설을 살핍니다.",
      comment: (id) => {
        const lh = get(id, "localHeritage"),
          mu = get(id, "museums"),
          ci = get(id, "culturalInfraPer100k");
        return `${displayName(id)}에는 향토유산 ${num(lh)}건과 박물관·미술관 ${num(mu)}곳이 있으며 인구 십만명당 문화시설은 ${num(ci)}곳입니다.`;
      },
    },
    {
      name: "교통·주거 자문관",
      icon: "train",
      primary: "aptPriceIndex",
      secondary: "evChargers",
      tertiary: "trafficCulture",
      brief: "주거 시세, 빈집·노후주택 비중, 전기차 충전 인프라와 교통문화를 점검합니다.",
      comment: (id) => {
        const ev = get(id, "evChargers"),
          tc = get(id, "trafficCulture"),
          ca = get(id, "carsPerCapita");
        return `${displayName(id)}의 전기차 충전소는 ${num(ev)}곳, 1인당 자동차는 ${num(ca)}대, 교통문화지수는 ${num(tc)}점입니다.`;
      },
    },
    {
      name: "환경·기후 자문관",
      icon: "tree",
      primary: "forest",
      secondary: "recreationForests",
      tertiary: "annualMeanTemp",
      brief: "산림·휴양림, 자원 순환(재활용률), 평년 기온과 강수량을 살펴봅니다.",
      comment: (id) => {
        const fo = get(id, "forest"),
          rf = get(id, "recreationForests"),
          tp = get(id, "annualMeanTemp");
        return `${displayName(id)}의 수목지 비율은 ${num(fo)}%, 자연휴양림은 ${num(rf)}곳, 연평균 기온은 ${num(tp)}°C입니다.`;
      },
    },
    {
      name: "에너지·식량 자문관",
      icon: "bolt",
      primary: "powerMW",
      secondary: "farmland",
      tertiary: "ruralVillages",
      brief: "전국 발전소 설비용량과 식량·농촌 체험 기반을 관리합니다.",
      comment: (id) => {
        const pw = get(id, "powerMW"),
          fm = get(id, "farmland"),
          rv = get(id, "ruralVillages");
        return `${displayName(id)}의 발전 설비용량은 ${num(pw)} MW, 농경지 비율은 ${num(fm)}%, 농어촌체험마을은 ${num(rv)}곳입니다.`;
      },
    },
    {
      name: "보건·안전 자문관",
      icon: "heart",
      primary: "doctorsPer1k",
      secondary: "healthyLifeRate",
      tertiary: "quakeM2",
      brief: "의료 접근성(의사·병상), 건강생활실천율, 화재와 지진 위험을 분석합니다.",
      comment: (id) => {
        const dr = get(id, "doctorsPer1k"),
          hl = get(id, "healthyLifeRate"),
          qk = get(id, "quakeM2");
        return `${displayName(id)}의 천명당 의사 수는 ${num(dr)}명, 건강생활실천율은 ${num(hl)}%, 누적 육상 지진은 ${num(qk)}회입니다.`;
      },
    },
  ];

  let wonderFilter = "전체";
  function advisors() {
    const adv = ADVISORS[advisorIdx] || ADVISORS[0];
    const pk = adv.primary,
      pm = metrics.get(pk),
      list = sorted(pk);
    const top5 = list.slice(0, 5),
      bot5 = list.slice(-5).reverse();
    const rnk = rank(selected, pk);

    const kpis = [adv.primary, adv.secondary, adv.tertiary]
      .map((k) => {
        const m = metrics.get(k);
        if (!m) return "";
        const val = get(selected, k),
          rr = rank(selected, k);
        return (
          '<div class="kpi-card"><small>' +
          esc(m.name) +
          (rr ? " · 전국 " + rr.pos + "/" + rr.total + "위" : "") +
          "</small><strong>" +
          esc(Number.isFinite(val) ? num(val) + " " + m.unit : "미집계") +
          "</strong></div>"
        );
      })
      .join("");

    const filteredWonders = A.wonders.filter((i) => wonderFilter === "전체" || wonderMetaMap.get(i)?.cat === wonderFilter);

    open(
      "문명 자문회",
      "CIVILIZATION COUNCIL · 9인 자문관 보고",
      '<div class="council-tabs">' +
        ADVISORS.map(
          (a, idx) =>
            '<button class="council-tab ' +
            (idx === advisorIdx ? "active" : "") +
            '" data-adv="' +
            idx +
            '">' +
            icon(a.icon) +
            esc(a.name.replace(" 자문관", "")) +
            "</button>"
        ).join("") +
        '</div><div class="council-brief"><p class="lead" style="margin-bottom:6px"><strong>' +
        esc(adv.name) +
        "</strong> · " +
        esc(adv.brief) +
        "</p><p><strong>현재 지역(" +
        esc(displayName(selected)) +
        ") 브리핑:</strong> " +
        esc(adv.comment(selected)) +
        (rnk ? ` (주 지표 전국 ${rnk.pos}/${rnk.total}위)` : "") +
        '</p><div class="council-kpis">' +
        kpis +
        '</div><div class="rank-cols"><div class="rank-box"><h4>' +
        esc(pm.name) +
        ' 상위 5곳</h4><div class="rank-list">' +
        top5
          .map(
            (u, i) =>
              '<button class="rank-item" data-advice="' +
              esc(pk) +
              '" data-id="' +
              u.goId +
              '"><span>' +
              (i + 1) +
              ". " +
              esc(u.province + " " + u.name) +
              "</span><b>" +
              num(get(u.id, pk)) +
              " " +
              esc(pm.unit) +
              "</b></button>"
          )
          .join("") +
        '</div></div><div class="rank-box"><h4>' +
        esc(pm.name) +
        ' 하위 5곳</h4><div class="rank-list">' +
        bot5
          .map(
            (u, i) =>
              '<button class="rank-item" data-advice="' +
              esc(pk) +
              '" data-id="' +
              u.goId +
              '"><span>' +
              (list.length - i) +
              ". " +
              esc(u.province + " " + u.name) +
              "</span><b>" +
              num(get(u.id, pk)) +
              " " +
              esc(pm.unit) +
              "</b></button>"
          )
          .join("") +
        '</div></div></div></div><h3>대한민국의 불가사의 (' +
        A.wonders.length +
        '곳)</h3><div class="preset-row">' +
        ["전체", "세계유산", "자연경관", "기반시설", "도시명소"]
          .map(
            (cat) =>
              '<button class="preset-btn ' +
              (wonderFilter === cat ? "active" : "") +
              '" data-wcat="' +
              cat +
              '">' +
              cat +
              "</button>"
          )
          .join("") +
        '</div><div class="choices">' +
        filteredWonders
          .map((i) => {
            const s = A.sites[i],
              l = A.layers[s[0]],
              wm = wonderMetaMap.get(i);
            return (
              '<button class="choice" data-site="' +
              i +
              '">' +
              icon("star") +
              " " +
              esc(s[5]) +
              "<small>" +
              esc((wm?.cat || l.name) + " · " + regions.get(s[1]).name) +
              (s[6] != null ? " · " + num(s[6]) + " " + l.unit : "") +
              "</small></button>"
            );
          })
          .join("") +
        "</div>",
      "advisors"
    );

    $("#sheet-body").querySelectorAll("[data-adv]").forEach((b) => {
      b.onclick = () => {
        advisorIdx = Number(b.dataset.adv);
        advisors();
      };
    });
    $("#sheet-body").querySelectorAll("[data-wcat]").forEach((b) => {
      b.onclick = () => {
        wonderFilter = b.dataset.wcat;
        advisors();
      };
    });
  }

  // City Versus + 7 Macro-Regions Dashboard
  const VS_PRESETS = [
    ["강남구 vs 화성시", "11680", "41597"],
    ["대전 유성구 vs 구미시", "30200", "47190"],
    ["포항시 vs 광양시", "47111", "12230"],
    ["해운대구 vs 제주시", "26350", "50110"],
    ["종로구 vs 세종시", "11110", "36110"],
  ];

  const MACRO_REGIONS = [
    ["수도권", ["서울특별시", "인천광역시", "경기도"]],
    ["부울경 (동남권)", ["부산광역시", "울산광역시", "경상남도"]],
    ["대경권", ["대구광역시", "경상북도"]],
    ["충청권", ["대전광역시", "세종특별자치시", "충청북도", "충청남도"]],
    ["호남권", ["전남광주통합특별시", "전북특별자치도"]],
    ["강원권", ["강원특별자치도"]],
    ["제주권", ["제주특별자치도"]],
  ];

  function macroSummaryHtml() {
    const pool = unitPool();
    const totalPop = pool.reduce((s, u) => s + (get(u.id, "population") || 0), 0) || 1;
    const totalGrdp = pool.reduce((s, u) => s + (get(u.id, "districtGrdp") || 0), 0) || 1;

    const rows = MACRO_REGIONS.map(([name, provs]) => {
      const members = pool.filter((u) => provs.includes(u.province));
      const memberRegions = geo.regions.filter((r) => provs.includes(r.province));
      const pop = members.reduce((s, u) => s + (get(u.id, "population") || 0), 0);
      const grdp = members.reduce((s, u) => s + (get(u.id, "districtGrdp") || 0), 0);
      const workers = members.reduce((s, u) => s + (get(u.id, "workers") || 0), 0);
      const mw = memberRegions.reduce((s, r) => s + (A.values[r.id]?.powerMW || 0), 0);
      const univ = memberRegions.reduce((s, r) => s + (A.values[r.id]?.universities || 0), 0);
      const won = memberRegions.reduce((s, r) => s + (wonderRegionIds.has(r.id) ? 1 : 0), 0);
      const topCity = [...members].sort((a, b) => (get(b.id, "districtGrdp") || 0) - (get(a.id, "districtGrdp") || 0))[0];
      return { name, pop, grdp, workers, mw, univ, won, topCity };
    });

    return (
      '<p class="lead">2026년 10월 16개 시도를 7대 권역으로 묶어 인구·경제·생산·인프라 집중도를 비교했습니다.</p>' +
      '<div class="tablescroll" style="max-height:56dvh"><table><thead><tr><th>권역</th><th>인구 (비중)</th><th>GRDP (비중)</th><th>종사자</th><th>발전(MW)</th><th>대학·불가사의지</th><th>경제 1위 도시</th></tr></thead><tbody>' +
      rows
        .map((r) => {
          const popPct = ((100 * r.pop) / totalPop).toFixed(1);
          const grdpPct = ((100 * r.grdp) / totalGrdp).toFixed(1);
          return (
            "<tr><td><strong>" +
            esc(r.name) +
            "</strong></td><td><span class='metro-bar' style='width:" +
            Math.max(4, Number(popPct) * 1.1).toFixed(0) +
            "px'></span>" +
            pretty(r.pop, "명").join(" ") +
            " (" +
            popPct +
            "%)</td><td>" +
            pretty(r.grdp, "십억원").join(" ") +
            " (" +
            grdpPct +
            "%)</td><td>" +
            pretty(r.workers, "명").join(" ") +
            "</td><td>" +
            num(Math.round(r.mw)) +
            "</td><td>" +
            r.univ +
            " · " +
            r.won +
            "</td><td>" +
            (r.topCity
              ? '<button data-go="' + r.topCity.goId + '">' + esc(r.topCity.name) + "</button>"
              : "-") +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>"
    );
  }

  function comparePage() {
    const tabsHtml =
      '<div class="council-tabs"><button class="council-tab ' +
      (compareTab === "vs" ? "active" : "") +
      '" id="tab-vs">' +
      icon("compare") +
      '도시 1:1 비교 (VS)</button><button class="council-tab ' +
      (compareTab === "metro" ? "active" : "") +
      '" id="tab-metro">' +
      icon("layers") +
      "7대 광역권 대조</button></div>";

    if (compareTab === "metro") {
      open("도시 비교 · 7대 광역권", "METRO & VERSUS", tabsHtml + macroSummaryHtml(), "compare");
      $("#tab-vs").onclick = () => {
        compareTab = "vs";
        comparePage();
      };
      return;
    }

    const cityOpts = (sel) =>
      unitPool()
        .map(
          (u) =>
            '<option value="' +
            u.goId +
            '" ' +
            (u.goId === sel || entityId(u.goId) === entityId(sel) ? "selected" : "") +
            ">" +
            esc(u.province + " " + u.name) +
            "</option>"
        )
        .join("");

    const metricsCompare = [
      "population",
      "districtGrdp",
      "grdpPerCapitaDistrict",
      "workers",
      "jobSelfSufficiency",
      "univStudents",
      "books",
      "localHeritage",
      "museums",
      "doctorsPer1k",
      "fertilityRate",
      "powerMW",
    ];

    const barsHtml = metricsCompare
      .map((k) => {
        const m = metrics.get(k);
        if (!m) return "";
        const va = get(compareA, k),
          vb = get(compareB, k);
        const mx = Math.max(Number.isFinite(va) ? va : 0, Number.isFinite(vb) ? vb : 0, 1e-6);
        const wa = Number.isFinite(va) ? Math.min(100, (va / mx) * 100) : 0;
        const wb = Number.isFinite(vb) ? Math.min(100, (vb / mx) * 100) : 0;
        return (
          '<div class="vs-row"><div class="vs-row-head"><strong>' +
          esc(Number.isFinite(va) ? num(va) + " " + m.unit : "미집계") +
          "</strong><span>" +
          esc(m.name) +
          "</span><strong>" +
          esc(Number.isFinite(vb) ? num(vb) + " " + m.unit : "미집계") +
          '</strong></div><div class="vs-track"><div class="vs-bar-a"><i style="width:' +
          wa.toFixed(1) +
          '%"></i></div><div class="vs-bar-b"><i style="width:' +
          wb.toFixed(1) +
          '%"></i></div></div></div>'
        );
      })
      .join("");

    const sA = specialty(compareA),
      sB = specialty(compareB);

    open(
      "도시 1:1 비교",
      "METRO & VERSUS · 문명 역량 대조",
      tabsHtml +
        '<div class="preset-row">' +
        VS_PRESETS.map(
          ([lbl], i) => '<button class="preset-btn" data-vsp="' + i + '">' + esc(lbl) + "</button>"
        ).join("") +
        '</div><div class="field"><label>도시 A<select id="vs-a">' +
        cityOpts(compareA) +
        '</select></label><label>도시 B<select id="vs-b">' +
        cityOpts(compareB) +
        '</select></label></div><div class="vs-grid"><div class="vs-radar-box">' +
        radarSvg(compareA, compareB) +
        '<div class="vs-radar-legend"><span style="color:#22533f">■ ' +
        esc(displayName(compareA)) +
        '</span><span style="color:#a64b25">■ ' +
        esc(displayName(compareB)) +
        '</span></div><p class="source-note"><strong>' +
        esc(displayName(compareA)) +
        ":</strong> " +
        esc(sA.title + " (" + sA.nickname + ")") +
        "<br><strong>" +
        esc(displayName(compareB)) +
        ":</strong> " +
        esc(sB.title + " (" + sB.nickname + ")") +
        '</p></div><div class="vs-bars">' +
        barsHtml +
        "</div></div>",
      "compare"
    );

    $("#tab-metro").onclick = () => {
      compareTab = "metro";
      comparePage();
    };
    $("#vs-a").onchange = () => {
      compareA = $("#vs-a").value;
      comparePage();
    };
    $("#vs-b").onchange = () => {
      compareB = $("#vs-b").value;
      comparePage();
    };
    $("#sheet-body").querySelectorAll("[data-vsp]").forEach((b) => {
      b.onclick = () => {
        const [, a, bb] = VS_PRESETS[Number(b.dataset.vsp)];
        compareA = a;
        compareB = bb;
        comparePage();
      };
    });
  }

  // 3-City Alliance Simulator (union of 30 km territories)
  function hexDist(a, b) {
    const dq = a.q - b.q,
      dr = a.r - b.r;
    return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
  }

  function evaluateAlliance(hexList) {
    const terrSet = new Set();
    for (const hi of hexList) {
      const center = geo.hexes[hi];
      if (!center) continue;
      for (const h of geo.hexes) {
        if (hexDist(center, h) <= 3) terrSet.add(h.i);
      }
    }
    const territory = [...terrSet].map((i) => geo.hexes[i]);

    if (!evaluateAlliance.hexCounts) {
      const m = new Map();
      for (const h of geo.hexes) m.set(h.id, (m.get(h.id) || 0) + 1);
      evaluateAlliance.hexCounts = m;
    }

    const fracByDistrict = new Map();
    for (const h of territory) {
      const totalH = evaluateAlliance.hexCounts.get(h.id) || 1;
      fracByDistrict.set(h.id, (fracByDistrict.get(h.id) || 0) + 1 / totalH);
    }

    let popEst = 0,
      grdpEst = 0;
    for (const [rid, frac] of fracByDistrict) {
      const p = get(rid, "population", true) || 0;
      let g = A.values[rid]?.districtGrdp;
      if (!Number.isFinite(g) && parentByChild.has(rid)) {
        const pid = parentByChild.get(rid);
        const pPop = parentRows.get(pid)?.values.population || 1;
        const pGrdp = parentRows.get(pid)?.values.districtGrdp || 0;
        g = pGrdp * (p / pPop);
      }
      popEst += p * Math.min(1, frac);
      grdpEst += (g || 0) * Math.min(1, frac);
    }

    let powerMW = 0,
      airports = 0,
      ports = 0,
      univs = 0,
      hospitals = 0,
      localHer = 0,
      wonders = 0;
    for (let i = 0; i < A.sites.length; i++) {
      const s = A.sites[i];
      if (!terrSet.has(s[2])) continue;
      const key = A.layers[s[0]].key;
      if (key.startsWith("power-") && s[6]) powerMW += s[6];
      else if (key === "airports") airports++;
      else if (key === "ports") ports++;
      else if (key === "universities") univs++;
      else if (key === "hospitals") hospitals++;
      else if (key === "localHeritage") localHer++;
      if (wonderSet.has(i)) wonders++;
    }

    // Trade synergy bonus if alliance spans >1 city with air or KTX links
    const yieldSum = [0, 1, 2, 3, 4].map((k) =>
      territory.reduce((s, h) => s + (A.hexYields?.[h.i]?.[k] || 0), 0)
    );
    const tradeBonus = hexList.length >= 2 ? (airports >= 2 ? 6 : 0) + (ports >= 1 ? 3 : 0) + (hexList.length === 3 ? 4 : 0) : 0;

    const rawScore = Math.round(
      Math.min(35, Math.sqrt(popEst / 10000) * 1.1) +
        Math.min(30, Math.sqrt(grdpEst) * 0.9) +
        Math.min(20, univs * 0.7 + hospitals * 0.2 + wonders * 2.5 + airports * 4 + ports * 4) +
        Math.min(10, Math.sqrt(powerMW / 50) * 1.4) +
        tradeBonus
    );
    const score = Math.min(100, rawScore);
    const grade = score >= 85 ? "S" : score >= 68 ? "A" : score >= 48 ? "B" : "C";

    const victory =
      grdpEst >= 500000 || yieldSum[2] >= yieldSum[3] * 1.3
        ? "황금 경제 패권국"
        : univs >= 25 || yieldSum[3] >= yieldSum[4]
          ? "첨단 과학 연맹"
          : wonders >= 6 || localHer >= 200
            ? "천년 문화 왕국"
            : "삼천리 균형 제국";

    return {
      tileCount: territory.length,
      popEst: Math.round(popEst),
      grdpEst: Math.round(grdpEst),
      powerMW: Math.round(powerMW),
      airports,
      ports,
      univs,
      hospitals,
      localHer,
      wonders,
      yieldSum,
      tradeBonus,
      score,
      grade,
      victory,
    };
  }

  function capitalBannerUpdate() {
    $("#capital-banner").hidden = !capitalMode;
    if (capitalMode && capitalHexes.length) {
      const res = evaluateAlliance(capitalHexes);
      const names = capitalHexes.map((hi) => displayName(geo.hexes[hi].id)).join("·");
      $("#capital-banner-text").textContent =
        `${names} (${capitalHexes.length}/3도시 · ${res.tileCount}타일) · 등급 ${res.grade}(${res.score}점) · ${res.victory}`;
    }
  }

  function capitalPage() {
    if (!capitalHexes.length) {
      const hi = geo.hexes.findIndex((h) => h.id === selected);
      capitalHexes = [hi >= 0 ? hi : 0];
    }
    capitalMode = true;
    map.setCapital(true, capitalHexes);
    capitalBannerUpdate();

    const res = evaluateAlliance(capitalHexes);
    const alliancePresets = [
      ["경부 산업축 (서울·대전·부산)", ["11110", "30200", "26350"]],
      ["수도권·과학·제주 연맹", ["11110", "30200", "50110"]],
      ["영남 해양·산업 연맹", ["26350", "31140", "47111"]],
      ["호남·충청 균형 연맹", ["12210", "36110", "52111"]],
      ["단일 수도 (현재 선택)", [selected]],
    ];

    const slotsHtml = [0, 1, 2]
      .map((idx) => {
        const hi = capitalHexes[idx];
        if (hi === undefined)
          return `<div class="cap-slot empty">제${idx + 1}거점 비어 있음 (지도 클릭)</div>`;
        const rid = geo.hexes[hi].id;
        return `<div class="cap-slot"><span><b>${idx + 1}.</b> ${esc(unitLabel(rid))}</span>${
          capitalHexes.length > 1
            ? `<button data-capdel="${idx}" title="거점 제거">×</button>`
            : ""
        }</div>`;
      })
      .join("");

    open(
      "삼천리 3도시 연맹 시뮬레이터",
      "ALLIANCE FOUNDER · 최대 3거점 × 반경 30 km",
      '<div class="cap-summary"><div class="cap-grade"><strong>' +
        res.grade +
        "</strong><small>" +
        res.score +
        '점</small></div><div><h3 style="margin:0 0 4px;color:#f9f1db">' +
        esc(res.victory) +
        '</h3><p style="font-size:12px;color:#dbe4d4">거점 ' +
        capitalHexes.length +
        "곳 · 세력권 " +
        res.tileCount +
        "개 육지 타일(중복 제외) · 교역 시너지 +" +
        res.tradeBonus +
        "점</p></div></div>" +
        '<div class="cap-slots">' +
        slotsHtml +
        '</div><div class="council-kpis">' +
        [
          ["권역 합산 인구", pretty(res.popEst, "명").join(" ")],
          ["권역 합산 GRDP", pretty(res.grdpEst, "십억원").join(" ")],
          ["권역 발전 설비", num(res.powerMW) + " MW"],
          ["대학 / 병원 / 향토유산", `${res.univs} / ${res.hospitals} / ${res.localHer}곳`],
          ["공항 / 무역항 / 불가사의", `${res.airports} / ${res.ports} / ${res.wonders}곳`],
          ["타일 산출량 합계", `식${res.yieldSum[0]} 생${res.yieldSum[1]} 금${res.yieldSum[2]} 과${res.yieldSum[3]} 문${res.yieldSum[4]}`],
        ]
          .map(([k, v]) => `<div class="kpi-card"><small>${k}</small><strong>${esc(v)}</strong></div>`)
          .join("") +
        '</div><div class="field"><button class="choice active" id="cap-pick-map">지도에서 거점 추가·변경하기 ↗</button></div><h3>추천 연맹 프리셋</h3><div class="choices">' +
        alliancePresets
          .map(
            ([lbl, rids], idx) =>
              '<button class="choice" data-capp="' +
              idx +
              '">' +
              esc(lbl) +
              "<small>" +
              esc(rids.map((id) => displayName(id)).join(" · ")) +
              "</small></button>"
          )
          .join("") +
        "</div>",
      "capital"
    );

    $("#cap-pick-map").onclick = () => {
      close();
      map.setCapital(true, capitalHexes);
      capitalBannerUpdate();
    };
    $("#sheet-body").querySelectorAll("[data-capdel]").forEach((b) => {
      b.onclick = () => {
        capitalHexes.splice(Number(b.dataset.capdel), 1);
        map.setCapital(true, capitalHexes);
        capitalPage();
      };
    });
    $("#sheet-body").querySelectorAll("[data-capp]").forEach((b) => {
      b.onclick = () => {
        const [, rids] = alliancePresets[Number(b.dataset.capp)];
        capitalHexes = rids
          .map((rid) => geo.hexes.findIndex((h) => h.id === rid))
          .filter((hi) => hi >= 0);
        if (capitalHexes.length) {
          selected = geo.hexes[capitalHexes[0]].id;
          map.setRegion(selected, false, capitalHexes[0]);
          map.setCapital(true, capitalHexes);
          renderCity();
        }
        capitalPage();
      };
    });
  }

  // Expedition Quest (7 rounds)
  let expedition = null;
  function shuffled(items) {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function startQuest() {
    const wonderPool = shuffled(
      A.wonders.map((i) => {
        const s = A.sites[i],
          l = A.layers[s[0]],
          wm = wonderMetaMap.get(i);
        return {
          kind: "wonder",
          id: s[1],
          name: s[5],
          title: `‘${s[5]}’은(는) 어느 시군구에 있을까요?`,
          clue: (wm?.cat || l.name) + (s[6] != null ? " · " + l.measure + " " + num(s[6]) + " " + l.unit : ""),
          source: A.sources.find((src) => src.name === l.source),
        };
      })
    );

    const used = new Set(),
      rounds = [];
    for (const item of wonderPool) {
      if (used.has(item.id)) continue;
      used.add(item.id);
      const decoys = shuffled(geo.regions.filter((r) => r.id !== item.id))
        .slice(0, 3)
        .map((r) => r.id);
      rounds.push({ ...item, options: shuffled([item.id, ...decoys]) });
      if (rounds.length === 4) break;
    }

    const duelMetrics = ["population", "grdpPerCapitaDistrict", "fertilityRate", "doctorsPer1k", "elevation"];
    for (const k of shuffled(duelMetrics)) {
      const m = metrics.get(k);
      const list = sorted(k);
      if (list.length < 20) continue;
      const topPick = list[Math.floor(Math.random() * 12)];
      const lowPick = list[Math.floor(list.length * 0.55 + Math.random() * (list.length * 0.35))];
      if (!topPick || !lowPick || topPick.id === lowPick.id) continue;
      rounds.push({
        kind: "duel",
        id: topPick.goId,
        name: m.name,
        title: `다음 중 ‘${m.name}’이(가) 더 높은 지역은?`,
        clue: `실제 통계 비교 (${m.year}년 기준 · 단위: ${m.unit})`,
        detail: `${topPick.name}(${num(get(topPick.id, k))} ${m.unit}) vs ${lowPick.name}(${num(get(lowPick.id, k))} ${m.unit})`,
        options: shuffled([topPick.goId, lowPick.goId]),
        source: A.sources.find((src) => src.name === m.source),
      });
      if (rounds.length === 7) break;
    }

    expedition = { rounds, index: 0, score: 0 };
    quest();
  }

  function quest() {
    if (!expedition) {
      startQuest();
      return;
    }
    const { rounds, index, score } = expedition;
    if (index >= rounds.length) {
      open(
        "답사 기록",
        "FIELD NOTES",
        '<p class="quest-score">' +
          score +
          " <small>/ " +
          rounds.length +
          ' 정답</small></p><div class="choices">' +
          rounds
            .map(
              (q) =>
                '<button class="choice" data-go="' +
                q.id +
                '">' +
                (q.answer === q.id ? "✓ " : "✗ ") +
                esc(q.name) +
                "<small>" +
                esc(regions.get(q.id).province + " " + regions.get(q.id).name) +
                " ↗</small></button>"
            )
            .join("") +
          '</div><button class="record-detail primary" style="margin-top:14px;width:100%" id="new-quest">새 탐험 시작 ' +
          icon("compass") +
          "</button>",
        "quest"
      );
      $("#new-quest").onclick = startQuest;
      return;
    }
    const q = rounds[index],
      answered = q.answer !== undefined;
    open(
      "답사 도전",
      "FIELD EXPEDITION",
      '<p class="lead">' +
        (index + 1) +
        " / " +
        rounds.length +
        "번째 문제 · 현재 " +
        score +
        '점</p><p class="quest-clue">' +
        esc(q.clue) +
        '</p><h3 class="quest-title">' +
        esc(q.title) +
        '</h3><div class="choices" id="answers">' +
        q.options
          .map(
            (id) =>
              '<button class="choice ' +
              (answered && id === q.id ? "active" : "") +
              '" data-answer="' +
              id +
              '" ' +
              (answered ? "disabled" : "") +
              ">" +
              esc(displayName(id)) +
              "<small>" +
              esc(regions.get(id).province) +
              "</small></button>"
          )
          .join("") +
        "</div>" +
        (answered
          ? '<p class="quest-feedback" role="status">' +
            (q.answer === q.id ? "정답입니다! " : "정답은 " + esc(unitLabel(q.id)) + "입니다. ") +
            (q.detail ? esc(q.detail) + " · " : "") +
            sourceLink(q.source) +
            '</p><button class="choice" id="next-quest">' +
            (index === rounds.length - 1 ? "답사 결과 보기" : "다음 문제") +
            " " +
            icon("arrow") +
            "</button>"
          : ""),
      "quest"
    );
    if (answered)
      $("#next-quest").onclick = () => {
        expedition.index++;
        quest();
      };
    else
      $("#answers").onclick = (e) => {
        const answer = e.target.closest("[data-answer]");
        if (!answer || q.answer !== undefined) return;
        q.answer = answer.dataset.answer;
        if (q.answer === q.id) expedition.score++;
        quest();
      };
  }

  function sources() {
    const gapsHtml = (A.apiGaps || [])
      .map(
        (g) =>
          "<details><summary>🔒 " +
          esc(g.title) +
          " <small>(" +
          esc(g.provider) +
          ")</small></summary><p>" +
          esc(g.reason) +
          "</p>" +
          sourceLink({ name: "신청·안내 페이지", url: g.url }) +
          "</details>"
      )
      .join("");

    open(
      "자료 도감",
      "ATLAS ALMANAC",
      '<p class="lead">' +
        A.sources.length +
        "개 공공자료를 2026년 10월 행정경계(256개 시군구 · 13개 통합 시)와 1,498개 10 km 육각 격자에 연결했습니다.</p>" +
        "<details open><summary>지도 읽는 법 · 조건 필터 · 10 km 육각 타일</summary><p>좌측 패널의 <strong>통합 시(230) / 일반구(256)</strong> 전환과 <strong>육각 타일</strong> 렌즈(식량·생산·금·과학·문화)를 통해 시군구 통계와 10 km 격자 산출량을 모두 탐색할 수 있습니다. 조건 필터(전장의 안개)를 고르면 조건에 맞는 지역만 밝게 강조되고, <strong>항공 교역</strong> 오버레이로 국내선 여객·화물 흐름을 확인할 수 있습니다.</p></details>" +
        "<details><summary>문명 산출량 · 특화 지구 · 불가사의 공개 규칙</summary><p><strong>6대 산출량:</strong> 시민(주민등록인구), 금(시군구 GRDP), 생산(사업체 종사자), 지식(대학 재학생·장서), 문화(박물관·향토유산·문화시설), 보건(천명당 의사 수).<br><strong>특화 지구:</strong> 지역 종사자 비중 3% 이상 업종 중 입지계수(LQ)×√비중이 가장 높은 업종을 뽑으며, 제조업 도시는 25개 중분류로 세분화합니다.<br><strong>불가사의(36곳):</strong> 유네스코 세계유산(17), 국립공원 면적 상위 5곳, 여객 상위 4대 공항, 컨테이너 상위 2대 무역항, 발전원별 최대 시설(4), 생활 인프라 최대 시설(3)을 선정합니다.</p></details>" +
        "<details><summary>공간 결합 및 해안 5 km 스냅 · " +
        esc(num(A.sites.length)) +
        "건 연결</summary><p>항만·해안 발전소·갯벌 등 해안선 바깥 좌표는 5 km 이내 최근접 시군구로 연결했고, 경계 밖 " +
        esc(num((A.offshore || []).length)) +
        "건만 해상 기록으로 분리했습니다.</p>" +
        A.layers
          .map(
            (l) =>
              "<p>" +
              esc(l.name) +
              " · " +
              num(l.matched) +
              " / " +
              num(l.total) +
              "건 연결" +
              (l.snapped ? " (해안 스냅 " + l.snapped + "건)" : "") +
              "</p>"
          )
          .join("") +
        "</details>" +
        (gapsHtml ? "<h3>API 키 연동 대기 항목 (미연동 슬롯)</h3>" + gapsHtml : "") +
        "<h3>전체 원자료 출처 (" +
        A.sources.length +
        "건)</h3>" +
        A.sources
          .map(
            (s) =>
              "<details><summary>" +
              esc(s.name) +
              " <small>" +
              esc(s.year) +
              "</small></summary><p>" +
              esc(s.note) +
              "</p>" +
              sourceLink(s) +
              "</details>"
          )
          .join("") +
        '<p class="source-note">원작에서 영감을 받은 한국판 데이터 문명 지도입니다. <a href="https://karpathy.ai/usaciv/" target="_blank" rel="noopener">USA Civ ↗</a></p>',
      "sources"
    );
  }

  function islandMap(detail) {
    const d = geo.dokdo;
    const paths = d.islands.map((i) => '<path d="' + i.path + '"/>').join("");
    const names = detail
      ? d.islands.map((i) => '<text x="' + i.x + '" y="' + i.y + '">' + esc(i.name) + "</text>").join("")
      : "";
    const scaleBar = detail
      ? '<g transform="translate(0 ' + (d.height + 30) + ')"><path d="M0 -12V0H200V-12" fill="none"/><text x="100" y="-24">200 m</text></g>'
      : "";
    return (
      '<svg class="island-map" viewBox="-30 -30 ' +
      (d.width + 60) +
      " " +
      (d.height + 85) +
      '" ' +
      (detail ? 'role="img" aria-label="독도 확대도. 북서쪽 서도와 남동쪽 동도."' : 'aria-hidden="true"') +
      ">" +
      paths +
      names +
      scaleBar +
      "</svg>"
    );
  }

  function showDokdo() {
    selected = geo.dokdo.regionId;
    map.setRegion(selected, true);
    renderCity();
    history.replaceState(null, "", "#dokdo");
    open(
      "독도",
      "경상북도 울릉군 울릉읍 독도리",
      '<div class="dokdo-detail">' +
        islandMap(true) +
        '</div><p class="source-note">울릉도에서 동남쪽으로 87.4 km. 확대도는 시군구 경계 자료에 수록된 서도와 동도를 보여줍니다. ' +
        sourceLink(geo.sources[0]) +
        ' · <a href="https://dokdo.mofa.go.kr/kor/introduce/location.jsp" target="_blank" rel="noopener">외교부 독도의 구성 및 위치 ↗</a></p>',
      "dokdo"
    );
  }

  function page(p) {
    ({
      map: () => {
        capitalMode = false;
        map.setCapital(false, []);
        capitalBannerUpdate();
        close();
        map.fit();
      },
      explorer,
      advisors,
      compare: comparePage,
      capital: capitalPage,
      sources,
      dokdo: showDokdo,
      quest,
      city: cityDetail,
    })[p]?.();
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest(
      "[data-page],[data-go],[data-site],[data-metric],[data-apply],[data-lens],[data-cat],[data-ov],[data-advice],[data-locate],[data-region]"
    );
    if (!el) return;
    const d = el.dataset;
    if (d.go) {
      if (activePage === "explorer") setLens(explorerY);
      select(d.go, true);
    } else if (d.region) {
      setLens(explorerY);
      select(d.region, true);
    } else if (d.page) {
      page(d.page);
    } else if (d.cat) {
      lensCat = d.cat;
      renderLensControls();
    } else if (d.ov) {
      overlays[d.ov] = !overlays[d.ov];
      map.setOverlays(overlays);
      renderLensControls();
    } else if (d.apply) {
      setLens(d.apply);
      close();
    } else if (d.lens) {
      setLens(d.lens);
    } else if (d.metric) {
      metricInfo(d.metric);
    } else if (d.site != null) {
      siteInfo(Number(d.site));
    } else if (d.locate != null) {
      const i = Number(d.locate);
      select(A.sites[i][1], true, A.sites[i][2]);
      map.setSite(i);
    } else if (d.advice) {
      setLens(d.advice);
      select(d.id, true);
    }
  });

  $("#unit-parent").onclick = () => {
    if (unitMode === "parent") return;
    unitMode = "parent";
    setLens(lens);
    applyFilter(activeFilter);
    renderCity();
  };
  $("#unit-gu").onclick = () => {
    if (unitMode === "gu") return;
    unitMode = "gu";
    setLens(lens);
    applyFilter(activeFilter);
    renderCity();
  };

  function setTheme(dark) {
    document.body.classList.toggle("dark", dark);
    $("#theme-toggle").setAttribute("aria-pressed", String(dark));
    $("#theme-label").textContent = dark ? "한지" : "야간";
    map?.setTheme(dark ? "dark" : "light");
    renderCity();
    try {
      localStorage.setItem("korea-civ-theme", dark ? "dark" : "light");
    } catch {}
  }
  $("#theme-toggle").onclick = () => setTheme(!document.body.classList.contains("dark"));

  $("#dismiss").onclick = close;
  $("#mobile-record").onclick = () => $(".record").scrollIntoView({ block: "start" });
  $("#search-open").onclick = search;
  $("#mast-search").onclick = search;
  $("#compare-quick").onclick = () => {
    compareA = selected;
    compareTab = "vs";
    if (compareB === compareA) compareB = compareA === "11680" ? "41597" : "11680";
    comparePage();
  };
  $("#all-lenses").onclick = lensList;
  $("#capital-open").onclick = capitalPage;
  $("#capital-exit").onclick = () => {
    capitalMode = false;
    map.setCapital(false, []);
    capitalBannerUpdate();
    updateNav();
  };

  document.querySelector(".brand").onclick = (e) => {
    e.preventDefault();
    capitalMode = false;
    map.setCapital(false, []);
    capitalBannerUpdate();
    close();
    select("11110");
    setLens("terrain");
    applyFilter("all");
    map.fit();
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !dlg.open && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      search();
    }
  });

  map = makeMap(
    (id, cell) => select(id, false, cell ? cell.i : null),
    goSite,
    describe,
    (hexIdx, rid) => {
      if (!capitalHexes.includes(hexIdx)) {
        if (capitalHexes.length >= 3) capitalHexes.shift();
        capitalHexes.push(hexIdx);
      }
      selected = rid;
      selectedHex = hexIdx;
      map.setCapital(true, capitalHexes);
      renderCity();
      capitalBannerUpdate();
    }
  );
  map.setOverlays(overlays);
  $("#dokdo-inset").insertAdjacentHTML("afterbegin", islandMap(false));
  map.setRegion(selected, regions.has(location.hash.slice(1)));
  window.addEventListener("hashchange", () => {
    const id = location.hash.slice(1);
    if (id === "dokdo") showDokdo();
    else if (regions.has(id)) select(id, true);
  });

  let savedDark = false;
  try {
    savedDark = localStorage.getItem("korea-civ-theme") === "dark";
  } catch {}
  if (savedDark) {
    document.body.classList.add("dark");
    $("#theme-toggle").setAttribute("aria-pressed", "true");
    $("#theme-label").textContent = "한지";
    map.setTheme("dark");
  }

  setLens("terrain");
  renderCity();
  if (location.hash === "#dokdo") showDokdo();
  $("#map-meta").textContent =
    geo.regions.length + "개 시군구 · " + num(geo.hexes.length) + "개 육각 타일 · " + A.sources.length + "개 공공자료";
})();
