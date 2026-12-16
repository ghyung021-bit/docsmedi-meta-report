/* 메타 협력광고 리포트 — 암호화된 data/report.enc를 비밀번호로 열어 화면을 그립니다. */
(() => {
  const CFG = window.REPORT_CONFIG || {};
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- 숫자·날짜 ---------- */
  const won = (v) => (v == null || !isFinite(v) ? "–" : "₩" + Math.round(v).toLocaleString("ko-KR"));
  const wonShort = (v) => {
    if (v == null || !isFinite(v)) return "–";
    const a = Math.abs(v);
    if (a >= 1e8) return "₩" + (v / 1e8).toFixed(1) + "억";
    if (a >= 1e4) return "₩" + Math.round(v / 1e4).toLocaleString("ko-KR") + "만";
    return "₩" + Math.round(v).toLocaleString("ko-KR");
  };
  const num = (v, d = 0) => (v == null || !isFinite(v) ? "–" : Number(v).toLocaleString("ko-KR", { maximumFractionDigits: d, minimumFractionDigits: d }));
  const pct = (v, d = 1) => (v == null || !isFinite(v) ? "–" : (v * 100).toFixed(d) + "%");
  const roasTxt = (v) => (v == null || !isFinite(v) ? "–" : Math.round(v * 100).toLocaleString("ko-KR") + "%");
  const div = (a, b) => (b ? a / b : null);

  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5) + 1;
  const todayKST = () => { const n = new Date(Date.now() + (9 * 60 + new Date().getTimezoneOffset()) * 6e4); return iso(n); };
  const DOW = ["일", "월", "화", "수", "목", "금", "토"];
  const md = (s) => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; };

  /* ---------- 지표 ---------- */
  const SUM_KEYS = ["spend", "impressions", "clicks", "purchases", "revenue", "reach", "all_clicks", "add_to_cart", "atc_value",
    "view_content", "lpv", "video_3s", "thruplay", "reactions", "comments", "saves", "shares"];
  function total(rows) {
    const t = {};
    SUM_KEYS.forEach((k) => (t[k] = 0));
    for (const r of rows) for (const k of SUM_KEYS) t[k] += +r[k] || 0;
    return derive(t);
  }
  function derive(t) {
    t.roas = div(t.revenue, t.spend);
    t.ctr = div(t.clicks, t.impressions);
    t.cpc = div(t.spend, t.clicks);
    t.cpm = t.impressions ? (t.spend / t.impressions) * 1000 : null;
    t.cpa = div(t.spend, t.purchases);
    t.cvr = div(t.purchases, t.clicks);
    t.aov = div(t.revenue, t.purchases);
    t.hook = t.video_3s ? div(t.video_3s, t.impressions) : null;
    t.hold = t.video_3s ? div(t.thruplay, t.video_3s) : null;
    return t;
  }
  function groupBy(rows, keyFn) {
    const m = new Map();
    for (const r of rows) {
      const k = keyFn(r);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    return m;
  }

  /* ---------- 이름 규칙 ---------- */
  function productOf(adsetName, campaignName) {
    const p = CFG.product || {};
    const src = p.from === "adset" ? adsetName : campaignName;
    const parts = String(src || "").split(p.sep ?? "_");
    const i = p.index ?? -1;
    const part = i < 0 ? parts[parts.length + i] : parts[i];
    return (part || "").trim() || p.fallback || "기타";
  }
  function eventOf(campaignName) {
    const e = CFG.event || {};
    const name = String(campaignName || "");
    const hit = (e.keywords || []).find((k) => name.toUpperCase().includes(k.toUpperCase()));
    return hit ? (e.alias?.[hit] || hit) : (e.fallback || "상시");
  }
  function objectiveGroup(adset, campaign) {
    const goal = adset?.goal || "";
    const ev = adset?.event || "";
    if (ev === "PURCHASE") return "구매 전환";
    if (["LINK_CLICKS", "LANDING_PAGE_VIEWS"].includes(goal)) return "트래픽";
    if (ev) return "기타 전환";
    if (goal === "OFFSITE_CONVERSIONS" || goal === "VALUE") return "구매 전환";
    if (["REACH", "IMPRESSIONS", "THRUPLAY", "POST_ENGAGEMENT", "AD_RECALL_LIFT"].includes(goal)) return "인지·참여";
    const obj = campaign?.objective || "";
    if (obj.includes("SALES")) return "구매 전환";
    if (obj.includes("TRAFFIC")) return "트래픽";
    return "기타";
  }
  const EVENT_KO = { PURCHASE: "구매", ADD_TO_CART: "장바구니", CONTENT_VIEW: "상품 조회", INITIATED_CHECKOUT: "결제 시작", LEAD: "리드", COMPLETE_REGISTRATION: "회원가입" };
  const GOAL_KO = { LANDING_PAGE_VIEWS: "랜딩 조회", LINK_CLICKS: "링크 클릭", OFFSITE_CONVERSIONS: "전환", VALUE: "전환 가치", REACH: "도달", IMPRESSIONS: "노출", THRUPLAY: "ThruPlay", POST_ENGAGEMENT: "참여" };
  const STATUS_KO = { ACTIVE: "게재 중", PAUSED: "일시중지", CAMPAIGN_PAUSED: "캠페인 중지", ADSET_PAUSED: "세트 중지", ARCHIVED: "보관", DELETED: "삭제", WITH_ISSUES: "문제 있음", IN_PROCESS: "처리 중", DISAPPROVED: "비승인" };

  /* ---------- 상태 ---------- */
  const D = {};
  const S = { preset: CFG.defaultRange || "last7", from: null, to: null, tab: "summary", product: "" };
  const charts = [];

  /* ---------- 잠금 해제 (scripts/vault.py와 같은 형식) ---------- */
  const PW_KEY = "report-pw:" + location.pathname;
  const store = (kind) => ({
    get() { try { return window[kind].getItem(PW_KEY); } catch { return null; } },
    set(v) { try { window[kind].setItem(PW_KEY, v); } catch { /* 저장 불가 환경 */ } },
    del() { try { window[kind].removeItem(PW_KEY); } catch { /* 저장 불가 환경 */ } },
  });
  const tabPw = store("sessionStorage"), devicePw = store("localStorage");
  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

  async function unlock(box, pw) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: bytes(box.salt), iterations: box.iter },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    let raw;
    try { raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(box.iv) }, key, bytes(box.ct)); } catch { return null; }
    const text = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    return JSON.parse(text);
  }

  async function openVault(box) {
    if (box.plain) { D.open = true; return box.plain; }   // 비밀번호 없이 공개한 리포트
    for (const s of [tabPw, devicePw]) {
      const pw = s.get();
      if (!pw) continue;
      const data = await unlock(box, pw);
      if (data) return data;
      s.del();
    }
    return new Promise((resolve) => {
      $("#main").innerHTML = `<form class="lock" id="lock">
        <h2>비밀번호를 입력해 주세요</h2>
        <p>담당자에게 전달받은 비밀번호로 열 수 있습니다.</p>
        <input type="text" name="username" value="report" autocomplete="username" hidden>
        <label class="sr" for="pw">비밀번호</label>
        <input type="password" id="pw" autocomplete="current-password" required autofocus>
        <label class="keep"><input type="checkbox" id="keep"> 이 기기에서 기억하기</label>
        <button class="btn primary" id="open">열기</button>
        <div class="err" id="lockErr" role="alert"></div>
      </form>`;
      $("#pw").focus();
      $("#lock").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = $("#open"), pw = $("#pw").value.trim();
        btn.disabled = true; btn.textContent = "여는 중…"; $("#lockErr").textContent = "";
        let data = null, msg = "비밀번호가 맞지 않습니다. 다시 확인해 주세요.";
        try { data = await unlock(box, pw); } catch (err) { console.error(err); msg = "이 브라우저에서는 열 수 없습니다. 크롬 최신 버전으로 열어 주세요."; }
        if (data) {
          tabPw.set(pw);
          if ($("#keep").checked) devicePw.set(pw);
          return resolve(data);
        }
        btn.disabled = false; btn.textContent = "열기";
        $("#lockErr").textContent = msg; $("#pw").select();
      });
    });
  }

  async function load() {
    const res = await fetch("data/report.enc?v=" + Date.now());
    if (!res.ok && res.status !== 404) throw new Error("HTTP " + res.status);
    if (res.ok) Object.assign(D, await openVault(await res.json()));
    D.daily = D.daily || []; D.age_gender = D.age_gender || []; D.placement = D.placement || [];
    D.ads = D.ads || {}; D.adsets = D.adsets || {}; D.campaigns = D.campaigns || {}; D.meta = D.meta || {};
    for (const r of D.daily) {
      r.product = productOf(r.adset, r.campaign);
      r.event = eventOf(r.campaign);
    }
    D.productOfAdset = {};
    for (const r of D.daily) D.productOfAdset[r.adset_id] = r.product;
    for (const [id, a] of Object.entries(D.adsets)) if (!D.productOfAdset[id]) D.productOfAdset[id] = productOf(a.name, D.campaigns[a.campaign_id]?.name);
    D.first = D.daily[0]?.date || D.meta.first_date;
    D.last = D.daily.length ? D.daily[D.daily.length - 1].date : D.meta.last_date;
  }

  /* ---------- 기간 ---------- */
  const PRESETS = [
    ["yesterday", "어제"], ["last7", "최근 7일"], ["last30", "최근 30일"], ["lastweek", "지난주"],
    ["thismonth", "이번 달"], ["lastmonth", "지난달"], ["all", "전체 기간"], ["custom", "직접 선택"],
  ];
  function rangeFor(p) {
    const today = todayKST();
    const y = addDays(today, -1);
    const t = parse(today);
    switch (p) {
      case "yesterday": return [y, y];
      case "last7": return [addDays(y, -6), y];
      case "last30": return [addDays(y, -29), y];
      case "lastweek": {
        const dow = t.getDay() || 7; // 월=1 … 일=7
        const mon = addDays(today, -(dow - 1) - 7);
        return [mon, addDays(mon, 6)];
      }
      case "thismonth": return [iso(new Date(t.getFullYear(), t.getMonth(), 1)), today];
      case "lastmonth": return [iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)), iso(new Date(t.getFullYear(), t.getMonth(), 0))];
      case "all": return [D.first || y, D.last || y];
      default: return [S.from, S.to];
    }
  }
  function prevRange(from, to) {
    const n = daysBetween(from, to);
    return [addDays(from, -n), addDays(from, -1)];
  }
  const inRange = (rows, a, b) => rows.filter((r) => r.date >= a && r.date <= b);
  const byProduct = (rows) => (S.product ? rows.filter((r) => (r.product ?? D.productOfAdset[r.adset_id]) === S.product) : rows);

  /* ---------- 공통 UI ---------- */
  function delta(cur, prev, { lowerIsBetter = false, isRatio = false } = {}) {
    if (cur == null || prev == null || !isFinite(cur) || !isFinite(prev)) return `<div class="delta">이전 기간 비교 없음</div>`;
    if (prev === 0) return `<div class="delta">이전 기간 0</div>`;
    const ch = isRatio ? cur - prev : (cur - prev) / Math.abs(prev);
    if (Math.abs(ch) < 0.0005) return `<div class="delta">— 변화 없음</div>`;
    const up = ch > 0;
    const good = lowerIsBetter ? !up : up;
    const txt = isRatio ? `${up ? "+" : ""}${(ch * 100).toFixed(1)}%p` : `${up ? "+" : ""}${(ch * 100).toFixed(1)}%`;
    return `<div class="delta ${good ? "good" : "bad"}">${up ? "▲" : "▼"} ${txt}</div>`;
  }
  function kpi(label, value, d, hero) {
    return `<div class="kpi${hero ? " hero" : ""}"><div class="k">${label}</div><div class="v" title="${esc(value)}">${value}</div>${d}</div>`;
  }
  function card(title, desc, body, extra = "") {
    return `<section class="card"><div class="card-head"><div><h2>${title}</h2>${desc ? `<p class="desc">${desc}</p>` : ""}</div>${extra}</div>${body}</section>`;
  }
  function chips(id, items, on) {
    return `<div class="chips" data-chips="${id}">${items.map(([k, l]) => `<button data-k="${k}" class="${k === on ? "on" : ""}">${l}</button>`).join("")}</div>`;
  }
  function badge(status) {
    if (!status) return "";
    return `<span class="badge ${status === "ACTIVE" ? "on" : ""}">${STATUS_KO[status] || status}</span>`;
  }

  /* 정렬 가능한 표: cols = [{k, label, fmt, l(왼쪽), bar, sortVal}] */
  const tableState = {};
  function table(id, cols, rows, { totalRow, maxH, onRow, selected } = {}) {
    const st = tableState[id] || (tableState[id] = { k: cols.find((c) => c.defaultSort)?.k || "spend", dir: -1 });
    const val = (r, c) => (c.sortVal ? c.sortVal(r) : r[c.k]);
    const sortCol = cols.find((c) => c.k === st.k) || cols[0];
    const sorted = [...rows].sort((a, b) => {
      const x = val(a, sortCol), y = val(b, sortCol);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "string" ? x.localeCompare(y, "ko") : x - y) * st.dir;
    });
    const maxes = {};
    cols.filter((c) => c.bar).forEach((c) => (maxes[c.k] = Math.max(0, ...rows.map((r) => +val(r, c) || 0))));
    const cell = (r, c, isTotal) => {
      const v = c.fmt ? c.fmt(r[c.k], r) : esc(r[c.k]);
      if (c.bar && !isTotal && maxes[c.k]) {
        const w = Math.max(2, ((+val(r, c) || 0) / maxes[c.k]) * 80);
        return `<td><div class="bar-cell"><span>${v}</span><span class="bar" style="width:${w}px"></span></div></td>`;
      }
      return `<td class="${c.l ? "l name" : ""}" ${c.l ? `title="${esc(r[c.k])}"` : ""}>${v}</td>`;
    };
    const head = cols.map((c) => `<th data-k="${c.k}" class="${c.l ? "l" : ""}">${c.label}${c.k === st.k ? `<span class="arr">${st.dir < 0 ? "↓" : "↑"}</span>` : ""}</th>`).join("");
    const body = sorted.map((r) => `<tr class="${onRow ? "click" : ""} ${selected && r._key === selected ? "sel" : ""}" data-key="${esc(r._key ?? "")}">${cols.map((c) => cell(r, c)).join("")}</tr>`).join("");
    const foot = totalRow ? `<tr class="total">${cols.map((c) => cell(totalRow, c, true)).join("")}</tr>` : "";
    return `<div class="table-wrap ${maxH ? "scroll-y" : ""}" data-table="${id}"><table><thead><tr>${head}</tr></thead><tbody>${foot}${body || `<tr><td colspan="${cols.length}" class="l empty">해당 기간 데이터가 없습니다.</td></tr>`}</tbody></table></div>`;
  }
  const rowActions = {};
  function bindTables(root) {
    root.querySelectorAll("[data-table]").forEach((w) => {
      const id = w.dataset.table;
      w.querySelectorAll("th[data-k]").forEach((th) =>
        th.addEventListener("click", () => {
          const st = tableState[id];
          if (st.k === th.dataset.k) st.dir *= -1; else { st.k = th.dataset.k; st.dir = -1; }
          render();
        }));
      if (rowActions[id]) w.querySelectorAll("tbody tr[data-key]").forEach((tr) => tr.addEventListener("click", () => rowActions[id](tr.dataset.key)));
    });
  }

  /* 공통 열 정의 */
  const C = {
    spend: { k: "spend", label: "광고비", fmt: won, defaultSort: true },
    spendBar: { k: "spend", label: "광고비", fmt: won, bar: true, defaultSort: true },
    revenue: { k: "revenue", label: "구매 매출", fmt: won },
    roas: { k: "roas", label: "ROAS", fmt: roasTxt },
    purchases: { k: "purchases", label: "구매", fmt: (v) => num(v) },
    cpa: { k: "cpa", label: "CPA", fmt: won },
    impressions: { k: "impressions", label: "노출", fmt: (v) => num(v) },
    clicks: { k: "clicks", label: "링크 클릭", fmt: (v) => num(v) },
    ctr: { k: "ctr", label: "CTR", fmt: (v) => pct(v, 2) },
    cpc: { k: "cpc", label: "CPC", fmt: won },
    cpm: { k: "cpm", label: "CPM", fmt: won },
    cvr: { k: "cvr", label: "전환율", fmt: (v) => pct(v, 2) },
    atc: { k: "add_to_cart", label: "장바구니", fmt: (v) => num(v) },
  };
  const STD = [C.spendBar, C.revenue, C.roas, C.purchases, C.cpa, C.impressions, C.clicks, C.ctr, C.cpc, C.cpm, C.atc];

  /* ---------- 차트 ---------- */
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 12;
  Chart.defaults.color = "#5f6670";
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.plugins.tooltip.backgroundColor = "#191919";
  Chart.defaults.plugins.tooltip.padding = 9;
  Chart.defaults.plugins.tooltip.boxPadding = 4;
  Chart.defaults.animation = false;
  const grid = { color: "#f0f1f4", drawTicks: false };
  const BLUE = "#257de0", ORANGE = "#f47230", AQUA = "#00b894";

  function mkChart(canvasId, config) {
    const el = document.getElementById(canvasId);
    if (!el) return;
    charts.push(new Chart(el, config));
  }
  function destroyCharts() { while (charts.length) charts.pop().destroy(); }

  function lineBarOpts(yFmt, extra = {}) {
    return {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 12 } },
        y: { beginAtZero: true, grid, border: { display: false }, ticks: { callback: yFmt, padding: 6 } },
      },
      plugins: { tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${extra.tipFmt ? extra.tipFmt(c.raw) : c.formattedValue}` } } },
    };
  }

  /* ---------- 탭: 요약 ---------- */
  const trafficMetric = { k: "clicks" };
  function renderSummary(cur, prev, from, to) {
    const t = total(cur), p = total(prev);
    const k = [
      kpi("광고비", won(t.spend), delta(t.spend, p.spend), true),
      kpi("구매 매출", won(t.revenue), delta(t.revenue, p.revenue), true),
      kpi("ROAS", roasTxt(t.roas), delta(t.roas, p.roas, { isRatio: true }), true),
      kpi("구매", num(t.purchases), delta(t.purchases, p.purchases), true),
      kpi("CPA", won(t.cpa), delta(t.cpa, p.cpa, { lowerIsBetter: true }), true),
      kpi("객단가", won(t.aov), delta(t.aov, p.aov), true),
      kpi("노출", num(t.impressions), delta(t.impressions, p.impressions)),
      kpi("링크 클릭", num(t.clicks), delta(t.clicks, p.clicks)),
      kpi("CTR", pct(t.ctr, 2), delta(t.ctr, p.ctr, { isRatio: true })),
      kpi("CPC", won(t.cpc), delta(t.cpc, p.cpc, { lowerIsBetter: true })),
      kpi("CPM", won(t.cpm), delta(t.cpm, p.cpm, { lowerIsBetter: true })),
      kpi("장바구니", num(t.add_to_cart), delta(t.add_to_cart, p.add_to_cart)),
    ].join("");

    // 일별
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
    const byDay = groupBy(cur, (r) => r.date);
    const dayRows = days.map((d) => ({ date: d, _key: d, ...total(byDay.get(d) || []) }));

    // 퍼널
    const steps = [["노출", t.impressions], ["링크 클릭", t.clicks], ["상품 조회", t.view_content], ["장바구니", t.add_to_cart], ["구매", t.purchases]];
    const lmax = Math.log10(Math.max(10, t.impressions));
    const funnel = `<div class="funnel">${steps.map(([lab, v], i) => {
      const w = v > 0 ? Math.max(1.5, (Math.log10(Math.max(1, v)) / lmax) * 100) : 0;
      const step = i === 0 ? "" : steps[i - 1][1] ? pct(v / steps[i - 1][1], 1) : "–";
      return `<div class="f-row" data-tip="${lab}: ${num(v)} · 노출 대비 ${pct(div(v, t.impressions), 3)}"><span class="lab">${lab}</span><div class="track"><div class="fill" style="width:${w}%"></div></div><span class="n">${num(v)}</span><span class="step">${i ? "→ " + step : ""}</span></div>`;
    }).join("")}</div><p class="note">막대 길이는 로그 눈금(노출 대비 비율), 오른쪽은 바로 앞 단계 대비 비율입니다. 상품 조회부터는 네이버가 공유한 협력광고 상품 기준이며, 광고를 보기만 하고 나중에 들어온 경우도 포함될 수 있어 100%를 넘을 수 있습니다.</p>`;

    // 반응
    const react = `<div class="mini-kpis">${[
      ["반응", "reactions"], ["댓글", "comments"], ["저장", "saves"], ["공유", "shares"],
    ].map(([l, key]) => kpi(l, num(t[key]), delta(t[key], p[key]))).join("")}</div>
    <p class="note">광고로 생긴 게시물 반응입니다 (인스타그램·페이스북 합산).</p>`;

    // 주간
    const ws = CFG.weekStart ?? 1;
    const weekKey = (s) => { const d = parse(s); const off = (d.getDay() - ws + 7) % 7; return addDays(s, -off); };
    const weeks = [...groupBy(cur, (r) => weekKey(r.date))].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([w, rs]) => {
      const a = w < from ? from : w, b = addDays(w, 6) > to ? to : addDays(w, 6);
      return { _key: w, week: `${md(a)}(${DOW[parse(a).getDay()]}) ~ ${md(b)}(${DOW[parse(b).getDay()]})`, sortWeek: w, ...total(rs) };
    });
    tableState.weeks = tableState.weeks || { k: "week", dir: -1 };
    const weekTbl = table("weeks", [{ k: "week", label: "주차", l: true, sortVal: (r) => r.sortWeek }, C.spendBar, C.revenue, { ...C.roas, bar: true }, C.purchases, C.cpa, C.impressions, C.clicks, C.ctr, C.cpc, C.atc], weeks);

    // 요일별
    const dows = [1, 2, 3, 4, 5, 6, 0].map((i) => {
      const rs = cur.filter((r) => parse(r.date).getDay() === i);
      const nDays = new Set(rs.map((r) => r.date)).size || 1;
      const tt = total(rs);
      return { _key: i, dow: DOW[i], ...tt, avgSpend: tt.spend / nDays, avgPurch: tt.purchases / nDays };
    });
    tableState.dow = tableState.dow || { k: "dow", dir: 1 };
    const dowOrder = { 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6, 일: 7 };

    tableState.days = tableState.days || { k: "date", dir: -1 };
    const dayTbl = table("days", [{ k: "date", label: "날짜", l: true, fmt: (v) => (/^\d{4}-/.test(v) ? `${v} (${DOW[parse(v).getDay()]})` : esc(v)) }, ...STD], dayRows.filter((r) => r.spend || r.impressions), { totalRow: { date: "합계", ...t }, maxH: true });

    $("#main").innerHTML = `
      <div class="kpis">${k}</div>
      <div class="grid g2">
        ${card("전환 추이", "일별 광고비와 구매 매출", `<div class="legend"><span><i style="background:${BLUE}"></i>광고비</span><span><i class="line" style="background:${ORANGE}"></i>구매 매출</span></div><div class="chart-box"><canvas id="cTrend"></canvas></div>`)}
        ${card("ROAS 추이", "일별 ROAS (구매 매출 ÷ 광고비)", `<div class="chart-box" style="height:282px"><canvas id="cRoas"></canvas></div>`)}
      </div>
      <div class="grid g2">
        ${card("트래픽 추이", "", `<div class="chart-box"><canvas id="cTraffic"></canvas></div>`, chips("traffic", [["clicks", "링크 클릭"], ["ctr", "CTR"], ["cpc", "CPC"], ["cpm", "CPM"], ["impressions", "노출"]], trafficMetric.k))}
        ${card("전환 퍼널", "노출에서 구매까지", funnel)}
      </div>
      ${card("주간 성과", `${["일", "월", "화", "수", "목", "금", "토"][ws]}요일 시작 주 기준 · 기간 끝에 걸친 주는 기간 안의 날짜만 합산`, weekTbl)}
      <div style="height:16px"></div>
      <div class="grid g2">
          ${card("요일별 성과", "요일별 ROAS와 하루 평균 광고비·구매", `<div class="chart-box sm"><canvas id="cDow"></canvas></div>` +
            table("dow", [{ k: "dow", label: "요일", l: true, sortVal: (r) => dowOrder[r.dow] }, { k: "avgSpend", label: "일평균 광고비", fmt: won }, { k: "avgPurch", label: "일평균 구매", fmt: (v) => num(v, 1) }, C.roas, C.cpa], dows))}
          ${card("광고 반응", "이전 같은 길이 기간 대비", react)}
      </div>
      ${card("일별 데이터", "열 이름을 누르면 정렬됩니다", dayTbl)}
    `;

    const labels = dayRows.map((r) => md(r.date));
    mkChart("cTrend", {
      data: { labels, datasets: [
        { type: "bar", label: "광고비", data: dayRows.map((r) => r.spend), backgroundColor: BLUE, borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 18, order: 2 },
        { type: "line", label: "구매 매출", data: dayRows.map((r) => r.revenue), borderColor: ORANGE, backgroundColor: ORANGE, borderWidth: 2, pointRadius: dayRows.length > 40 ? 0 : 3, pointHoverRadius: 5, tension: 0.25, order: 1 },
      ] },
      options: lineBarOpts(wonShort, { tipFmt: won }),
    });
    mkChart("cRoas", {
      type: "line",
      data: { labels, datasets: [{ label: "ROAS", data: dayRows.map((r) => (r.roas == null ? null : r.roas * 100)), borderColor: AQUA, backgroundColor: "rgba(0,184,148,.08)", fill: true, borderWidth: 2, pointRadius: dayRows.length > 40 ? 0 : 3, tension: 0.25, spanGaps: true }] },
      options: lineBarOpts((v) => v + "%", { tipFmt: (v) => Math.round(v) + "%" }),
    });
    const tm = trafficMetric.k;
    const tFmt = { clicks: (v) => num(v), impressions: (v) => num(v), ctr: (v) => pct(v, 2), cpc: won, cpm: won }[tm];
    const tAxis = { clicks: (v) => num(v), impressions: (v) => (v >= 1e4 ? num(v / 1e4) + "만" : num(v)), ctr: (v) => pct(v, 1), cpc: wonShort, cpm: wonShort }[tm];
    mkChart("cTraffic", {
      type: tm === "clicks" || tm === "impressions" ? "bar" : "line",
      data: { labels, datasets: [{ label: { clicks: "링크 클릭", impressions: "노출", ctr: "CTR", cpc: "CPC", cpm: "CPM" }[tm], data: dayRows.map((r) => r[tm]), backgroundColor: BLUE, borderColor: BLUE, borderWidth: 2, borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 18, pointRadius: dayRows.length > 40 ? 0 : 3, tension: 0.25, spanGaps: true }] },
      options: lineBarOpts(tAxis, { tipFmt: tFmt }),
    });
    mkChart("cDow", {
      type: "bar",
      data: { labels: dows.map((d) => d.dow), datasets: [{ label: "ROAS", data: dows.map((d) => (d.roas == null ? null : d.roas * 100)), backgroundColor: dows.map((d) => (d.dow === "토" || d.dow === "일" ? "#6aabf1" : BLUE)), borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 36 }] },
      options: lineBarOpts((v) => v + "%", { tipFmt: (v) => Math.round(v) + "%" }),
    });
    $("[data-chips=traffic]").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { trafficMetric.k = b.dataset.k; render(); } });
  }

  /* ---------- 탭: 캠페인·광고세트 ---------- */
  let selCampaign = "";
  function renderCampaigns(cur, prev) {
    const goalOf = (r) => objectiveGroup(D.adsets[r.adset_id], D.campaigns[r.campaign_id]);
    const gc = groupBy(cur, goalOf), gp = groupBy(prev, goalOf);
    const ORDER = ["구매 전환", "기타 전환", "트래픽", "인지·참여", "기타"];
    const groups = ORDER.filter((g) => gc.has(g)).map((g) => {
      const t = total(gc.get(g)), p = total(gp.get(g) || []);
      const main = g === "트래픽"
        ? [["광고비", won(t.spend), ""], ["링크 클릭", num(t.clicks), delta(t.clicks, p.clicks)], ["CTR", pct(t.ctr, 2), delta(t.ctr, p.ctr, { isRatio: true })], ["CPC", won(t.cpc), delta(t.cpc, p.cpc, { lowerIsBetter: true })], ["상품 조회", num(t.view_content), ""]]
        : g === "기타 전환"
          ? [["광고비", won(t.spend), ""], ["장바구니", num(t.add_to_cart), delta(t.add_to_cart, p.add_to_cart)], ["장바구니당 비용", won(div(t.spend, t.add_to_cart)), ""], ["상품 조회", num(t.view_content), ""], ["구매 매출", won(t.revenue), ""]]
          : [["광고비", won(t.spend), ""], ["구매 매출", won(t.revenue), delta(t.revenue, p.revenue)], ["ROAS", roasTxt(t.roas), delta(t.roas, p.roas, { isRatio: true })], ["구매", num(t.purchases), ""], ["CPA", won(t.cpa), delta(t.cpa, p.cpa, { lowerIsBetter: true })]];
      return `<div class="group"><h3>${g}</h3><dl>${main.map(([a, b, d]) => `<dt>${a}</dt><dd>${b}${d ? `<small>${d.replace("<div", "<span").replace("</div>", "</span>")}</small>` : ""}</dd>`).join("")}</dl></div>`;
    }).join("");

    const camps = [...groupBy(cur, (r) => r.campaign_id)].map(([id, rs]) => ({ _key: id, name: rs[0].campaign, goal: goalOf(rs[0]), status: D.campaigns[id]?.status, ...total(rs) }));
    const sets = [...groupBy(selCampaign ? cur.filter((r) => r.campaign_id === selCampaign) : cur, (r) => r.adset_id)].map(([id, rs]) => {
      const a = D.adsets[id] || {};
      return { _key: id, name: rs[0].adset, campaign: rs[0].campaign, product: rs[0].product, status: a.status, opt: EVENT_KO[a.event] || GOAL_KO[a.goal] || a.goal || "–", ...total(rs) };
    });
    const nameCol = (label) => ({ k: "name", label, l: true, fmt: (v, r) => esc(v) + badge(r.status) });
    rowActions.camps = (key) => { selCampaign = selCampaign === key ? "" : key; render(); };
    const selName = selCampaign ? camps.find((c) => c._key === selCampaign)?.name : "";
    $("#main").innerHTML = `
      ${card("캠페인 목표별 성과", "광고세트 최적화 이벤트 기준으로 묶었습니다 · 변화는 이전 같은 길이 기간 대비", `<div class="groups">${groups || '<div class="empty">데이터 없음</div>'}</div>`)}
      <div style="height:16px"></div>
      ${card("캠페인", "행을 누르면 아래 광고세트가 그 캠페인으로 걸러집니다", table("camps", [nameCol("캠페인"), { k: "goal", label: "목표", fmt: esc }, ...STD], camps, { totalRow: { name: "합계", goal: "", ...total(cur) }, onRow: true, selected: selCampaign }))}
      <div style="height:16px"></div>
      ${card("광고세트", selName ? `캠페인: ${esc(selName)} <a href="#" id="clearSel">전체 보기</a>` : "전체 캠페인", table("sets", [nameCol("광고세트"), { k: "product", label: "제품", fmt: esc }, { k: "opt", label: "최적화", fmt: esc }, ...STD, C.cvr], sets, { totalRow: { name: "합계", product: "", opt: "", ...total(sets.length ? cur.filter((r) => !selCampaign || r.campaign_id === selCampaign) : []) } }))}
    `;
    $("#clearSel")?.addEventListener("click", (e) => { e.preventDefault(); selCampaign = ""; render(); });
  }

  /* ---------- 탭: 제품·행사 ---------- */
  function renderProducts(cur, prev) {
    const mk = (key) => {
      const pm = groupBy(prev, (r) => r[key]);
      return [...groupBy(cur, (r) => r[key])].map(([name, rs]) => {
        const t = total(rs), p = total(pm.get(name) || []);
        return { _key: name, name, ...t, roasPrev: p.roas, roasCh: t.roas != null && p.roas != null ? t.roas - p.roas : null, share: 0 };
      });
    };
    const prods = mk("product"), evs = mk("event");
    const T = total(cur);
    prods.forEach((r) => (r.share = div(r.spend, T.spend)));
    evs.forEach((r) => (r.share = div(r.spend, T.spend)));
    const chg = { k: "roasCh", label: "ROAS 변화", fmt: (v) => (v == null ? "–" : `<span style="color:${v >= 0 ? "var(--good)" : "var(--bad)"}">${v >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(v * 100))}%p</span>`) };
    const share = { k: "share", label: "광고비 비중", fmt: (v) => pct(v, 1) };
    const cols = (label) => [{ k: "name", label, l: true, fmt: esc }, C.spendBar, share, C.revenue, C.roas, chg, C.purchases, C.cpa, C.ctr, C.cpc, C.atc];

    // 제품별 일별 매출
    const days = [...new Set(cur.map((r) => r.date))].sort();
    const top = [...prods].sort((a, b) => b.spend - a.spend).slice(0, 3).map((p) => p.name);
    const colors = [BLUE, ORANGE, AQUA];
    $("#main").innerHTML = `
      ${card("제품별 성과", `제품명은 ${CFG.product?.from === "adset" ? "광고세트명" : "캠페인명"}에서 가져옵니다 (규칙은 config.js에서 바꿀 수 있습니다) · ROAS 변화는 이전 같은 길이 기간 대비`, table("prods", cols("제품"), prods, { totalRow: { name: "합계", ...T, share: 1 } }))}
      <div style="height:16px"></div>
      ${card("제품별 일별 구매 매출", "광고비 상위 3개 제품", `<div class="legend">${top.map((n, i) => `<span><i class="line" style="background:${colors[i]}"></i>${esc(n)}</span>`).join("")}</div><div class="chart-box"><canvas id="cProd"></canvas></div>`)}
      <div style="height:16px"></div>
      ${card("행사별 성과", `캠페인명에 행사 키워드(${esc((CFG.event?.keywords || []).join(", "))})가 있으면 그 행사로, 없으면 '${esc(CFG.event?.fallback || "상시")}'로 묶습니다. 키워드는 config.js에서 바꿀 수 있습니다.`, table("events", cols("행사"), evs, { totalRow: { name: "합계", ...T, share: 1 } }))}
    `;
    const byPD = groupBy(cur, (r) => r.product + "|" + r.date);
    mkChart("cProd", {
      type: "line",
      data: { labels: days.map(md), datasets: top.map((n, i) => ({ label: n, data: days.map((d) => total(byPD.get(n + "|" + d) || []).revenue), borderColor: colors[i], backgroundColor: colors[i], borderWidth: 2, pointRadius: days.length > 40 ? 0 : 3, tension: 0.25 })) },
      options: lineBarOpts(wonShort, { tipFmt: won }),
    });
  }

  /* ---------- 탭: 소재 ---------- */
  const crState = { sort: "spend", filter: "all" };
  function fatigueSet(allRows, endDate) {
    const drop = CFG.creative?.fatigueDrop ?? 0.25;
    const a1 = addDays(endDate, -6), a0 = addDays(endDate, -13), b0 = addDays(endDate, -7);
    const last = groupBy(inRange(allRows, a1, endDate), (r) => r.ad_id);
    const before = groupBy(inRange(allRows, a0, b0), (r) => r.ad_id);
    const out = new Map();
    for (const [id, rs] of last) {
      const x = total(rs), y = total(before.get(id) || []);
      if (x.impressions >= 1000 && y.impressions >= 1000 && x.ctr != null && y.ctr) {
        const ch = (x.ctr - y.ctr) / y.ctr;
        if (ch <= -drop) out.set(id, ch);
      }
    }
    return out;
  }
  const median = (arr) => { const s = arr.filter((v) => v != null).sort((a, b) => a - b); if (!s.length) return null; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  function renderCreatives(cur, from, to) {
    const cc = CFG.creative || {};
    const fat = fatigueSet(byProduct(D.daily), to);
    const ads = [...groupBy(cur, (r) => r.ad_id)].map(([id, rs]) => {
      const info = D.ads[id] || {};
      return { _key: id, id, name: info.name || rs[0].ad, adset: rs[0].adset, product: rs[0].product, status: info.status, thumb: info.thumb, video: info.video, created: info.created || "", fatigue: fat.get(id), ...total(rs) };
    });
    const roasCand = ads.filter((a) => a.spend >= (cc.minSpendForRoasTop ?? 10000) && a.roas != null);
    const roasMed = median(roasCand.map((a) => a.roas));
    const topRoas = roasCand.filter((a) => a.roas >= roasMed).sort((a, b) => b.roas - a.roas).slice(0, 5);
    const ctrCand = ads.filter((a) => a.impressions >= (cc.minImpForCtrTop ?? 1000) && a.ctr != null);
    const ctrMed = median(ctrCand.map((a) => a.ctr));
    const topCtr = ctrCand.filter((a) => a.ctr >= ctrMed).sort((a, b) => b.ctr - a.ctr).slice(0, 5);
    const img = (a) => (a.thumb ? `<img src="${esc(a.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<img alt="">`);
    const list = (arr, val, sub) => (arr.length ? `<ol>${arr.map((a, i) => `<li><span class="rk">${i + 1}</span>${img(a)}<span class="nm">${esc(a.name)}<small>${esc(a.adset)}</small></span><span class="val">${val(a)}<small>${sub(a)}</small></span></li>`).join("")}</ol>` : `<div class="empty">기준을 넘는 소재가 없습니다.</div>`);

    const SORTS = [["spend", "광고비"], ["revenue", "구매 매출"], ["roas", "ROAS"], ["purchases", "구매"], ["ctr", "CTR"], ["clicks", "링크 클릭"], ["reactions", "반응"], ["created", "최신순"]];
    let shown = ads.filter((a) => crState.filter === "all" || (crState.filter === "active" ? a.status === "ACTIVE" : crState.filter === "off" ? a.status !== "ACTIVE" : a.fatigue != null));
    shown.sort((a, b) => (crState.sort === "created" ? b.created.localeCompare(a.created) : (b[crState.sort] ?? -1) - (a[crState.sort] ?? -1)));
    const gallery = shown.map((a) => `
      <div class="cr"><div class="img">${img(a)}<div class="tag">${badge(a.status)}${a.fatigue != null ? `<span class="badge warn" title="최근 7일 CTR이 직전 7일보다 ${Math.round(-a.fatigue * 100)}% 낮음">피로도 ▼${Math.round(-a.fatigue * 100)}%</span>` : ""}${a.video ? `<span class="badge">영상</span>` : ""}</div></div>
      <div class="body"><div class="nm" title="${esc(a.name)}">${esc(a.name)}</div><div class="as" title="${esc(a.adset)}">${esc(a.adset)}</div>
      <dl><dt>광고비</dt><dd>${won(a.spend)}</dd><dt>구매 매출</dt><dd>${won(a.revenue)}</dd><dt>ROAS</dt><dd>${roasTxt(a.roas)}</dd><dt>구매</dt><dd>${num(a.purchases)}</dd>
      <dt>CTR</dt><dd>${pct(a.ctr, 2)}</dd><dt>CPC</dt><dd>${won(a.cpc)}</dd>${a.video ? `<dt>Hook rate</dt><dd>${pct(a.hook, 1)}</dd><dt>Hold rate</dt><dd>${pct(a.hold, 1)}</dd>` : ""}</dl></div></div>`).join("");

    $("#main").innerHTML = `
      <div class="grid g2">
        ${card("ROAS TOP 5", `광고비 ${num(cc.minSpendForRoasTop ?? 10000)}원 이상이면서 ROAS가 중앙값(${roasTxt(roasMed)}) 이상인 소재`, `<div class="top5">${list(topRoas, (a) => roasTxt(a.roas), (a) => won(a.spend))}</div>`)}
        ${card("CTR TOP 5", `노출 ${num(cc.minImpForCtrTop ?? 1000)}회 이상이면서 CTR이 중앙값(${pct(ctrMed, 2)}) 이상인 소재`, `<div class="top5">${list(topCtr, (a) => pct(a.ctr, 2), (a) => num(a.impressions) + "회 노출")}</div>`)}
      </div>
      ${card(`소재 갤러리 <span class="badge">${shown.length}개</span>`, `피로도: 기간 마지막 날 기준 최근 7일 CTR이 직전 7일보다 ${Math.round((cc.fatigueDrop ?? 0.25) * 100)}% 이상 떨어진 소재 · Hook rate = 3초 조회 ÷ 노출, Hold rate = ThruPlay ÷ 3초 조회`,
        `<div class="gallery">${gallery || '<div class="empty">해당 기간에 집행된 소재가 없습니다.</div>'}</div>`,
        `<div style="display:grid;gap:6px;justify-items:end">${chips("crSort", SORTS, crState.sort)}${chips("crFilter", [["all", "전체"], ["active", "게재 중"], ["off", "중지·기타"], ["fatigue", "피로도 감지"]], crState.filter)}</div>`)}
    `;
    $("[data-chips=crSort]").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { crState.sort = b.dataset.k; render(); } });
    $("[data-chips=crFilter]").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { crState.filter = b.dataset.k; render(); } });
  }

  /* ---------- 탭: 타겟·노출 지면 ---------- */
  const tgState = { metric: "", product: "" };
  const RAMP = ["#f4f8fe", "#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
  function heatColor(v, min, max) {
    if (v == null || max <= min) return RAMP[1];
    const i = Math.min(RAMP.length - 1, Math.floor(((v - min) / (max - min)) * (RAMP.length - 1)));
    return RAMP[i];
  }
  function heatmap(rowsKeys, colKeys, getCell, fmt, rowLabel, colLabel, tipFmt) {
    const vals = [];
    rowsKeys.forEach((r) => colKeys.forEach((c) => { const v = getCell(r, c); if (v?.value != null) vals.push(v.value); }));
    const min = Math.min(...vals), max = Math.max(...vals);
    return `<div class="table-wrap"><table class="heat"><thead><tr><th class="l">${rowLabel} \\ ${colLabel}</th>${colKeys.map((c) => `<th>${esc(c.label ?? c)}</th>`).join("")}</tr></thead><tbody>${rowsKeys.map((r) => `<tr><th class="l">${esc(r.label ?? r)}</th>${colKeys.map((c) => {
      const cell = getCell(r, c);
      if (!cell || cell.value == null) return `<td class="na">–</td>`;
      const bg = heatColor(cell.value, min, max);
      const dark = RAMP.indexOf(bg) >= 4;
      return `<td style="background:${bg};color:${dark ? "#fff" : "#191919"}" data-tip="${esc(tipFmt(r, c, cell))}">${fmt(cell.value)}</td>`;
    }).join("")}</tr>`).join("")}</tbody></table></div>`;
  }
  function renderTargeting(from, to) {
    const AGES = ["18-24", "25-34", "35-44", "45-54", "55-64", "65+"];
    const G = [{ k: "female", label: "여성" }, { k: "male", label: "남성" }, { k: "unknown", label: "알 수 없음" }];
    const ag = inRange(D.age_gender, from, to).map((r) => ({ ...r, product: D.productOfAdset[r.adset_id] || "기타" }));
    const products = [...new Set(ag.map((r) => r.product))].sort();
    const pf = S.product || tgState.product;
    const agF = pf ? ag.filter((r) => r.product === pf) : ag;
    const M = { roas: ["ROAS", (t) => t.roas, roasTxt], spend: ["광고비", (t) => t.spend, wonShort], purchases: ["구매", (t) => t.purchases, (v) => num(v)], cpa: ["CPA", (t) => t.cpa, wonShort], ctr: ["CTR", (t) => t.ctr, (v) => pct(v, 2)] };
    // 협력광고 전환이 연령·지면별로 제공되지 않으면 매출 지표를 빼고 보여줍니다.
    const ageSales = !!D.meta.age_sales, placeSales = !!D.meta.place_sales;
    if (!ageSales) ["roas", "purchases", "cpa"].forEach((k) => delete M[k]);
    if (!M[tgState.metric]) tgState.metric = ageSales ? "roas" : "ctr";
    const noSales = `<p class="note">구매·매출은 이 기준으로 나뉜 값이 수집되지 않아 광고비·클릭 지표만 표시합니다.</p>`;
    const [mLabel, mGet, mFmt] = M[tgState.metric];
    const minSpend = 5000;
    const cellOf = (rows) => {
      const t = total(rows);
      if (!t.spend && !t.impressions) return null;
      const ratio = ["roas", "cpa", "ctr"].includes(tgState.metric);
      return { value: ratio && t.spend < minSpend ? null : mGet(t), t };
    };
    const tip = (r, c, cell) => `${r.label ?? r} · ${c.label ?? c} — 광고비 ${won(cell.t.spend)}, ` + (ageSales ? `매출 ${won(cell.t.revenue)}, ROAS ${roasTxt(cell.t.roas)}, 구매 ${num(cell.t.purchases)}` : `클릭 ${num(cell.t.clicks)}, CTR ${pct(cell.t.ctr, 2)}`);
    const gAge = groupBy(agF, (r) => r.age + "|" + r.gender);
    const genders = G.filter((g) => agF.some((r) => r.gender === g.k));
    const h1 = heatmap(AGES, genders, (a, g) => cellOf(gAge.get(a + "|" + g.k) || []), mFmt, "연령", "성별", tip);
    const gProd = groupBy(ag, (r) => r.product + "|" + r.age);
    const h2 = heatmap(products, AGES, (p, a) => cellOf(gProd.get(p + "|" + a) || []), mFmt, "제품", "연령", tip);

    const PL = { facebook: "페이스북", instagram: "인스타그램", audience_network: "Audience Network", messenger: "메신저", threads: "스레드" };
    const POS = { feed: "피드", instagram_reels: "릴스", facebook_reels: "릴스", instagram_stories: "스토리", facebook_stories: "스토리", instagram_explore: "탐색 탭", instagram_explore_grid_home: "탐색 홈", marketplace: "마켓플레이스", video_feeds: "동영상 피드", right_hand_column: "오른쪽 칼럼", search: "검색", messenger_inbox: "받은편지함", classic: "네이티브·배너", rewarded_video: "보상형 동영상", facebook_notification: "알림", instream_video: "인스트림 동영상", profile_feed: "프로필 피드", an_classic: "네이티브·배너" };
    const pl = inRange(D.placement, from, to);
    const T = total(pl);
    const places = [...groupBy(pl, (r) => r.platform + "|" + r.position)].map(([k, rs]) => {
      const [p, pos] = k.split("|");
      const t = total(rs);
      return { _key: k, name: `${PL[p] || p} · ${POS[pos] || pos}`, share: div(t.spend, T.spend), ...t };
    });
    const ratioNote = ["roas", "cpa", "ctr"].includes(tgState.metric) ? ` · 광고비 ${num(minSpend)}원 미만 칸은 비율을 표시하지 않습니다` : "";
    $("#main").innerHTML = `
      <div class="grid g2">
        ${card("연령 × 성별", `${pf ? `제품: <b>${esc(pf)}</b>` : "전체 제품"} · 색이 진할수록 ${mLabel}${tgState.metric === "cpa" ? "(비용)" : ""}이 큽니다${ratioNote}`, h1 + (ageSales ? "" : noSales),
          `<div style="display:grid;gap:6px;justify-items:end">${chips("tgMetric", Object.entries(M).map(([k, v]) => [k, v[0]]), tgState.metric)}${S.product ? "" : `<select class="select" id="tgProduct"><option value="">전체 제품</option>${products.map((p) => `<option ${p === tgState.product ? "selected" : ""}>${esc(p)}</option>`).join("")}</select>`}</div>`)}
        ${card("제품 × 연령", `${mLabel} 기준 · 칸에 마우스를 올리면 상세 수치가 보입니다`, h2)}
      </div>
      ${card("노출 위치별 성과", "계정 전체 기준 (상단 제품 필터는 적용되지 않습니다)", table("places", [{ k: "name", label: "노출 위치", l: true, fmt: esc }, C.spendBar, { k: "share", label: "비중", fmt: (v) => pct(v, 1) }, ...(placeSales ? [C.revenue, C.roas, C.purchases, C.cpa] : []), C.impressions, C.clicks, C.ctr, C.cpc, C.cpm], places, { totalRow: { name: "합계", share: 1, ...T } }) + (placeSales ? "" : noSales))}
    `;
    $("[data-chips=tgMetric]").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { tgState.metric = b.dataset.k; render(); } });
    $("#tgProduct")?.addEventListener("change", (e) => { tgState.product = e.target.value; render(); });
  }

  /* ---------- 렌더 ---------- */
  const TABS = [["summary", "요약"], ["campaigns", "캠페인 · 광고세트"], ["products", "제품 · 행사"], ["creatives", "소재"], ["targeting", "타겟 · 노출 지면"]];
  function render() {
    destroyCharts();
    const [from, to] = rangeFor(S.preset);
    S.from = from; S.to = to;
    const [pf, pt] = prevRange(from, to);
    const all = byProduct(D.daily);
    const cur = inRange(all, from, to), prev = inRange(all, pf, pt);
    const n = daysBetween(from, to);
    const acctName = /^\d+$/.test(D.meta.account_name || "") ? (CFG.brand || D.meta.account_name) : (D.meta.account_name || CFG.brand || "");
    $("#sub").innerHTML = `${esc(acctName)} · <b>${from} ~ ${to}</b> (${n}일) · 비교: ${pf} ~ ${pt} · 데이터 갱신 ${esc(D.meta.updated_at || "–")}`;
    $("#presets").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.k === S.preset));
    $("#tabs").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.k === S.tab));
    $("#custom").hidden = S.preset !== "custom";
    if (S.tab === "summary") renderSummary(cur, prev, from, to);
    else if (S.tab === "campaigns") renderCampaigns(cur, prev);
    else if (S.tab === "products") renderProducts(cur, prev);
    else if (S.tab === "creatives") renderCreatives(cur, from, to);
    else renderTargeting(from, to);
    bindTables($("#main"));
    const h = `#${S.tab}/${S.preset}${S.preset === "custom" ? `/${from}/${to}` : ""}`;
    if (location.hash !== h) history.replaceState(null, "", h);
  }

  function csv() {
    const all = inRange(byProduct(D.daily), S.from, S.to);
    const cols = [["date", "날짜"], ["campaign", "캠페인"], ["adset", "광고세트"], ["product", "제품"], ["event", "행사"], ["ad", "광고"], ["spend", "광고비"], ["revenue", "구매 매출"], ["purchases", "구매"], ["impressions", "노출"], ["reach", "도달"], ["clicks", "링크 클릭"], ["view_content", "상품 조회"], ["add_to_cart", "장바구니"], ["video_3s", "3초 조회"], ["thruplay", "ThruPlay"], ["reactions", "반응"], ["comments", "댓글"], ["saves", "저장"], ["shares", "공유"]];
    const q = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [cols.map((c) => c[1]).join(","), ...all.map((r) => cols.map((c) => q(r[c[0]])).join(","))];
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `meta_report_${S.from}_${S.to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function setupUI() {
    document.title = CFG.title || document.title;
    $("#title").textContent = CFG.title || "메타 광고 리포트";
    $("#presets").innerHTML = PRESETS.map(([k, l]) => `<button data-k="${k}">${l}</button>`).join("");
    $("#tabs").innerHTML = TABS.map(([k, l]) => `<button data-k="${k}">${l}</button>`).join("");
    $("#presets").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.k === "custom") { $("#from").value = S.from; $("#to").value = S.to; }
      S.preset = b.dataset.k; render();
    });
    $("#apply").addEventListener("click", () => {
      let a = $("#from").value, b = $("#to").value;
      if (!a || !b) return;
      if (a > b) [a, b] = [b, a];
      S.from = a; S.to = b; S.preset = "custom"; render();
    });
    $("#tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { S.tab = b.dataset.k; render(); window.scrollTo({ top: 0 }); } });
    const prods = [...new Set(D.daily.map((r) => r.product))].sort();
    $("#productFilter").innerHTML = `<option value="">전체 제품</option>` + prods.map((p) => `<option>${esc(p)}</option>`).join("");
    $("#productFilter").addEventListener("change", (e) => { S.product = e.target.value; render(); });
    $("#csv").addEventListener("click", csv);
    // 툴팁
    const tip = $("#tip");
    document.addEventListener("mousemove", (e) => {
      const t = e.target.closest?.("[data-tip]");
      if (!t) { tip.hidden = true; return; }
      tip.textContent = t.dataset.tip; tip.hidden = false;
      const x = Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + 12);
      tip.style.left = x + "px"; tip.style.top = e.clientY + 14 + "px";
    });
    // 주소에서 탭·기간 복원
    const [tab, preset, f, t] = location.hash.replace("#", "").split("/");
    if (TABS.some(([k]) => k === tab)) S.tab = tab;
    if (PRESETS.some(([k]) => k === preset)) S.preset = preset;
    if (preset === "custom" && f && t) { S.from = f; S.to = t; }
    if (S.preset === "custom" && !S.from) S.preset = "last7";
    const notice = !D.daily.length || D.meta.has_sales ? "" : D.meta.plain_purchase
      ? "협력광고(네이버) 전환이 잡히지 않고 일반 픽셀 구매만 있습니다. 캠페인에서 협력광고와 네이버 카탈로그가 선택됐는지 확인해 주세요."
      : "아직 협력광고 구매가 잡히지 않았습니다. 광고비·클릭은 정상 집계 중입니다.";
    $("#notice").hidden = !notice; $("#notice").textContent = notice;
    $("#lockBtn").hidden = D.open || !D.daily.length;
    $("#lockBtn").addEventListener("click", () => { tabPw.del(); devicePw.del(); location.reload(); });
    $("#foot").innerHTML = `
      <p>· 구매·매출·장바구니·상품 조회는 네이버 스마트스토어가 공유한 협력광고 상품(카탈로그 세그먼트) 기준이며, 광고세트의 기여 설정을 따릅니다. 스마트스토어 실매출과 다를 수 있습니다.</p>
      <p>· 변화율은 선택한 기간 바로 앞의 같은 길이 기간과 비교합니다. 최근 며칠은 전환이 늦게 잡혀 다음 갱신 때 숫자가 바뀔 수 있습니다.</p>
      <p>· 데이터는 매일 아침 자동으로 갱신됩니다. 광고계정 ${esc(D.meta.account_id || "–")}</p>`;
  }

  load().then(() => {
    document.body.classList.remove("locked");
    setupUI();
    if (!D.daily.length) {
      $("#main").innerHTML = `<div class="loading">아직 수집된 데이터가 없습니다. GitHub Actions에서 '메타 데이터 업데이트'를 실행해 주세요.</div>`;
      return;
    }
    render();
  }).catch((e) => {
    console.error(e);
    $("#main").innerHTML = `<div class="loading">데이터를 불러오지 못했습니다. (${esc(e.message)})</div>`;
  });
})();
