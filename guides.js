(function () {
  var node = document.getElementById("guide-config");
  if (!node) return;
  var guide = JSON.parse(node.textContent);
  var DELIVERY = guide.delivery || 170;
  var selected = "komplet";

  function captureLanding() {
    try {
      var q = new URLSearchParams(location.search);
      var path = "/" + guide.slug;
      var fresh = { host: location.hostname, path: path, url: location.href.slice(0, 400) };
      var hasCampaign = false;
      ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"].forEach(function (key) {
        var value = q.get(key);
        if (value) {
          fresh[key] = value.slice(0, key === "fbclid" ? 450 : 200);
          hasCampaign = true;
        }
      });
      if (document.referrer) fresh.referrer = document.referrer.slice(0, 300);
      var prev = {};
      try { prev = JSON.parse(sessionStorage.getItem("svet_landing") || "{}") || {}; } catch (error) { prev = {}; }
      var stored = hasCampaign ? fresh : Object.assign({}, prev, fresh);
      if (!hasCampaign) {
        ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "referrer"].forEach(function (key) {
          if (prev[key] && !fresh[key]) stored[key] = prev[key];
        });
      }
      stored.host = location.hostname;
      stored.path = path;
      stored.orderPath = path;
      sessionStorage.setItem("svet_landing", JSON.stringify(stored));
    } catch (error) {}
  }

  function landingPayload() {
    var stored = {};
    try { stored = JSON.parse(sessionStorage.getItem("svet_landing") || "{}") || {}; } catch (error) { stored = {}; }
    stored.host = location.hostname;
    stored.path = stored.path || ("/" + guide.slug);
    stored.orderPath = "/" + guide.slug;
    return stored;
  }

  function fmt(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function plan() {
    return guide.plans[selected] || guide.plans.komplet;
  }

  function ship() {
    return Boolean(plan().physical);
  }

  function totalText(item) {
    if (!item.physical) return item.label;
    return fmt(item.price) + " + " + DELIVERY + " достава = " + fmt(item.price + DELIVERY) + " ден.";
  }

  function cookieValue(name) {
    try {
      var match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
      return match ? decodeURIComponent(match[1]) : "";
    } catch (error) { return ""; }
  }

  function paramsFor(item) {
    return {
      content_name: guide.title + " — " + item.name,
      content_ids: [item.id],
      content_type: "product",
      value: item.price,
      currency: "MKD"
    };
  }

  function sendCapi(eventName, params, eventId) {
    try {
      fetch("/api/meta-event", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          eventName: eventName,
          eventId: eventId,
          sourceUrl: location.href,
          fbp: cookieValue("_fbp"),
          fbc: cookieValue("_fbc"),
          customData: params
        }),
        keepalive: true
      }).catch(function () {});
    } catch (error) {}
  }

  function track(eventName, params, eventId) {
    if (typeof fbq === "function") {
      if (eventId) fbq("track", eventName, params, { eventID: eventId });
      else fbq("track", eventName, params);
    }
    if (typeof window.firePixel === "function") window.firePixel(eventName, params, eventId);
    if (eventId && (eventName === "InitiateCheckout" || eventName === "Purchase" || eventName === "AddToCart" || eventName === "ViewContent")) {
      sendCapi(eventName, params, eventId);
    }
  }

  function currentPay() {
    if (!ship()) return "stripe";
    var input = document.querySelector('input[name="pay"]:checked');
    return input ? input.value : "door";
  }

  function showError(message) {
    var box = document.getElementById("form-error");
    if (!box) return;
    if (!message) {
      box.classList.add("hidden");
      box.textContent = "";
      return;
    }
    box.textContent = message;
    box.classList.remove("hidden");
  }

  function updatePayUI() {
    var item = plan();
    var pay = currentPay();
    var door = document.getElementById("pay-door-option");
    var note = document.getElementById("pay-note");
    var submit = document.getElementById("submit-btn");
    var stripeRadio = document.querySelector('input[name="pay"][value="stripe"]');
    var total = totalText(item);
    if (!ship() && stripeRadio) stripeRadio.checked = true;
    if (door) {
      door.classList.toggle("hidden", !ship());
      var doorInput = door.querySelector("input");
      if (doorInput) doorInput.disabled = !ship();
    }
    if (submit) {
      submit.textContent = pay === "stripe"
        ? "Плати со картичка · " + total
        : "Нарачај на врата · " + total;
    }
    if (!note) return;
    if (!ship()) {
      note.textContent = "Дигиталната верзија се плаќа само со картичка. По уплатата на е-пошта стигнува потврда и линк за симнување. Линкот останува активен.";
      return;
    }
    if (pay === "door" && item.digital) {
      note.textContent = "При плаќање на врата, дигиталната верзија се испраќа на твојата е-пошта кога ќе ја подигнеш пратката.";
      return;
    }
    if (pay === "door") {
      note.textContent = "Плаќаш при подигнување на пратката. Доставата е 170 ден.";
      return;
    }
    if (item.digital) {
      note.textContent = "Плаќаш сега со картичка. Кликни за да го симнеш PDF-от, или провери ја е-поштата. Доставата за печатената верзија е 170 ден.";
      return;
    }
    note.textContent = "Плаќаш сега со картичка. Печатената верзија ја праќаме на адреса. Доставата е 170 ден.";
  }

  function applyPlan(key) {
    if (!guide.plans[key]) key = "komplet";
    var comingFromPdf = selected === "pdf" && key !== "pdf";
    selected = key;
    var item = plan();
    document.querySelectorAll("[data-plan]").forEach(function (el) {
      if (el.classList.contains("plan")) {
        el.setAttribute("aria-pressed", el.getAttribute("data-plan") === key ? "true" : "false");
      }
    });
    var name = document.getElementById("summary-name");
    var planName = document.getElementById("summary-plan");
    var price = document.getElementById("summary-price");
    var extra = document.getElementById("summary-extra");
    var barPrice = document.getElementById("bar-price");
    var barName = document.getElementById("bar-name");
    var delivery = document.getElementById("delivery-fields");
    var payMethods = document.getElementById("pay-methods");
    var total = totalText(item);
    if (name) name.textContent = item.name;
    if (planName) planName.textContent = item.name;
    if (price) price.textContent = total;
    if (barPrice) barPrice.textContent = item.physical ? fmt(item.price + DELIVERY) + " ден." : item.label;
    if (barName) barName.textContent = item.name;
    if (extra) {
      extra.textContent = item.physical
        ? "Печатената книга оди на адреса. Достава 170 ден. Може со картичка или на врата."
        : "Само картичка. Нема адреса и нема достава — линкот за PDF стигнува на е-пошта.";
    }
    if (delivery) delivery.classList.toggle("hidden", !item.physical);
    if (payMethods) payMethods.classList.toggle("hidden", !item.physical);
    var city = document.querySelector('[name="city"]');
    var addr = document.querySelector('[name="address"]');
    if (city) city.required = item.physical;
    if (addr) addr.required = item.physical;
    var barBtn = document.getElementById("bar-btn");
    if (barBtn) barBtn.setAttribute("data-plan", key);
    if (comingFromPdf) {
      var doorInput = document.querySelector('#pay-door-option input');
      if (doorInput) doorInput.checked = true;
    }
    updatePayUI();
  }

  captureLanding();

  document.querySelectorAll("[data-plan]").forEach(function (el) {
    el.addEventListener("click", function () {
      applyPlan(el.getAttribute("data-plan"));
      if (el.classList.contains("plan")) {
        var target = document.getElementById("naracka");
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  });

  document.querySelectorAll('input[name="pay"]').forEach(function (input) {
    input.addEventListener("change", updatePayUI);
  });

  var header = document.querySelector(".site-header");
  window.addEventListener("scroll", function () {
    if (header) header.classList.toggle("scrolled", window.scrollY > 8);
  }, { passive: true });
  var year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());

  track("ViewContent", {
    content_name: guide.title,
    content_type: "product",
    content_ids: [guide.slug],
    value: guide.plans.komplet.price,
    currency: "MKD"
  }, "vc-" + guide.slug + "-" + Date.now());

  var initial = "komplet";
  if (location.search.indexOf("payment=cancel") !== -1) {
    try {
      var saved = sessionStorage.getItem("guidePlan:" + guide.slug);
      if (guide.plans[saved]) initial = saved;
    } catch (error) {}
    showError("Плаќањето е откажано. Можеш да пробаш повторно.");
    var checkout = document.getElementById("naracka");
    if (checkout) checkout.scrollIntoView();
  }
  applyPlan(initial);

  var form = document.getElementById("order-form");
  if (!form) return;
  form.addEventListener("input", function () { showError(""); });
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    showError("");
    var honey = form.querySelector('[name="hp_leave_blank"]');
    if (honey && honey.value) return;
    function field(name) {
      var input = form.querySelector('[name="' + name + '"]');
      return input ? input.value.trim() : "";
    }
    var data = {
      name: field("name"),
      phone: field("phone"),
      email: field("email"),
      city: field("city"),
      address: field("address"),
      note: field("note")
    };
    var item = plan();
    if (data.name.length < 3) return showError("Напиши име и презиме.");
    if (data.phone.replace(/\D/g, "").length < 8) return showError("Напиши телефон за да ја потврдиме нарачката.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return showError("Напиши е-пошта — на неа стигнува PDF-от и потврдата.");
    if (!item.physical) {
      data.city = "";
      data.address = "";
    } else if (data.city.length < 2 || data.address.length < 4) {
      return showError("За печатената верзија ни треба град и адреса.");
    }
    var pay = currentPay();
    if (!item.physical && pay !== "stripe") return showError("Дигиталната верзија се плаќа само со картичка.");
    var button = document.getElementById("submit-btn");
    var buttonLabel = button.textContent;
    button.disabled = true;
    button.textContent = pay === "stripe" ? "Се отвора плаќањето..." : "Се испраќа...";
    var eventStamp = item.id + "-" + Date.now();
    var checkoutEventId = "ic-" + eventStamp;
    track("InitiateCheckout", paramsFor(item), checkoutEventId);
    try { sessionStorage.setItem("guidePlan:" + guide.slug, selected); } catch (error) {}

    var payload = {
      slug: guide.slug,
      plan: selected,
      name: data.name,
      phone: data.phone,
      email: data.email,
      city: data.city,
      address: data.address,
      note: data.note,
      origin: location.origin,
      eventId: pay === "door" ? ("door-" + eventStamp) : checkoutEventId,
      landing: landingPayload()
    };
    fetch(pay === "stripe" ? "/api/guide-checkout" : "/api/guide-order", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload)
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (body) {
        return { ok: response.ok, body: body };
      });
    }).then(function (res) {
      if (res.body && res.body.error === "ignored") return;
      if (!res.ok) throw new Error(res.body.error || "Нарачката не помина.");
      if (pay === "stripe") {
        if (!res.body.url) throw new Error("Не добивме линк за плаќање.");
        track("AddToCart", paramsFor(item), "atc-" + eventStamp);
        window.setTimeout(function () { window.location.href = res.body.url; }, 300);
        return;
      }
      track("AddToCart", paramsFor(item), "atc-door-" + eventStamp);
      var eventId = res.body.eventId || ("door-" + eventStamp);
      var purchase = paramsFor(item);
      if (res.body.price) purchase.value = res.body.price;
      track("Purchase", purchase, eventId);
      sessionStorage.setItem("order", JSON.stringify({
        id: item.id,
        kind: selected,
        name: item.name,
        product: guide.slug,
        productTitle: guide.title,
        contentName: purchase.content_name,
        contentId: item.id,
        price: res.body.price || item.price,
        label: res.body.label || item.label,
        buyer: data.name.split(" ")[0],
        pay: "door",
        eventId: eventId,
        back: "/" + guide.slug,
        delivery: DELIVERY
      }));
      sessionStorage.setItem("purchaseSent", eventId);
      window.setTimeout(function () { window.location.href = "/thanks.html"; }, 300);
    }).catch(function (error) {
      button.disabled = false;
      button.textContent = buttonLabel;
      showError(error.message || "Нарачката не помина. Пробај повторно.");
    });
  });
})();
