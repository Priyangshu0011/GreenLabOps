const http = require("node:http");
const { MongoClient } = require("mongodb");

function logEvent(level, event, fields = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: "greenlabops-api",
    event,
    ...fields,
  };
  process.stdout.write(`${JSON.stringify(entry)}\n`);
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

function readJsonBody(request, maxBytes = 4096) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let oversized = false;

    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        oversized = true;
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (oversized) {
        reject(Object.assign(new Error("Request body exceeds 4 KB"), { statusCode: 413 }));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Request body must be valid JSON"), { statusCode: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function createServer({
  mongoClient,
  logger = logEvent,
  nodeNames = (process.env.LAB_NODE_NAMES || "lab-node-01,lab-node-02")
    .split(",")
    .filter((name) => /^lab-node-0[1-4]$/.test(name)),
  automationUrl = process.env.AUTOMATION_URL || "http://automation:9000",
  fetchImpl = fetch,
}) {
  return http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url, "http://localhost");
    let statusCode = 200;

    try {
      if (request.method === "GET" && ["/api/health", "/readyz"].includes(requestUrl.pathname)) {
        await mongoClient.db().command({ ping: 1 });
        sendJson(response, statusCode, {
          status: "ok",
          service: "greenlabops-api",
          dependencies: { mongodb: "ok" },
        });
      } else if (request.method === "GET" && ["/api/nodes", "/api/metrics"].includes(requestUrl.pathname)) {
        const nodes = await Promise.all(
          nodeNames.map(async (node) => {
            try {
              const result = await fetchImpl(`http://${node}:8080/metrics`, {
                signal: AbortSignal.timeout(2500),
              });
              if (!result.ok) {
                throw new Error(`Node returned HTTP ${result.status}`);
              }
              return { name: node, status: "ok", metrics: await result.json() };
            } catch (error) {
              logger("warn", "node_metrics_unavailable", {
                node,
                message: error.message,
                result: "failure",
              });
              return { name: node, status: "unavailable", error: error.message };
            }
          }),
        );
        sendJson(response, statusCode, { nodes });
      } else if (
        request.method === "GET" &&
        ["/api/automation", "/api/audit"].includes(requestUrl.pathname)
      ) {
        await mongoClient.db().command({ ping: 1 });
        const events = await mongoClient
          .db()
          .collection("automationEvents")
          .find({})
          .sort({ createdAt: -1 })
          .limit(50)
          .toArray();
        sendJson(response, statusCode, { events });
      } else if (request.method === "POST" && requestUrl.pathname === "/api/remediation") {
        const body = await readJsonBody(request);
        const allowedOperations = new Set([
          "restart_health_service",
          "apply_puppet_baseline",
          "optimize_resources",
        ]);
        if (
          !body ||
          Object.keys(body).some((key) => !["operation", "node", "trigger"].includes(key)) ||
          typeof body.operation !== "string" ||
          typeof body.node !== "string" ||
          !allowedOperations.has(body.operation) ||
          !nodeNames.includes(body.node) ||
          (body.trigger !== undefined && !["nagios", "operator"].includes(body.trigger))
        ) {
          statusCode = 400;
          sendJson(response, statusCode, { error: "Invalid remediation operation or node" });
          return;
        }

        const startedAt = new Date();
        let outcome;
        try {
          const controllerResponse = await fetchImpl(`${automationUrl}/remediation`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ operation: body.operation, node: body.node }),
            signal: AbortSignal.timeout(120000),
          });
          outcome = await controllerResponse.json();
          if (!controllerResponse.ok) {
            throw new Error(outcome.error || `Automation controller returned HTTP ${controllerResponse.status}`);
          }
        } catch (error) {
          outcome = { status: "failed", message: error.message };
        }

        await mongoClient.db().collection("automationEvents").insertOne({
          createdAt: startedAt,
          completedAt: new Date(),
          node: body.node,
          operation: body.operation,
          trigger: body.trigger || "operator",
          result: outcome.status,
          outcome,
        });
        statusCode = outcome.status === "succeeded" ? 200 : 502;
        sendJson(response, statusCode, {
          node: body.node,
          operation: body.operation,
          ...outcome,
        });
      } else {
        statusCode = 404;
        sendJson(response, statusCode, { error: "Not found" });
      }
    } catch (error) {
      statusCode = error.statusCode || 503;
      logger("error", "request_failed", {
        path: requestUrl.pathname,
        message: error.message,
      });
      if (statusCode < 500) {
        sendJson(response, statusCode, { error: error.message });
      } else if (["/api/health", "/readyz"].includes(requestUrl.pathname)) {
        sendJson(response, statusCode, {
          status: "unavailable",
          service: "greenlabops-api",
          dependencies: { mongodb: "unavailable" },
        });
      } else {
        sendJson(response, statusCode, {
          status: "unavailable",
          service: "greenlabops-api",
          error: error.message,
        });
      }
    } finally {
      logger(statusCode >= 500 ? "error" : "info", "http_request", {
        method: request.method,
        path: requestUrl.pathname,
        statusCode,
        result: statusCode < 400 ? "success" : "failure",
      });
    }
  });
}

async function main() {
  const port = Number(process.env.API_PORT || "5000");
  const mongoUri = process.env.MONGODB_URI;

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("API_PORT must be a valid TCP port");
  }
  if (!mongoUri) {
    throw new Error("MONGODB_URI is required");
  }

  const mongoClient = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 5000 });
  await mongoClient.connect();
  logEvent("info", "mongodb_connected");

  const server = createServer({ mongoClient });
  server.listen(port, "0.0.0.0", () => {
    logEvent("info", "api_listening", { port });
  });

  const shutdown = async (signal) => {
    logEvent("info", "shutdown_started", { signal });
    server.close(async (error) => {
      if (error) {
        logEvent("error", "http_server_close_failed", { message: error.message });
        process.exitCode = 1;
      }
      await mongoClient.close();
      process.exit();
    });
  };

  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

if (require.main === module) {
  main().catch((error) => {
    logEvent("error", "startup_failed", { message: error.message });
    process.exitCode = 1;
  });
}

module.exports = { createServer };
