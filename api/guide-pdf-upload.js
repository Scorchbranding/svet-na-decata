// Admin upload of a guide PDF straight to the private Vercel Blob.
// The browser asks for a client token, then PUTs the file to Vercel (6–25 MB),
// so the bytes never pass through this function's body limit.
// Auth: Authorization: Bearer PDF_ADMIN_SECRET, same as /api/pdf-link.
const { json, readBody } = require("../lib/orders");
const { authorizedBearer } = require("../lib/pdf-tokens");
const { pdfKeyAllowed } = require("../lib/guides");
const { handleUpload } = require("@vercel/blob/client");

const MAX_BYTES = 40 * 1024 * 1024;

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Методот не е дозволен." });
  res.setHeader("Cache-Control", "private, no-store");
  if (!process.env.PDF_ADMIN_SECRET || !process.env.BLOB_READ_WRITE_TOKEN) {
    return json(res, 503, { error: "Качувањето сè уште не е вклучено." });
  }
  if (!authorizedBearer(req.headers && req.headers.authorization, process.env.PDF_ADMIN_SECRET)) {
    return json(res, 401, { error: "Лозинката не е точна." });
  }
  try {
    const body = await readBody(req);
    const result = await handleUpload({
      body: body,
      request: req,
      token: process.env.BLOB_READ_WRITE_TOKEN,
      onBeforeGenerateToken: async (pathname) => {
        const key = pdfKeyAllowed(pathname);
        if (!key) {
          const error = new Error("Одбери еден од PDF-клучевите.");
          error.statusCode = 400;
          throw error;
        }
        return {
          allowedContentTypes: ["application/pdf"],
          maximumSizeInBytes: MAX_BYTES,
          addRandomSuffix: false,
          allowOverwrite: true,
          access: "private",
          validUntil: Date.now() + 60 * 60 * 1000
        };
      }
    });
    if (result && result.clientToken) {
      const parts = String(result.clientToken).split("_");
      result.storeId = parts[3] || "";
    }
    return json(res, 200, result);
  } catch (error) {
    const message = error && error.message ? error.message : "Качувањето не тргна.";
    return json(res, error.statusCode || 400, { error: message });
  }
};
