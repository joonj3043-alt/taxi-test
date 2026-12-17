
"use strict";

const $ = id => document.getElementById(id);
const cfg = window.TAXI_CONFIG || {};

let db = null;
let mode = "now";
let driver = false;
let admin = false;
let loading = false;
let deciding = false;
let session = null;
let selectedService = "airport";
let currentBooking = null;
let resultChecking = false;
let refreshing = false;
let settings = null;
let serviceSettings = {};
let configBusy = false;
let configEpoch = 0;

const serviceInfo = {
  airport: ["공항 픽업·샌딩", "✈"],
  long: ["장거리 운행", "↗"],
  cargo: ["콜밴·용달 운송", "▣"],
  moving: ["소형이사·짐 운송", "□"],
  express: ["당일배송·긴급화물", "⚡"],
  parcel: ["꽃·각종 물품 배송", "✿"],
  logistics: ["농수산물·상가 물류", "▤"],
  event: ["단체행사 짐 운송", "▦"],
  luggage: ["짐 동반 이동", "▣"]
};

const cargoServices = new Set([
  "cargo", "moving", "express",
  "parcel", "logistics", "event"
]);

const resultMessages = {
  "대기": "기사님의 응답을 기다리고 있습니다.",
  "확정": "예약이 확정되었습니다.",
  "거절": "예약이 거절되었습니다.",
  "만료": "예약 요청이 만료되었습니다.",
  "취소": "예약이 취소되었습니다.",
  "완료": "운행이 완료되었습니다."
};

const resultColors = {
  "대기": "#b45309",
  "확정": "#15803d",
  "거절": "#dc2626",
  "만료": "#64748b",
  "취소": "#64748b",
  "완료": "#15803d"
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const esc = s => String(s ?? "").replace(
  /[&<>"']/g,
  c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c])
);

const dateStr = d => new Intl.DateTimeFormat(
  "sv-SE",
  {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }
).format(d);

const fmt = d => new Date(d).toLocaleString(
  "ko-KR",
  { timeZone: "Asia/Seoul" }
);

function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.remove("hidden");

  clearTimeout(toast.timer);

  toast.timer = setTimeout(() => {
    $("toast").classList.add("hidden");
  }, 5000);
}

function serviceName(k) {
  const names = {
    general: "일반 예약",
    hospital: "병원 이동",
    regular: "정기 운행"
  };

  return serviceInfo[k]?.[0] || names[k] || k;
}

function bookingBlock() {
  if (!settings) {
    return "영업 설정을 확인 중입니다.";
  }

  if (!settings.is_open) {
    return "현재 온라인 예약 접수가 중단되었습니다.";
  }

  if (!(mode === "now"
    ? settings.allow_now
    : settings.allow_later)) {
    return "현재 선택한 예약 방식은 접수할 수 없습니다.";
  }

  if (serviceSettings[selectedService] !== true) {
    return "현재 선택한 서비스는 접수할 수 없습니다.";
  }

  return "";
}

async function invokeTest(name, body) {
  const { data: authData, error: authError } =
    await db.auth.getSession();

  if (authError || !authData.session) {
    throw Error("로그인이 필요합니다.");
  }

  const { data, error } =
    await db.functions.invoke(name, {
      body,
      headers: {
        Authorization:
          "Bearer " + authData.session.access_token
      }
    });

  if (error) {
    let detail = null;

    try {
      detail = await error.context.json();
    } catch {}

    throw Error(detail?.message || error.message);
  }

  if (!data?.success ||
      data.environment !== "test") {
    throw Error(
      data?.message || "테스트 서버 응답을 확인할 수 없습니다."
    );
  }

  return data;
}

async function configRequest(body = { action: "get" }) {
  if (!db || !admin || configBusy) return false;

  const epoch = configEpoch;

  configBusy = true;
  renderConfig();
  renderSlots();

  try {
    const data = await invokeTest(
      "taxi-test-config",
      body
    );

    if (
      !data.settings ||
      !Array.isArray(data.services) ||
      !["is_open", "allow_now", "allow_later"].every(
        k => typeof data.settings[k] === "boolean"
      )
    ) {
      throw Error("영업 설정 응답이 올바르지 않습니다.");
    }

    if (epoch !== configEpoch || !admin) {
      return false;
    }

    settings = data.settings;

    serviceSettings = Object.fromEntries(
      data.services.map(s => [
        s.service,
        s.enabled === true
      ])
    );

    if (body.action === "set_phone" ||
        body.action === "get") {
      if (document.activeElement !== $("driverPhone") ||
          body.action === "set_phone") {
        $("driverPhone").value =
          settings.driver_phone || "";
      }
    }

    if (body.action !== "get") {
      toast("테스트 영업 설정 저장 완료");
    }

    return true;

  } catch (error) {
    if (epoch === configEpoch) {
      settings = null;
      serviceSettings = {};

      toast(
        "영업 설정 처리 실패: " + error.message
      );
    }

    return false;

  } finally {
    configBusy = false;

    renderConfig();
    renderServices();
    renderMember();
  }
}

function configButton(label, enabled, handler) {
  return `
    <button
      type="button"
      ${configBusy || !settings ? "disabled" : ""}
      onclick="${handler}"
      aria-pressed="${enabled}"
      style="
        width:100%;
        display:flex;
        justify-content:space-between;
        align-items:center;
        padding:13px;
        margin:5px 0;
        border:1px solid #e2e8f0;
        border-radius:9px;
        background:white;
        color:#0f172a;
      ">
      <span>${esc(label)}</span>

      <span style="
        min-width:48px;
        padding:5px 10px;
        border-radius:20px;
        font-weight:bold;
        background:${enabled ? "#16a34a" : "#94a3b8"};
        color:white;
      ">
        ${enabled ? "ON" : "OFF"}
      </span>
    </button>
  `;
}

function renderConfig() {
  if (!driver || !admin) return;

  $("onoff").disabled =
    configBusy || !settings;

  $("driverPhone").disabled =
    configBusy || !settings;

  if (!settings) {
    $("onoff").textContent =
      configBusy
        ? "영업 설정 확인 중…"
        : "영업 설정 연결 실패";

    $("driverModes").textContent =
      "영업 설정을 불러오고 있습니다.";

    $("driverServices").textContent =
      "서비스 설정을 불러오고 있습니다.";

    return;
  }

  $("onoff").textContent = settings.is_open
    ? "전체 영업 ON · 예약 접수 중"
    : "전체 영업 OFF · 예약 접수 중단";

  $("onoff").style.background =
    settings.is_open ? "#16a34a" : "#dc2626";

  $("onoff").style.color = "white";

  $("driverModes").innerHTML =
    configButton(
      "즉시 예약",
      settings.allow_now,
      "toggleMode('now')"
    ) +
    configButton(
      "시간 예약",
      settings.allow_later,
      "toggleMode('later')"
    );

  const keys = [
    ...Object.keys(serviceInfo),
    "general",
    "hospital",
    "regular"
  ];

  $("driverServices").innerHTML =
    keys.map(k =>
      configButton(
        serviceName(k),
        serviceSettings[k] === true,
        `toggleService('${k}')`
      )
    ).join("");
}

let slotResult=null, slotRun=0;
const confirmedStarts=new Map();
const durations=new Set([30,60,90,120,180,360]);
const tripDuration=()=>Number($("tripDuration").value);
function slotReady(){
  return slotResult?.day===$("day").value&&slotResult.duration===tripDuration()&&slotResult.state==="ready";
}
async function loadSlotAvailability(){
  const day=$("day").value, duration=tripDuration(), run=++slotRun, selected=$("time").value;
  const prior=slotResult?.day===day&&slotResult.duration===duration ? slotResult.blocked : null;
  slotResult={day,duration,state:"loading",blocked:prior}; renderSlots();
  if(!db||mode!=="later"||!/^\d{4}-\d{2}-\d{2}$/.test(day)){
    slotResult={day,duration,state:"error"}; updateTimes(false); return;
  }
  let timer;
  try{
    const {data,error}=await Promise.race([
      db.functions.invoke("taxi-test-availability",{body:{day,duration}}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),8000)})
    ]);
    if(run!==slotRun||mode!=="later"||$("day").value!==day||tripDuration()!==duration)return;
    if(error||data?.success!==true||data.environment!=="test"||data.duration!==duration||
        !Array.isArray(data.blocked_starts)||!data.blocked_starts.every(t=>typeof t==="string"&&/^(?:[01]\d|2[0-3]):[0-5]0$/.test(t))) throw Error("invalid");
    slotResult={day,duration,state:"ready",blocked:new Set(data.blocked_starts)};
  }catch{
    if(run!==slotRun||mode!=="later"||$("day").value!==day||tripDuration()!==duration)return;
    slotResult={day,duration,state:"error"};
  }finally{clearTimeout(timer);}
  updateTimes(false,selected);
}

function requestStart() {
  return mode === "now"
    ? Date.now()
    : Date.parse(
        $("day").value + "T" +
        $("time").value + ":00+09:00"
      );
}

function renderSlots() {
  const s = requestStart();

  const invalid =
    !Number.isFinite(s) ||
    (
      mode === "later" &&
      s <= Date.now() + 15 * 60000
    );

  const waiting =
    currentBooking?.status === "대기";

  const blocked = admin
    ? bookingBlock()
    : "";

  const availabilityMessage=mode!=="later"||slotReady() ? "" :
    slotResult?.state==="error" ? "예약 가능 시간을 확인하지 못했습니다. 날짜를 다시 선택해 주세요." : "예약 가능 시간을 확인하는 중입니다.";
  $("time").disabled=mode==="later"&&!slotReady();
  const message = blocked || availabilityMessage ||
    (
      invalid
        ? "이용 가능한 날짜와 시간을 선택해 주세요."
        : ""
    );

  $("slotmsg").classList.toggle(
    "hidden", !message
  );

  $("slotmsg").textContent = message;

  $("submit").disabled =
    !db ||
    !admin ||
    loading ||
    invalid ||
    waiting ||
    configBusy ||
    !!blocked || (mode==="later"&&!slotReady());
}

function updateTimes(fetch=true, prior=$("time").value) {
  if(fetch&&mode==="later"){void loadSlotAvailability();return;}
  const old=prior;

  $("time").replaceChildren();

  for (let m = 0; m < 1440; m += 10) {
    const t =
      String(Math.floor(m / 60)).padStart(2, "0") +
      ":" +
      String(m % 60).padStart(2, "0");

    const value = Date.parse(
      $("day").value + "T" + t + ":00+09:00"
    );

    if (slotReady() && !slotResult.blocked.has(t) && value > Date.now() + 15 * 60000) {
      $("time").add(new Option(t, t));
    }
  }

  if ([...$("time").options].some(
    o => o.value === old
  )) {
    $("time").value = old;
  }

  renderSlots();
}

function setMode(v) {
  const next = v === "later" ? "later" : "now";

  if (settings && !(
    next === "now"
      ? settings.allow_now
      : settings.allow_later
  )) {
    return toast("현재 이용할 수 없는 예약 방식입니다.");
  }

  if(next!==mode){++slotRun;slotResult=null;}
  mode = next;

  $("nowMode").setAttribute(
    "aria-pressed", mode === "now"
  );

  $("laterMode").setAttribute(
    "aria-pressed", mode === "later"
  );

  $("laterFields").classList.toggle(
    "hidden", mode === "now"
  );

  $("day").required = mode === "later";
  $("time").required = mode === "later";

  $("modeHelp").textContent =
    mode === "now"
      ? "즉시 예약 테스트 · 응답 기한 2분"
      : "시간 예약 테스트 · 응답 기한 15분";

  $("submit").textContent =
    mode === "now"
      ? "바로 예약 신청"
      : "시간 예약 신청";

  if (mode === "later") {
    updateTimes();
  } else {
    renderSlots();
  }
}

function renderServices() {
  const keys = Object.keys(serviceInfo).filter(
    k => !settings || serviceSettings[k] === true
  );

  if (!keys.includes(selectedService)) {
    selectedService = keys[0] || "";
  }

  $("serviceCards").innerHTML = keys.map(k => `
    <button
      type="button"
      aria-pressed="${k === selectedService}"
      onclick="selectService('${k}',true)">
      <span>${serviceInfo[k][1]}</span>
      ${serviceInfo[k][0]}
      <small>예약 문의</small>
    </button>
  `).join("") || "현재 이용 가능한 서비스가 없습니다.";

  $("service").innerHTML = keys.map(k => `
    <option value="${k}">
      ${serviceInfo[k][0]}
    </option>
  `).join("");

  $("service").value = selectedService;

  $("service").disabled =
    keys.length === 0 ||
    !!(settings && !settings.is_open);

  $("serviceHelp").textContent =
    "테스트 예약입니다. 실제 운행은 접수되지 않습니다.";

  const old = $("people").value;
  const cargo = cargoServices.has(selectedService);

  $("peopleLabel").textContent =
    cargo ? "동승 인원" : "탑승 인원";

  $("people").innerHTML =
    (
      cargo
        ? '<option value="0">동승 없음</option>'
        : ""
    ) +
    [1, 2, 3, 4, 5].map(n =>
      `<option value="${n}">${n}명</option>`
    ).join("");

  if ([...$("people").options].some(
    o => o.value === old
  )) {
    $("people").value = old;
  }

  $("nowMode").disabled = !!(
    settings &&
    (!settings.is_open || !settings.allow_now)
  );

  $("laterMode").disabled = !!(
    settings &&
    (!settings.is_open || !settings.allow_later)
  );

  if (settings) {
    if (
      mode === "now" &&
      !settings.allow_now &&
      settings.allow_later
    ) {
      setMode("later");
    } else if (
      mode === "later" &&
      !settings.allow_later &&
      settings.allow_now
    ) {
      setMode("now");
    }
  }

  renderSlots();
}

function selectService(k, scroll = false) {
  if (!serviceInfo[k]) return;

  if (settings && serviceSettings[k] !== true) {
    return toast("현재 이용할 수 없는 서비스입니다.");
  }

  selectedService = k;

  renderServices();
  renderSlots();

  if (scroll) {
    $("booking").scrollIntoView({
      behavior: "smooth"
    });
  }
}

function callDriver() {
  toast("테스트 환경에서는 전화 연결하지 않습니다.");
}

async function checkAdmin() {
  admin = false;

  if (!db) return false;

  const { data, error } =
    await db.auth.getSession();

  if (error) throw error;

  session = data.session;

  if (!session) return false;

  const result = await db
    .from("taxi_test_admins")
    .select("uid")
    .eq("uid", session.user.id)
    .maybeSingle();

  if (result.error) throw result.error;

  admin = !!result.data;

  return admin;
}

function renderMember() {
  $("memberLogin").classList.toggle(
    "hidden", admin
  );

  $("memberLogout").classList.toggle(
    "hidden", !admin
  );

  $("memberStatus").textContent = admin
    ? "테스트 관리자 인증 완료"
    : "테스트 관리자 로그인이 필요합니다.";

  $("memberHelp").textContent =
    "현재는 관리자만 테스트 예약을 신청할 수 있습니다.";

  $("closed").classList.toggle(
    "hidden",
    !settings || settings.is_open
  );

  if (settings && !settings.is_open) {
    $("closed").textContent =
      "현재 온라인 예약 접수가 중단되었습니다.";
  }

  $("setup").textContent = admin
    ? settings
      ? "테스트 서버 연결 완료 · 알림톡 발송 없음"
      : "테스트 영업 설정 확인 중"
    : "테스트 전용 · 기사님 관리에서 로그인하세요.";

  $("setup").classList.remove("hidden");

  renderSlots();
}

function remainingText(deadline) {
  const remaining = Math.max(
    0,
    Math.ceil(
      (Date.parse(deadline) - Date.now()) / 1000
    )
  );

  if (remaining === 0) {
    return "서버에서 최종 결과를 확인하고 있습니다.";
  }

  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;

  return `남은 응답 시간: ${minutes}분 ${seconds}초`;
}

function updateCountdown() {
  if (!currentBooking ||
      currentBooking.status !== "대기") {
    return;
  }

  const element = $("resultCountdown");

  if (element) {
    element.textContent =
      remainingText(currentBooking.deadline);
  }
}

function renderCustomerResult() {
  const r = currentBooking;

  if (!r) {
    $("mine").textContent = "";
    return;
  }

  const color =
    resultColors[r.status] || "#64748b";

  const message =
    resultMessages[r.status] ||
    "예약 상태를 확인해 주세요.";

  $("mine").innerHTML = `
    <div class="item" style="
      border:1px solid ${color};
      border-radius:12px;
      padding:18px;
    ">

      <span class="pill" style="
        background:${color};
        color:white;
      ">
        ${esc(r.status)}
      </span>

      <p style="
        font-size:19px;
        font-weight:bold;
        color:${color};
      ">
        ${esc(message)}
      </p>

      ${r.status === "대기" ? `
        <p id="resultCountdown" style="
          font-weight:bold;
          color:#b45309;
        ">
          ${esc(remainingText(r.deadline))}
        </p>

        <p>
          예약 결과는 5초마다 자동으로 확인합니다.
        </p>
      ` : ""}

      ${r.status === "확정" ? `
        <p>
          기사님이 예약 요청을 수락했습니다.
        </p>

        <p>
          테스트 예약이므로 실제 차량은 배차되지 않습니다.
        </p>
      ` : ""}

      ${r.status === "거절" ? `
        <p>
          기사님이 예약 요청을 수락하지 않았습니다.
        </p>
      ` : ""}

      ${r.status === "만료" ? `
        <p>
          응답 기한 내에 기사님의 응답이 없었습니다.
        </p>
      ` : ""}

      <p><b>${esc(serviceName(r.service))}</b></p>

      <p><b>출발지:</b> ${esc(r.pickup)}</p>
      <p>${esc(r.pickup_detail)}</p>

      <p><b>목적지:</b> ${esc(r.destination)}</p>

      <p>
        ${r.mode === "now"
          ? "즉시 예약"
          : "시간 예약"}
      </p>

      <p>예약 시간: ${fmt(r.starts)}</p>
      <p>탑승 인원: ${esc(r.people)}명</p>

      <p>
        출발지 좌표:
        ${Number(r.pickup_lat).toFixed(6)},
        ${Number(r.pickup_lng).toFixed(6)}
      </p>

      <p>
        목적지 좌표:
        ${Number(r.destination_lat).toFixed(6)},
        ${Number(r.destination_lng).toFixed(6)}
      </p>

      <p>예약 번호: ${esc(r.id)}</p>
      <p>응답 기한: ${fmt(r.deadline)}</p>

      <p id="resultConnection"
         style="color:#64748b;font-size:13px">
        ${esc(r.connectionMessage || "")}
      </p>

      <p style="color:#64748b;font-size:13px">
        테스트 전용 · 알림톡 발송 없음
      </p>

      ${["대기","확정"].includes(r.status) ? `
        <button
          type="button"
          onclick="checkBookingResult()"
          style="
            width:100%;
            padding:12px;
            border-radius:8px;
          ">
          예약 결과 새로고침
        </button>
      ` : ""}
      ${r.status !== "대기" ? `
        <button
          type="button"
          onclick="newBooking()"
          style="
            width:100%;
            padding:12px;
            border-radius:8px;
          ">
          새로운 예약 신청
        </button>
      ` : ""}
    </div>
  `;

  renderSlots();
}

function newBooking() {
  if (currentBooking?.status === "대기") {
    return toast("현재 예약의 응답을 기다려 주세요.");
  }

  currentBooking = null;

  $("mine").textContent = "";

  renderSlots();

  $("booking").scrollIntoView({
    behavior: "smooth"
  });
}

async function checkBookingResult() {
  if (
    !db ||
    !admin ||
    !currentBooking ||
    !["대기","확정"].includes(currentBooking.status) ||
    resultChecking
  ) {
    return;
  }

  const target = currentBooking;

  resultChecking = true;

  try {
    const data = await invokeTest(
      "taxi-test-result",
      {
        id: target.id,
        token: target.token
      }
    );

    if (
      data.booking?.id !== target.id ||
      !Object.prototype.hasOwnProperty.call(
        resultMessages,
        data.booking?.status
      )
    ) {
      throw Error("예약 조회 결과가 올바르지 않습니다.");
    }

    if (currentBooking !== target) return;

    const oldStatus = target.status;

    target.status = data.booking.status;
    target.deadline = data.booking.deadline;
    target.starts = data.booking.starts;
    target.connectionMessage = "";

    if (oldStatus !== target.status) {
      renderCustomerResult();

      toast(
        resultMessages[target.status] ||
        "예약 상태가 변경되었습니다."
      );
    } else {
      const connection = $("resultConnection");

      if (connection) {
        connection.textContent = "";
      }

      updateCountdown();
    }

  } catch (error) {
    if (currentBooking !== target) return;

    target.connectionMessage =
      "예약 결과 확인 실패 · 잠시 후 다시 확인합니다.";

    const connection = $("resultConnection");

    if (connection) {
      connection.textContent =
        target.connectionMessage;
    }

    console.warn(
      "테스트 예약 조회 실패",
      error.message
    );

  } finally {
    resultChecking = false;
  }
}

const viewKey = 'taxi-test-view-v1';
async function view(restore = false) {
  try {
    await checkAdmin();
  } catch (error) {
    admin = false;
    toast(error.message);
  }

  if (restore) driver = !!admin && sessionStorage.getItem(viewKey) === session.user.id;
  if (driver && admin) sessionStorage.setItem(viewKey, session.user.id);
  else sessionStorage.removeItem(viewKey);

  $("customer").classList.toggle(
    "hidden", driver
  );

  $("login").classList.toggle(
    "hidden", !driver || admin
  );

  $("driver").classList.toggle(
    "hidden", !driver || !admin
  );

  $("customerNav").classList.toggle(
    "hidden", driver
  );

  $("switch").textContent =
    driver ? "고객 홈페이지" : "기사님 관리";

  if (!admin) {
    settings = null;
    serviceSettings = {};
  }

  renderMember();
  renderServices();

  if (admin) {
    await configRequest();
  }

  if (driver && admin) {
    $("affiliateStats").textContent =
      "테스트 환경에서는 제휴 기능을 연결하지 않습니다.";

    renderConfig();

    await loadBookings();
  }

  if (!driver && admin && currentBooking) {
    renderCustomerResult();

    await checkBookingResult();
  }
}

async function toggleView() {
  if (deciding || loading || configBusy) {
    return;
  }

  driver = !driver;

  await view();
}

async function memberLogin() {
  if (configBusy) return;

  driver = true;

  await view();
}

async function logout() {
  if (deciding || loading || configBusy) {
    return toast("처리가 완료될 때까지 기다려 주세요.");
  }

  if (db) {
    const { error } = await db.auth.signOut({
      scope: "local"
    });

    if (error) {
      toast(error.message);
      return;
    }
  }

  configEpoch++;

  session = null;
  admin = false;
  currentBooking = null;
  settings = null;
  serviceSettings = {};

  $("driverPhone").value = "";
  $("mine").textContent = "";
  $("pending").textContent = "";
  $("history").textContent = "";

  await view();
}

async function memberLogout() {
  await logout();
}

$("loginform").onsubmit = async e => {
  e.preventDefault();

  if (!db) {
    return toast("서버 연결을 기다려 주세요.");
  }

  try {
    const { error } =
      await db.auth.signInWithPassword({
        email: $("email").value.trim(),
        password: $("password").value
      });

    if (error) throw error;

    $("password").value = "";

    if (!(await checkAdmin())) {
      await logout();

      throw Error("테스트 관리자 권한이 없습니다.");
    }

    toast("테스트 관리자 로그인 성공");

    await view();

  } catch (error) {
    toast(error.message);
  }
};

function card(r) {
  const pickupMap =
    r.pickup_lat != null &&
    r.pickup_lng != null
      ? `<a target="_blank"
          rel="noopener noreferrer"
          href="https://map.kakao.com/link/map/출발지,${Number(r.pickup_lat)},${Number(r.pickup_lng)}">
          출발지 지도
        </a>`
      : "";

  const destinationMap =
    r.destination_lat != null &&
    r.destination_lng != null
      ? `<a target="_blank"
          rel="noopener noreferrer"
          href="https://map.kakao.com/link/map/목적지,${Number(r.destination_lat)},${Number(r.destination_lng)}">
          목적지 지도
        </a>`
      : "";

  const expired =
    r.status === "대기" &&
    Date.parse(r.deadline) <= Date.now();

  const active =
    r.status === "대기" && !expired;

  const futureConfirmed=r.status==="확정"&&Date.parse(r.starts)>Date.now();
  const startedConfirmed=r.status==="확정"&&Date.parse(r.starts)<=Date.now();
  const status =
    expired ? "응답 기한 경과" : r.status;

  const validId =
    uuidPattern.test(r.id);

  const actions = active && validId ? `
    <p style="color:#dc2626;font-weight:bold">
      ${esc(remainingText(r.deadline))}
    </p>

    <div style="
      display:flex;
      gap:10px;
      margin-top:16px;
    ">
      <button
        type="button"
        data-decision
        ${deciding ? "disabled" : ""}
        style="
          flex:1;
          padding:14px;
          background:#16a34a;
          color:white;
          border:0;
          border-radius:8px;
          font-weight:bold;
        "
        onclick="decide('${r.id}','확정')">
        예약 확정
      </button>

      <button
        type="button"
        data-decision
        ${deciding ? "disabled" : ""}
        style="
          flex:1;
          padding:14px;
          background:#dc2626;
          color:white;
          border:0;
          border-radius:8px;
          font-weight:bold;
        "
        onclick="decide('${r.id}','거절')">
        예약 거절
      </button>
    </div>
  ` : (futureConfirmed && validId ? `<button type="button" data-decision ${deciding ? "disabled" : ""} onclick="decide('${r.id}','취소')">예약 취소</button>` : (startedConfirmed && validId ? `<button type="button" data-decision ${deciding ? "disabled" : ""} onclick="decide('${r.id}','완료')">운행 완료</button>` : ""));

  return `
    <div class="item">
      <span class="pill">${esc(status)}</span>

      <p><b>${esc(serviceName(r.service))}</b></p>

      <p><b>출발지:</b> ${esc(r.pickup)}</p>
      <p>${esc(r.pickup_detail)}</p>
      <p>${pickupMap}</p>

      <p><b>목적지:</b> ${esc(r.destination)}</p>
      <p>${destinationMap}</p>

      <p>${esc(r.customer)} · ${esc(r.phone)}</p>
      <p>탑승 인원: ${esc(r.people)}명</p>

      <p>
        ${r.mode === "now"
          ? "즉시 예약"
          : "시간 예약"}
      </p>

      <p>${fmt(r.starts)}</p>
      <p>예상 이용 시간: ${esc(r.duration)}분</p>
      <p>응답 기한: ${fmt(r.deadline)}</p>

      ${actions}
    </div>
  `;
}

async function loadBookings() {
  confirmedStarts.clear();
  if (!db || !admin || !driver) return;

  const { data, error } = await db
    .from("taxi_test_bookings")
    .select(
      "id,pickup,pickup_detail,destination," +
      "customer,phone,people,starts,duration," +
      "mode,service,status,deadline," +
      "pickup_lat,pickup_lng," +
      "destination_lat,destination_lng"
    )
    .order("created", { ascending: false })
    .limit(100);

  if (!driver || !admin) return;

  if (error) {
    $("pending").textContent =
      "테스트 예약 조회 실패: " + error.message;

    $("history").textContent = "";

    return;
  }

  const rows = data || [];
  for(const r of rows)if(r.status==="확정"&&Number.isFinite(Date.parse(r.starts)))confirmedStarts.set(r.id,Date.parse(r.starts));

  $("pending").innerHTML = rows
    .filter(r =>
      r.status === "대기" &&
      Date.parse(r.deadline) > Date.now()
    )
    .map(card).join("") ||
    "신규 요청이 없습니다.";

  $("history").innerHTML = rows
    .filter(r =>
      r.status !== "대기" ||
      Date.parse(r.deadline) <= Date.now()
    )
    .map(card).join("") ||
    "처리 내역이 없습니다.";
}

async function decide(id, action) {
  if (!db || !admin || !driver ||
      deciding || configBusy) {
    return;
  }

  if (!uuidPattern.test(id) ||
      !["확정", "거절", "취소", "완료"].includes(action)) {
    return toast("잘못된 처리 요청입니다.");
  }

  if(action==="취소"&&!(confirmedStarts.get(id)>Date.now())) return toast("이용 시간이 지나지 않은 확정 예약만 취소할 수 있습니다.");
  if(action==="완료"&&!(confirmedStarts.get(id)<=Date.now())) return toast("시작한 확정 운행만 완료할 수 있습니다.");
  const confirmText=action==="취소" ? "확정된 예약을 취소하시겠습니까? 취소하면 해당 시간을 다시 사용할 수 있습니다." : `이 예약을 ${action}하시겠습니까?`;
  if (!confirm(confirmText)) {
    return;
  }

  deciding = true;

  document.querySelectorAll(
    "[data-decision]"
  ).forEach(b => b.disabled = true);

  try {
    if (!(await checkAdmin())) {
      throw Error("관리자 인증이 필요합니다.");
    }

    const data = await invokeTest(
      "taxi-test-decide",
      {
        id,
        action
      }
    );

    if (
      data.booking?.id !== id ||
      data.booking?.status !== action
    ) {
      throw Error(
        data?.message ||
        "예약 처리 결과를 확인할 수 없습니다."
      );
    }

    toast(
      `테스트 예약 ${action} 완료 · 알림톡 발송 없음`
    );

  } catch (error) {
    toast(error.message);

  } finally {
    deciding = false;

    document.querySelectorAll(
      "[data-decision]"
    ).forEach(b => b.disabled = false);

    await loadBookings();
  }
}

$("form").onsubmit = async e => {
  e.preventDefault();

  if (loading) return;

  if (currentBooking?.status === "대기") {
    return toast("현재 예약의 응답을 기다려 주세요.");
  }

  if (!db || !admin) {
    return toast("테스트 관리자 로그인이 필요합니다.");
  }

  if (bookingBlock() || configBusy) {
    return toast(
      bookingBlock() || "설정 확인 중입니다."
    );
  }

  const pickup = window.previewCoords;
  const destination = window.destinationCoords;

  if (!pickup ||
      !Number.isFinite(pickup.lat) ||
      !Number.isFinite(pickup.lng)) {
    return toast("지도 또는 검색으로 출발지를 지정하세요.");
  }

  if (!destination ||
      !Number.isFinite(destination.lat) ||
      !Number.isFinite(destination.lng)) {
    return toast("목적지를 검색한 후 결과를 선택하세요.");
  }

  if(!durations.has(tripDuration())) return toast("예상 운행 시간을 선택하세요.");
  const starts = requestStart();

  if (!Number.isFinite(starts) ||
      (
        mode === "later" &&
        starts <= Date.now() + 15 * 60000
      )) {
    return toast("예약 시간을 확인해 주세요.");
  }

  if(mode==="later"&&(!slotReady()||slotResult.blocked.has($("time").value))){
    void loadSlotAvailability();return toast("예약 가능 시간을 다시 확인해 주세요.");
  }
  const customer = $("name").value.trim();
  const phone = $("phone").value.replace(/\D/g, "");

  if (
    customer !== "테스트 고객" ||
    phone !== "01000000000"
  ) {
    return toast(
      "테스트 고객 / 01000000000만 입력해 주세요."
    );
  }

  const body = {
    pickup: $("from").value.trim(),
    pickup_detail: $("pickupdetail").value.trim(),
    destination: $("to").value.trim(),
    customer,
    phone,
    people: Number($("people").value),
    starts: new Date(starts).toISOString(),
    duration: tripDuration(),
    mode,
    service: selectedService,
    pickup_lat: pickup.lat,
    pickup_lng: pickup.lng,
    destination_lat: destination.lat,
    destination_lng: destination.lng
  };

  loading = true;

  renderSlots();

  try {
    if (!(await checkAdmin())) {
      throw Error("테스트 관리자 인증이 필요합니다.");
    }

    const data = await invokeTest(
      "taxi-test-request",
      body
    );

    if (
      !uuidPattern.test(data.booking?.id || "") ||
      !uuidPattern.test(data.booking?.token || "") ||
      data.booking?.status !== "대기" ||
      !Number.isFinite(
        Date.parse(data.booking?.deadline)
      )
    ) {
      throw Error(
        "예약 접수 후 확인 정보를 받지 못했습니다. 기사님 관리에서 접수 내역을 확인하세요."
      );
    }

    currentBooking = {
      ...body,
      id: data.booking.id,
      token: data.booking.token,
      status: data.booking.status,
      deadline: data.booking.deadline,
      connectionMessage: ""
    };

    renderCustomerResult();

    toast("테스트 예약 접수 완료");

    $("mine").scrollIntoView({
      behavior: "smooth"
    });

  } catch (error) {
    toast(error.message);

  } finally {
    loading = false;

    renderSlots();
  }

  if (currentBooking?.status === "대기") {
    await checkBookingResult();
  }
};

function setOpen() {
  if (
    driver &&
    admin &&
    settings &&
    !configBusy &&
    !deciding &&
    !loading
  ) {
    return configRequest({
      action: "set_open",
      enabled: !settings.is_open
    });
  }
}

function savePhone() {
  if (
    driver &&
    admin &&
    settings &&
    !configBusy &&
    !deciding &&
    !loading
  ) {
    return configRequest({
      action: "set_phone",
      phone: $("driverPhone").value
    });
  }
}

function toggleService(service) {
  if (
    driver &&
    admin &&
    settings &&
    !configBusy &&
    !deciding &&
    !loading &&
    Object.prototype.hasOwnProperty.call(
      serviceSettings,
      service
    )
  ) {
    return configRequest({
      action: "set_service",
      service,
      enabled: !serviceSettings[service]
    });
  }
}

function toggleMode(v) {
  if (
    driver &&
    admin &&
    settings &&
    !configBusy &&
    !deciding &&
    !loading &&
    ["now", "later"].includes(v)
  ) {
    return configRequest({
      action: "set_mode",
      mode: v,
      enabled: !(
        v === "now"
          ? settings.allow_now
          : settings.allow_later
      )
    });
  }
}

function loadAffiliateStats() {
  toast("테스트 환경에서는 제휴 기능을 사용하지 않습니다.");
}

async function refresh(manual = false) {
  if (
    deciding ||
    loading ||
    refreshing ||
    configBusy
  ) {
    return;
  }

  refreshing = true;

  try {
    if (admin && (!driver || manual || !settings)) {
      await configRequest();
    }

    if (!driver && mode==="later") void loadSlotAvailability();
    renderSlots();

    if (["대기","확정"].includes(currentBooking?.status)) {
      await checkBookingResult();
    }

    if (driver && admin && !deciding) {
      await loadBookings();
    }

  } finally {
    refreshing = false;
  }
}

async function init() {
  $("day").min = dateStr(new Date());

  $("day").max = dateStr(
    new Date(Date.now() + 30 * 86400000)
  );

  $("day").value = dateStr(new Date());

  document.querySelector("header b").textContent =
    cfg.brand || "춘천콜밴용달";

  renderServices();

  setMode("now");

  $("service").onchange = () =>
    selectService($("service").value);

  $("day").onchange = () => updateTimes();
  $("time").onchange = renderSlots;
  $("tripDuration").onchange=()=>mode==="later"?updateTimes():renderSlots();

  document.querySelectorAll(
    'button[onclick="refresh()"]'
  ).forEach(b => {
    b.onclick = () => refresh(true);
  });

  $("setup").textContent =
    "테스트 서버 연결 중…";

  $("setup").classList.remove("hidden");

  try {
    if (
      cfg.environment !== "test" ||
      cfg.bookingFunction !== "taxi-test-request" ||
      cfg.notificationsEnabled !== false
    ) {
      throw Error("테스트 환경 설정을 확인하세요.");
    }

    const script = document.createElement("script");

    script.src =
      "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4";

    await new Promise((resolve, reject) => {
      script.onload = resolve;

      script.onerror = () =>
        reject(Error("Supabase SDK 연결 실패"));

      document.head.append(script);
    });

    db = window.supabase.createClient(
      cfg.url,
      cfg.key,
      {
        auth: {
          storageKey: "taxi-test-auth-v1",
          persistSession: true,
          storage: window.sessionStorage,
          autoRefreshToken: true,
          detectSessionInUrl: false
        }
      }
    );

    await view(true);
    if(mode==="later")void loadSlotAvailability();
    db.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        sessionStorage.removeItem(viewKey);
        if (admin) {
          admin = false;
          $("driver").classList.add("hidden");
          $("pending").textContent = $("history").textContent = "";
          setTimeout(() => { if (session) location.reload(); }, 0);
        }
      }
    });

    setInterval(() => {
      if (!document.hidden) {
        updateCountdown();
      }
    }, 1000);

    setInterval(() => {
      if (
        !document.hidden &&
        !loading &&
        !deciding &&
        !configBusy
      ) {
        refresh().catch(() => {});
      }
    }, 5000);

    document.addEventListener(
      "visibilitychange",
      () => {
        if (!document.hidden) {
          updateCountdown();

          refresh(true).catch(() => {});
        }
      }
    );

  } catch (error) {
    db = null;
    admin = false;
    settings = null;
    serviceSettings = {};

    $("setup").textContent =
      "테스트 서버 연결 실패: " + error.message;

    renderSlots();
  }
}

init();
