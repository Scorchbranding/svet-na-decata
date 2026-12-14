const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const { Readable } = require("node:stream");
const { PLANS } = require("../lib/orders");
const { resolveProductId, SVET_PRODUCT_ID } = require("../lib/alekston");
const { codToken, verifyCodToken } = require("../lib/pdf-tokens");
const { classify, downloadLink } = require("../lib/cod-pdf");
const { payloadFromSession } = require("../lib/recordPaid");
const { deliveryPdfBody } = require("../lib/email");
const {
  GUIDES,
  planOf,
  planById,
  envName,
  pdfKeyAllowed,
  clientConfig,
  parseGuideOrder
} = require("../lib/guides");

const RESERVED = new Set(["pdf", "print", "komplet", "bf", "azbuka-pdf"]);

function mockRes() {
  return {
    statusCode: 0,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    end(body) {
      this.raw = body;
      this.json = JSON.parse(body);
    }
  };
}

function mockReq(body, headers) {
  const req = new Readable({ read() {} });
  req.method = "POST";
  req.headers = headers || {};
  req.body = body;
  return req;
}

test("guide plan ids stay clear of 652 and Азбука", () => {
  const ids = [];
  for (const guide of GUIDES) {
    for (const key of ["pdf", "print", "komplet"]) {
      const plan = planOf(guide, key);
      assert.ok(plan.price > 0);
      assert.equal(plan.amount, plan.price * 100);
      assert.ok(!RESERVED.has(plan.id));
      assert.equal(PLANS[plan.id], undefined);
      ids.push(plan.id);
      assert.equal(envName(guide.slug, key), "ALEKSTON_PRODUCT_" + guide.slug.toUpperCase().replace(/-/g, "_") + "_" + key.toUpperCase());
    }
  }
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(planOf(GUIDES[0], "komplet").price, 999);
  assert.equal(planOf(GUIDES[0], "komplet").compareAt, 1299);
  assert.equal(planOf(GUIDES[1], "pdf").price, 599);
  assert.equal(planOf(GUIDES[2], "pdf").price, 399);
  assert.equal(planOf(GUIDES[2], "print").price, 699);
  assert.equal(planOf(GUIDES[2], "komplet").price, 799);
  assert.equal(planOf(GUIDES[3], "pdf").price, 499);
  assert.equal(planOf(GUIDES[3], "print").price, 749);
  assert.equal(planOf(GUIDES[3], "komplet").price, 899);
  const uzhina = GUIDES.find((guide) => guide.slug === "uzhina");
  assert.equal(planOf(uzhina, "pdf").price, 399);
  assert.equal(planOf(uzhina, "print").price, 599);
  assert.equal(planOf(uzhina, "komplet").price, 699);
  assert.equal(planOf(uzhina, "komplet").compareAt, 0);
});

test("parseGuideOrder keeps the catalog price and rejects a PDF paid at the door", () => {
  const bad = parseGuideOrder({ slug: "igri-doma", plan: "pdf", name: "Ана Петровска", phone: "070123456", email: "ana@example.com" }, "door");
  assert.match(bad.error, /картичка/);
  const priced = parseGuideOrder({
    slug: "meni-1-3",
    plan: "komplet",
    price: 1,
    name: "Ана Петровска",
    phone: "070123456",
    email: "ana@example.com",
    city: "Скопје",
    address: "Улица 12"
  }, "door");
  assert.equal(priced.order.price, 999);
  assert.equal(priced.plan.id, "meni-1-3-komplet");
  const short = parseGuideOrder({ slug: "zbogum-peleni", plan: "print", name: "Ан", phone: "123", email: "nope", city: "С", address: "а" }, "stripe");
  assert.ok(short.error);
});

test("COD and Stripe dry-run stay on the guide plan", async () => {
  const order = require("../api/guide-order");
  const checkout = require("../api/guide-checkout");
  const door = mockRes();
  await order(mockReq({
    slug: "semejno-meni",
    plan: "print",
    dryRun: true,
    name: "Ана Петровска",
    phone: "070123456",
    email: "ana@example.com",
    city: "Битола",
    address: "Широк сокак 1",
    price: 1
  }), door);
  assert.equal(door.statusCode, 200);
  assert.equal(door.json.dryRun, true);
  assert.equal(door.json.price, 999);
  assert.equal(door.json.plan, "semejno-meni-print");

  const card = mockRes();
  await checkout(mockReq({
    slug: "igri-doma",
    plan: "pdf",
    dryRun: true,
    origin: "https://svetnadecata.com",
    name: "Ана Петровска",
    phone: "070123456",
    email: "ana@example.com",
    landing: { utm_source: "ig", utm_campaign: "story", fbclid: "IwAR123" }
  }, { origin: "https://svetnadecata.com" }), card);
  assert.equal(card.statusCode, 200);
  assert.equal(card.json.metadata.product, "igri-doma");
  assert.equal(card.json.metadata.plan, "igri-doma-pdf");
  assert.equal(card.json.metadata.site, "svetnadecata");
  assert.equal(card.json.amount, 49900);
  assert.equal(card.json.metadata.l_fb, "IwAR123");
  assert.notEqual(card.json.metadata.plan, "pdf");

  const uzhina = mockRes();
  await checkout(mockReq({
    slug: "uzhina",
    plan: "komplet",
    dryRun: true,
    origin: "https://svetnadecata.com",
    name: "Ана Петровска",
    phone: "070123456",
    email: "ana@example.com",
    city: "Скопје",
    address: "Улица 12",
    price: 1
  }, { origin: "https://svetnadecata.com" }), uzhina);
  assert.equal(uzhina.statusCode, 200);
  assert.equal(uzhina.json.metadata.plan, "uzhina-komplet");
  assert.equal(uzhina.json.metadata.product, "uzhina");
  assert.equal(uzhina.json.amount, 69900);
});

test("a guide order does not inherit the 652 catalog id", () => {
  assert.equal(resolveProductId({}), SVET_PRODUCT_ID);
  assert.equal(resolveProductId({ productId: "", noDefaultProduct: true }), undefined);
  assert.equal(resolveProductId({ productId: "cm-new", noDefaultProduct: true }), "cm-new");
  const previous = process.env.ALEKSTON_PRODUCT_IGRI_DOMA_PDF;
  process.env.ALEKSTON_PRODUCT_IGRI_DOMA_PDF = "cm-igri-pdf";
  const { alekstonProductId } = require("../lib/guides");
  assert.equal(alekstonProductId(GUIDES[3], "pdf"), "cm-igri-pdf");
  if (previous == null) delete process.env.ALEKSTON_PRODUCT_IGRI_DOMA_PDF;
  else process.env.ALEKSTON_PRODUCT_IGRI_DOMA_PDF = previous;
});

test("COD token for a guide PDF does not open the 652 file", () => {
  const secret = "link-secret";
  const id = "cmueorder0001meni00001";
  const plain = codToken(secret, id);
  const scoped = codToken(secret, id, "meni-1-3");
  assert.notEqual(plain, scoped);
  assert.equal(verifyCodToken(secret, id, plain), true);
  assert.equal(verifyCodToken(secret, id, plain, "meni-1-3"), false);
  assert.equal(verifyCodToken(secret, id, scoped, "meni-1-3"), true);
  assert.match(downloadLink(id, secret, "meni-1-3"), /product=meni-1-3/);
  assert.doesNotMatch(downloadLink(id, secret), /product=/);
});

test("delivered guide komplet is mailed its own PDF, 652 komplet is unchanged", () => {
  const base = {
    id: "cmueorder0001meni00001",
    status: "PENDING",
    createdAt: "2026-11-01T10:00:00.000Z",
    customerName: "Ана Петровска",
    fields: { "Плаќање": "На врата", "Е-пошта": "ana@example.com" },
    customFields: { __elsStatus: "испорачана" }
  };
  const komplet = classify(Object.assign({}, base, {
    productName: "Мени за мало дете — Дигитална + печатена"
  }));
  assert.equal(komplet.ok, true);
  assert.equal(komplet.product, "meni-1-3");
  assert.equal(komplet.productTitle, "Мени за мало дете");
  const printed = classify(Object.assign({}, base, {
    id: "cmueorder0001meni00002",
    productName: "Мени за мало дете — Печатена верзија"
  }));
  assert.equal(printed.ok, false);
  const book652 = classify(Object.assign({}, base, {
    id: "cmueorder0001komplet01",
    productName: "652 комбинации — PDF + Печатена",
    fields: { "Пакет": "Дигитална + печатена", "Плаќање": "На врата", "Е-пошта": "ana@example.com" }
  }));
  assert.equal(book652.ok, true);
  assert.equal(book652.product, undefined);
});

test("a paid guide Stripe session is not recorded as 652", () => {
  const guide = payloadFromSession({
    id: "cs_test_guide1",
    payment_status: "paid",
    amount_total: 59900,
    customer_email: "ana@example.com",
    metadata: {
      site: "svetnadecata",
      product: "meni-1-3",
      plan: "meni-1-3-pdf",
      customer_name: "Ана Петровска",
      l_fb: "click-1",
      landing: JSON.stringify({ path: "/meni-1-3", utm_source: "ig" })
    }
  });
  assert.equal(guide.alekstonProductName, "Мени за мало дете — Само PDF");
  assert.equal(guide.contentId, "meni-1-3-pdf");
  assert.equal(guide.price, 599);
  assert.equal(guide.noDefaultProduct, true);
  assert.equal(guide.landing.fbclid, "click-1");
  assert.equal(guide.landing.utm_source, "ig");
  const book = payloadFromSession({
    id: "cs_test_652",
    payment_status: "paid",
    amount_total: 59900,
    customer_email: "ana@example.com",
    metadata: { site: "svetnadecata", plan: "pdf", customer_name: "Ана Петровска" }
  });
  assert.equal(book.alekstonProductName, "652 комбинации — PDF");
  assert.equal(book.noDefaultProduct, undefined);
});

test("delivery mail names the book, and 652 keeps its sentence", () => {
  assert.match(deliveryPdfBody({ name: "Ана", downloadUrl: "https://svetnadecata.com/preuzmi.html" }).text, /Пратката за 652 комбинации е испорачана/);
  assert.match(deliveryPdfBody({ name: "Ана", productTitle: "Збогум пелени", downloadUrl: "https://svetnadecata.com/preuzmi.html" }).text, /Пратката за Збогум пелени е испорачана/);
});

test("upload keys include the four books and the upcoming uzhina file", () => {
  for (const key of ["meni-1-3.pdf", "semejno-meni.pdf", "zbogum-peleni.pdf", "igri-doma.pdf", "uzhina.pdf"]) {
    assert.equal(pdfKeyAllowed(key), key);
  }
  assert.equal(pdfKeyAllowed("../652-kombinacii.pdf"), "");
  assert.equal(pdfKeyAllowed("652-kombinacii.pdf"), "");
});

test("each landing embeds the server price list", () => {
  for (const guide of GUIDES) {
    const html = fs.readFileSync(guide.slug + "/index.html", "utf8");
    const match = html.match(/<script type="application\/json" id="guide-config">([\s\S]*?)<\/script>/);
    assert.ok(match, guide.slug);
    assert.deepEqual(JSON.parse(match[1]), clientConfig(guide));
    assert.equal(html.includes("сготви"), false);
    assert.equal(planById(guide.slug + "-pdf").plan.digital, true);
    assert.equal(planById(guide.slug + "-print").plan.digital, false);
  }
});
