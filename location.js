
(() => {
  "use strict";

  const el = id => document.getElementById(id);

  const status = text => {
    el("mapstatus").textContent = text;
  };

  let map, geo, places;
  let marker, accuracyCircle;
  let seq = 0;
  let gpsSeq = 0;
  let fromSearchSeq = 0;
  let toSearchSeq = 0;
  let selected = false;
  let manual = false;
  let pickupLabel = null;
  let gpsAccuracy = null;

  window.previewCoords = null;
  window.destinationCoords = null;

  function clearAccuracy() {
    gpsAccuracy = null;

    if (accuracyCircle) {
      accuracyCircle.setMap(null);
      accuracyCircle = null;
    }
  }

  function positionMessage() {
    if (gpsAccuracy !== null) {
      const accuracy = Math.round(gpsAccuracy);

      return "GPS 예상 오차 약 " + accuracy + "m · " +
        (accuracy > 50
          ? "지도에서 탑승 위치를 조정해 주세요."
          : "탑승 위치가 맞는지 확인해 주세요.");
    }

    return "탑승 위치 확인 · 지도를 움직여 조정할 수 있어요.";
  }

  function resolve() {
    if (!map || !geo || !selected || manual) return;

    const p = map.getCenter();
    const lat = p.getLat();
    const lng = p.getLng();
    const ticket = ++seq;

    window.previewCoords = { lat, lng };

    if (!marker) {
      marker = new kakao.maps.Marker({
        map: map,
        position: p
      });
    } else {
      marker.setPosition(p);
      marker.setMap(map);
    }

    if (pickupLabel) {
      el("from").value = pickupLabel;
      status(positionMessage());
      return;
    }

    el("from").value =
      lat.toFixed(6) + ", " + lng.toFixed(6);

    status(positionMessage());

    geo.coord2Address(lng, lat, (r, s) => {
      if (ticket !== seq || manual) return;

      if (
        s === kakao.maps.services.Status.OK &&
        r && r.length
      ) {
        el("from").value =
          r[0].road_address?.address_name ||
          r[0].address?.address_name ||
          el("from").value;

        status(positionMessage());
      } else {
        status(
          "주소 확인 실패 · 지도 좌표를 사용합니다. " +
          positionMessage()
        );
      }
    });
  }

  function drawAccuracy() {
    if (!map || gpsAccuracy === null) return;

    if (accuracyCircle) {
      accuracyCircle.setMap(null);
    }

    accuracyCircle = new kakao.maps.Circle({
      center: map.getCenter(),
      radius: gpsAccuracy,
      strokeWeight: 1,
      strokeColor: "#2563eb",
      strokeOpacity: 0.5,
      fillColor: "#60a5fa",
      fillOpacity: 0.15
    });

    accuracyCircle.setMap(map);
  }

  function point(lat, lng, accuracy = null, label = null) {
    if (!Number.isFinite(lat) ||
        !Number.isFinite(lng)) return;

    selected = true;
    manual = false;
    ++seq;
    pickupLabel = label;

    clearAccuracy();

    gpsAccuracy =
      Number.isFinite(accuracy) && accuracy >= 0
        ? accuracy
        : null;

    window.previewCoords = { lat, lng };

    if (map) {
      map.setCenter(new kakao.maps.LatLng(lat, lng));
      drawAccuracy();
      resolve();
    } else {
      el("from").value =
        pickupLabel || (lat.toFixed(6) + ", " + lng.toFixed(6));

      status(positionMessage());
    }
  }

  function locate() {
    if (!navigator.geolocation) {
      status("위치 기능 미지원 · 주소를 직접 입력하세요.");
      return;
    }

    const ticket = ++gpsSeq;

    fromSearchSeq++;
    el("fromplaces").replaceChildren();

    status("현재 위치 확인 중…");

    navigator.geolocation.getCurrentPosition(
      p => {
        if (ticket !== gpsSeq) return;

        point(
          p.coords.latitude,
          p.coords.longitude,
          p.coords.accuracy
        );
      },

      error => {
        if (ticket !== gpsSeq) return;

        if (error.code === 1) {
          status(
            "위치 권한이 차단되었습니다. " +
            "브라우저 설정에서 허용하거나 주소를 검색하세요."
          );
        } else {
          status(
            "현재 위치 확인 실패 · 주소를 검색하거나 직접 입력하세요."
          );
        }
      },

      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
      }
    );
  }

  el("gps").onclick = locate;

  el("from").addEventListener("input", () => {
    seq++;
    gpsSeq++;
    fromSearchSeq++;

    selected = false;
    manual = true;
    pickupLabel = null;

    window.previewCoords = null;

    clearAccuracy();

    if (marker) marker.setMap(null);

    el("fromplaces").replaceChildren();

    status("주소 직접 입력 중 · 검색하면 위치를 지정할 수 있어요.");
  });

  el("to").addEventListener("input", () => {
    toSearchSeq++;
    window.destinationCoords = null;
    el("places").replaceChildren();
  });

  function search(input, boxid, from) {
    const q = el(input).value.trim();
    const box = el(boxid);

    if (!q) {
      box.textContent = "검색어를 입력해 주세요.";
      return;
    }

    if (!places || !geo) {
      box.textContent =
        "지도 연결 후 검색할 수 있습니다.";
      return;
    }

    if (from) gpsSeq++;

    const ticket = from
      ? ++fromSearchSeq
      : ++toSearchSeq;

    const isCurrent = () =>
      ticket === (from ? fromSearchSeq : toSearchSeq);

    box.textContent = "검색 중…";

    const show = (r, s) => {
      if (!isCurrent()) return;

      box.replaceChildren();

      if (
        s !== kakao.maps.services.Status.OK ||
        !r || !r.length
      ) {
        box.textContent =
          "검색 결과 없음 · 주소를 직접 입력하세요.";
        return;
      }

      r.slice(0, 5).forEach(x => {
        const lat = Number(x.y);
        const lng = Number(x.x);

        if (!Number.isFinite(lat) ||
            !Number.isFinite(lng)) return;

        const name = x.place_name || "";

        const address =
          x.road_address_name ||
          x.road_address?.address_name ||
          x.address_name ||
          x.address?.address_name ||
          "";

        const label = [...new Set(
          [name, address].filter(Boolean)
        )].join(" · ");

        const b = document.createElement("button");

        b.type = "button";
        b.className = "alt";

        b.style.cssText =
          "display:block;width:100%;margin:5px 0;" +
          "text-align:left;padding:12px;";

        b.textContent = label;

        b.onclick = () => {
          if (!isCurrent()) return;

          if (from) {
            gpsSeq++;
            fromSearchSeq++;

            point(lat, lng, null, label);
          } else {
            toSearchSeq++;

            el(input).value = label;

            window.destinationCoords = {
              lat,
              lng
            };
          }

          box.replaceChildren();
        };

        box.append(b);
      });
    };

    places.keywordSearch(q, (r, s) => {
      if (!isCurrent()) return;

      if (s === kakao.maps.services.Status.OK) {
        show(r, s);
      } else {
        geo.addressSearch(q, show);
      }
    });
  }

  el("searchfrom").onclick = () =>
    search("from", "fromplaces", true);

  el("searchplace").onclick = () =>
    search("to", "places", false);

  const script = document.createElement("script");

  script.src =
    "https://dapi.kakao.com/v2/maps/sdk.js" +
    "?appkey=6914583ab557e157c0f3d961305b9ac3" +
    "&libraries=services&autoload=false";

  script.onload = () => {
    if (!window.kakao?.maps?.load) {
      status("지도 연결 실패 · 주소 직접 입력 가능");
      return;
    }

    kakao.maps.load(() => {
      try {
        el("mapwrap").hidden = false;

        const c = window.previewCoords;

        map = new kakao.maps.Map(
          el("pickupmap"),
          {
            center: new kakao.maps.LatLng(
              c?.lat ?? 37.8813,
              c?.lng ?? 127.7298
            ),
            level: 3
          }
        );

        geo = new kakao.maps.services.Geocoder();
        places = new kakao.maps.services.Places();

        kakao.maps.event.addListener(
          map,
          "dragstart",
          () => {
            gpsSeq++;
            seq++;
            fromSearchSeq++;

            selected = true;
            manual = false;
            pickupLabel = null;

            window.previewCoords = null;

            clearAccuracy();
            el("fromplaces").replaceChildren();

            status("탑승 위치 조정 중…");
          }
        );

        kakao.maps.event.addListener(
          map,
          "idle",
          () => {
            if (!manual && selected) resolve();
          }
        );

        kakao.maps.event.addListener(
          map,
          "click",
          e => {
            gpsSeq++;
            fromSearchSeq++;

            el("fromplaces").replaceChildren();

            point(
              e.latLng.getLat(),
              e.latLng.getLng()
            );
          }
        );

        if (c) {
          point(c.lat, c.lng, gpsAccuracy, pickupLabel);
        }

      } catch (error) {
        status("지도 초기화 실패 · 주소 직접 입력 가능");
      }
    });
  };

  script.onerror = () => {
    status("지도 연결 실패 · 주소 직접 입력 가능");
  };

  document.head.append(script);

  let asked = false;

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      entries => {
        if (
          !asked &&
          entries.some(e => e.isIntersecting)
        ) {
          asked = true;
          observer.disconnect();

          if (!manual && !selected) locate();
        }
      },
      { threshold: 0.15 }
    );

    observer.observe(el("booking"));
  }
})();
