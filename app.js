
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
  if (k === "general") return "일반 예약";
  return serviceInfo[k]?.[0] || k;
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
    (mode === "later" &&
      s <= Date.now() + 15 * 60000);

  $("slotmsg").classList.toggle(
    "hidden", !invalid
  );

  $("slotmsg").textContent =
    "이용 가능한 날짜와 시간을 선택해 주세요.";

  $("submit").disabled =
    !db || !admin || loading || invalid;
}

function updateTimes() {
  const old = $("time").value;

  $("time").replaceChildren();

  for (let m = 0; m < 1440; m += 10) {
    const t =
      String(Math.floor(m / 60)).padStart(2, "0") +
      ":" +
      String(m % 60).padStart(2, "0");

    const value = Date.parse(
      $("day").value + "T" + t + ":00+09:00"
    );

    if (value > Date.now() + 15 * 60000) {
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
  mode = v === "later" ? "later" : "now";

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
  const keys = Object.keys(serviceInfo);

  $("serviceCards").innerHTML = keys.map(k => `
    <button
      type="button"
      aria-pressed="${k === selectedService}"
      onclick="selectService('${k}',true)">
      <span>${serviceInfo[k][1]}</span>
      ${serviceInfo[k][0]}
      <small>예약 문의</small>
    </button>
  `).join("");

  $("service").innerHTML = keys.map(k => `
    <option value="${k}">
      ${serviceInfo[k][0]}
    </option>
  `).join("");

  $("service").value = selectedService;
  $("service").disabled = false;

  $("serviceHelp").textContent =
    "테스트 예약입니다. 실제 운행은 접수되지 않습니다.";

  const old = $("people").value;
  const cargo = cargoServices.has(selectedService);

  $("peopleLabel").textContent =
    cargo ? "동승 인원" : "탑승 인원";

  $("people").innerHTML =
    (cargo
      ? '<option value="0">동승 없음</option>'
      : "") +
    [1, 2, 3, 4, 5].map(n =>
      `<option value="${n}">${n}명</option>`
    ).join("");

  if ([...$("people").options].some(
    o => o.value === old
  )) {
    $("people").value = old;
  }

  $("nowMode").disabled = false;
  $("laterMode").disabled = false;
}

function selectService(k, scroll = false) {
  if (!serviceInfo[k]) return;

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

  $("closed").classList.add("hidden");

  $("setup").textContent = admin
    ? "테스트 서버 연결 완료 · 알림톡 발송 없음"
    : "테스트 전용 · 기사님 관리에서 로그인하세요.";

  $("setup").classList.remove("hidden");

  renderSlots();
}

async function view() {
  try {
    await checkAdmin();
  } catch (error) {
    admin = false;
    toast(error.message);
  }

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

  renderMember();

  if (driver && admin) {
    $("onoff").textContent =
      "테스트 운영 설정 · 준비 중";

    $("onoff").disabled = true;
    $("driverPhone").disabled = true;

    $("driverServices").textContent =
      "서비스 운영 설정은 다음 단계에서 연결합니다.";

    $("driverModes").textContent =
      "예약 방식 운영 설정은 준비 중입니다.";

    $("affiliateStats").textContent =
      "테스트 환경에서는 제휴 기능을 연결하지 않습니다.";

    await loadBookings();
  }
}

async function toggleView() {
  if (deciding || loading) return;
  driver = !driver;
  await view();
}

async function memberLogin() {
  driver = true;
  await view();
}

async function logout() {
  if (deciding || loading) {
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

  session = null;
  admin = false;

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

  const status =
    expired ? "응답 기한 경과" : r.status;

  const remaining = Math.max(
    0,
    Math.ceil(
      (Date.parse(r.deadline) - Date.now()) / 1000
    )
  );

  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;

  const validId =
    /^[0-9a-f-]{36}$/i.test(r.id);

  const actions = active && validId ? `
    <p style="color:#dc2626;font-weight:bold">
      남은 응답 시간:
      ${minutes}분 ${seconds}초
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
  ` : "";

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
  if (!db || !admin || !driver || deciding) return;

  if (!["확정", "거절"].includes(action)) {
    return toast("잘못된 처리 요청입니다.");
  }

  if (!confirm(`이 예약을 ${action}하시겠습니까?`)) {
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

    const { data, error } =
      await db.functions.invoke(
        "taxi-test-decide",
        {
          body: {
            id,
            action
          },
          headers: {
            Authorization:
              "Bearer " + session.access_token
          }
        }
      );

    if (error) {
      let detail = null;

      try {
        detail = await error.context.json();
      } catch {}

      throw Error(
        detail?.message || error.message
      );
    }

    if (
      !data?.success ||
      data.environment !== "test" ||
      data.booking?.id !== id ||
      data.booking?.status !== action
    ) {
      throw Error(
        data?.message || "예약 처리 결과를 확인할 수 없습니다."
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

  if (!db || !admin) {
    return toast("테스트 관리자 로그인이 필요합니다.");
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

  const starts = requestStart();

  if (!Number.isFinite(starts) ||
      (mode === "later" &&
        starts <= Date.now() + 15 * 60000)) {
    return toast("예약 시간을 확인해 주세요.");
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

  loading = true;
  renderSlots();

  try {
    if (!(await checkAdmin())) {
      throw Error("테스트 관리자 인증이 필요합니다.");
    }

    const body = {
      pickup: $("from").value.trim(),
      pickup_detail: $("pickupdetail").value.trim(),
      destination: $("to").value.trim(),
      customer,
      phone,
      people: Number($("people").value),
      starts: new Date(starts).toISOString(),
      duration: 60,
      mode: mode,
      service: selectedService,
      pickup_lat: pickup.lat,
      pickup_lng: pickup.lng,
      destination_lat: destination.lat,
      destination_lng: destination.lng
    };

    const { data, error } =
      await db.functions.invoke(
        "taxi-test-request",
        {
          body,
          headers: {
            Authorization:
              "Bearer " + session.access_token
          }
        }
      );

    if (error) {
      let detail = null;

      try {
        detail = await error.context.json();
      } catch {}

      throw Error(
        detail?.message || error.message
      );
    }

    if (!data?.success ||
        data.environment !== "test") {
      throw Error(
        data?.message || "테스트 예약 접수 실패"
      );
    }

    $("mine").innerHTML = `
      <div class="item">
        <span class="pill">대기</span>
        <p><b>테스트 예약 접수 완료</b></p>
        <p>${esc(body.pickup)}</p>
        <p>→ ${esc(body.destination)}</p>

        <p>출발지 좌표:
          ${pickup.lat.toFixed(6)},
          ${pickup.lng.toFixed(6)}
        </p>

        <p>목적지 좌표:
          ${destination.lat.toFixed(6)},
          ${destination.lng.toFixed(6)}
        </p>

        <p>예약 번호: ${esc(data.booking.id)}</p>
        <p>응답 기한: ${fmt(data.booking.deadline)}</p>
        <p>알림톡 발송 없음</p>
      </div>
    `;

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
};

function setOpen() {
  toast("테스트 운영 설정은 준비 중입니다.");
}

function savePhone() {
  toast("전화번호 저장은 아직 연결하지 않았습니다.");
}

function toggleService() {
  toast("서비스 운영 설정은 준비 중입니다.");
}

function loadAffiliateStats() {
  toast("테스트 환경에서는 제휴 기능을 사용하지 않습니다.");
}

async function refresh() {
  if (deciding || loading) return;

  renderSlots();

  if (driver && admin) {
    await loadBookings();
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

  $("day").onchange = updateTimes;
  $("time").onchange = renderSlots;

  $("setup").textContent =
    "테스트 서버 연결 중…";

  $("setup").classList.remove("hidden");

  try {
    if (cfg.environment !== "test" ||
        cfg.bookingFunction !== "taxi-test-request" ||
        cfg.notificationsEnabled !== false) {
      throw Error("테스트 환경 설정을 확인하세요.");
    }

    const script = document.createElement("script");

    script.src =
      "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";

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
          persistSession: false,
          autoRefreshToken: true,
          detectSessionInUrl: false
        }
      }
    );

    await view();

    setInterval(() => {
      if (
        !document.hidden &&
        !loading &&
        !deciding
      ) {
        refresh().catch(() => {});
      }
    }, 5000);

  } catch (error) {
    db = null;
    admin = false;

    $("setup").textContent =
      "테스트 서버 연결 실패: " + error.message;

    renderSlots();
  }
}

init();
