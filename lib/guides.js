// Sibling guides sold beside 652 and Азбука. Plan ids are slug-prefixed so they
// never collide with pdf / print / komplet / bf or azbuka-pdf.
// Prices live only in GUIDES below. Uzhina PDF 399 and print 599 are proposals;
// the bundle is 699. Change the numbers here — checkout, Alekston and the pixel
// all read this list. Regenerate the landing pages so the embedded config matches.
// Catalog product ids are NOT hardcoded: Alekston's public token (POST /api/v1/orders)
// cannot create products. Create them in the logged-in app, then set the env vars.
// Until an id is set, orders go out with the full product name and no productId
// (noDefaultProduct), so they are not booked as 652.
const { cleanLanding, denarLabel } = require("./orders");

const DELIVERY = 170;
const SITE = "https://svetnadecata.com";

const VARIANTS = {
  pdf: { key: "pdf", name: "PDF", alekston: "Само PDF", physical: false, digital: true },
  print: { key: "print", name: "Печатена", alekston: "Печатена верзија", physical: true, digital: false },
  komplet: { key: "komplet", name: "PDF + Печатена", alekston: "Дигитална + печатена", physical: true, digital: true }
};

// Upload allow-list. uzhina.pdf is accepted before that landing exists.
const PDF_KEYS = [
  "meni-1-3.pdf",
  "semejno-meni.pdf",
  "zbogum-peleni.pdf",
  "igri-doma.pdf",
  "uzhina.pdf"
];

const BLOB_HOST = "https://axnyvclgzhkyx3k6.private.blob.vercel-storage.com/";

const GUIDES = [
  {
    slug: "meni-1-3",
    title: "Мени за мало дете",
    prices: { pdf: 599, print: 999, komplet: 999 },
    compareAt: { komplet: 1299 }
  },
  {
    slug: "semejno-meni",
    title: "Што да зготвам денес?",
    prices: { pdf: 599, print: 999, komplet: 999 },
    compareAt: { komplet: 1299 }
  },
  {
    slug: "zbogum-peleni",
    title: "Збогум пелени",
    prices: { pdf: 399, print: 699, komplet: 799 },
    compareAt: {}
  },
  {
    slug: "igri-doma",
    title: "Што да правиме денес?",
    prices: { pdf: 499, print: 749, komplet: 899 },
    compareAt: { komplet: 1248 }
  },
  {
    slug: "uzhina",
    title: "200 комбинации за ужина",
    prices: { pdf: 399, print: 599, komplet: 699 },
    compareAt: {}
  }
];

function guideBySlug(slug) {
  const key = String(slug || "").trim();
  return GUIDES.find((guide) => guide.slug === key) || null;
}

function planId(guide, variantKey) {
  return guide.slug + "-" + variantKey;
}

function envName(slug, variantKey) {
  return "ALEKSTON_PRODUCT_" + String(slug).toUpperCase().replace(/-/g, "_") + "_" + String(variantKey).toUpperCase();
}

function alekstonProductId(guide, variantKey) {
  return String(process.env[envName(guide.slug, variantKey)] || "").trim();
}

function planOf(guide, variantKey) {
  const variant = VARIANTS[variantKey];
  if (!guide || !variant) return null;
  const price = guide.prices[variantKey];
  const compareAt = guide.compareAt && guide.compareAt[variantKey];
  return {
    id: planId(guide, variantKey),
    key: variantKey,
    name: variant.name,
    alekston: variant.alekston,
    price: price,
    amount: price * 100,
    label: denarLabel(price),
    compareAt: compareAt && compareAt > price ? compareAt : 0,
    physical: variant.physical,
    digital: variant.digital,
    stripeName: guide.title + " — " + variant.name,
    alekstonName: guide.title + " — " + variant.alekston
  };
}

function planById(id) {
  const text = String(id || "");
  for (const guide of GUIDES) {
    const prefix = guide.slug + "-";
    if (!text.startsWith(prefix)) continue;
    const plan = planOf(guide, text.slice(prefix.length));
    if (plan) return { guide: guide, plan: plan };
  }
  return null;
}

function blobFor(guide) {
  return {
    key: guide.slug + ".pdf",
    filename: guide.slug + ".pdf",
    url: BLOB_HOST + guide.slug + ".pdf"
  };
}

function pdfKeyAllowed(pathname) {
  const key = String(pathname || "").replace(/^\/+/, "");
  return PDF_KEYS.indexOf(key) === -1 ? "" : key;
}

function clientConfig(guide) {
  const plans = {};
  for (const key of Object.keys(VARIANTS)) {
    const plan = planOf(guide, key);
    plans[key] = {
      id: plan.id,
      name: plan.name,
      price: plan.price,
      label: plan.label,
      compareAt: plan.compareAt,
      physical: plan.physical,
      digital: plan.digital
    };
  }
  return {
    slug: guide.slug,
    title: guide.title,
    delivery: DELIVERY,
    plans: plans
  };
}

function orderNotice(plan, payment) {
  const door = payment === "door";
  const delivery = "Достава " + DELIVERY + " ден. (ја плаќаш на курирот).";
  if (plan.key === "pdf") {
    return "По уплатата со картичка добиваш потврда и линк за симнување на е-пошта. Линкот останува активен.";
  }
  if (plan.key === "komplet" && door) {
    return "Плаќање на врата: " + plan.label + " + " + DELIVERY + " ден. достава. Линкот за PDF стигнува кога ќе ја подигнеш пратката.";
  }
  if (plan.key === "komplet") {
    return "Линкот за симнување е во потврдата на е-пошта. Печатената верзија се праќа на адреса. " + delivery;
  }
  if (door) {
    return "Плаќање на врата, при подигнување на пратката. " + delivery;
  }
  return "Печатената верзија се праќа на адреса. " + delivery;
}

function clean(value, max) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function parseGuideOrder(body, mode) {
  const guide = guideBySlug(body && body.slug);
  if (!guide) return { error: "Избери водич." };
  const plan = planOf(guide, body && body.plan);
  if (!plan) return { error: "Избери пакет." };
  if (mode === "door" && plan.key === "pdf") {
    return { error: "Дигиталната верзија се плаќа само со картичка." };
  }
  if (body && (body.hp_leave_blank || body.hp_web)) return { error: "ignored", ignored: true };
  const order = {
    slug: guide.slug,
    plan: plan.id,
    kind: plan.key,
    planName: plan.name,
    label: plan.label,
    price: plan.price,
    name: clean(body.name, 80),
    phone: clean(body.phone, 30),
    email: clean(body.email, 120),
    city: clean(body.city, 60),
    address: clean(body.address, 160),
    note: clean(body.note, 500)
  };
  if (order.name.length < 3) return { error: "Напиши име и презиме." };
  if (order.phone.replace(/\D/g, "").length < 8) return { error: "Напиши телефон." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.email)) return { error: "Напиши исправна е-пошта." };
  if (plan.physical && (order.city.length < 2 || order.address.length < 4)) {
    return { error: "За печатената верзија ни треба град и адреса." };
  }
  if (!plan.physical) {
    order.city = "";
    order.address = "";
  }
  order.landing = cleanLanding(body.landing);
  return { guide: guide, plan: plan, order: order };
}

function guideOrderPayload(guide, plan, order, payment) {
  const paid = payment === "stripe";
  const productId = alekstonProductId(guide, plan.key);
  const extra = { "Достава": plan.physical ? ("+" + DELIVERY + " ден.") : "" };
  if (plan.compareAt) {
    extra["Понуда"] = "Лансирање";
    extra["Редовна цена"] = denarLabel(plan.compareAt);
  }
  const landing = order.landing || null;
  if (landing) {
    ["utm_medium", "utm_content", "utm_term", "fbclid"].forEach((key) => {
      if (landing[key]) extra[key] = landing[key];
    });
  }
  return Object.assign({}, order, {
    productTitle: guide.title,
    alekstonProductName: plan.alekstonName,
    alekstonProductLabel: plan.alekstonName,
    productId: productId,
    noDefaultProduct: true,
    contentName: plan.alekstonName,
    contentId: plan.id,
    digital: plan.digital,
    sourceUrl: SITE + "/" + guide.slug,
    back: "/" + guide.slug,
    printer: plan.physical ? "Ваша печатница" : "",
    paymentLabel: paid ? "Платено со Stripe" : "На врата",
    paymentMethod: paid ? "STRIPE" : "DOOR",
    notice: orderNotice(plan, payment),
    paid: paid,
    extraFields: extra
  });
}

function isGuideSession(session) {
  const meta = (session && session.metadata) || {};
  return Boolean(guideBySlug(meta.product) && planById(meta.plan));
}

function landingFromMeta(meta) {
  let parsed = null;
  try { parsed = JSON.parse(meta.landing || "null"); } catch (error) { parsed = null; }
  const landing = Object.assign({}, parsed || {});
  const map = [
    ["l_path", "path"],
    ["l_us", "utm_source"],
    ["l_um", "utm_medium"],
    ["l_uc", "utm_campaign"],
    ["l_uct", "utm_content"],
    ["l_ut", "utm_term"],
    ["l_fb", "fbclid"]
  ];
  map.forEach((pair) => {
    if (!landing[pair[1]] && meta[pair[0]]) landing[pair[1]] = meta[pair[0]];
  });
  if (!landing.host) landing.host = "svetnadecata.com";
  return cleanLanding(landing);
}

function payloadFromGuideSession(session) {
  if (!session || session.payment_status !== "paid") return null;
  const meta = session.metadata || {};
  const found = planById(meta.plan);
  const guide = guideBySlug(meta.product);
  if (!found || !guide || found.guide.slug !== guide.slug) return null;
  const plan = found.plan;
  const email = session.customer_email || (session.customer_details && session.customer_details.email) || "";
  const paidPrice = session.amount_total != null ? Math.round(Number(session.amount_total) / 100) : plan.price;
  const order = {
    slug: guide.slug,
    plan: plan.id,
    kind: plan.key,
    planName: plan.name,
    label: denarLabel(paidPrice),
    price: paidPrice,
    name: meta.customer_name || (session.customer_details && session.customer_details.name) || "",
    phone: meta.phone || (session.customer_details && session.customer_details.phone) || "",
    email: email,
    city: meta.city || "",
    address: meta.address || (plan.physical ? "" : "Дигитална нарачка"),
    note: meta.note || "",
    landing: landingFromMeta(meta),
    externalId: session.id
  };
  return guideOrderPayload(guide, plan, order, "stripe");
}

function sessionView(session) {
  const payload = payloadFromGuideSession(session);
  if (!payload) return null;
  return {
    paid: true,
    id: payload.plan,
    plan: payload.plan,
    kind: payload.kind,
    name: payload.planName,
    product: payload.slug,
    productTitle: payload.productTitle,
    contentName: payload.contentName,
    contentId: payload.contentId,
    label: payload.label,
    price: payload.price,
    buyer: String(payload.name || "").split(" ")[0] || "",
    eventId: "stripe-" + session.id,
    digital: payload.digital,
    back: payload.back
  };
}

// COD mailer: a delivered door order for one of these books, komplet only.
function matchGuideText(text) {
  const hay = String(text || "");
  for (const guide of GUIDES) {
    if (hay.indexOf(guide.title) !== -1 || hay.indexOf(guide.slug) !== -1) return guide;
  }
  return null;
}

function guideKompletFromOrder(order) {
  const product = String(order && order.productName || "");
  const fields = order && order.fields;
  let paket = "";
  if (fields && !Array.isArray(fields) && typeof fields === "object") {
    paket = [fields["Пакет"], fields["Производ"]].filter(Boolean).join("\n");
  }
  const blob = product + "\n" + paket;
  const guide = matchGuideText(blob);
  if (!guide) return null;
  const komplet = /Дигитална \+ печатена/.test(blob) || /PDF \+ Печатена/.test(blob);
  if (!komplet) return null;
  return guide;
}

module.exports = {
  DELIVERY,
  SITE,
  VARIANTS,
  PDF_KEYS,
  BLOB_HOST,
  GUIDES,
  guideBySlug,
  planOf,
  planById,
  planId,
  envName,
  alekstonProductId,
  blobFor,
  pdfKeyAllowed,
  clientConfig,
  orderNotice,
  parseGuideOrder,
  guideOrderPayload,
  isGuideSession,
  payloadFromGuideSession,
  sessionView,
  matchGuideText,
  guideKompletFromOrder
};
